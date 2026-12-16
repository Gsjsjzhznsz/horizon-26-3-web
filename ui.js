// ============================================================================
// Sunrise Web 壳层 UI（ui.js）— 原生 ES 模块，无框架、无外部资源、界面文本简体中文。
// 由 index.html 在 main.js 之后加载。本文件是触屏输入与界面状态的唯一所有者。
//
// ── window.SRShell 契约（本文件实现；main.js / 集成者在任意时机调用）────────
//   SRShell.setProgress(p, text)  p∈[0,1]（>1 按百分数折算）；text 显示在引导画面
//                                 状态行（推荐阶段词：初始化引擎/导入资源/启动线程/完成）
//   SRShell.log(line)             追加一行到全局日志控制台（自动滚动到底）
//   SRShell.showMenu()            显示主菜单（隐藏引导画面与子面板，释放全部按键）
//   SRShell.showGame()            进入游戏态（隐藏菜单/引导，显示 #hud）
//   SRShell.showError(title, d)   顶层像素错误对话框（含“重试（刷新）/关闭”）
//   SRShell.toast(msg)            浮动通知（约 2.6 秒自动消失，最多叠 4 条）
//   SRShell.setVersion(v)         更新版本标签（所有 class="sr-version" 元素）
//
// ── window.SREngine 契约（main.js 当前未定义；本文件提供“排队桩”）──────────
//   集成方式：在 main.js 里直接 window.SREngine = {...} 整体赋值即可接管；
//   桩缓存的调用会自动回放给真实引擎（已选资源文件 / 分辨率缩放 / 进度回调）。
//   SREngine.seedFiles(files)      File[]；桩：入队缓存；真实引擎：交给引擎导入
//   SREngine.setResolutionScale(x) x∈[0.5,1]；桩：记录最新值；真实引擎：实时应用
//   SREngine.onProgress(cb)        cb(p:0..1, text)；桩：壳层本地登记；
//                                  接管时转发给真实引擎登记
//   SREngine.ready()               桩恒 false；真实引擎返回布尔就绪态
//
// ── ui.js 派发的全部事件（canvas 上为合成 DOM 事件，与引擎现有监听兼容；
//    window 上为 CustomEvent，供集成者/引擎监听）────────────────────────────
//   canvas: KeyboardEvent 'keydown'/'keyup' {code, key, keyCode, which, bubbles}
//           —— 与 main.js 旧虚拟方向键完全一致的形态
//   canvas: MouseEvent 'mousedown'/'mouseup' {button:0|2, clientX/Y=画布中心}
//           —— 挖掘(0)/使用(2) 按住即按下释放
//   canvas: MouseEvent 'mousemove' {movementX/Y = 灵敏度缩放后的视角增量}
//           —— 由触屏视角层(#look-layer)把拖动换算后派发
//   window: CustomEvent 'sr-key'   detail {code:'Space', down:true}
//   window: CustomEvent 'sr-mouse' detail {button:0, down:true}
//   window: CustomEvent 'sr-move'  detail {x:-1..1, y:-1..1}（摇杆；y 前为正）
//   window: CustomEvent 'sr-look'  detail {dx, dy}（视角增量，已乘灵敏度）
//   window: CustomEvent 'sr-start' detail {}（点击“开始游戏”且引擎未就绪时派发）
//   window: CustomEvent 'sr-resolution'  detail {scale:0.5..1, percent:50..100}
//   window: CustomEvent 'sr-sensitivity' detail {value:0.5..2}
//   window: CustomEvent 'sr-shell-ready' detail {shell: SRShell}（ui.js 就绪后派发一次）
//
// ── 集成者 TODO（main.js 侧，详见文件末尾注释）─────────────────────────────
//   1) 引擎就绪并进入游戏时调用 SRShell.showGame()；也可以什么都不做——
//      main.js 显示 #hud 时壳层会自动识别并切换到主菜单/游戏态。
//   2) 引导阶段调用 SRShell.setProgress(p, '初始化引擎') 等与 SRShell.log(...)。
//      （当前 main.js 直接写 #pbar/#pmsg/#log，壳层通过 MutationObserver 兼容。）
//   3) 接管引擎对象：window.SREngine = {...}（整体赋值触发缓存回放）。
//   4) 如需由菜单触发引擎启动：监听 window 的 'sr-start' 事件。
// ============================================================================
'use strict';

/* ───────────────────────────── 小工具与元素 ───────────────────────────── */
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const IS_COARSE = matchMedia('(pointer: coarse)').matches;

const canvas = $('canvas');
const bootScreen = $('boot-screen');
const bootEl = $('boot');              // main.js 也引用（保留）
const pbar = $('pbar');
const pmsg = $('pmsg');
const retryBtn = $('retryBtn');
const hud = $('hud');
const topbar = $('topbar');
const logEl = $('log');
const mainMenu = $('main-menu');
const menuStatus = $('menu-status');
const settingsPanel = $('settings-panel');
const aboutLayer = $('about-layer');
const dialogLayer = $('dialog-layer');
const toastBox = $('toast-container');

const show = (el, disp = 'flex') => { if (el) el.style.display = disp; };
const hide = (el) => { if (el) el.style.display = 'none'; };

/* ───────────────────────────── 设置（localStorage）──────────────────────── */
const SETTINGS_KEY = 'sr_shell_settings';
const DEFAULTS = { sens: 1, scale: 1, fs: false, ctrl: 'auto' };

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULTS };
    const o = JSON.parse(raw) || {};
    return {
      sens: clamp(Number(o.sens) || DEFAULTS.sens, 0.5, 2),
      scale: clamp(Number(o.scale) || DEFAULTS.scale, 0.5, 1),
      fs: !!o.fs,
      ctrl: ['auto', 'on', 'off'].includes(o.ctrl) ? o.ctrl : 'auto',
    };
  } catch { return { ...DEFAULTS }; }
}
let settings = loadSettings();
function saveSettings() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* 隐私模式等 */ } }

