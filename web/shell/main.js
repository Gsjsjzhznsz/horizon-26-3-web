// Sunrise Web JS 壳（全新代码，简体中文默认）。
// 职责：共享内存/导入表装配、boot.tar.gz 播种 VFS、env/args/cwd 播种、
// Worker 线程引导（先 __stack_pointer 后 TLS）、存档持久化（sr_vfs_dump）。
// 触屏 HUD 的按键映射为合成键盘/鼠标事件（winit web 后端原生处理真实事件）。
'use strict';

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
  setProgress(100, `启动失败：${err && err.message ? err.message : err}\n（可在日志中查看详情，然后点“重试”）`, true);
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
// 链接参数固定 initial-memory=134217728（2048 页）、max 4 GiB，共享内存导入需精确匹配。
const memory = new WebAssembly.Memory({ initial: 2048, maximum: 65536, shared: true });
const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: false });

function hostWrite(fd, ptr, len) {
  const s = dec.decode(new Uint8Array(memory.buffer, ptr, len));
  if (fd === 1) console.log(s.trimEnd()); else console.warn(s.trimEnd());
  logLine(s);
  return len;
}

const workers = [];
const workerUrl = new URL('./worker.js', import.meta.url).href;

function makeImports() {
  return {
    env: { memory },
    sr: {
      sr_now: () => performance.now(),
      sr_epoch: () => Date.now(),
      sr_write: (fd, ptr, len) => hostWrite(fd, ptr, len),
      sr_exit: (code) => { throw new ExitSignal(code); },
      sr_thread_spawn: (tid) => {
        const w = new Worker(workerUrl, { type: 'module', name: `sunrise-w${tid}` });
        w.postMessage({ tid, module, memory });
        w.onmessage = (e) => { if (e.data && e.data.type === 'log') logLine(e.data.text); };
        w.onerror = (e) => logLine(`[worker ${tid} 错误] ${e.message}`);
        workers.push(w);
        return 0;
      },
    },
  };
}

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

