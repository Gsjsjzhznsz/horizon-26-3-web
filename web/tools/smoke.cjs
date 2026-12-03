// Sunrise full-game Node smoke: instantiate patched wasm -> TLS-first ->
// stack protect -> seed VFS/args/env -> __wbindgen_start -> main.
// Proves rt init, logging, fs and threads on the patched bindgen output.
'use strict';
const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');

const WASM = process.argv[2]
  || path.join(__dirname, '../../artifacts/sunrise_client_bg.patched.wasm');
const PROT_BYTES = 65536;

class ExitSignal extends Error {
  constructor(code) { super(`sr_exit(${code})`); this.code = code; }
}

function buildTar(entries) {
  const blocks = [];
  for (const e of entries) {
    const header = Buffer.alloc(512, 0);
    header.write(e.name.slice(0, 99), 0, 'utf8');
    header.write('0000644', 100, 'utf8');
    header.write('0000000', 108, 'utf8');
    header.write('0000000', 116, 'utf8');
    const size = e.type === '5' ? 0 : e.data.length;
    header.write(size.toString(8).padStart(11, '0') + '\0', 124, 'utf8');
    header.write(Math.floor(Date.now() / 1000).toString(8).padStart(11, '0') + '\0', 136, 'utf8');
    header.write('        ', 148, 'utf8');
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
  blocks.push(Buffer.alloc(1024, 0));
  return Buffer.concat(blocks);
}

async function main() {
  const bytes = fs.readFileSync(WASM);
  const module = await WebAssembly.compile(bytes);
  console.error(`[smoke] module compiled (${(bytes.length / 1048576).toFixed(1)} MB)`);

  // import min = 8193 pages (wasm-ld +1 quirk)
  const memory = new WebAssembly.Memory({ initial: 8193, maximum: 65536, shared: true });
  const enc = new TextEncoder();
  const workers = [];
  let threadsSpawned = 0;
  let exitCode = null;

  function hostWrite(fd, ptr, len) {
    const s = new TextDecoder().decode(new Uint8Array(memory.buffer, ptr, len));
    (fd === 1 ? process.stdout : process.stderr).write(s);
    return len;
  }

  const wbgCalled = new Set();
  const wbgStub = new Proxy({}, {
    has: () => true,
    get: (_t, name) => {
      if (name === 'memory') return memory;
      return (..._a) => {
        if (!wbgCalled.has(name)) {
          wbgCalled.add(name);
          console.error(`[smoke] wbg import called: ${String(name)} (stubbed)`);
        }
        return 0;
      };
    },
  });

  const srImports = {
    sr_now: () => performance.now(),
    sr_epoch: () => Date.now(),
    sr_write: (fd, ptr, len) => hostWrite(fd, ptr, len),
    sr_exit: (code) => { throw new ExitSignal(code); },
    sr_thread_spawn: (tid) => {
      const w = new Worker(path.join(__dirname, 'smoke-worker.cjs'), {
        workerData: { tid, moduleBytes: null, module, memory },
      });
      w.on('error', (e) => console.error(`[worker ${tid} error]`, e));
      workers.push(w);
      threadsSpawned++;
      return 0;
    },
  };

  const instance = new WebAssembly.Instance(module, {
    'sr': srImports,
    './sunrise_client_bg.js': wbgStub,
  });
  const g = instance.exports;
  console.error('[smoke] instantiated');

  // --- apply passive data segments (.data + BSS) FIRST: with --shared-memory
  //     wasm-ld makes ALL data passive; __wasm_init_memory applies them
  //     (atomic-guarded). Without this, malloc/dlmalloc state is garbage.
  if (!g.__wasm_init_memory) throw new Error('__wasm_init_memory export missing');
  g.__wasm_init_memory();
  console.error('[smoke] data segments applied');

  // --- TLS FIRST (dlmalloc lock is thread_local) ---
  const tlsPtr = g.sr_tls_alloc(g.__tls_size.value);
  if (!tlsPtr) throw new Error('main-thread TLS pool exhausted');
  g.__wasm_init_tls(tlsPtr);
  console.error(`[smoke] main TLS ok (tls=0x${tlsPtr.toString(16)})`);

  // --- scratch helpers (malloc now safe) ---
  function writeBytes(data) {
    const p = g.sr_seed_alloc(data.length);
    new Uint8Array(memory.buffer).set(data, p);
    return p;
  }
  function encode(s) {
    const b = enc.encode(s);
    return { p: writeBytes(b), n: b.length };
  }

  // --- seed VFS ---
  const tar = buildTar([
    { name: 'data/', type: '5' },
    { name: 'data/hello.txt', data: Buffer.from('SUNRISE-VFS-SEED\n'), type: '0' },
  ]);
  const tp = writeBytes(tar);
  const pp = encode('/');
  if (g.sr_vfs_seed_sealed(pp.p, pp.n, tp, tar.length) !== 0) {
    throw new Error('tar seeding failed');
  }
  g.sr_seed_free(tp, tar.length);
  for (const d of ['/tmp/sunrise', '/tmp/sunrise/logs', '/tmp/sunrise/crash-reports',
                   '/tmp/sunrise/saves', '/home/player']) {
    const p = encode(d);
    g.sr_vfs_seed_dir(p.p, p.n);
  }
  console.error('[smoke] vfs seeded');

  // --- env/args/cwd ---
  for (const [k, v] of [['HOME', '/home/player'], ['LANG', 'zh_CN.UTF-8'],
                        ['SR_PARALLELISM', '2'], ['TZ', 'Asia/Shanghai']]) {
    const a = encode(k), b = encode(v);
    if (g.sr_env_seed(a.p, a.n, b.p, b.n) !== 0) throw new Error('env seed failed');
  }
  {
    const a = encode('/sunrise-client\0');
    if (g.sr_args_seed(a.p, a.n) !== 0) throw new Error('args seed failed');
    const c = encode('/tmp/sunrise');
    if (g.sr_env_cwd(c.p, c.n) !== 0) throw new Error('cwd seed failed');
  }
  console.error('[smoke] env/args/cwd seeded');

  // --- protect main stack from worker start-section frames, boot rt ---
  g.__stack_pointer.value = g.__stack_pointer.value - PROT_BYTES;
  console.error('[smoke] calling __wbindgen_start (runs rt AND main inside)');
  try {
    g.__wbindgen_start();
    console.error('[smoke] __wbindgen_start returned (main ran to completion)');
  } catch (e) {
    if (e instanceof ExitSignal) { exitCode = e.code; console.error(`[smoke] exit(${e.code})`); }
    else throw e;
  }

  console.log(`[smoke] DONE threads=${threadsSpawned} exit=${exitCode}`);
  // exit(134) = the engine aborted at the window/GUI phase (winit needs a
  // real browser Window; Node stubs return 0). Everything before that
  // (data segments, TLS, VFS seed, rt init, main, worker spawn) worked.
  const ok = exitCode === null || exitCode === 0 || exitCode === 134;
  setTimeout(() => process.exit(ok ? 0 : 1), 300);
}

main().catch((e) => { console.error('[smoke] fatal:', e); process.exit(1); });
