// Sunrise std-wasm spike runner (Node 24+).
// Boot: compile module -> create shared memory -> seed env/args/cwd/tar via
// exports -> shift main __stack_pointer down (worker start-section protection
// frame) -> call _start. Threads: one Worker per spawn, worker sets sp+TLS
// before calling sr_thread_entry.
'use strict';
const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');

const WASM = process.argv[2] || path.join(__dirname, 'target/wasm32-unknown-unknown/debug/spike.wasm');
const PROT_BYTES = 65536; // 64KB protection frame for worker start sections

class ExitSignal extends Error {
  constructor(code) { super(`sr_exit(${code})`); this.code = code; }
}

function buildTar(entries) {
  // entries: [{name, data(Buffer), type:'0'|'5'}]
  const blocks = [];
  for (const e of entries) {
    const header = Buffer.alloc(512, 0);
    const name = e.name.slice(0, 99);
    header.write(name, 0, 'utf8');
    header.write('0000644', 100, 'utf8'); // mode
    header.write('0000000', 108, 'utf8'); // uid
    header.write('0000000', 116, 'utf8'); // gid
    const size = e.type === '5' ? 0 : e.data.length;
    header.write(size.toString(8).padStart(11, '0') + '\0', 124, 'utf8');
    header.write(Math.floor(Date.now() / 1000).toString(8).padStart(11, '0') + '\0', 136, 'utf8');
    header.write('        ', 148, 'utf8'); // checksum placeholder (spaces)
    header.write(e.type, 156, 'utf8');
    header.write('ustar', 257, 'utf8');
    header.write('00', 263, 'utf8');
    let sum = 0;
    for (const b of header) sum += b;
    header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 'utf8');
    blocks.push(header);
    if (e.type !== '5') {
      blocks.push(e.data);
      const pad = (512 - (e.data.length % 512)) % 512;
      if (pad) blocks.push(Buffer.alloc(pad, 0));
    }
  }
  blocks.push(Buffer.alloc(1024, 0)); // end of archive
  return Buffer.concat(blocks);
}

async function main() {
  const bytes = fs.readFileSync(WASM);
  const module = await WebAssembly.compile(bytes);

  const memory = new WebAssembly.Memory({ initial: 2048, maximum: 65536, shared: true });
  const workers = [];
  let threadsSpawned = 0;

  const enc = new TextEncoder();
  function hostWrite(fd, ptr, len) {
    const view = new Uint8Array(memory.buffer, ptr, len);
    const s = new TextDecoder().decode(view);
    if (fd === 1) process.stdout.write(s);
    else process.stderr.write(s);
    return len;
  }

  function makeImports(tag) {
    return {
      env: { memory },
      sr: {
        sr_now: () => performance.now(),
        sr_epoch: () => Date.now(),
        sr_write: (fd, ptr, len) => hostWrite(fd, ptr, len),
        sr_exit: (code) => { throw new ExitSignal(code); },
        sr_thread_spawn: (tid) => {
          const w = new Worker(path.join(__dirname, 'worker.js'), {
            workerData: { tid, module, memory },
          });
          w.on('error', (e) => console.error(`[worker ${tid} error]`, e));
          workers.push(w);
          threadsSpawned++;
          return 0;
        },
      },
    };
  }

  const instance = await WebAssembly.instantiate(module, makeImports('main'));
  const g = instance.exports;
  if (g.sr_pre_boot) g.sr_pre_boot();

  // --- seeding helpers ---
  function writeBytes(data) {
    const ptr = g.sr_seed_alloc(data.length);
    new Uint8Array(memory.buffer).set(data, ptr);
    return ptr;
  }

  function seedTar(entries) {
    const tar = buildTar(entries);
    const p = writeBytes(tar);
    const pp = encode('/');
    const rc = g.sr_vfs_seed_sealed(pp, 1, p, tar.length);
    g.sr_seed_free(p, tar.length);
    if (rc !== 0) throw new Error('tar seeding failed');
  }

  function encode(s) {
    const b = enc.encode(s);
    const p = writeBytes(b);
    return p | 0;
  }

  console.error('[probe] alloc(16) =', g.sr_seed_alloc(16));
  console.error('[probe] alloc(4096) =', g.sr_seed_alloc(4096));
  console.error('[probe] alloc(65536) =', g.sr_seed_alloc(65536));
  console.error('[boot] seeding args');
  // args: argv0 + one flag
  {
    const b = enc.encode('/sunrise-client\0--spike\0');
    const p = writeBytes(b);
    if (g.sr_args_seed(p, b.length) !== 0) throw new Error('args seeding failed');
    g.sr_seed_free(p, b.length);
  }
  console.error('[boot] seeding env');
  // env
  {
    const k = encode('SR_TEST'), v = encode('hello');
    if (g.sr_env_seed(k, 7, v, 5) !== 0) throw new Error('env seeding failed');
  }
  console.error('[boot] seeding cwd');
  // cwd
  {
    const p = encode('/');
    if (g.sr_env_cwd(p, 1) !== 0) throw new Error('cwd seeding failed');
  }
  console.error('[boot] seeding tar');
  // tar: hello.txt, world/level.dat, .sr-hidden file
  seedTar([
    { name: 'data/', type: '5' },
    { name: 'data/hello.txt', data: Buffer.from('SUNRISE-VFS-SEED\n'), type: '0' },
    { name: 'data/world/level.dat', data: Buffer.from('LEVELDATA'.repeat(10)), type: '0' },
    { name: 'data/.sr-registry', data: Buffer.from('hidden'), type: '0' },
    { name: 'data/save/', type: '5' },
  ]);

  console.error('[boot] seed done, protecting stack');
  // protect main stack from worker start-section frames, then boot
  g.__stack_pointer.value = g.__stack_pointer.value - PROT_BYTES;

  console.error('[boot] calling main');
  let exitCode = null;
  try {
    g.main();
  } catch (e) {
    if (e instanceof ExitSignal) exitCode = e.code;
    else throw e;
  }
  const exitCodeIsSet = exitCode !== null;
  console.log(`[runner] threads spawned: ${threadsSpawned}, exit: ${exitCode}`);
  if (!exitCodeIsSet || exitCode !== 0) {
    process.exit(1);
  }
  process.exit(0);
}

main().catch((e) => { console.error('[runner] fatal:', e); process.exit(1); });