/* ───────────────────────────── 运行时状态 ───────────────────────────── */
const state = {
  prog: 0,            // 0..1（main.js/集成者写入，经 Observer 归一）
  stage: '正在启动 Sunrise…',
  version: '',        // SRShell.setVersion 写入
  gameRunning: false, // 引擎已就绪（HUD 显示 / SREngine.ready()=true）
  bootFailed: false,  // main.js 显示了重试按钮
  pendingStart: false,// 用户点过“开始游戏”，等待引擎就绪
  inGame: false,      // 当前处于游戏态（而非菜单）
  keysDown: new Set(),// 当前按住的合成键（防重复/防卡键）
  joyId: null,        // 摇杆 pointerId
  lookId: null,       // 视角层 pointerId
  startTimer: 0,      // “开始游戏”3 秒兜底
};
let realEngine = null;                    // 集成者接管后的引擎对象
const progressCbs = new Set();            // SREngine.onProgress 登记
const queuedFiles = [];                   // 引擎未就绪时缓存的资源文件
let queuedScale = null;                   // 引擎未就绪时记录的分辨率缩放

/* ───────────────────────────── 日志控制台 ───────────────────────────── */
// 与 main.js 的 logLine 同语义：追加 + 截断 + 滚动到底。
function appendLog(line) {
  if (!logEl) return;
  logEl.textContent += String(line) + '\n';
  while (logEl.textContent.length > 60000) logEl.textContent = logEl.textContent.slice(-40000);
  logEl.scrollTop = logEl.scrollHeight; // 滚动到底
}
function toggleLog() {
  if (!logEl) return;
  // 与 main.js logBtn 的切换逻辑一致（读内联 display）
  logEl.style.display = logEl.style.display === 'block' ? 'none' : 'block';
}

/* ───────────────────────────── 浮动通知 ───────────────────────────── */
function toastImpl(msg) {
  if (!toastBox) return;
  while (toastBox.children.length >= 4) toastBox.firstChild.remove();
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = String(msg);
  toastBox.appendChild(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 200); }, 2600);
}

/* ───────────────────────────── 菜单状态角标 ───────────────────────────── */
function setMenuStatus(text) { if (menuStatus) menuStatus.textContent = text; }

/* ───────────────────────────── SRShell 契约对象 ───────────────────────────── */
const SRShell = {
  /** p∈[0,1]（>1 视为百分数自动折算）；text 为阶段词（初始化引擎/导入资源/启动线程/完成） */
  setProgress(p, text) {
    let frac = Number(p) || 0;
    if (frac > 1) frac /= 100;             // 兼容传百分数的调用方
    frac = clamp(frac, 0, 1);
    if (pbar) pbar.style.width = `${(frac * 100).toFixed(1)}%`;
    if (pmsg) {
      pmsg.textContent = String(text ?? state.stage);
      pmsg.className = 'msg';              // 清除错误态着色（若曾被置红）
    }
    // 进度回调统一由 MutationObserver 汇出（见 observeEngineSignals），
    // 这里直接写 DOM 即可，避免双重通知。
  },
  log(line) { appendLog(line); },
  showMenu() {
    hide(bootScreen);
    hide(settingsPanel); hideLayerPanel(aboutLayer); hide(dialogLayer);
    show(mainMenu);
    state.inGame = false;
    releaseCtrl();                         // 回菜单时释放所有按住的键
  },
  showGame() {
    hide(bootScreen); hide(mainMenu);
    hide(settingsPanel); hideLayerPanel(aboutLayer); hide(dialogLayer);
    if (hud) hud.style.display = 'block';
    if (topbar) topbar.style.display = 'flex';
    state.gameRunning = true;
    state.inGame = true;
    state.pendingStart = false;
    clearTimeout(state.startTimer);
  },
  showError(title, detail) {
    const t = $('err-title'), d = $('err-detail');
    if (t) t.textContent = String(title || '错误');
    if (d) d.textContent = String(detail || '');
    show(dialogLayer);
    appendLog(`[壳][错误] ${title}${detail ? '：' + detail : ''}`);
  },
  toast(msg) { toastImpl(msg); },
  setVersion(v) {
    state.version = String(v ?? '');
    document.querySelectorAll('.sr-version').forEach((el) => {
      el.textContent = state.version ? `Sunrise Web 移植版 ${state.version}` : 'Sunrise Web 移植版';
    });
  },
};
function hideLayerPanel(el) { if (el) el.style.display = 'none'; }

/* ───────────────────────────── SREngine 排队桩 ─────────────────────────────
   main.js 当前没有定义 window.SREngine。这里安装一个可被整体接管的桩：
   集成者在 main.js 中执行 window.SREngine = {...} 即触发 adoptEngine()，
   桩缓存的内容（资源文件/缩放/进度回调）自动回放给真实引擎。 */
const engineStub = {
  seedFiles(files) { queuedFiles.push(...Array.from(files || [])); return { queued: queuedFiles.length }; },
  setResolutionScale(x) { queuedScale = clamp(Number(x) || 1, 0.5, 1); },
  onProgress(cb) { if (typeof cb === 'function') progressCbs.add(cb); },
  ready() { return false; },
  __isShellStub: true, // 标记：便于集成者识别尚未接管
};

