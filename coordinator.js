// Sunrise Web 嵌套 spawn 协调器（专职 Worker）。
//
// 背景：页面主线程运行游戏 wasm 主线程，而补丁版 std 的主线程 futex/join 是
// 自旋等待 —— 引擎在加载收尾（join_world_rest 的轮询 + JoinHandle::join）期间
// 会把页面事件循环完全阻塞。此前嵌套 spawn 请求统一发往页面仲裁，一旦撞上
// 这段自旋，请求就饿死：请求方只能等自己的超时（表现为"卡 60s 后继续"），
// 且 spawn 被拒绝后引擎整段跳过对应工作（如 sunrise-data.bin 写盘）。
//
// 方案：把仲裁搬进这个专职 Worker —— 它不跑 wasm、永不被引擎阻塞，无论页面
// 在干什么都能立刻受理 spawn 请求并创建 Worker（Worker 可以再建 Worker）。
// 页面直建的 Worker 通过 MessagePort 把请求转到这里；协调器自建的 Worker
// 天然把请求发回这里（owner 就是协调器）。
//
// 应答协议与旧版一致（main.js 注释）：SAB 控制块 tid*2=请求位、tid*2+1=应答位
// （1=已受理，-1=受理失败），协调器原子写入并 notify 唤醒等待的请求方。
'use strict';

let mod = null, mem = null, ctrl = null, workerUrl = '';
const spawnPending = new Set();  // tid：已受理、等待初始化应答
const spawnWorkers = new Map();  // tid -> { w, port }（超时取消时终止迟到的 Worker）

function relay(text) {
  // 日志/事件回传页面：走 owner 通道（页面 spawnCoordinator.onmessage）。
  // 页面被引擎自旋阻塞时这些消息会排队，解锁后补显 —— 只是日志，不影响仲裁。
  try { self.postMessage({ type: 'log', text }); } catch { /* 页面已关闭 */ }
}

function ack(tid, value) {
  if (!ctrl) return;
  const c = new Int32Array(ctrl);
  if (!(tid >= 1) || tid * 2 + 1 >= c.length) return;
  Atomics.store(c, tid * 2 + 1, value);
  Atomics.notify(c, tid * 2 + 1); // 唤醒 Atomics.wait 里的请求方
}

function doSpawn(tid) {
  if (!mod || !workerUrl) {
    ack(tid, -1);
    relay(`[壳·协调] w${tid} 拒绝：协调器未就绪`);
    return;
  }
  if (spawnPending.has(tid)) {
    // 引擎不应在上一线程未退出前复用 tid；这里保底：作废旧请求后重建。
    relay(`[壳·协调] 警告：w${tid} 仍在受理中又收到生成请求，作废旧请求重建`);
    const stale = spawnWorkers.get(tid);
    if (stale) { try { stale.w.terminate(); } catch { /* 已退出 */ } }
    spawnWorkers.delete(tid);
  }
  spawnPending.add(tid);
  relay(`[壳·协调] +worker w${tid}`);
  try {
    const ch = new MessageChannel();
    const w = new Worker(workerUrl, { type: 'module', name: `sunrise-w${tid}` });
    // port1 进新 Worker 作嵌套 spawn 请求通道；port2 留在协调器收请求/取消。
    // 该 Worker 的日志与初始化应答走 owner 通道（w.onmessage）。
    w.postMessage({ tid, module: mod, memory: mem, ctrl, spawnPort: ch.port1 }, [ch.port1]);
    w.onmessage = (e) => onWorkerMsg(e, tid);
    ch.port2.onmessage = (e) => onWorkerMsg(e, tid);
    spawnWorkers.set(tid, { w, port: ch.port2 });
  } catch (err) {
    spawnPending.delete(tid);
    spawnWorkers.delete(tid);
    relay(`[壳·协调] 嵌套 Worker 创建失败（tid=${tid}）：${err && err.message}`);
    ack(tid, -1);
  }
}

function finish(tid, ok, message) {
  if (!spawnPending.delete(tid)) return; // 迟到/重复应答：忽略
  const rec = spawnWorkers.get(tid);
  spawnWorkers.delete(tid);
  if (ok) {
    ack(tid, 1);
  } else {
    relay(`[壳·协调] 嵌套 Worker w${tid} 初始化失败：${message}`);
    if (rec) { try { rec.w.terminate(); } catch { /* 已退出 */ } }
    // 请求方拿到 refusal：槽位回收 + 引擎 inline 回退（不重试 —— 迟到的
    // 线程体若在已回收的槽位上跑，会双线程一槽）。
    ack(tid, -1);
  }
}

function cancel(tid) {
  const rec = spawnWorkers.get(tid);
  if (!rec) return; // 页面直建的 Worker 不归协调器管
  spawnWorkers.delete(tid);
  spawnPending.delete(tid);
  try { rec.w.terminate(); } catch { /* 已退出 */ }
}

function onWorkerMsg(e, fallbackTid) {
  const d = e.data;
  if (!d || typeof d !== 'object') return;
  const tid = (typeof d.tid === 'number') ? d.tid : fallbackTid;
  switch (d.type) {
    case 'log': relay(d.text); break;
    case 'spawn-req': doSpawn(tid); break;
    case 'spawn-init-ok': finish(tid, true); break;
    case 'spawn-init-fail': finish(tid, false, d.message); break;
    case 'spawn-cancel': cancel(tid); break;
  }
}

self.onmessage = (e) => {
  const d = e.data;
  if (!d || typeof d !== 'object') return;
  if (d.type === 'init') {
    mod = d.module || null;
    mem = d.memory || null;
    ctrl = d.ctrl || null;
    workerUrl = d.workerUrl || '';
    relay('[壳·协调] 嵌套 spawn 协调器就绪（页面被引擎自旋阻塞时也能受理）');
    return;
  }
  if (d.type === 'wire') {
    // 页面直建 Worker 的 spawn 请求通道接入（其日志/初始化应答仍走页面）。
    if (d.port) d.port.onmessage = (ev) => onWorkerMsg(ev, undefined);
    return;
  }
};
