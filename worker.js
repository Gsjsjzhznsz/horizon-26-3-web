// Sunrise Web 线程 Worker（模块型）：用共享内存实例化同一模块。
// wbg 导入以 Proxy 兜底（Worker 上不应触发 JS 互操作）；"env.memory" 与主实例共享。
'use strict';

import { sr_now, sr_epoch, sr_write, sr_exit, sr_thread_spawn, sr_wasm_mods_count, sr_wasm_mods_notify_hook, sr_wasm_mods_compute_fov, sr_wasm_mods_has_hook, sr_wasm_mods_call_hook, sr_wasm_mods_hook_reply, sr_tcp_connect, sr_tcp_read, sr_tcp_write, sr_tcp_close } from './sr-host.js?v=8cde4f977b7afaaa';

// 线程生成控制块（main.js 随启动消息传入的 SharedArrayBuffer）：
//   tid*2   = 请求位（请求方置 1，仲裁方应答后清 0）
//   tid*2+1 = 应答位（0=未应答，1=已受理，-1=受理失败）
// 仲裁方是专职协调器 Worker（coordinator.js）：补丁版 std 的主线程 futex/join
// 是自旋，页面事件循环在引擎加载收尾期间完全阻塞，spawn 请求若发往页面会
// 饿死（此前表现为卡 60s 后拒绝 + 跳过 sunrise-data.bin 写盘）。请求方在应答
// 位上原子阻塞等待 —— Rust 的 spawn 语义是同步的：返回 0 表示宿主已受理。
let ctrl = null;
let spawnPort = null;             // 请求通道（→协调器）；旧版壳层无端口时退回 owner 通道
const SPAWN_TIMEOUT_MS = 5000;    // 协调器正常毫秒级应答；超时即 inline 回退，不拖启动

function postSpawnMsg(msg) {
  // 优先走协调器通道：页面被引擎自旋阻塞时也能受理；旧版壳层无端口时退回
  // owner 通道（页面仲裁，旧行为）。
  if (spawnPort) spawnPort.postMessage(msg); else self.postMessage(msg);
}

function spawnNested(tid) {
  if (!ctrl) return -1; // 旧版 main.js 不传控制块：与旧行为一致，拒绝生成
  const c = new Int32Array(ctrl);
  if (!(tid >= 1) || tid * 2 + 1 >= c.length) return -1;
  Atomics.store(c, tid * 2 + 1, 0); // 槽位可能被回收复用：先清旧应答
  Atomics.store(c, tid * 2, 1);     // 置请求位（供排查：即使消息迟到也可见）
  const t0 = Date.now();
  postSpawnMsg({ type: 'spawn-req', tid });
  self.postMessage({ type: 'log', text: `[w${self.name?.replace('sunrise-w', '') ?? '?'}→w${tid}] 生成请求已发` });
  const deadline = Date.now() + SPAWN_TIMEOUT_MS;
  while (Atomics.load(c, tid * 2 + 1) === 0) {
    if (Date.now() > deadline) {
      Atomics.store(c, tid * 2, 0);
      self.postMessage({ type: 'log', text: `[spawn] 嵌套线程生成应答超时（tid=${tid}，等了 ${Math.round(SPAWN_TIMEOUT_MS / 1000)}s）` });
      // SR_WASM_PATCH：让页面终止这个迟到的 Worker——Rust 侧已按 refusal 回收
      // 槽位，若它稍后初始化完成就会在已复用的槽位上跑线程体（双线程一槽）。
      postSpawnMsg({ type: 'spawn-cancel', tid });
      return -1;
    }
    try {
      Atomics.wait(c, tid * 2 + 1, 0, 500); // 阻塞等待仲裁方应答（Worker 里允许）
    } catch {
      // 极少数环境不允许 wait：退化为自旋（应答位被页面原子写入，循环重查可见）
    }
  }
  Atomics.store(c, tid * 2, 0);
  const ack = Atomics.load(c, tid * 2 + 1);
  self.postMessage({ type: 'log', text: `[spawn] w${tid} 应答=${ack}（${Date.now() - t0}ms）` });
  return ack === 1 ? 0 : -1;
}

