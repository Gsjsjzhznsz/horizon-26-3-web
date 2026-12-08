// Sunrise Web JS 壳（全新代码，简体中文默认）。
// 架构（与 wasm-bindgen 0.2.129 新版 ESM 胶水对齐）：
//   - import map 把裸模块 "sr" 映射到 sr-host.js；
//   - 手动实例化：glue.getImports() 提供 wbg 导入，我们补 env.memory 与 sr；
//   - 胶水补丁（CI 内）已把 __wbindgen_start 从 finalize 中移出——
//     顺序=实例化 → 播种 VFS/env/args → 主栈保护帧 → __wbindgen_start → main；
//   - Worker 共享同一 SharedArrayBuffer + 同一 WebAssembly.Module。
'use strict';

// 完整的 wasm 调用栈（默认 10 帧不够定位引擎 panic）。
Error.stackTraceLimit = 100;

import { setSrContext, sr_now, sr_epoch, sr_write, sr_exit, sr_thread_spawn } from './sr-host.js';
import * as glue from './out/sunrise_client.js';

const IS_TOUCH = matchMedia('(pointer: coarse)').matches;

const bootEl = document.getElementById('boot');
const pbar = document.getElementById('pbar');
const pmsg = document.getElementById('pmsg');
const retryBtn = document.getElementById('retryBtn');
const hud = document.getElementById('hud');
const logEl = document.getElementById('log');
const fpsTag = document.getElementById('fpsTag');
const memTag = document.getElementById('memTag');

function setProgress(pct, msg, isErr = false) {
  pbar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  pmsg.textContent = msg;
  pmsg.className = 'msg' + (isErr ? ' err' : '');
  console.log(`[壳] ${msg}`);
}

function showRetry(err) {
  setProgress(100, `启动失败：${err && err.message ? err.message : err}\n（展开日志查看详情，然后点“重试”）`, true);
  retryBtn.style.display = 'block';
}
retryBtn.addEventListener('click', () => location.reload());

function logLine(s) {
  logEl.textContent += s + '\n';
  while (logEl.textContent.length > 60000) logEl.textContent = logEl.textContent.slice(-40000);
  logEl.scrollTop = logEl.scrollHeight;
}
document.getElementById('logBtn').addEventListener('click', () => {
  logEl.style.display = logEl.style.display === 'block' ? 'none' : 'block';
});

class ExitSignal extends Error {
  constructor(code) { super(`进程退出，代码 ${code}`); this.code = code; }
}

// ---------------------------------------------------------------- 内存与导入
// 链接参数固定 initial-memory=4294901760（65535 页 = 4GB-64KB，SR_R18G：让 wasm-ld 的 __heap_end 指到 4GB 边界，dlmalloc 捐赠 chunk 吃满 3.9GB——initial=max 4GB 预留下 grow 必败，堆上限曾因此缩到 480MB 触发资产装载必 OOM）与 max 4 GiB；共享内存导入须精确匹配。
// 注意：必须在页面 cross-origin isolated 之后才能创建共享内存（Pages 上由
// sw.js 注入隔离头 + cacheWorker() 刷新页面保证），因此延迟到 boot() 内创建。
let memory = null;

// 自适应创建共享内存：非触屏优先 1GB 初始堆（物理页按需提交，代价低，
// 给引擎内容加载留足余量）；创建失败（设备内存受限）逐级降级。触屏从 512MB 起步。
// 每次失败都写入可展开日志；全部失败时把真实报错与原因分析放进横幅。
function createSharedMemory() {
  // SR_R18E: initial = maximum 一次预留到位（4GB 虚拟地址空间，物理页按需
  // 提交）——运行期不再有任何 memory.grow。r18d 遥测实锤：世界加载期主线程
  // 与装载线程同时在 dlmalloc 内冻结 = 并发 grow 的宿主级死锁；grow 消灭后
  // 分配器锁内只剩 memcpy 级操作，该死锁类根除。设备预留失败走降级链。
  const attempts = IS_TOUCH
    ? [[65535, 65535], [32768, 32768], [8193, 32768], [4096, 32768], [2048, 16384]]
    : [[65535, 65535], [32768, 32768], [16384, 65535], [8193, 65535], [4096, 32768], [2048, 16384]];
  const failures = [];
  for (let i = 0; i < attempts.length; i++) {
    const [initial, maximum] = attempts[i];
    try {
      const m = new WebAssembly.Memory({ initial, maximum, shared: true });
      console.log(`[壳] 共享内存就绪：初始 ${((initial * 65536) / 1048576) | 0} MB / 上限 ${((maximum * 65536) / 1073741824).toFixed(1)} GB` +
        (i === 0 ? '' : '（已降级）'));
      return m;
    } catch (e) {
      const msg = String((e && e.message) || e);
      failures.push(`initial=${initial}/max=${maximum}: ${msg}`);
      console.warn(`[壳] 共享内存创建失败（initial=${initial} max=${maximum}）：${msg}` + (i + 1 < attempts.length ? '，尝试更小配置…' : ''));
      logLine(`[壳] 共享内存创建失败（initial=${initial} max=${maximum}）：${msg}\n`);
    }
  }
  const joined = failures.join(' | ');
  const nonIso = /cross|isolat|SharedArrayBuffer|COOP|COEP/i.test(joined);
  const analysis = nonIso
    ? '[分析] 页面未处于跨源隔离上下文（共享内存在非隔离页面被禁用）。请强制刷新页面；若反复出现，请清除本站数据（或换 Chrome）后重开。'
    : '[分析] 设备内存不足（所有规模均被拒绝）。请关闭其他标签页/后台应用后点“重试”。';
  throw new Error(`无法创建任何规模的共享内存，无法运行游戏\n[逐次失败] ${joined}\n${analysis}`);
}

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: false });

const workers = [];
const workerUrl = new URL('./worker.js?v=d5907abfb375f8f4', import.meta.url).href;
// 线程生成控制块：worker 内的嵌套 spawn（资源加载的并行步骤）经消息请求页面
// 创建 Worker，请求方在共享控制块上原子等待应答。布局：tid*2=请求位，tid*2+1=应答位。
// SharedArrayBuffer 只在跨源隔离页面可用，故在 boot() 内（共享内存创建成功后）再建。
// SR_WASM_PATCH：应答延迟到新 Worker 完成模块实例化/TLS/栈引导之后——初始化失败
// 应答 -1（请求方拿到 refusal，Rust 侧回收槽位并 inline 回退），而不是让 worker
// 静默死掉、槽位永远停在 RUNNING、所有 join 方无限等待。
let spawnCtrl = null;
const spawnPending = new Set();   // 等待初始化应答的 tid
const spawnWorkers = new Map();   // tid -> 为该请求创建的 Worker（超时可终止）
// 嵌套 spawn 仲裁器（coordinator.js）：补丁版 std 的主线程 futex/join 是自旋，
// 引擎加载收尾（join_world_rest 轮询+join）期间页面事件循环完全阻塞，spawn
// 请求发往页面会饿死。协调器不跑 wasm、永不被引擎阻塞；创建失败则退回页面
// 仲裁（旧行为）。
let spawnCoordinator = null;
const directRetries = new Map();  // tid -> 已补建次数（页面直建 Worker 初始化失败时重试预算）

function ackSpawn(tid, value) {
  const c = new Int32Array(spawnCtrl);
  if (!(tid >= 1) || tid * 2 + 1 >= c.length) return;
  Atomics.store(c, tid * 2 + 1, value);
  Atomics.notify(c, tid * 2 + 1); // 唤醒阻塞等待的请求方
}

function onSpawnRequest(tid) {
  const c = new Int32Array(spawnCtrl);
  if (!(tid >= 1) || tid * 2 + 1 >= c.length) return;
  spawnPending.add(tid);
  try {
    const r = spawnFn(tid); // 页面统一创建 Worker（与主线程直接 spawn 同一入口）
    if (r !== 0) throw new Error(`spawnFn 返回 ${r}`);
  } catch (err) {
    console.warn(`[壳] 嵌套 Worker 创建失败（tid=${tid}）：${err && err.message}`);
    spawnPending.delete(tid);
    spawnWorkers.delete(tid);
    ackSpawn(tid, -1);
  }
}