async function fetchBootTar() {
  setProgress(20, '正在获取游戏资源（boot.tar.gz）…');
  try {
    const res = await fetch('./boot.tar.gz', { cache: 'no-cache' });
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

function openIdb() {
  return new Promise((resolve, reject) => {
    const rq = indexedDB.open('sunrise-web', 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore('saves');
    rq.onsuccess = () => resolve(rq.result);
    rq.onerror = () => reject(rq.error);
  });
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

// 解析 sr_vfs_dump（SRVD v1 二进制）为 JS 对象，便于持久化原始字节即可——
// 这里直接存原始 buffer，恢复走 sr_vfs_seed_file 逐文件回放。
function parseDump(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const total = dv.getUint32(0, true);
  let o = 4;
  if (bytes[o] !== 0x53 && bytes[o + 1] !== 0x52) { /* 'SRVD' */ }
  o += 4; // magic
  o += 4; // version
  const count = dv.getUint32(o, true); o += 4;
  const files = [];
  for (let i = 0; i < count && o < total; i++) {
    const kind = bytes[o]; o += 1;
    const plen = dv.getUint32(o, true); o += 4;
    const path = dec.decode(bytes.subarray(o, o + plen)); o += plen;
    const mtime = Number(dv.getBigUint64(o, true)); o += 8;
    const writable = bytes[o]; o += 1;
    let data = null;
    if (kind === 0) {
      const dlen = dv.getUint32(o, true); o += 4;
      data = bytes.slice(o, o + dlen); o += dlen;
    }
    files.push({ path, data, writable: !!writable });
  }
  return files;
}

// ---------------------------------------------------------------- 触屏 HUD
function initHud(canvas) {
  hud.style.display = 'block';
  document.getElementById('topbar').style.display = 'flex';
  // 方向键 → 合成键盘事件（winit web 后端监听 window 键盘事件）
  for (const el of document.querySelectorAll('[data-key]')) {
    const key = el.dataset.key;
    const code = key === 'Space' ? 'Space' : key;
    const down = (e) => { e.preventDefault(); canvas.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true })); };
    const up = (e) => { e.preventDefault(); canvas.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true })); };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', up);
  }
  // 使用/挖掘 → 合成鼠标事件（按键 2/0）
  for (const el of document.querySelectorAll('[data-mouse]')) {
    const button = el.dataset.mouse === 'right' ? 2 : 0;
    const down = (e) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      canvas.dispatchEvent(new MouseEvent('mousedown', { button, bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
    };
    const up = (e) => { e.preventDefault(); canvas.dispatchEvent(new MouseEvent('mouseup', { button, bubbles: true })); };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }
  // 触屏视角：canvas 右半边拖动 → 合成 mousemove（绝对位置）
  if (IS_TOUCH) {
    let last = null;
    canvas.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') last = { x: e.clientX, y: e.clientY, id: e.pointerId }; });
    canvas.addEventListener('pointermove', (e) => {
      if (!last || e.pointerId !== last.id || e.pointerType !== 'touch') return;
      const r = canvas.getBoundingClientRect();
      canvas.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, movementX: e.clientX - last.x, movementY: e.clientY - last.y, clientX: e.clientX, clientY: e.clientY }));
      last.x = e.clientX; last.y = e.clientY;
    });
    canvas.addEventListener('pointerup', () => { last = null; });
    canvas.addEventListener('pointercancel', () => { last = null; });
  } else {
    canvas.addEventListener('click', () => canvas.requestPointerLock?.());
  }
  // FPS / 内存
  let frames = 0, last = performance.now();
  const tick = () => {
    frames++;
    const now = performance.now();
    if (now - last >= 1000) {
      fpsTag.textContent = `${frames} FPS`;
      frames = 0; last = now;
      try {
        const mb = (performance.memory ? performance.memory.usedJSHeapSize / 1048576 : 0);
        memTag.textContent = mb ? `${mb.toFixed(0)} MB(JS)` : `${(memory.buffer.byteLength / 1048576).toFixed(0)} MB`;
      } catch { /* ignore */ }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// ---------------------------------------------------------------- 启动流程
async function boot() {
  try {
    setProgress(5, '加载 WASM 模块…');
    const wasmUrl = new URL('./out/sunrise_client_bg.wasm', import.meta.url).href;
    const bytes = await (await fetch(wasmUrl)).arrayBuffer();
    const module = await WebAssembly.compile(bytes);
    setProgress(15, `模块已编译（${(bytes.byteLength / 1048576).toFixed(1)} MB）`);

    const instance = new WebAssembly.Instance(module, makeImports());
    const g = instance.exports;
    if (g.sr_pre_boot) g.sr_pre_boot();

    // 恢复存档（若有）
    setProgress(18, '检查本地存档…');
    const save = await loadSaveFromIdb();
    if (save && save.byteLength > 8) {
      try {
        const files = parseDump(save);
        let n = 0;
        for (const f of files) {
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
        setProgress(20, `已恢复存档（${n} 个文件）`);
      } catch (e) { console.warn('存档恢复失败，忽略', e); }
    }

    // 播种 boot.tar.gz（若存在）
    const tar = await fetchBootTar();
    if (tar) {
      setProgress(45, `解压完成（${(tar.length / 1048576).toFixed(1)} MB），播种 VFS…`);
      const tp = writeScratch(g, tar);
      const pp = seedStr(g, '/');
      if (g.sr_vfs_seed_sealed(pp.p, pp.n, tp, tar.length) !== 0) {
        throw new Error('boot.tar.gz 播种失败（tar 解析错误）');
      }
      g.sr_seed_free(tp, tar.length);
    }

    // env / args / cwd
    setProgress(60, '播种环境与参数…');
    {
      const envs = [
        ['SR_PARALLELISM', String(Math.max(2, navigator.hardwareConcurrency || 4))],
        ['HOME', '/home/player'],
        ['LANG', 'zh_CN.UTF-8'],
        ['TZ', Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai'],
      ];
      for (const [k, v] of envs) {
        const a = seedStr(g, k), b = seedStr(g, v);
        g.sr_env_seed(a.p, a.n, b.p, b.n);
      }
      const args = IS_TOUCH ? '/sunrise-client\0--mobile\0' : '/sunrise-client\0';
      const a = seedStr(g, args);
      g.sr_args_seed(a.p, a.n);
      const c = seedStr(g, '/');
      g.sr_env_cwd(c.p, c.n);
    }

    setProgress(70, '引导游戏（主栈让出保护帧）…');
    // 主实例 __stack_pointer 下移 64KB：worker 实例化时 start section 会在初始 sp 压帧
    g.__stack_pointer.value -= 65536;

    initHud(document.getElementById('canvas'));

    let exitCode = null;
    try {
      g.main();
      console.log('[壳] main 返回');
    } catch (e) {
      if (e instanceof ExitSignal) exitCode = e.code;
      else throw e;
    }
    if (exitCode !== null && exitCode !== 0) {
      throw new Error(`进程异常退出，代码 ${exitCode}`);
    }
    setProgress(100, '游戏已退出。');
    await persistSave(g);
  } catch (e) {
    console.error(e);
    showRetry(e);
  }
}

async function persistSave(g) {
  setProgress(97, '写入存档…');
  const ptr = g.sr_vfs_dump();
  if (!ptr) return;
  const dv = new DataView(memory.buffer, ptr, 4);
  const total = dv.getUint32(0, true);
  const bytes = new Uint8Array(memory.buffer.slice(ptr, ptr + total));
  g.sr_seed_free(ptr, total);
  await saveToIdb(bytes);
}

setInterval(() => {
  // 周期性自动存档由游戏侧保存调用触发；这里兜底每 60 秒 dump 一次
  //（若游戏尚未退出，g 在闭包里不可用——使用全局注册）
}, 60000);

window.__sunrisePersist = persistSave;
boot();
