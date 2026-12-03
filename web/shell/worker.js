// Sunrise Web 线程 Worker：用共享内存实例化同一模块，分配 TLS、设置本线程栈，
// 再调用 sr_thread_entry(tid)。顺序=先栈指针、后 TLS 初始化（与 std 补丁约定一致）。
'use strict';

self.onmessage = (e) => {
  const { tid, module, memory } = e.data;
  const imports = {
    env: { memory },
    sr: {
      sr_now: () => performance.now(),
      sr_epoch: () => Date.now(),
      sr_write: (fd, ptr, len) => {
        const s = new TextDecoder().decode(new Uint8Array(memory.buffer, ptr, len));
        self.postMessage({ type: 'log', text: `[w${tid}] ${s}` });
        return len;
      },
      sr_exit: (code) => self.close(),
      sr_thread_spawn: () => 0, // 仅主线程使用；Worker 上占位
    },
  };
  try {
    const instance = new WebAssembly.Instance(module, imports);
    const g = instance.exports;
    const tlsPtr = g.sr_tls_alloc(g.__tls_size.value);
    if (!tlsPtr) throw new Error(`TLS 池耗尽（tid=${tid}）`);
    g.__wasm_init_tls(tlsPtr);
    g.__stack_pointer.value = g.sr_stack_base() + (tid - 1) * g.sr_stack_size();
    g.sr_thread_entry(tid);
    // 线程函数返回后 Worker 挂起待命（join 由 wasm 侧原子状态驱动）
  } catch (err) {
    self.postMessage({ type: 'log', text: `[w${tid}] 崩溃: ${err && err.message}` });
  }
};
