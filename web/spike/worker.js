// Worker side of the Sunrise std-wasm spike: instantiate the same module with
// the shared memory, allocate TLS, set the stack pointer, then run the thread.
'use strict';
const { workerData } = require('worker_threads');

const { tid, module: wasmModule, memory } = workerData;

const imports = {
  env: { memory },
  sr: {
    sr_now: () => performance.now(),
    sr_epoch: () => Date.now(),
    sr_write: (fd, ptr, len) => {
      const view = new Uint8Array(memory.buffer, ptr, len);
      const s = new TextDecoder().decode(view);
      if (fd === 1) process.stdout.write(s);
      else process.stderr.write(s);
      return len;
    },
    sr_exit: (code) => {
      // worker threads only exit through sr_thread_entry returning; a real
      // exit request ends the worker.
      process.exit(code);
    },
    // main-only import; never called on workers, but the import must exist.
    sr_thread_spawn: () => 0,
  },
};

const instance = new WebAssembly.Instance(wasmModule, imports);
const g = instance.exports;

// TLS: allocate a block from the std pool, run the passive-segment init for
// THIS worker (re-runs __wasm_init_memory-guarded start data harmlessly), then
// point the stack pointer at this worker's own pool slot.
const tlsPtr = g.sr_tls_alloc(g.__tls_size.value);
if (!tlsPtr) throw new Error(`sr_tls_alloc exhausted (tid=${tid})`);
g.__wasm_init_tls(tlsPtr);
g.__stack_pointer.value = g.sr_stack_base() + (tid - 1) * g.sr_stack_size();
g.sr_thread_entry(tid);
