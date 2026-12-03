// Sunrise Web 线程 Worker（模块型）：用共享内存实例化同一模块。
// wbg 导入以 Proxy 兜底（Worker 上不应触发 JS 互操作）；"env.memory" 与主实例共享。
'use strict';

import { sr_now, sr_epoch, sr_write, sr_exit, sr_thread_spawn } from './sr-host.js';

self.onmessage = async (e) => {
  const { tid, module, memory, wbgKeys } = e.data;

  // 让 sr-host 的写日志进本 Worker 的控制台
  const log = (s) => self.postMessage({ type: 'log', text: `[w${tid}] ${s}` });

  // sr-host 的 ctx 由 main.js 已注入 write/exit——但那是主线程实例；
  // Worker 里的 sr-host 是独立副本，需要重新注入。
  const { setSrContext } = await import('./sr-host.js');
  setSrContext({
    memory,
    write: (fd, ptr, len) => {
      // SAB 视图不能直接交给 TextDecoder.decode —— 先拷贝一份。
      const bytes = new Uint8Array(memory.buffer, ptr, len);
      const s = new TextDecoder().decode(bytes.slice());
      log(s);
      return len;
    },
    exit: (code) => self.close(),
    spawn: () => -1,
  });

  const wbgStub = new Proxy({}, {
    has: () => true,
    get: (_t, name) => {
      if (name === 'memory') return memory;
      return (..._a) => {
        throw new Error(`wbg 导入 "${String(name)}" 在 Worker 线程上被调用（不应发生）`);
      };
    },
  });

  try {
    const instance = new WebAssembly.Instance(module, {
      sr: { sr_now, sr_epoch, sr_write, sr_exit, sr_thread_spawn },
      './sunrise_client_bg.js': wbgStub,
    });
    const g = instance.exports;
    // 数据段由主实例的 __wasm_init_memory 应用（原子守卫，重复调用安全）。
    g.__wasm_init_memory();
    const tlsPtr = g.sr_tls_alloc(g.__tls_size.value);
    if (!tlsPtr) throw new Error(`TLS 池耗尽（tid=${tid}）`);
    g.__wasm_init_tls(tlsPtr);
    g.__stack_pointer.value = g.sr_stack_base() + (tid - 1) * g.sr_stack_size();
    g.sr_thread_entry(tid);
  } catch (err) {
    log(`崩溃: ${err && err.message}`);
  }
};