function adoptEngine(e) {
  if (!e || e === engineStub || realEngine === e) return;
  realEngine = e;
  let flushed = 0;
  try {
    if (queuedFiles.length && typeof e.seedFiles === 'function') {
      const batch = queuedFiles.slice();
      queuedFiles.length = 0;
      e.seedFiles(batch);
      flushed = batch.length;
    }
    if (queuedScale != null && typeof e.setResolutionScale === 'function') {
      e.setResolutionScale(queuedScale);
      queuedScale = null;
    }
    if (typeof e.onProgress === 'function') for (const cb of progressCbs) e.onProgress(cb);
  } catch (err) {
    appendLog(`[壳] 引擎接管时回放缓存失败：${err && err.message ? err.message : err}`);
  }
  toastImpl(flushed ? `引擎已接入，已自动导入缓存的 ${flushed} 个资源文件` : '引擎已接入');
  setMenuStatus('引擎：已就绪');
  appendLog('[壳] 检测到 window.SREngine 已被集成者接管，缓存调用已回放');
  try { if (typeof e.ready === 'function' && e.ready()) onEngineReady('SREngine.ready()'); } catch { /* 引擎自行决定 */ }
  if (state.pendingStart) { state.pendingStart = false; SRShell.showGame(); }
}

// 用访问器属性包装 window.SREngine：读→桩或真实引擎；写→自动接管+回放。
const __preExisting = window.SREngine; // 集成者可能在 ui.js 之前已定义
Object.defineProperty(window, 'SREngine', {
  configurable: true,
  get() { return realEngine || engineStub; },
  set(v) { adoptEngine(v); },
});
if (__preExisting) adoptEngine(__preExisting);

/* ───────────────────────────── 引擎就绪 / 进度信号 ─────────────────────────────
   main.js 目前没有对外的就绪回调，但它在引导到“启动游戏”阶段会：
     · setProgress(...) → 写 #pbar/#pmsg
     · initHud()        → 写 #hud.style.display='block'
     · 失败时           → 写 #retryBtn.style.display='block'
   壳层用 MutationObserver 监听这三处 + main.js 的日志输出，实现零改动兼容。 */
let progScheduled = false;
function scheduleProgDom() {
  if (progScheduled) return;
  progScheduled = true;
  queueMicrotask(() => {
    progScheduled = false;
    const w = pbar ? (parseFloat(pbar.style.width) || 0) : 0;
    state.prog = clamp(w / 100, 0, 1);
    if (pmsg) state.stage = pmsg.textContent;
    for (const cb of progressCbs) { try { cb(state.prog, state.stage); } catch { /* 回调自负 */ } }
    if (!state.gameRunning && !state.bootFailed) {
      if (state.stage.includes('已退出')) setMenuStatus('引擎：已退出');
      else setMenuStatus(`引擎：启动中 ${Math.round(state.prog * 100)}%`);
    }
  });
}

function onEngineReady(source) {
  if (state.gameRunning) return;
  state.gameRunning = true;
  clearTimeout(state.startTimer);
  setMenuStatus('引擎：已就绪');
  appendLog(`[壳] 引擎就绪（来源：${source}）`);
  hide(dialogLayer); // 关闭可能自动弹出的“引擎未就绪”兜底对话框
  if (state.pendingStart) { state.pendingStart = false; SRShell.showGame(); return; }
  if (!state.inGame) { SRShell.showMenu(); toastImpl('引擎已就绪'); }
}

function observeEngineSignals() {
  const mo = new MutationObserver((muts) => {
    for (const m of muts) {
      const t = m.target;
      if (t === pbar || t === pmsg) scheduleProgDom();
      else if (t === retryBtn && retryBtn.style.display === 'block' && !state.bootFailed) {
        state.bootFailed = true;
        setMenuStatus('引擎：启动失败');
        SRShell.showError(
          '启动失败',
          (pmsg ? pmsg.textContent : '') + '\n\n可点击“重试”刷新页面，或展开日志查看详情。'
        );
      } else if (t === hud && hud.style.display === 'block') {
        onEngineReady('main.js initHud()');
      }
    }
  });
  if (pbar) mo.observe(pbar, { attributes: true, attributeFilter: ['style'] });
  if (pmsg) mo.observe(pmsg, { childList: true, characterData: true, subtree: true });
  if (retryBtn) mo.observe(retryBtn, { attributes: true, attributeFilter: ['style'] });
  if (hud) mo.observe(hud, { attributes: true, attributeFilter: ['style'] });
}

/* ───────────────────────────── 合成输入事件 ───────────────────────────── */
const KEY_META = {
  Space: { key: ' ', keyCode: 32 }, KeyW: { key: 'w', keyCode: 87 },
  KeyA: { key: 'a', keyCode: 65 }, KeyS: { key: 's', keyCode: 83 },
  KeyD: { key: 'd', keyCode: 68 }, KeyE: { key: 'e', keyCode: 69 },
  KeyT: { key: 't', keyCode: 84 }, KeyQ: { key: 'q', keyCode: 81 },
  F5: { key: 'F5', keyCode: 116 },
  ShiftLeft: { key: 'Shift', keyCode: 16 }, ControlLeft: { key: 'Control', keyCode: 17 },
  Escape: { key: 'Escape', keyCode: 27 },
};
const JOY_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD']);