function onSpawnInitOk(tid) {
  if (!spawnPending.delete(tid)) return; // 迟到/重复应答：忽略
  spawnWorkers.delete(tid);
  ackSpawn(tid, 1);
}

function onSpawnInitFail(tid, message, w) {
  if (spawnPending.delete(tid)) {
    // 嵌套 spawn：请求方还在等应答 —— refusal + 引擎 inline 回退（不重试，
    // 否则迟到的线程体会在已回收的槽位上跑，双线程一槽）。
    spawnWorkers.delete(tid);
    console.warn(`[壳] 嵌套 Worker w${tid} 初始化失败：${message}`);
    ackSpawn(tid, -1);
    return;
  }
  // 页面直建（主线程直接 spawn）的 worker 初始化失败：引擎已把线程记为运行
  // 中，join 它的主线程在无任何超时地自旋 —— 不补救就是永久挂死（黑屏卡死）。
  // sr_tls_alloc_for 按 tid 取槽（纯函数，重复调用返回同一块），补建安全。
  const n = directRetries.get(tid) || 0;
  if (n >= 1) {
    logLine(`[壳] w${tid} 补建后仍初始化失败：${message}（引擎可能在 join 死线程，若卡死请回报此日志）`);
    return;
  }
  directRetries.set(tid, n + 1);
  console.warn(`[壳] w${tid} 初始化失败：${message} —— 补建一次（引擎不会重发直接 spawn 请求）`);
  logLine(`[壳] w${tid} 初始化失败：${message} —— 补建一次`);
  try { if (w) w.terminate(); } catch { /* 已退出 */ }
  spawnFn(tid);
}

function onSpawnCancel(tid) {
  // 请求方等待超时已走 inline 回退：终止迟到的 Worker，避免它在已回收的槽位上运行
  const w = spawnWorkers.get(tid);
  if (w) {
    spawnWorkers.delete(tid);
    spawnPending.delete(tid);
    try { w.terminate(); } catch { /* 已退出 */ }
  }
}

function makeSpawn(module) {
  return (tid) => {
    console.log(`[壳] +worker w${tid}`, (new Error().stack || '').split('\n').slice(1, 5).join(' <- '));
    try {
      const ch = new MessageChannel(); // 该 worker 的嵌套 spawn 请求 → 协调器
      const w = new Worker(workerUrl, { type: 'module', name: `sunrise-w${tid}` });
      w.postMessage({ tid, module, memory, ctrl: spawnCtrl, spawnPort: ch.port1 }, [ch.port1]);
      if (spawnCoordinator) {
        try { spawnCoordinator.postMessage({ type: 'wire', port: ch.port2 }, [ch.port2]); }
        catch { try { ch.port2.close(); } catch { /* 已关 */ } }
      }
      if (spawnPending.has(tid)) spawnWorkers.set(tid, w);
      w.onmessage = (e) => {
        const d = e.data;
        if (!d || typeof d !== 'object') return;
        if (d.type === 'log') logLine(d.text);
        else if (d.type === 'spawn-req') onSpawnRequest(d.tid);
        else if (d.type === 'spawn-init-ok') onSpawnInitOk(d.tid);
        else if (d.type === 'spawn-init-fail') onSpawnInitFail(d.tid, d.message, w);
        else if (d.type === 'spawn-cancel') onSpawnCancel(d.tid);
        else if (d.type === 'worker-exit') {
          // SR_WASM_PATCH：worker abort/exit 不再无声——进程带着锁死亡会让其余
          // 线程全部冻结（第十五轮 rest 卡死机制）。打日志 + 失败横幅提示重启。
          const why = d.code === 134 ? '内存耗尽或 abort' : `code=${d.code}`;
          console.error(`[壳] worker w${d.tid} 进程退出（${why}）——其余线程可能冻结，提示重启`);
          logLine(`[壳][错误] worker w${d.tid} 进程退出（${why}）。这会带走它持有的锁，游戏无法继续；点“重试”重新启动。\n`);
          showRetry(new Error(`worker w${d.tid} 异常退出（${why}）`));
        }
      };
      w.onerror = (e) => logLine(`[worker ${tid} 错误] ${e.message}`);
      workers.push(w);
      return 0;
    } catch (err) {
      // Worker 创建失败必须以 refusal 告知引擎（wasm 导入里抛异常 = wasm trap，
      // 会炸掉游戏），让请求方 inline 回退。
      console.warn(`[壳] +worker w${tid} 创建失败：${err && err.message}`);
      logLine(`[壳] +worker w${tid} 创建失败：${err && err.message}`);
      return -1;
    }
  };
}

function hostWrite(fd, ptr, len) {
  // SAB 视图不能直接 decode —— 拷贝一份（panic 输出路径也会走到这里）。
  // 个别引擎路径会向 stdout 写大二进制（如资源转储）：截断，保日志可用。
  const raw = new Uint8Array(memory.buffer, ptr, len).slice();
  let s = dec.decode(raw);
  if (len > 4096) s = `${s.slice(0, 200)}…（二进制/超长写入已截断：${len} 字节 fd=${fd}）`;
  if (fd === 1) console.log(s.trimEnd()); else console.warn(s.trimEnd());
  // [w0] = 页面主线程实例（tid 0）；worker 里的输出由 worker.js 打 [wN]，
  // 两类标签不重叠，日志里的线程归属一目了然。
  logLine(`[w0] ${s}`);
  return len;
}

setSrContext({
  memory,
  write: hostWrite,
  exit: (code) => { throw new ExitSignal(code); },
  spawn: null, // 实例化后由 makeSpawn 注入（需要 module 引用）
});

// ---------------------------------------------------------------- 播种工具
function writeScratch(g, bytes) {
  const ptr = g.sr_seed_alloc(bytes.length);
  new Uint8Array(memory.buffer).set(bytes, ptr);
  return ptr;
}

function seedStr(g, s) {
  const b = enc.encode(s);
  const p = writeScratch(g, b);
  return { p, n: b.length };
}

// boot 内容版本戳（= fetchBootTar URL 的 ?v=）。boot 更新（字形页/资产/清单变更）时它变化。
const BOOT_STAMP = '52094e409ec8331b';

async function fetchBootTar() {
  try {
    const res = await fetch('./boot.tar.gz?v=' + BOOT_STAMP, { cache: 'no-cache' });
    if (!res.ok) return null;
    const gz = new Uint8Array(await res.arrayBuffer());
    setProgress(30, `资源已下载（${(gz.length / 1048576).toFixed(1)} MB），解压中…`);
    const ds = new DecompressionStream('gzip');
    const stream = new Blob([gz]).stream().pipeThrough(ds);
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  } catch (e) {
    console.warn('boot.tar.gz 获取失败（可能不存在，继续空 VFS 启动）', e);
    return null;
  }
}