self.onmessage = async (e) => {
  const { tid, module, memory, ctrl: ctrlBuf, spawnPort: port, netSab, netPort } = e.data;
  ctrl = ctrlBuf || null;
  spawnPort = port || null;

  // 让 sr-host 的写日志进本 Worker 的控制台
  const log = (s) => self.postMessage({ type: 'log', text: `[w${tid}] ${s}` });

  // sr-host 的 ctx 由 main.js 已注入 write/exit——但那是主线程实例；
  // Worker 里的 sr-host 是独立副本，需要重新注入。
  const { setSrContext } = await import('./sr-host.js?v=8cde4f977b7afaaa');
  setSrContext({
    memory,
    netSab: netSab || null,
    netPort: netPort || null,
    write: (fd, ptr, len) => {
      // SAB 视图不能直接交给 TextDecoder.decode —— 先拷贝一份。
      // 超长/二进制写入截断，避免日志被淹没。
      const bytes = new Uint8Array(memory.buffer, ptr >>> 0, len >>> 0).slice();
      let s = new TextDecoder().decode(bytes);
      if (len > 4096) s = `${s.slice(0, 200)}…（二进制/超长写入已截断：${len} 字节 fd=${fd}）`;
      // SR_R18C: 遥测行（t] 相位表 / b] 分配心跳 / [slow-alloc]）额外 console——
      // worker 的 console 事件在页面主线程被引擎冻结时仍直达 CDP，探针可用。
      if (s.startsWith('t]') || s.startsWith('b]') || s.startsWith('[slow-alloc]')) {
        try { console.log(s.trimEnd()); } catch { /* 尽力而为 */ }
      }
      log(s);
      return len;
    },
    // SR_WASM_PATCH：退出必须响亮——worker 携着持有的锁（malloc 全局锁/FS 互斥）
    // 静默 close 会让其余线程全部冻结在锁上且无任何日志（第十五轮 rest 卡死实锤）。
    // 先上报 tid+退出码再关闭，页面据此打日志并触发失败横幅/重启。
    exit: (code) => {
      try {
        self.postMessage({ type: 'worker-exit', tid, code, stack: String((new Error()).stack || '') });
        self.postMessage({ type: 'log', text: `[w${tid}] 进程退出 code=${code}（abort/exit），宿主将提示重启` });
      } catch (_) { /* 通道已关时尽力而为 */ }
      self.close();
    },
    spawn: spawnNested,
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

  let initDone = false;
  try {
    const instance = new WebAssembly.Instance(module, {
      sr: { sr_now, sr_epoch, sr_write, sr_exit, sr_thread_spawn, sr_wasm_mods_count, sr_wasm_mods_notify_hook, sr_wasm_mods_compute_fov, sr_wasm_mods_has_hook, sr_wasm_mods_call_hook, sr_wasm_mods_hook_reply, sr_tcp_connect, sr_tcp_read, sr_tcp_write, sr_tcp_close },
      './sunrise_client_bg.js': wbgStub,
    });
    const g = instance.exports;
    // 数据段由主实例的 __wasm_init_memory 应用（原子守卫，重复调用安全）。
    g.__wasm_init_memory();
    const tlsSize = g.__tls_size ? g.__tls_size.value : -1;
    // SR_WASM_PATCH：优先用按槽位分配的 sr_tls_alloc_for（TLS 随槽位回收，
    // 不再有全生命周期 spawn 上限）；旧 wasm 无该导出时退回全局 bump 版。
    const tlsPtr = g.sr_tls_alloc_for
      ? g.sr_tls_alloc_for(tid, tlsSize)
      : g.sr_tls_alloc(tlsSize);
    if (!tlsPtr) throw new Error(`TLS 池耗尽（tid=${tid}，tls_size=${tlsSize}）`);
    g.__wasm_init_tls(tlsPtr);
    self.postMessage({ type: 'log', text: `[spawn] w${tid} TLS 就绪@${tlsPtr}，取栈顶` });
    // 栈顶：新 wasm 用 sr_thread_stack(tid)（>1MiB 的线程栈由宿主堆分配，
    // 匹配引擎 8MiB 栈需求）；旧 wasm 无该导出，用池槽公式 —— 线程 tid 的
    // 栈向下生长，起点必须是槽 (tid-1) 的顶端 = base + tid*size
    // （旧公式 base+(tid-1)*size 会让 tid 1 的栈长进栈池下方的静态数据里）。
    // SR_R21 防回退闸门：sr_alloc_snapshot（同代遥测导出）在而 sr_thread_stack
    // 不在 = CI RUSTFLAGS 漏项——r19-r20c 三轮"随机"堆损坏的真凶（8MiB 引擎
    // 线程被回退公式钉回 1MiB 池槽，栈深超 1MiB 即互踩邻居栈）。此时必须
    // 硬失败拒绝起线程，宁可启动失败也不静默堆损坏。
    let stackTop;
    if (g.sr_thread_stack) {
      stackTop = g.sr_thread_stack(tid);
    } else if (g.sr_alloc_snapshot || g.sr_tel_table) {
      throw new Error(
        `wasm 缺 sr_thread_stack 导出（CI RUSTFLAGS 漏项，栈顶公式回退会导致跨线程栈互踩）tid=${tid}`);
    } else {
      stackTop = g.sr_stack_base() + tid * g.sr_stack_size();
    }
    if (!stackTop) throw new Error(`线程栈分配失败（tid=${tid}）`);
    g.__stack_pointer.value = stackTop;
    // SR_WASM_PATCH：初始化全部完成后再应答页面（ack=1），初始化失败应答 -1
    //（请求方拿到 refusal → 槽位回收 + inline 回退），然后才进入线程体。
    self.postMessage({ type: 'spawn-init-ok', tid });
    initDone = true;
    g.sr_thread_entry(tid);
  } catch (err) {
    // 崩溃取证：abort 的 JS 栈包含 wasm 函数名链（带 name section 时），
    // 能直接定位 trap 发生在哪个函数。
    const msg = String((err && err.message) || err);
    const stk = String((err && err.stack) || '');
    if (initDone) {
      self.postMessage({ type: 'worker-crash', tid, message: msg, stack: stk });
    } else {
      self.postMessage({ type: 'spawn-init-fail', tid, message: msg });
    }
    log(`崩溃: ${err && err.message}\n${(err && err.stack) || '(无 JS 栈)'}`);
  }
};