function canvasCenter() {
  const r = canvas.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** 派发合成键盘事件到 canvas（winit 的 keydown/keyup 监听在画布上）+ window 'sr-key' */
function emitKey(code, down) {
  if (!canvas) return;
  const meta = KEY_META[code] || { key: '', keyCode: 0 };
  // sr-input.sendKey：先抢焦点（winit 设备事件/键盘需要画布持有焦点），再派发。
  if (window.SRInput) window.SRInput.sendKey(code, meta.key, down, meta.keyCode);
  else canvas.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: meta.key, bubbles: true }));
  window.dispatchEvent(new CustomEvent('sr-key', { detail: { code, down } }));
}
function keyDown(code) { if (!state.keysDown.has(code)) { state.keysDown.add(code); emitKey(code, true); } }
function keyUp(code) { if (state.keysDown.has(code)) { state.keysDown.delete(code); emitKey(code, false); } }

/** 派发合成鼠标键到 canvas（挖掘=0 / 使用=2，落点画布中心）+ window 'sr-mouse'。
 *  必须是 PointerEvent(pointerType=mouse)：winit 只注册 pointerdown/pointerup，
 *  真实 touch 指针又被转成引擎不消费的 WindowEvent::Touch —— 旧版
 *  MouseEvent('mousedown') 两头都不沾，这就是“挖掘/使用按不动”的根源。 */
function emitMouse(button, down) {
  if (!canvas) return;
  const c = canvasCenter();
  if (window.SRInput) {
    window.SRInput.sendPointer(down ? 'pointerdown' : 'pointerup', c.x, c.y, {
      button, buttons: down ? (button === 2 ? 2 : 1) : 0,
    });
  } else {
    canvas.dispatchEvent(new MouseEvent(down ? 'mousedown' : 'mouseup', {
      button, bubbles: true, cancelable: true, clientX: c.x, clientY: c.y,
    }));
  }
  window.dispatchEvent(new CustomEvent('sr-mouse', { detail: { button, down } }));
}

/** 释放所有由壳层按住的键 + 复位摇杆/视角指针（回菜单、页面隐藏时调用） */
function releaseCtrl() {
  for (const code of [...state.keysDown]) keyUp(code);
  if (state.joyId !== null) { state.joyId = null; joyResetKnob(); }
  if (joyBase) joyBase.classList.remove('sprinting');
  document.querySelectorAll('[data-sr-toggle].toggled').forEach((el) => {
    el.classList.remove('toggled');
    el.setAttribute('aria-pressed', 'false');
  });
  state.lookId = null;
}

/* ── 摇杆：pointerId 跟踪 + touch-action:none，多指安全 ── */
const joy = $('joy');
const joyBase = $('joy-base');
const joyKnob = $('joy-knob');
let joyCx = 0, joyCy = 0, joyR = 44;

function joyResetKnob() { if (joyKnob) joyKnob.style.transform = 'translate(0, 0)'; }

/** 把摇杆向量转成 WASD + 疾跑(ControlLeft) 键盘态（基岩版新触控上推疾跑）+ window 'sr-move' */
function joyApply(vec) {
  const dz = clamp(0.30 / settings.sens, 0.12, 0.55);
  const want = new Set();
  if (vec.y > dz) want.add('KeyW');
  if (vec.y < -dz) want.add('KeyS');
  if (vec.x < -dz) want.add('KeyA');
  if (vec.x > dz) want.add('KeyD');
  for (const code of JOY_KEYS) (want.has(code) ? keyDown : keyUp)(code);
  // 基岩版新触控：摇杆前推超过 85% 自动触发疾跑，或开启了独立疾跑切换键时前推即疾跑
  const sprintBtnOn = !!document.querySelector('[data-sr-toggle="ControlLeft"].toggled');
  const autoSprint = vec.y > 0.85 && Math.abs(vec.x) < 0.65;
  const sprint = autoSprint || (sprintBtnOn && vec.y > dz);
  (sprint ? keyDown : keyUp)('ControlLeft');
  if (joyBase) joyBase.classList.toggle('sprinting', autoSprint);
  window.dispatchEvent(new CustomEvent('sr-move', { detail: { x: vec.x, y: vec.y, sprint } }));
}

function bindJoystick() {
  if (!joy || !joyBase || !joyKnob) return;
  const round2 = (v) => Math.round(v * 100) / 100;

  const move = (e) => {
    if (e.pointerId !== state.joyId) return;
    let dx = e.clientX - joyCx, dy = e.clientY - joyCy;
    const dist = Math.hypot(dx, dy);
    if (dist > joyR) { dx = (dx / dist) * joyR; dy = (dy / dist) * joyR; }
    joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    joyApply({ x: round2(dx / joyR), y: round2(-dy / joyR) }); // y 取反：推上=前进
  };
  const end = (e) => {
    if (e.pointerId !== state.joyId) return;
    state.joyId = null;
    joyResetKnob();
    if (joyBase) joyBase.classList.remove('sprinting');
    joyApply({ x: 0, y: 0 });
  };

  joy.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (state.joyId !== null) return;            // 已有手指在控 → 忽略后续手指
    state.joyId = e.pointerId;
    try { joy.setPointerCapture(e.pointerId); } catch { /* 忽略 */ }
    const r = joyBase.getBoundingClientRect();
    joyCx = r.left + r.width / 2;
    joyCy = r.top + r.height / 2;
    joyR = Math.max(20, r.width / 2 - 10);
    move(e);
  });
  joy.addEventListener('pointermove', (e) => { e.stopPropagation(); move(e); });
  joy.addEventListener('pointerup', (e) => { e.stopPropagation(); end(e); });
  joy.addEventListener('pointercancel', (e) => { e.stopPropagation(); end(e); });
  joy.addEventListener('lostpointercapture', (e) => { if (e.pointerId === state.joyId) end(e); });
  joy.addEventListener('contextmenu', (e) => e.preventDefault());
}