function openIdb() {
  return new Promise((resolve, reject) => {
    const rq = indexedDB.open('sunrise-web', 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore('saves');
    rq.onsuccess = () => resolve(rq.result);
    rq.onerror = () => reject(rq.error);
  });
}

async function loadSaveFromIdb() {
  try {
    const db = await openIdb();
    return await new Promise((resolve) => {
      const tx = db.transaction('saves', 'readonly');
      const rq = tx.objectStore('saves').get('vfs');
      rq.onsuccess = () => resolve(rq.result || null);
      rq.onerror = () => resolve(null);
    });
  } catch { return null; }
}

async function saveToIdb(bytes) {
  try {
    const db = await openIdb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('saves', 'readwrite');
      tx.objectStore('saves').put(bytes, 'vfs');
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) { console.warn('存档写入失败', e); }
}

// 解析 sr_vfs_dump（SRVD v1）为文件清单，恢复时逐文件 seed 回放。
function parseDump(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const total = dv.getUint32(0, true);
  let o = 8; // 跳过长度前缀 + "SRVD"
  o += 4; // version
  const count = dv.getUint32(o, true); o += 4;
  const files = [];
  for (let i = 0; i < count && o < total; i++) {
    const kind = bytes[o]; o += 1;
    const plen = dv.getUint32(o, true); o += 4;
    const path = dec.decode(bytes.subarray(o, o + plen)); o += plen;
    o += 8; // mtime
    o += 1; // writable
    let data = null;
    if (kind === 0) {
      const dlen = dv.getUint32(o, true); o += 4;
      data = bytes.slice(o, o + dlen); o += dlen;
    }
    files.push({ path, data });
  }
  return files;
}

// ---------------------------------------------------------------- SR 文件库
// 商店/本地导入装进引擎虚拟文件系统的持久层：
//   IndexedDB "sunrise-web-files" 每条路径存 { bytes, mtime } —— boot() 恢复
//   存档后用 sr_vfs_seed_file 逐条种回（种子函数自带建父目录，幂等可重入）。
//   另一份 SRVD 全量转储（"sunrise-web"/saves）是引擎自己写的，卸载/删除时
//   在 JS 侧做外科手术把它里的对应条目去掉，否则删除后重启会被转储又带回来。
// 引擎路径（对过源码）：cwd=/tmp/sunrise →
//   资源包 /tmp/sunrise/resourcepacks/<名字>.zip（或同目录下的文件夹包）
//   内容模组 /tmp/sunrise/sunrise-mods/<id>.smod + 启用列表
//   /tmp/sunrise/sunrise-mods.txt（mod.<id>:true）
const FILES_DB = 'sunrise-web-files';
const FILES_STORE = 'files';
const PACKS_DIR = '/tmp/sunrise/resourcepacks/';
const MODS_DIR = '/tmp/sunrise/sunrise-mods/';
const MODS_LIST = '/tmp/sunrise/sunrise-mods.txt';

function filesDb() {
  return new Promise((resolve, reject) => {
    const rq = indexedDB.open(FILES_DB, 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore(FILES_STORE);
    rq.onsuccess = () => resolve(rq.result);
    rq.onerror = () => reject(rq.error);
  });
}
function filesTx(db, mode) { return db.transaction(FILES_STORE, mode).objectStore(FILES_STORE); }
function reqAsPromise(rq) {
  return new Promise((resolve, reject) => {
    rq.onsuccess = () => resolve(rq.result);
    rq.onerror = () => reject(rq.error);
  });
}
async function saveDump(bytes) {
  try {
    const db = await openIdb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('saves', 'readwrite');
      tx.objectStore('saves').put(bytes, 'vfs');
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) { console.warn('[壳] 转储写回失败', e); }
}
// SRVD v1:[u32 总长]["SRVD"][u32 版本][u32 条数]{ [u8 类][u32 路径长][路径]
// [u64 mtime][u8 可写][文件: u32 长度+字节] }（对过 pal_vfs.rs sr_vfs_dump）。
function parseDumpToFiles(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const total = dv.getUint32(0, true);
  let o = 12;
  const count = dv.getUint32(o, true); o += 4;
  const files = [];
  for (let i = 0; i < count && o < total; i++) {
    const kind = bytes[o]; o += 1;
    const plen = dv.getUint32(o, true); o += 4;
    const path = dec.decode(bytes.subarray(o, o + plen)); o += plen;
    const mtime = Number(dv.getBigUint64(o, true)); o += 8;
    o += 1;
    let data = null;
    if (kind === 0) {
      const dlen = dv.getUint32(o, true); o += 4;
      data = bytes.slice(o, o + dlen); o += dlen;
    }
    files.push({ path, data, mtime });
  }
  return files;
}
function buildDump(files) {
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const enc2 = new TextEncoder();
  let size = 16;
  for (const f of files) {
    const pb = enc2.encode(f.path);
    size += 1 + 4 + pb.length + 8 + 1 + (f.data ? 4 + f.data.length : 0);
  }
  const out = new Uint8Array(size);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, size, true);
  out.set(enc2.encode('SRVD'), 4);
  dv.setUint32(8, 1, true);
  dv.setUint32(12, files.length, true);
  let o = 16;
  for (const f of files) {
    out[o] = f.data ? 0 : 1; o += 1;
    const pb = enc2.encode(f.path);
    dv.setUint32(o, pb.length, true); o += 4;
    out.set(pb, o); o += pb.length;
    dv.setBigUint64(o, BigInt(f.mtime || Date.now()), true); o += 8;
    out[o] = 1; o += 1;
    if (f.data) {
      dv.setUint32(o, f.data.length, true); o += 4;
      out.set(f.data, o); o += f.data.length;
    }
  }
  return out;
}
async function dumpAddFile(path, bytes) {
  const dump = await loadSaveFromIdb();
  const files = dump && dump.byteLength > 16 ? parseDumpToFiles(dump) : [];
  const rest = files.filter((f) => f.path !== path);
  rest.push({ path, data: bytes.slice(), mtime: Date.now() });
  await saveDump(buildDump(rest));
}
async function dumpRemovePaths(prefixes) {
  const dump = await loadSaveFromIdb();
  if (!dump || dump.byteLength <= 16) return;
  const files = parseDumpToFiles(dump);
  const hit = (p) => prefixes.some((pre) => p === pre || p.startsWith(pre));
  const rest = files.filter((f) => !hit(f.path));
  if (rest.length !== files.length) await saveDump(buildDump(rest));
}
async function seedStoredFiles(g) {
  try {
    const db = await filesDb();
    const keys = await reqAsPromise(filesTx(db, 'readonly').getAllKeys());
    for (const k of keys) {
      const rec = await reqAsPromise(filesTx(db, 'readonly').get(k));
      if (!rec || !rec.bytes) continue;
      const p = seedStr(g, String(k));
      const d = writeScratch(g, rec.bytes);
      g.sr_vfs_seed_file(p.p, p.n, d, rec.bytes.length);
      g.sr_seed_free(d, rec.bytes.length);
      g.sr_seed_free(p.p, p.n);
    }
    if (keys.length) logLine(`[壳] 已装内容回种 ${keys.length} 个文件（资源包/模组）`);
  } catch (e) { console.warn('[壳] 已装内容回种失败', e); }
}

// 商店/本地导入共用的文件安装口（挂到 globalThis，market.js / 引擎桩共用）。
function srFilesInstall(path, bytes) {
  path = String(path);
  return (async () => {
    // 先种进正在跑的虚拟文件系统（引擎每秒轮询 resourcepacks/，资源包装完
    // 在游戏 设置 → 资源包 里立即可见；模组启动时扫描，需重启生效）。
    if (wasmExports) {
      try {
        const p = seedStr(wasmExports, path);
        const d = writeScratch(wasmExports, bytes);
        wasmExports.sr_vfs_seed_file(p.p, p.n, d, bytes.length);
        wasmExports.sr_seed_free(d, bytes.length);
        wasmExports.sr_seed_free(p.p, p.n);
      } catch (e) { console.warn('[壳] 运行中种入失败（重启后生效）', e); }
    }
    // 再落库 + 转储补写（转储是引擎重启时的第一来源，不补写会被旧转储盖回）。
    const db = await filesDb();
    await reqAsPromise(filesTx(db, 'readwrite').put({ bytes: bytes.slice(), mtime: Date.now() }, path));
    await dumpAddFile(path, bytes);
    if (wasmExports) { try { await persistSave(wasmExports); } catch { /* 转储已在 dumpAddFile 里 */ } }
  })();
}
async function srFilesRemove(path) {
  const db = await filesDb();
  await reqAsPromise(filesTx(db, 'readwrite').delete(String(path)));
  await dumpRemovePaths([String(path)]);
}
// 文件夹包（tar 解出来的整棵树）卸载：按前缀清库 + 清转储。
async function srFilesRemovePrefix(prefix) {
  const db = await filesDb();
  const keys = await reqAsPromise(filesTx(db, 'readonly').getAllKeys());
  const tx = db.transaction(FILES_STORE, 'readwrite');
  const st = tx.objectStore(FILES_STORE);
  let n = 0;
  keys.forEach((k) => { const s = String(k); if (s === prefix || s.startsWith(prefix)) { st.delete(s); n++; } });
  await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
  await dumpRemovePaths([String(prefix)]);
  return n;
}
async function srFilesList(dir) {
  const db = await filesDb();
  const keys = await reqAsPromise(filesTx(db, 'readonly').getAllKeys());
  const pre = String(dir);
  return keys.map(String).filter((k) => k === pre.slice(0, -1) || k.startsWith(pre))
    .map((k) => k.startsWith(pre) ? k.slice(pre.length) : '').filter(Boolean);
}
async function srFilesRead(path) {
  const db = await filesDb();
  const rec = await reqAsPromise(filesTx(db, 'readonly').get(String(path)));
  return rec && rec.bytes ? rec.bytes : null;
}
// 模组启用列表（mod.<id>:true，与桌面启动器同款）：读-改-写。
async function writeModEnable(modid) {
  const cur = await srFilesRead(MODS_LIST);
  const text = cur ? new TextDecoder().decode(cur) : '';
  const key = `mod.${modid}`;
  const keep = text.split('\n').map((l) => l.trim()).filter((l) => l && l.split(':')[0] !== key);
  keep.push(`${key}:true`);
  const bytes = new TextEncoder().encode(keep.join('\n') + '\n');
  await srFilesInstall(MODS_LIST, bytes);
}
// 内容模组卸载时把启用行一并去掉。
async function writeModDisable(modid) {
  const cur = await srFilesRead(MODS_LIST);
  if (!cur) return;
  const key = `mod.${modid}`;
  const keep = new TextDecoder().decode(cur).split('\n')
    .map((l) => l.replace(/\r$/, '')).filter((l) => l && l.split(':')[0] !== key);
  await srFilesInstall(MODS_LIST, new TextEncoder().encode(keep.join('\n') + (keep.length ? '\n' : '')));
}
globalThis.SRFiles = {
  install: srFilesInstall,
  remove: srFilesRemove,
  removePrefix: srFilesRemovePrefix,
  list: srFilesList,
  read: srFilesRead,
  enable: writeModEnable,
  disable: writeModDisable,
  importFile: importLocalFile,
  dirs: { packs: PACKS_DIR, mods: MODS_DIR, modsList: MODS_LIST },
};

// ---------------------------------------------------------------- 本地导入
// .zip → resourcepacks；.smod → sunrise-mods + 启用列表；.hmod → 清单改名
// （horizon-mod.toml → sunrise-mod.toml，两者同为 zip）重打包成 .smod 装；
// .tar/.tar.gz → 解包成 resourcepacks/ 下的文件夹包（pack.mcmeta 在根）。
function crc32(bytes) {
  if (!crc32.t) {
    crc32.t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      crc32.t[n] = c >>> 0;
    }
  }
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ crc32.t[(crc ^ bytes[i]) & 0xFF];
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function inflateRaw(bytes) {
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
}
function deflateRaw(bytes) {
  try {
    return new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()
      .then((ab) => new Uint8Array(ab)).catch(() => null);
  } catch { return Promise.resolve(null); }
}
function buildZip(entries) {
  const enc3 = new TextEncoder();
  const parts = [], central = [];
  let offset = 0;
  let seq = Promise.resolve();
  entries.forEach((e) => {
    seq = seq.then(() => deflateRaw(e.data).then((comp) => {
      const useComp = comp && comp.length < e.data.length;
      const data = useComp ? comp : e.data;
      const method = useComp ? 8 : 0;
      const crc = crc32(e.data);
      const nameB = enc3.encode(e.name);
      const lh = new Uint8Array(30 + nameB.length);
      const dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true);
      dv.setUint16(4, 20, true);
      dv.setUint16(8, method, true);
      dv.setUint32(14, crc, true);
      dv.setUint32(18, data.length, true);
      dv.setUint32(22, e.data.length, true);
      dv.setUint16(26, nameB.length, true);
      lh.set(nameB, 30);
      parts.push(lh, data);
      central.push({ nameB, method, crc, csize: data.length, usize: e.data.length, off: offset });
      offset += lh.length + data.length;
    }));
  });
  return seq.then(() => {
    const cdStart = offset;
    let cdSize = 0;
    central.forEach((c) => {
      const ch = new Uint8Array(46 + c.nameB.length);
      const dv = new DataView(ch.buffer);
      dv.setUint32(0, 0x02014b50, true);
      dv.setUint16(4, 20, true); dv.setUint16(6, 20, true);
      dv.setUint16(10, c.method, true);
      dv.setUint32(16, c.crc, true);
      dv.setUint32(20, c.csize, true);
      dv.setUint32(24, c.usize, true);
      dv.setUint16(28, c.nameB.length, true);
      dv.setUint32(42, c.off, true);
      ch.set(c.nameB, 46);
      parts.push(ch);
      cdSize += ch.length;
    });
    const eocd = new Uint8Array(22);
    const dv2 = new DataView(eocd.buffer);
    dv2.setUint32(0, 0x06054b50, true);
    dv2.setUint16(8, central.length, true);
    dv2.setUint16(10, central.length, true);
    dv2.setUint32(12, cdSize, true);
    dv2.setUint32(16, cdStart, true);
    parts.push(eocd);
    const total = parts.reduce((s, p) => s + p.length, 0);
    const out = new Uint8Array(total);
    let at = 0;
    parts.forEach((p) => { out.set(p, at); at += p.length; });
    return out;
  });
}
// 读 zip 条目（本地头顺序遍历，只收 deflate/store 两种方法）。
async function readZipEntries(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是有效的 zip 文件');
  const count = dv.getUint16(eocd + 10, true);
  let ptr = dv.getUint32(eocd + 16, true);
  const out = [];
  for (let i = 0; i < count; i++) {
    if (ptr + 46 > bytes.length || dv.getUint32(ptr, true) !== 0x02014b50) break;
    const method = dv.getUint16(ptr + 10, true);
    const csize = dv.getUint32(ptr + 20, true);
    const nlen = dv.getUint16(ptr + 28, true);
    const elen = dv.getUint16(ptr + 30, true);
    const clen = dv.getUint16(ptr + 32, true);
    const lho = dv.getUint32(ptr + 42, true);
    const name = dec.decode(bytes.subarray(ptr + 46, ptr + 46 + nlen));
    ptr += 46 + nlen + elen + clen;
    if (name.endsWith('/')) continue;
    if (lho + 30 > bytes.length || dv.getUint32(lho, true) !== 0x04034b50) continue;
    // 本地文件头:26-27=文件名长度,28-29=扩展字段长度(与中央目录不同,无注释字段)
    const dataStart = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
    const raw = bytes.subarray(dataStart, dataStart + csize);
    let data;
    if (method === 0) data = raw.slice();
    else if (method === 8) data = new Uint8Array(await inflateRaw(raw));
    else continue;
    out.push({ name, data });
  }
  return out;
}
// .hmod（清单 horizon-mod.toml）→ .smod（清单 sunrise-mod.toml）：解包改名重建。
async function retagHmodToSmod(bytes) {
  const entries = await readZipEntries(bytes);
  const hasOld = entries.some((e) => e.name === 'horizon-mod.toml');
  if (!hasOld) return null; // 已是 sunrise 清单或非模组包，原样装
  const rebuilt = [];
  for (const e of entries) {
    if (e.name === 'horizon-mod.toml') rebuilt.push({ name: 'sunrise-mod.toml', data: e.data });
    else rebuilt.push(e);
  }
  return buildZip(rebuilt);
}
function readTomlId(tomlText) {
  const m = /^[ \t]*id[ \t]*=[ \t]*["']([^"']+)["']/m.exec(tomlText);
  return m ? m[1] : '';
}
// ustar/gnu tar 解析：512 字节头，支持 GNU 长名（typeflag L）与 pax 长路径。
function parseTar(bytes) {
  const entries = [];
  let off = 0, pendingLong = null;
  while (off + 512 <= bytes.length) {
    const hdr = bytes.subarray(off, off + 512);
    if (hdr.every((b) => b === 0)) break;
    const name = dec.decode(hdr.subarray(0, 100)).replace(/\0.*$/, '');
    const size = parseInt(dec.decode(hdr.subarray(124, 136)).replace(/\0.*$/, '').trim() || '0', 8) || 0;
    const type = String.fromCharCode(hdr[156] || 48);
    off += 512;
    const data = bytes.subarray(off, off + size);
    off += Math.ceil(size / 512) * 512;
    if (type === 'L') { pendingLong = dec.decode(data).replace(/\0+$/, ''); continue; }
    if (type === 'x' || type === 'g') { // pax 头：摘出 path 覆写
      const text = dec.decode(data);
      const m = /\d+ path=([^\n]+)/.exec(text);
      if (m) pendingLong = m[1];
      continue;
    }
    if (type !== '0' && type !== '\0' && type !== '5') { pendingLong = null; continue; }
    const path = (pendingLong || name).replace(/^\.\//, '').replace(/^\/+/, '');
    pendingLong = null;
    if (!path || path.endsWith('/')) continue;
    entries.push({ path, data: data.slice(), isDir: type === '5' });
  }
  return entries;
}
function tarRootOf(paths) {
  const first = paths[0] || '';
  const seg = first.split('/')[0];
  return seg && paths.every((p) => p.split('/')[0] === seg) ? seg : '';
}
/** 壳层菜单“资源包导入”与 SREngine.seedFiles 的落地：按扩展名分流。 */
async function importLocalFile(file) {
  const name = String(file.name || '').split('/').pop();
  const buf = new Uint8Array(await file.arrayBuffer());
  const lower = name.toLowerCase();
  if (/\.zip$/.test(lower)) {
    await srFilesInstall(PACKS_DIR + name, buf);
    return `资源包 ${name}`;
  }
  if (/\.smod$/.test(lower)) {
    let modid = '';
    try {
      const entries = await readZipEntries(buf);
      const mf = entries.find((e) => e.name === 'sunrise-mod.toml');
      if (mf) modid = readTomlId(dec.decode(mf.data));
    } catch { /* 无清单：按文件名装 */ }
    const stem = name.replace(/\.smod$/i, '');
    await srFilesInstall(MODS_DIR + stem + '.smod', buf);
    if (modid) await writeModEnable(modid);
    return `模组 ${stem}.smod${modid ? `（${modid}，已启用）` : ''}`;
  }
  if (/\.hmod$/.test(lower)) {
    const retagged = await retagHmodToSmod(buf);
    const stem = name.replace(/\.hmod$/i, '');
    await srFilesInstall(MODS_DIR + stem + '.smod', retagged || buf);
    let modid = '';
    try {
      const entries = await readZipEntries(retagged || buf);
      const mf = entries.find((e) => e.name === 'sunrise-mod.toml' || e.name === 'horizon-mod.toml');
      if (mf) modid = readTomlId(dec.decode(mf.data));
    } catch { /* 同上 */ }
    if (modid) await writeModEnable(modid);
    return `模组 ${stem}.smod（.hmod 清单已改名）`;
  }
  if (/\.(tar|tar\.gz|tgz)$/.test(lower)) {
    let tarBytes = buf;
    if (!/\.tar$/.test(lower)) {
      tarBytes = new Uint8Array(await new Response(
        new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    }
    const entries = parseTar(tarBytes);
    if (!entries.length) throw new Error('tar 里没有文件');
    const inner = tarRootOf(entries.map((e) => e.path));
    const rootName = inner || name.replace(/\.(tar|tar\.gz|tgz)$/i, '');
    const prefix = PACKS_DIR + rootName + '/';
    let n = 0;
    for (const e of entries) {
      const rel = inner ? e.path.slice(inner.length + 1) : e.path;
      if (!rel) continue;
      await srFilesInstall(prefix + rel, e.data);
      n++;
    }
    return `资源包文件夹 ${rootName}/（${n} 个文件）`;
  }
  throw new Error('不认识的格式（支持 .zip / .smod / .hmod / .tar.gz）');
}

// ---------------------------------------------------------------- 触屏 HUD
function initHud(canvas) {
  hud.style.display = 'block';
  document.getElementById('topbar').style.display = 'flex';
  try { canvas.focus({ preventScroll: true }); } catch { try { canvas.focus(); } catch { /* 无所谓 */ } }
  // 画布 CSS 尺寸钉到实际可视区：引擎建窗时按参数把内联 style 写成固定像素
  // （window_size 默认 1280×720，winit Canvas::create 直接 set_canvas_size），
  // 压过样式表 100%——这就是“分辨率不会自适应”的根源。这里用 !important
  // 持续压回可视区大小，随时响应工具栏收展/旋转/全屏；画布上的
  // ResizeObserver（winit）随之把新尺寸报给引擎重建渲染表面，位图由
  // wgpu 在 configure 时对齐，不在壳层里插手（抢写会与表面配置打架）。
  const vv = window.visualViewport;
  const fitCanvas = () => {
    const w = Math.round(vv ? vv.width : window.innerWidth);
    const h = Math.round(vv ? vv.height : window.innerHeight);
    if (w > 0 && h > 0) {
      canvas.style.setProperty('width', `${w}px`, 'important');
      canvas.style.setProperty('height', `${h}px`, 'important');
    }
  };
  fitCanvas();
  if (vv) vv.addEventListener('resize', fitCanvas);
  window.addEventListener('resize', fitCanvas);
  window.addEventListener('orientationchange', fitCanvas);
  document.addEventListener('fullscreenchange', fitCanvas);
  setInterval(fitCanvas, 600);
  let frames = 0, last = performance.now();
  const tick = () => {
    frames++;
    const now = performance.now();
    if (now - last >= 1000) {
      fpsTag.textContent = `${frames} FPS`;
      frames = 0; last = now;
      memTag.textContent = `${(memory.buffer.byteLength / 1048576).toFixed(0)} MB`;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// ---------------------------------------------------------------- 启动流程
// 引擎导出提升到模块作用域：定时存档回调也要访问。
let wasmExports = null;
let spawnFn = () => -1;
const progressCallbacks = new Set();

async function boot() {
  try {
    if (!memory) {
      memory = createSharedMemory();
    }
    setProgress(8, '加载 WASM 模块…');
    // 交付形态为 gzip 压缩（部分托管平台单文件上限 100MB）；本地开发目录可放未压缩
    // .wasm，两种文件按魔数自适应（\0asm=wasm / 1f 8b=gzip），无需区分环境。
    // ?v= 为文件内容哈希，供 sw.js 按内容缓存。
    async function gunzipBuf(buf) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('当前浏览器不支持 DecompressionStream，无法解压 WASM 模块，请使用较新的 Chrome / Firefox / Safari');
      }
      return await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    }
    const gzUrl = new URL(`./out/sunrise_client_bg.wasm.gz?v=15f1ea9cf5c7c64d`, import.meta.url).href;
    let wasmResp = await fetch(gzUrl);
    if (!wasmResp.ok) {
      console.log('[壳] 无 .wasm.gz（HTTP ' + wasmResp.status + '），回退未压缩 .wasm（本地开发模式）');
      wasmResp = await fetch(new URL(`./out/sunrise_client_bg.wasm?v=c490306a67d36538`, import.meta.url).href);
    }
    if (!wasmResp.ok) throw new Error(`WASM 获取失败：HTTP ${wasmResp.status}`);
    let raw = new Uint8Array(await wasmResp.arrayBuffer());
    const isWasmMagic = raw.byteLength >= 4 && raw[0] === 0x00 && raw[1] === 0x61 && raw[2] === 0x73 && raw[3] === 0x6d;
    let bytes = isWasmMagic ? raw : new Uint8Array(await gunzipBuf(raw));
    raw = null; // 解压完成后立刻释放原始压缩包，降低编译期内存峰值
    const module = await WebAssembly.compile(bytes.buffer);
    const totalBytes = bytes.byteLength;
    bytes = null; // 编译完成后立刻释放 wasm 字节码缓冲
    setProgress(16, `模块已编译（${(totalBytes / 1048576).toFixed(1)} MB）`);

    // 注入 glue 的 imports 合并钩子（保留兼容旧胶水；新胶水由下方手动合并）
    globalThis.__sunriseImports = () => ({
      sr: { sr_now, sr_epoch, sr_write, sr_exit, sr_thread_spawn: (tid) => spawnFn(tid) },
    });

    // 实例化（手动路径，不走 initSync——start 链必须等播种完成后再由我们调用）。
    // wasm-ld 对 --initial-memory 有 +1 页的怪癖：从 LinkError 里解析真实页数并重建内存。
    let instance = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      setSrContext({ memory, write: hostWrite, exit: (c) => { throw new ExitSignal(c); }, spawn: null });
      // glue 形状防御：别名 getImports 可能随 wasm-bindgen 输出波动，回退到本名。
      const getImports = glue.getImports || glue.__wbg_get_imports;
      if (typeof getImports !== 'function') throw new Error('glue 无 getImports/__wbg_get_imports 导出（胶水形状不符）');
      const imports = getImports(memory);
      imports['./sunrise_client_bg.js'].memory = memory; // bindgen 从自身模块导入共享内存
      imports.sr = { sr_now, sr_epoch, sr_write, sr_exit, sr_thread_spawn: (tid) => spawnFn(tid) };
      try {
        // 主线程对 >8MB 共享内存禁止同步实例化，必须用异步 instantiate。
        // （传入 Module 时 Promise 直接解析为 Instance。）
        instance = await WebAssembly.instantiate(module, imports);
        break;
      } catch (e) {
        const m = /declared initial of (\d+)/.exec(e && e.message ? e.message : '');
        if (!m || attempt === 2) throw e;
        const pages = Number(m[1]);
        console.log(`[壳] 内存页数需 ${pages}，重建共享内存`);
        memory = new WebAssembly.Memory({ initial: pages, maximum: 65536, shared: true });
      }
    }
    const g = glue.adoptInstance(instance, module);
    setSrContext({ memory, spawn: (tid) => spawnFn(tid) });
    spawnCtrl = new SharedArrayBuffer(4096); // 供 worker 内嵌套 spawn 的 RPC 应答
    spawnFn = makeSpawn(module);
    // 嵌套 spawn 协调器：专职 Worker 仲裁，页面被引擎自旋阻塞时也能受理。
    // 其日志/事件走 owner 通道回传（self.postMessage → spawnCoordinator.onmessage）。
    try {
      spawnCoordinator = new Worker(new URL('./coordinator.js', import.meta.url).href, { type: 'module', name: 'sunrise-coordinator' });
      spawnCoordinator.onmessage = (e) => {
        const d = e.data;
        if (d && d.type === 'log') logLine(d.text);
      };
      spawnCoordinator.onerror = (e) => {
        logLine(`[壳] 协调器错误：${e.message}（嵌套 spawn 将退化为 5s 超时 + inline 回退）`);
      };
      // SR_R18C: 线程相位表地址（wasm 数据导出 sr_tel_table，每 tid 三列
      // u32：相位/FS锁完成数/malloc完成数）。协调器心跳读它——主线程冻结时
      // 「谁在哪」照样可观测。旧 wasm 无导出时保持 0（协调器跳过）。
      const telAddr = g.sr_tel_table ? g.sr_tel_table.value : 0;
      spawnCoordinator.postMessage({ type: 'init', module, memory, ctrl: spawnCtrl, workerUrl, telAddr, telSlots: 33 });
      window.SRCoordinator = spawnCoordinator;
    } catch (err) {
      console.warn('[壳] spawn 协调器创建失败，退回页面仲裁（嵌套 spawn 在主线程 join 期间会饿死）', err);
      spawnCoordinator = null;
    }
    wasmExports = g;
    // 音频桥：把胶水模块交给它（sr_audio_open/pull 的 JS 包装），游戏开跑后手势解锁
    window.SRAudio?.arm?.(glue, logLine);
    // 崩溃取证钩子：页面控制台可直接 sr_vfs_dump() 拉引擎写的崩溃报告。
    window.SRWasm = g;
    window.SRMemory = memory;
    // 取证：worker 花名册 + spawn 控制块位图（tid*2=请求位，tid*2+1=应答位）
    window.SRWorkers = workers;
    window.SRCtrl = () => Array.from(new Int32Array(spawnCtrl).slice(0, 72));

    // SREngine 真身：ui.js 的资源导入/分辨率/就绪契约由这里兑现。
    window.SREngine = {
      ready: () => !!wasmExports,
      onProgress(cb) { if (typeof cb === 'function') progressCallbacks.add(cb); },
      setResolutionScale() { /* 渲染分辨率由画布可视区 + wgpu 对齐，壳层不抢写位图 */ },
      async seedFiles(files) {
        let ok = 0;
        for (const f of Array.from(files || [])) {
          try { await importLocalFile(f); ok++; }
          catch (e) { logLine(`[壳] ${f.name} 导入失败：${e && e.message}`); SRShell?.toast?.(`${f.name} 导入失败：${e && e.message}`); }
        }
        if (ok) SRShell?.toast?.(`已导入 ${ok} 个文件：资源包在 设置 → 资源包 启用；模组重启生效`);
        return { installed: ok };
      },
    };

    // 应用被动数据段（--shared-memory 下 wasm-ld 把全部数据段改为 passive，
    // 由 __wasm_init_memory 原子守卫地应用；必须在任何 malloc 之前调用）。
    g.__wasm_init_memory();

    // 主线程 TLS 预初始化（dlmalloc 锁是 thread_local，先于一切分配）。
    const tlsPtr = g.sr_tls_alloc(g.__tls_size.value);
    if (!tlsPtr) throw new Error('主线程 TLS 池耗尽');
    g.__wasm_init_tls(tlsPtr);

    // 恢复存档（若有）
    setProgress(20, '检查本地存档…');
    const save = await loadSaveFromIdb();
    // boot 内容更新后必须作废引擎的 sunrise-data.bin 预读缓存：其有效性只比对
    // sunrise-resources.json（boot 更新不变），旧缓存会把新 boot 的字体/资产全部
    // 遮蔽成旧文件（中文方框不消失的根因）。boot 戳变化时：恢复跳过 + 持久转储
    // 一并清除，游戏随后从新 boot 重新生成（rest-ready 多 ~1-3s，一次）。
    let prevBoot = null;
    try { prevBoot = localStorage.getItem('SR_BOOT_V'); } catch { /* 隐私模式按变更处理 */ }
    const BOOT_CHANGED = prevBoot !== BOOT_STAMP;
    if (save && save.byteLength > 16) {
      try {
        const files = parseDump(save);
        let n = 0;
        let skipped = 0;
        for (const f of files) {
          if (BOOT_CHANGED && f.path && f.path.endsWith('/sunrise-data.bin')) { skipped++; continue; }
          if (f.data) {
            const p = seedStr(g, f.path);
            const d = writeScratch(g, f.data);
            g.sr_vfs_seed_file(p.p, p.n, d, f.data.length);
            n++;
          } else {
            const p = seedStr(g, f.path);
            g.sr_vfs_seed_dir(p.p, p.n);
          }
        }
        setProgress(24, `已恢复存档（${n} 个文件）`);
        if (BOOT_CHANGED && skipped) logLine(`[壳] boot 已更新：作废旧预读缓存 ${skipped} 个（将重新生成）`);
      } catch (e) { console.warn('存档恢复失败，忽略', e); }
    }
    if (BOOT_CHANGED) {
      // 持久转储里的旧 data.bin 也清掉：防止本局未重生成（早退/崩溃）时下一次又被恢复。
      try {
        const dump = await loadSaveFromIdb();
        if (dump && dump.byteLength > 16) {
          const all = parseDumpToFiles(dump);
          const rest = all.filter((f) => !(f.path && f.path.endsWith('/sunrise-data.bin')));
          if (rest.length !== all.length) await saveDump(buildDump(rest));
        }
      } catch { /* 清理失败不影响启动 */ }
    }
    try { localStorage.setItem('SR_BOOT_V', BOOT_STAMP); } catch { /* 无法记录则每次启动都作废（偏安全） */ }

    // 播种 boot.tar.gz（若存在）
    const tar = await fetchBootTar();
    if (tar) {
      setProgress(48, `解压完成（${(tar.length / 1048576).toFixed(1)} MB），播种 VFS…`);
      const tp = writeScratch(g, tar);
      // 引擎的资源根目录是 cwd 相对的 .local/sunrise-client/<版本>（launch_options.rs），
      // 而壳层的 cwd 是 /tmp/sunrise —— tar 条目（.local/...）必须播种到该前缀下，
      // 否则引擎在 /tmp/sunrise/.local/... 找不到 sunrise-resources.json（preflight 失败）。
      const pp = seedStr(g, '/tmp/sunrise');
      if (g.sr_vfs_seed_sealed(pp.p, pp.n, tp, tar.length) !== 0) {
        throw new Error('boot.tar.gz 播种失败（tar 解析错误）');
      }
      g.sr_seed_free(tp, tar.length);
    }

    // 中文默认：转储里没有 options.txt（用户从未在游戏里动过设置）时播种
    // lang:zh_cn 默认语言——引擎内置的 sunrise.* 中文与 boot.tar 里的 vanilla
    // zh_cn.json 随之生效（settings.rs 从 options.txt 的 lang 键读语言）。
    // 用户在游戏里改过设置后 options.txt 会进转储：这里就不再播种，尊重选择。
    {
      let hasOptions = false;
      if (save && save.byteLength > 16) {
        try { hasOptions = parseDump(save).some((f) => f.path.endsWith('options.txt')); }
        catch { /* 转储异常按无处理 */ }
      }
      if (!hasOptions) {
        const b = enc.encode('lang:zh_cn\n');
        const p = seedStr(g, '/tmp/sunrise/options.txt');
        const d = writeScratch(g, b);
        g.sr_vfs_seed_file(p.p, p.n, d, b.length);
        g.sr_seed_free(d, b.length);
        g.sr_seed_free(p.p, p.n);
        logLine('[壳] 默认语言 zh_cn（options.txt 播种）');
      }
    }

    // 游戏目录（日志/存档/崩溃报告所在）
    {
      for (const d of ['/tmp/sunrise', '/tmp/sunrise/logs', '/tmp/sunrise/crash-reports',
                       '/tmp/sunrise/saves', '/home/player']) {
        const p = seedStr(g, d);
        g.sr_vfs_seed_dir(p.p, p.n);
      }
    }

    // 内置（AOT）模组的包清单：引擎对启用的已编译模组做身份校验
    // （Runtime::load_with_builtins 读 exe 同级的 sunrise-native-mods/<id>/sunrise-mod.toml；
    // wasm 的 exe 在根，即 /sunrise-native-mods/<id>/sunrise-mod.toml）。桌面由启动器
    // xtask stage-builtins 落盘；web 壳直接播种（seed_file 自动建父目录），内容与
    // wasm 内嵌 BuiltInMod（web/wasm-builtins，源 extras/mods/<id>/sunrise-mod.toml）
    // 的 id/version/side/builtin 逐字段一致。多播的文件夹无害（引擎只查内嵌表）；
    // 新增内置模组时在此同步补一份。
    {
      const NATIVE_MOD_MANIFESTS = [
        `id = "sunrise_inventory"
name = "Sunrise Inventory"
version = "0.1.0"
description = "Mouse Tweaks-style inventory dragging, scroll-wheel transfers, and inventory sorting."
authors = ["The Sunrise contributors"]
license = "PolyForm Shield 1.0.0"
side = "client"
builtin = true
default_enabled = false
legacy_enabled_from = [
    { file = "sunrise-extras.txt", key = "mouseTweaks" },
    { file = "sunrise-extras.txt", key = "sort" },
]
`,
        `id = "jei"
name = "Just Enough Items"
version = "26.3.0"
description = "View Items and Recipes."
authors = ["mezz", "The Sunrise contributors"]
license = "MIT"
side = "both"
builtin = true
library = true
default_enabled = false
`,
        `id = "sunrise_video_plus"
name = "Video+"
version = "0.1.0"
description = "Extended graphics, performance, upscaling, culling, and HDR settings."
authors = ["The Sunrise contributors"]
license = "PolyForm Shield 1.0.0"
side = "client"
builtin = true
default_enabled = true
`,
      ];
      for (const text of NATIVE_MOD_MANIFESTS) {
        const id = (text.match(/^id = "([^"]+)"/m) || [])[1];
        if (!id) continue;
        const b = enc.encode(text);
        const p = seedStr(g, '/sunrise-native-mods/' + id + '/sunrise-mod.toml');
        const d = writeScratch(g, b);
        g.sr_vfs_seed_file(p.p, p.n, d, b.length);
        g.sr_seed_free(d, b.length);
        g.sr_seed_free(p.p, p.n);
      }
      logLine('[壳] 内置模组包清单已播种（' + NATIVE_MOD_MANIFESTS.length + ' 个）');
    }

    // 商店/本地导入装过的内容（资源包/模组/启用列表）：转储恢复后回种。
    // 种子函数带幂等建父目录；mods.txt 在转储之后种，覆盖旧转储里的版本。
    await seedStoredFiles(g);

    // env / args / cwd
    setProgress(62, '播种环境与参数…');
    {
      const envs = [
        // SR_WASM_PATCH：并行度。1 = 引擎所有被门控的并行步骤 inline 在
        // resource-loader 线程上单核跑（真机启动 70s 的主因）；桌面提到 4，
        // 让 core/textures/biomes/rest 等步骤真正并行——它们的 join 全部落在
        // loader worker 上（原子等待），不会回到主线程自旋。触屏仍 1：手机
        // 核心少、内存紧，避免 spawn 风暴。嵌套 spawn 若撞上主线程长同步段
        // （start_game），协调器应答可能延迟，5s 超时后引擎 inline 回退，
        // 不挂死。
        ...(() => {
          // SR_WASM_PATCH：诊断覆盖 ?workers=N（URL 参数），低内存环境/无头冒烟
          // 用它限制并行度避免分配失败；默认仍按触屏/桌面自动。
          const q = new URLSearchParams(location.search).get('workers');
          const n = q && /^\d+$/.test(q) && +q >= 1 && +q <= 8 ? q : null;
          if (n) { console.log(`[壳] ?workers=${n} 覆盖并行度（诊断）`); }
          const v = n ?? (IS_TOUCH ? '1' : '4');
          return [['SR_PARALLELISM', v], ['SUNRISE_WORKER_THREADS', v]];
        })(),
        // 启动时间线：handoff 后把全部命名步骤（≥5ms）打进日志，远程诊断
        // 启动慢的分布（renderer.pipelines / core.* / ui.* …）。
        ['SR_STARTUP_SUMMARY', '1'],
        // 崩溃取证：让引擎 panic 打出 wasm 符号回溯（定位 corruption 来源）。
        ['RUST_BACKTRACE', '1'],
        ['HOME', '/home/player'],
        ['LANG', 'zh_CN.UTF-8'],
        ['TZ', Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai'],
      ];
      for (const [k, v] of envs) {
        const a = seedStr(g, k), b = seedStr(g, v);
        g.sr_env_seed(a.p, a.n, b.p, b.n);
      }
      // 引擎的参数解析器对未知参数直接报错（launch_options.rs: unknown option），
      // 且没有 --mobile 选项：触屏适配全部由壳层 HUD 完成。
      // 触屏设备把渲染距离压到 4（默认 12）：世界内存随距离平方涨，手机
      // 浏览器难以为 512MB 共享堆扩容（grow 直接 RangeError），压缩半径
      // 让启动全程留在初始堆内。桌面保持默认 12。
      const argv = IS_TOUCH ? ['/sunrise-client', '--radius', '4'] : ['/sunrise-client'];
      // SR_R18: URL 注入引擎参数（探针/深链）。引擎解析器对未知参数直接报错，
      // 所以白名单过滤：?srargs=--world%20Probe%20--seed%201234&radius=6 不再需要
      // 盲点画布进世界生成，也允许把「继续上次的存档」做成链接。
      try {
        const SR_ARG_ALLOW = new Set(['--world', '--seed', '--radius', '--render-distance',
          '--creative', '--test-terrain', '--world-frames', '--frames', '--width', '--height',
          '--name', '--server', '--quickPlaySingleplayer', '--nogui', '--pregen',
          '--dev-mod', '--smoke-report', '--benchmark', '--game-dir', '--player-dir']);
        const raw = new URLSearchParams(location.search).get('srargs') || '';
        const toks = raw.match(/"[^"]*"|\S+/g) || [];
        const extra = [];
        for (let i = 0; i < toks.length; i++) {
          const t = toks[i].replace(/^"|"$/g, '');
          if (SR_ARG_ALLOW.has(t)) {
            extra.push(t);
            const nx = toks[i + 1];
            if (nx && !nx.startsWith('--')) { extra.push(nx.replace(/^"|"$/g, '')); i++; }
          } else if (t.startsWith('--')) {
            logLine('[壳] srargs 白名单外参数已丢弃: ' + t);
          }
        }
        if (extra.length) { logLine('[壳] srargs 注入: ' + extra.join(' ')); argv.push(...extra); }
      } catch (e) { logLine('[壳] srargs 解析失败: ' + e); }
      const args = argv.join('\0') + '\0';
      const a = seedStr(g, args);
      g.sr_args_seed(a.p, a.n);
      const c = seedStr(g, '/tmp/sunrise');
      g.sr_env_cwd(c.p, c.n);
    }

    setProgress(72, `引导游戏（主栈让出保护帧，堆 ${((memory.buffer.byteLength / 1048576) | 0)} MB）…`);
    g.__stack_pointer.value -= 65536;
    initHud(document.getElementById('canvas'));

    // rt 启动。注意：wasm-ld 的 start 链会一路调用到 main——游戏的整个
    // 生命周期都在 __wbindgen_start 内运行；winit 的 Web 事件循环用 JS
    // 异常做控制流（良性），退出通过 sr_exit 抛出。
    // SR_HEARTBEAT: JS-side allocation heartbeat (survives a wasm freeze).
    // The buf is allocated once from the wasm heap before start; the snapshot
    // export itself is atomics-only (no malloc lock), so the interval can
    // never stall on the allocator. Every 2s one line:
    //   [hb] up=…ms | tid=13 sz=8388608 for=2310ms | mem=…KiB slow=… fail=…
    try {
      const hbPtr = g.sr_seed_alloc(1024);
      const hbU8 = new Uint8Array(memory.buffer, hbPtr, 1024);
      const hbCopy = new Uint8Array(1024); // plain AB: TextDecoder rejects SAB views
      const hbDec = new TextDecoder();
      window.__hbTimer = setInterval(() => {
        try {
          const n = g.sr_alloc_snapshot(hbPtr, 1024);
          if (n > 0) {
            hbCopy.set(hbU8.subarray(0, n));
            logLine(hbDec.decode(hbCopy.subarray(0, n)));
          }
        } catch (e) { logLine('[hb] snapshot error: ' + e); }
      }, 2000);
    } catch (e) { console.log('[hb] heartbeat init failed:', e); }
    try {
      g.__wbindgen_start();
      setProgress(100, '游戏已退出。');
      await persistSave(g);
    } catch (e) {
      if (e instanceof ExitSignal) {
        console.log('[壳] 游戏退出，代码', e.code, '\n', (e && e.stack) || '');
        if (e.code !== 0) throw new Error(`进程异常退出，代码 ${e.code}`);
        setProgress(100, '游戏已退出。');
        await persistSave(g);
      } else if (/Using exceptions for control flow/.test(String((e && e.message) || e))) {
        // winit 用 JS 异常解栈跨越事件循环边界，下一帧由它自己重新捕获。
        // 游戏正在运行：切换到游戏态，不落盘、不报错。
        console.log('[壳] 游戏进入事件循环（winit 控制流异常，属正常）');
        window.SRAudio?.go?.();
        window.SRShell?.showGame?.();
        return;
      } else {
        throw e;
      }
    }
  } catch (e) {
    console.error(e);
    let heapLine = '';
    try { if (memory) heapLine = `\n[wasm 堆 ${(memory.buffer.byteLength / 1048576) | 0} MB]`; } catch { /* buffer 已分离时忽略 */ }
    const msg = String((e && e.message) || e);
    if (/out of memory|insufficient|memory allocation|allocation.*failed/i.test(msg)) {
      e.message = `${e.message}${heapLine}\n[提示] 设备内存不足：请关闭其他标签页/后台应用后点“重试”；\n若仍失败，请展开日志把全部内容（尤其 [wasm 堆 …] 一行）发回，以便进一步定位。`;
    } else {
      e.message = `${e.message}${heapLine}`;
    }
    showRetry(e);
  }
}

async function persistSave(g) {
  setProgress(97, '写入存档…');
  const ptr = g.sr_vfs_dump();
  if (!ptr) return;
  const total = new DataView(memory.buffer, ptr, 4).getUint32(0, true);
  const bytes = new Uint8Array(memory.buffer.slice(ptr, ptr + total));
  g.sr_seed_free(ptr, total);
  await saveToIdb(bytes);
}

// 定期自动存档（游戏未退出时兜底）
setInterval(() => {
  if (wasmExports && document.visibilityState === 'hidden') persistSave(wasmExports);
}, 60000);

// ---------------------------------------------------------------- 隔离与缓存
// GitHub Pages 等静态托管无法设置 COOP/COEP 响应头，而引擎的共享内存
// （WebAssembly.Memory shared）只有在页面 cross-origin isolated 时才允许创建。
// sw.js 用 Service Worker 给每个同源响应补上这两个头：注册成功后主动刷新
// 一次页面，第二次加载即获得隔离上下文（与旧 Horizon 壳同款机制）。
async function cacheWorker() {
  const sw = navigator.serviceWorker;
  if (!sw) return;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  let active = false;
  try {
    await sw.register('sw.js');
    if (!sw.controller) {
      await Promise.race([
        new Promise((resolve) => sw.addEventListener('controllerchange', resolve, { once: true })),
        wait(3000),
      ]);
    }
    active = !!sw.controller ||
      (!window.crossOriginIsolated && !!(await Promise.race([sw.ready, wait(30000)]))?.active);
  } catch (e) {
    console.warn('[壳] 无 Service Worker：本站将不支持共享内存线程，稍后启动可能失败', e);
    return;
  }
  if (!window.crossOriginIsolated && active && !sessionStorage.getItem('sunrise-isolating')) {
    sessionStorage.setItem('sunrise-isolating', '1');
    location.reload();
    await new Promise(() => {}); // 刷新中：不再返回
  }
  sessionStorage.removeItem('sunrise-isolating');
}

cacheWorker().then(boot);
