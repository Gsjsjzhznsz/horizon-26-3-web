// Sunrise smoke worker (CJS for worker_threads): same module, shared memory.
// NOTE: `module` is a CJS global here — destructure as wasmModule.
'use strict';
const { workerData } = require('worker_threads');
const { tid, module: wasmModule, memory } = workerData;

const wbgStub = new Proxy({}, {
  has: () => true,
  get: (_t, name) => {
    if (name === 'memory') return memory;
    return () => { throw new Error(`wbg "${String(name)}" on worker (unexpected)`); };
  },
});

try {
  // Workers share the already-initialized shared memory: data segments are
  // applied once by the main instance (__wasm_init_memory's atomic guard);
  // calling it here is still correct (it waits/skips as appropriate).
  const instance = new WebAssembly.Instance(wasmModule, {
    'sr': {
      sr_now: () => performance.now(),
      sr_epoch: () => Date.now(),
      sr_write: (fd, ptr, len) => {
        const s = new TextDecoder().decode(new Uint8Array(memory.buffer, ptr, len));
        console.error(`[w${tid}] ${s.trimEnd()}`);
        return len;
      },
      sr_exit: (code) => { throw new Error(`exit(${code})`); },
      sr_thread_spawn: () => -1,
    },
    './sunrise_client_bg.js': wbgStub,
  });
  const g = instance.exports;
  const tlsPtr = g.sr_tls_alloc(g.__tls_size.value);
  if (!tlsPtr) throw new Error(`TLS pool exhausted (tid=${tid})`);
  g.__wasm_init_tls(tlsPtr);
  g.__stack_pointer.value = g.sr_stack_base() + (tid - 1) * g.sr_stack_size();
  console.error(`[w${tid}] booted, tls=0x${tlsPtr.toString(16)}, entering thread entry`);
  g.sr_thread_entry(tid);
  console.error(`[w${tid}] sr_thread_entry returned`);
} catch (err) {
  console.error(`[w${tid}] crashed: ${err && err.message}`);
}