/* ── 按住型按键：data-sr-key（Space 跳跃）── */
function bindHoldKeyButtons() {
  document.querySelectorAll('[data-sr-key]').forEach((el) => {
    const code = el.dataset.srKey;
    const down = (e) => {
      if (el.__srPid !== undefined) return;      // 多指安全：只认第一个
      el.__srPid = e.pointerId;
      try { el.setPointerCapture(e.pointerId); } catch { /* 忽略 */ }
      el.classList.add('active');
      keyDown(code);
      e.preventDefault();
    };
    const up = (e) => {
      if (el.__srPid !== undefined && e.pointerId !== el.__srPid) return;
      el.__srPid = undefined;
      el.classList.remove('active');
      keyUp(code);
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  });

  // 基岩版新触控：切换型按键（data-sr-toggle，如 ShiftLeft 潜行点按切换）
  document.querySelectorAll('[data-sr-toggle]').forEach((el) => {
    const code = el.dataset.srToggle;
    el.addEventListener('pointerdown', (e) => {
      const next = !el.classList.contains('toggled');
      el.classList.toggle('toggled', next);
      el.setAttribute('aria-pressed', String(next));
      (next ? keyDown : keyUp)(code);
      e.preventDefault();
    });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  });
}

/* ── 点按型按键：data-sr-tap（KeyE 背包：down→约 130ms→up）── */
function bindTapKeyButtons() {
  document.querySelectorAll('[data-sr-tap]').forEach((el) => {
    const code = el.dataset.srTap;
    let timer = 0;
    const down = (e) => {
      if (el.__srPid !== undefined) return;
      el.__srPid = e.pointerId;
      try { el.setPointerCapture(e.pointerId); } catch { /* 忽略 */ }
      keyDown(code);
      timer = setTimeout(() => keyUp(code), 130);
      e.preventDefault();
    };
    const up = (e) => {
      if (el.__srPid !== undefined && e.pointerId !== el.__srPid) return;
      el.__srPid = undefined;
      clearTimeout(timer);
      keyUp(code);
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  });
}

/* ── 鼠标键按住型：data-sr-mouse（0=挖掘 / 2=使用）── */
function bindMouseButtons() {
  document.querySelectorAll('[data-sr-mouse]').forEach((el) => {
    const button = Number(el.dataset.srMouse) || 0;
    const down = (e) => {
      if (el.__srPid !== undefined) return;
      el.__srPid = e.pointerId;
      try { el.setPointerCapture(e.pointerId); } catch { /* 忽略 */ }
      emitMouse(button, true);
      e.preventDefault();
    };
    const up = (e) => {
      if (el.__srPid !== undefined && e.pointerId !== el.__srPid) return;
      el.__srPid = undefined;
      emitMouse(button, false);
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  });
}

/* ── 触屏视角层：手势 → winit 认的鼠标语义事件 ──
 *  按下 = 落点 pointerdown(button0)（菜单=点选按钮；游戏内=挖掘/攻击开始）
 *  拖动 = 游戏内：pointermove + movementX/Y（灵敏度缩放）转视角；
 *         菜单里：光标跟随（pointermove 落点）+ 纵向增量折算行滚轮（列表滚动）
 *  抬起 = pointerup（游戏内=挖掘停止；菜单=点击完成）
 *  游戏/菜单的判定读虚拟锁（SRInput.isLocked）：引擎 capture(true) →
 *  requestPointerLock（虚拟锁置位）；开菜单 capture(false) → exitPointerLock。 */
/* ── PojavLauncher + 基岩版新触控视角手势 ──
 *  游戏内（locked() == true）：
 *    - 单指滑动（位移 > 10px）：纯旋转视角（绝不误触挖掘/放置）
 *    - 短按轻点（< 240ms 且位移 <= 10px）：右键使用/放置方块（Pojav 习惯）
 *    - 长按不滑动（>= 240ms 且位移 <= 10px）：左键持续挖掘/攻击，松手释放
 *  菜单内（locked() == false）：直接点击 + 单指列表滚动。 */
function bindLookLayer() {
  const look = $('look-layer');
  if (!look) return;
  const IN = window.SRInput;
  const send = IN ? IN.sendPointer.bind(IN)
    : (t, x, y, o) => canvas.dispatchEvent(new MouseEvent(t, { bubbles: true, clientX: x, clientY: y }));
  const wheel = IN ? IN.sendWheel.bind(IN) : () => {};
  const locked = () => (IN ? IN.isLocked() : !!document.pointerLockElement);

  const DRAG_PX = 10;
  const LONG_PRESS_MS = 240;
  let id = null, sx = 0, sy = 0, lx = 0, ly = 0, accY = 0;
  let downLocked = false, moved = false, mining = false, pressTimer = 0;

  const clearPressTimer = () => { if (pressTimer) { clearTimeout(pressTimer); pressTimer = 0; } };

  const inJoyZone = (x, y) => {
    if (!joyBase) return false;
    const r = joyBase.getBoundingClientRect();
    if (!r.width) return false;
    const pad = 26;
    return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
  };

  look.addEventListener('pointerdown', (e) => {
    if (e.target !== look) return;               // 仅响应直接点在空白视角层的触点
    if (e.pointerId === state.joyId || inJoyZone(e.clientX, e.clientY)) return;
    if (id !== null) {
      // 防御 Safari 偶发丢 pointerup/lostpointercapture 导致单指锁死：先释放旧状态再接管新触点
      clearPressTimer();
      if (mining) { mining = false; emitMouse(0, false); }
      if (!downLocked) send('pointerup', lx, ly, { button: 0, buttons: 0 });
      id = null;
    }
    id = e.pointerId;
    sx = lx = e.clientX; sy = ly = e.clientY; accY = 0;
    downLocked = locked();
    moved = false;
    mining = false;
    clearPressTimer();
    try { look.setPointerCapture(e.pointerId); } catch { /* 忽略 */ }

    if (downLocked) {
      // 游戏内：延迟 240ms 未滑动则进入 Pojav 长按挖掘模式
      pressTimer = setTimeout(() => {
        pressTimer = 0;
        if (id !== null && !moved && locked()) {
          mining = true;
          emitMouse(0, true);
        }
      }, LONG_PRESS_MS);
    } else {
      // 菜单内：立即按下左键选中控件
      send('pointerdown', e.clientX, e.clientY, { button: 0, buttons: 1 });
    }
    e.preventDefault();
  });

  look.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id || e.pointerId === state.joyId || !canvas) return;
    const dx = e.clientX - lx, dy = e.clientY - ly;
    lx = e.clientX; ly = e.clientY;
    if (!moved && Math.hypot(e.clientX - sx, e.clientY - sy) > DRAG_PX) {
      moved = true;
      clearPressTimer();
    }
    if (downLocked && locked()) {
      if (!dx && !dy) return;
      // 视角旋转：长按挖掘期间允许边挖边微调，普通滑屏纯转视角（buttons=0）
      send('pointermove', e.clientX, e.clientY, {
        button: -1, buttons: mining ? 1 : 0,
        movementX: dx * settings.sens * 1.15, movementY: dy * settings.sens * 1.15,
      });
    } else if (!downLocked) {
      // 菜单：光标跟随 + 单指滚动列表
      send('pointermove', e.clientX, e.clientY, { button: -1, buttons: 0 });
      accY += dy;
      const rows = Math.trunc(accY / 34);        // 34px ≈ 一行（deltaMode=1）
      if (rows) { accY -= rows * 34; wheel(e.clientX, e.clientY, rows); }
    }
  });

  const end = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    clearPressTimer();
    if (downLocked) {
      if (mining) {
        mining = false;
        emitMouse(0, false);
      } else if (!moved && locked() && e.type === 'pointerup') {
        // Pojav 短按轻点：右键使用/放置方块
        emitMouse(2, true);
        setTimeout(() => emitMouse(2, false), 45);
      }
    } else {
      send('pointerup', e.clientX, e.clientY, { button: 0, buttons: 0 });
    }
  };
  look.addEventListener('pointerup', end);
  look.addEventListener('pointercancel', end);
  look.addEventListener('lostpointercapture', end); // 指针捕获丢失时复位，避免“卡住”
  look.addEventListener('contextmenu', (e) => e.preventDefault());
}

/* ───────────────────────────── 全屏 ───────────────────────────── */
function syncFullscreenUi() {
  const isFs = !!document.fullscreenElement;
  const sw = $('set-fs');
  if (sw) sw.setAttribute('aria-checked', String(isFs));
  const fsBtn = $('fsBtn');
  if (fsBtn) {
    fsBtn.title = isFs ? '退出全屏' : '全屏';
    fsBtn.setAttribute('aria-label', isFs ? '退出全屏' : '全屏');
    fsBtn.classList.toggle('toggled', isFs);
  }
}
function toggleFullscreen() {
  if (document.fullscreenElement) {
    document.exitFullscreen?.().catch(() => {});
  } else if (document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen().catch(() => toastImpl('进入全屏失败'));
  } else {
    toastImpl('当前浏览器不支持全屏');
  }
}

/* ───────────────────────────── 设置面板 ───────────────────────────── */
function applyCtrlVisibility() { document.body.dataset.ctrl = settings.ctrl; }

function applyResolutionScale() {
  // 契约路径 1：window.SREngine.setResolutionScale(x)（桩→缓存，真实引擎→实时应用）
  try { window.SREngine.setResolutionScale(settings.scale); } catch { /* 忽略 */ }
  // 契约路径 2：window 'sr-resolution' CustomEvent
  window.dispatchEvent(new CustomEvent('sr-resolution', {
    detail: { scale: settings.scale, percent: Math.round(settings.scale * 100) },
  }));
  const note = $('scale-note');
  if (note) {
    note.textContent = realEngine
      ? '已实时应用到引擎'
      : '已保存；引擎接入后自动应用（走 SREngine.setResolutionScale / sr-resolution）';
  }
}

function applySensitivity() {
  window.dispatchEvent(new CustomEvent('sr-sensitivity', { detail: { value: settings.sens } }));
}

function syncSettingsUi() {
  const sens = $('set-sens'), sensOut = $('set-sens-out');
  const scale = $('set-scale'), scaleOut = $('set-scale-out');
  const ctrl = $('set-ctrl');
  if (sens) sens.value = String(settings.sens);
  if (sensOut) sensOut.textContent = settings.sens.toFixed(2);
  if (scale) scale.value = String(Math.round(settings.scale * 100));
  if (scaleOut) scaleOut.textContent = `${Math.round(settings.scale * 100)}%`;
  if (ctrl) ctrl.value = settings.ctrl;
  syncFullscreenUi();
  applyCtrlVisibility();
  applyResolutionScale();
}

function bindSettings() {
  const sens = $('set-sens'), scale = $('set-scale'), ctrl = $('set-ctrl');
  const fsSwitch = $('set-fs'), reset = $('set-reset'), close = $('set-close');

  sens?.addEventListener('input', () => {
    settings.sens = clamp(parseFloat(sens.value) || 1, 0.5, 2);
    const out = $('set-sens-out');
    if (out) out.textContent = settings.sens.toFixed(2);
    saveSettings();
    applySensitivity();
  });
  scale?.addEventListener('input', () => {
    const pct = clamp(parseFloat(scale.value) || 100, 50, 100);
    settings.scale = pct / 100;
    const out = $('set-scale-out');
    if (out) out.textContent = `${Math.round(pct)}%`;
    saveSettings();
    applyResolutionScale();
  });
  fsSwitch?.addEventListener('click', () => {
    // 设置里的开关 = 立即切换全屏；实际状态由 fullscreenchange 事件回写
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => toastImpl('进入全屏失败'));
    } else toastImpl('当前浏览器不支持全屏');
  });
  ctrl?.addEventListener('change', () => {
    settings.ctrl = ['auto', 'on', 'off'].includes(ctrl.value) ? ctrl.value : 'auto';
    saveSettings();
    applyCtrlVisibility();
    toastImpl(settings.ctrl === 'off' ? '已隐藏触屏控件' : settings.ctrl === 'on' ? '将始终显示触屏控件' : '触屏控件：自动');
  });
  reset?.addEventListener('click', () => {
    settings = { ...DEFAULTS };
    saveSettings();
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    syncSettingsUi();
    applySensitivity();
    toastImpl('已恢复默认设置');
  });
  close?.addEventListener('click', () => hide(settingsPanel));
  // 点面板外空白关闭
  settingsPanel?.addEventListener('click', (e) => { if (e.target === settingsPanel) hide(settingsPanel); });
}

/* ───────────────────────────── 资源上传 ───────────────────────────── */
function fmtSize(n) {
  if (n >= 1073741824) return `${(n / 1073741824).toFixed(2)} GB`;
  if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

function handleFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  const total = files.reduce((s, f) => s + f.size, 0);
  const info = $('upload-info');
  if (info) info.textContent = `已选择 ${files.length} 个文件 · 共 ${fmtSize(total)}`;
  appendLog(`[壳] 已选择资源：${files.map((f) => f.name).join('、')}（共 ${fmtSize(total)}）`);

  // 契约：window.SREngine.seedFiles(files)。桩在位时入队缓存并提示；
  // 真实引擎接入后由 adoptEngine 自动回放。
  try { window.SREngine.seedFiles(files); } catch (err) {
    toastImpl(`资源提交失败：${err && err.message ? err.message : err}`);
    return;
  }
  if (realEngine) toastImpl(`已向引擎提交 ${files.length} 个资源文件`);
  else toastImpl('引擎未就绪，资源已缓存，就绪后自动导入');
}

function bindUpload() {
  const zone = $('drop-zone');
  const input = $('file-input');
  if (!zone || !input) return;
  zone.addEventListener('click', (e) => { if (e.target !== input) input.click(); });
  zone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); }
  });
  input.addEventListener('change', () => { handleFiles(input.files); input.value = ''; });
  for (const type of ['dragenter', 'dragover']) {
    zone.addEventListener(type, (e) => { e.preventDefault(); zone.classList.add('drag'); });
  }
  for (const type of ['dragleave', 'drop']) {
    zone.addEventListener(type, (e) => { e.preventDefault(); zone.classList.remove('drag'); });
  }
  zone.addEventListener('drop', (e) => {
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
  });
}

/* ───────────────────────────── 主菜单 / 引导按钮 ───────────────────────────── */
function onBtnStart() {
  if (state.gameRunning) { SRShell.showGame(); return; }
  if (state.bootFailed) {
    SRShell.showError('引擎未就绪',
      `引擎启动失败：\n${pmsg ? pmsg.textContent : '详见日志'}\n\n可点击“重试”刷新页面。`);
    return;
  }
  // 现有 main.js 没有引擎启动入口钩子（boot() 自启）→ 按约定派发 'sr-start'，
  // 集成者可监听该事件；若引擎 3 秒内仍未就绪则给出明确错误。
  state.pendingStart = true;
  window.dispatchEvent(new CustomEvent('sr-start', { detail: {} }));
  if (realEngine && typeof realEngine.start === 'function') {
    try { realEngine.start(); } catch (err) { appendLog(`[壳] SREngine.start() 异常：${err && err.message}`); }
  }
  setMenuStatus('引擎：启动中…');
  toastImpl('正在请求引擎启动…');
  clearTimeout(state.startTimer);
  state.startTimer = setTimeout(() => {
    if (!state.gameRunning) {
      state.pendingStart = false;
      SRShell.showError('引擎未就绪',
        '点击“开始游戏”后 3 秒内未检测到引擎响应。\n\n' +
        '可能原因：\n' +
        '· main.js 尚未接入 SRShell / SREngine 契约（未调用 showGame，也未监听 sr-start）\n' +
        '· WASM 模块缺失或加载失败（web/shell/out/ 构建产物不存在）\n' +
        '· boot.tar.gz 资源缺失导致引导中断\n\n' +
        '详情可展开日志查看。');
    }
  }, 3000);
}

function bindMenus() {
  $('btn-start')?.addEventListener('click', onBtnStart);
  $('btn-settings')?.addEventListener('click', () => { syncSettingsUi(); show(settingsPanel); });
  $('btn-about')?.addEventListener('click', () => show(aboutLayer));
  $('about-close')?.addEventListener('click', () => hideLayerPanel(aboutLayer));
  aboutLayer?.addEventListener('click', (e) => { if (e.target === aboutLayer) hideLayerPanel(aboutLayer); });

  $('bootLogBtn')?.addEventListener('click', toggleLog);
  $('menuLogBtn')?.addEventListener('click', toggleLog);
  $('bootSkipBtn')?.addEventListener('click', () => {
    hide(bootScreen);
    SRShell.showMenu();
    if (state.bootFailed) setMenuStatus('引擎：启动失败');
    else if (!state.gameRunning) setMenuStatus('引擎：后台启动中…');
  });

  // 错误对话框
  $('err-retry')?.addEventListener('click', () => location.reload());
  $('err-close')?.addEventListener('click', () => hide(dialogLayer));

  // HUD 顶栏：全屏 / 返回菜单
  $('fsBtn')?.addEventListener('click', toggleFullscreen);
  $('menuBtn')?.addEventListener('click', () => { try { window.SRPersistSave?.(); } catch {} SRShell.showMenu(); });
  // 注意：#logBtn 由 main.js 绑定（旧逻辑保持不动），壳层不重复绑定。

  document.addEventListener('fullscreenchange', () => {
    settings.fs = !!document.fullscreenElement;
    saveSettings();
    syncFullscreenUi();
  });

  // 页面隐藏时释放按键，防止切后台卡键
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') releaseCtrl();
  });

  // Escape 关闭叠加面板（不向引擎派发 Escape）
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (settingsPanel && settingsPanel.style.display === 'flex') { hide(settingsPanel); return; }
    if (aboutLayer && aboutLayer.style.display === 'flex') { hideLayerPanel(aboutLayer); return; }
    if (dialogLayer && dialogLayer.style.display === 'flex') hide(dialogLayer);
  });
}

/* ───────────────────────────── 初始化 ───────────────────────────── */
/* ── iOS / iPadOS Safari 防双击放大 & 防双指捏合缩放 ──
   Safari 忽略 viewport user-scalable=no，且 pointerdown.preventDefault() 无法阻止
   双击放大；必须在 touchstart/touchend/gesture* 上以 passive:false 拦截。 */
function preventSafariZoom() {
  const block = (e) => { e.preventDefault(); };
  document.addEventListener('gesturestart', block, { passive: false });
  document.addEventListener('gesturechange', block, { passive: false });
  document.addEventListener('gestureend', block, { passive: false });

  // 游戏触控区全部由 pointer 事件驱动，直接在 touchstart 阻止默认缩放/选字行为
  for (const id of ['look-layer', 'joy', 'actions', 'inv-btn']) {
    const el = $(id);
    if (el) el.addEventListener('touchstart', block, { passive: false });
  }

  // 全局拦截 350ms 内快速双击触发的 Safari 双击放大（保留输入框正常交互）
  let lastTouchEnd = 0;
  document.addEventListener('touchend', (e) => {
    const t = e.target;
    if (t && t.closest && t.closest('input, textarea, select')) return;
    const now = Date.now();
    if (now - lastTouchEnd <= 350) e.preventDefault();
    lastTouchEnd = now;
  }, { passive: false });

  document.addEventListener('dblclick', (e) => {
    const t = e.target;
    if (t && t.closest && t.closest('#log, input, textarea')) return;
    e.preventDefault();
  }, { passive: false });
}

function init() {
  preventSafariZoom();
  // main.js 直接写 #pbar/#pmsg/#retryBtn/#hud → Observer 全部接管为壳层信号
  observeEngineSignals();
  bindJoystick();
  bindHoldKeyButtons();
  bindTapKeyButtons();
  bindMouseButtons();
  bindLookLayer();
  bindSettings();
  bindUpload();
  bindMenus();
  syncSettingsUi();
  applySensitivity();

  // 兜底提示：10 秒仍无任何引导进度 → main.js 大概率没有跑起来（out/ 缺失等）
  setTimeout(() => {
    if (state.prog === 0 && !state.gameRunning && !state.bootFailed) {
      setMenuStatus('引擎：未响应（检查 main.js 集成与 out/ 构建产物）');
      appendLog('[壳] 10 秒内未检测到 main.js 引导进度（检查 web/shell/out/ 是否已构建）');
    }
  }, 10000);

  // 契约对象挂载 + 就绪广播
  window.SRShell = SRShell;
  window.dispatchEvent(new CustomEvent('sr-shell-ready', { detail: { shell: SRShell } }));
}

init();

/* ============================================================================
   集成者 TODO（main.js 侧）——本壳层已就绪，等待以下接入点：
   1) 引导进度（可选）：SRShell.setProgress(0.2, '初始化引擎')、
      SRShell.setProgress(0.6, '导入资源')、SRShell.setProgress(0.8, '启动线程')、
      SRShell.setProgress(1, '完成')；SRShell.log('引擎日志行')。
      （当前 main.js 直写 #pbar/#pmsg/#log，壳层已通过 Observer 兼容，不改也能用。）
   2) 进入游戏：引擎就绪后调用 SRShell.showGame()（显示 HUD、隐藏菜单）。
      若不调用，main.js 的 initHud() 显示 #hud 时壳层会自动切换。
   3) 引擎对象接管：window.SREngine = { seedFiles, setResolutionScale, onProgress, ready }
      整体赋值即可，壳层自动回放缓存的资源文件与分辨率设置。
   4) 菜单触发启动（可选）：监听 window 'sr-start'（现有 main.js 为自动引导，
      与“菜单先行”的设计存在冲突——见交付报告；壳层已用 sr-start + 3s 兜底兼容）。
   5) 摇杆/按键若引擎不想走合成键盘事件，可改监听 window 的
      'sr-key' / 'sr-move' / 'sr-look' / 'sr-mouse' CustomEvent。
   ============================================================================ */
