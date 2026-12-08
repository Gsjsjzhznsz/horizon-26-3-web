// Sunrise Web 浏览器音频输出（壳层侧）：手势解锁 + ScriptProcessor 拉帧。
// 引擎侧 wasm（十一轮构建起）有两个 wasm-bindgen 导出，胶水包装即 JS 函数：
//   sr_audio_open(rate, channels) -> 0 成功 / -1 引擎还没注册 mixer（未启动或纯服）
//   sr_audio_pull(frames) -> Float32Array，frames*channels 交错采样（frame=[L,R]）
// 浏览器自动播放策略要求 AudioContext 在用户手势里创建/恢复：全局手势监听建上下文、
// 开通道；引擎 mixer 启动完成后才可拉，open 返回 -1 时手势与 2 秒定时器都会再试。
// iOS 锁屏/打断走 statechange/pagehide resume；游戏退出后拉帧返回空即静音，不出错。
'use strict';
(function () {
  let glueMod = null;       // main.js 注入：* as glue from './out/sunrise_client.js'
  let log = () => {};
  let ctx = null;           // 用户手势里创建的 AudioContext
  let node = null;          // ScriptProcessorNode（拉帧泵）
  let opened = false;       // sr_audio_open 成功（通道已建）
  let started = false;      // 引擎已进入事件循环（main.js 的 go() 调过）
  let opening = false;      // open 进行中（防并发）
  let openTries = 0;        // open 尝试次数（首次 -1 时才打"未就绪"日志）
  let pullFailures = 0;     // 连续拉帧异常计数（引擎退出/恐慌后停泵）

  // 2048 帧 @48kHz ≈ 43ms：太小吃主线程抖动，太大延迟明显。
  const BUF = 2048;
  const CH = 2;

  function ensureCtx() {
    if (!glueMod) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { log('[音频] 此浏览器没有 WebAudio，声音不可用'); return null; }
      try {
        ctx = new AC({ latencyHint: 'interactive' });
        // 会话被打断（来电/锁屏）后 state 回到 suspended：等下一次手势或页面回前台 resume。
        ctx.addEventListener('statechange', () => {
          if (ctx && ctx.state === 'suspended') tryResume();
        });
        log('[音频] AudioContext 已创建（' + ctx.sampleRate + ' Hz，等手势解锁）');
      } catch (e) { log('[音频] AudioContext 创建失败：' + (e && e.message)); return null; }
    }
    return ctx;
  }

  function tryResume() {
    if (!ctx || ctx.state === 'running') return;
    ctx.resume().then(() => log('[音频] AudioContext 已恢复（' + ctx.state + '）'))
      .catch(() => { /* 必须手势里才能恢复，等下一次 */ });
  }

  function buildPump() {
    try {
      node = ctx.createScriptProcessor(BUF, 1, CH);
    } catch (e) {
      log('[音频] ScriptProcessor 创建失败：' + (e && e.message));
      return false;
    }
    node.onaudioprocess = (e) => {
      const out = e.outputBuffer;
      const frames = out.length;
      if (!glueMod || !opened || pullFailures > 5) return; // 静音帧
      let data = null;
      try { data = glueMod.sr_audio_pull(frames); }
      catch (err) {
        pullFailures++;
        if (pullFailures <= 3) log('[音频] 拉帧失败（' + pullFailures + '）：' + (err && err.message));
        return;
      }
      pullFailures = 0;
      if (data && data.length >= frames * CH) {
        const L = out.getChannelData(0), R = out.getChannelData(1);
        // 交错 frame=[L,R] → 双声道一次循环摊开
        for (let i = 0, j = 0; i < frames; i++) { L[i] = data[j++]; R[i] = data[j++]; }
      } else {
        // 未开通道/引擎没声：清零，别把上一轮的残响续播
        out.getChannelData(0).fill(0);
        out.getChannelData(1).fill(0);
      }
    };
    // 不接任何输入源：onaudioprocess 照常触发（空输入是预期）。
    // 中间加一个 Gain 兜底某些浏览器要求节点有上游，再连 destination。
    try {
      const sink = ctx.createGain();
      sink.gain.value = 1;
      node.connect(sink);
      sink.connect(ctx.destination);
    } catch (e) { node.connect(ctx.destination); }
    log('[音频] 拉帧泵已挂（每 ' + BUF + ' 帧从引擎混音器拉一次）');
    return true;
  }

  function tryOpen() {
    if (!started || !ctx || opened || opening) return;
    if (ctx.state !== 'running') { tryResume(); return; }
    opening = true;
    let ret = -1;
    try { ret = glueMod.sr_audio_open(ctx.sampleRate, CH); }
    catch (e) { log('[音频] sr_audio_open 异常：' + (e && e.message)); }
    opening = false;
    if (ret === 0) {
      opened = true;
      buildPump();
      log('[音频] 引擎音频通道已打开（' + ctx.sampleRate + ' Hz × ' + CH + '）');
    } else if (ret === -1 && openTries === 0) {
      log('[音频] 引擎 mixer 尚未就绪，稍后自动重试');
    }
    openTries++;
  }

  // 音频桥的任何异常都绝不上抛（在 main.js boot 的 try 块里被调，
  // 抛出去会把整个启动判成失败——本轮冒烟抓过 openTries 未声明这种真事故）。
  function onGesture() {
    try { ensureCtx(); tryResume(); tryOpen(); }
    catch (e) { log('[音频] 手势解锁异常：' + (e && e.message)); }
  }

  window.SRAudio = {
    /** main.js 实例化 glue 后调用：注入胶水模块与日志函数，并挂手势监听。 */
    arm(g, logFn) {
      if (!g || glueMod) return;
      glueMod = g;
      if (logFn) log = logFn;
      // 捕获阶段监听所有输入手势（自动播放策略：任何一次都够解锁）。
      for (const t of ['pointerdown', 'touchend', 'keydown', 'click']) {
        window.addEventListener(t, onGesture, { capture: true, passive: true });
      }
      document.addEventListener('visibilitychange', () => {
        try {
          if (!document.hidden) { tryResume(); if (ctx && ctx.state === 'running') tryOpen(); }
        } catch (e) { log('[音频] visibilitychange 异常：' + (e && e.message)); }
      });
      // mixer 就绪前的兜底轮询（started 后每 2 秒试一次，开了就停）。
      setInterval(() => { try { if (started && !opened && ctx) tryOpen(); } catch (e) { /* 下轮再试 */ } }, 2000);
      log('[音频] 音频桥已布防（等手势解锁 + 引擎启动）');
    },
    /** main.js 在引擎进入事件循环（游戏开跑）后调用。 */
    go() {
      started = true;
      try { if (ctx) tryOpen(); }
      catch (e) { log('[音频] go 异常：' + (e && e.message)); }
    },
    /** 诊断：页面控制台直接看状态。 */
    state() {
      return { ctx: ctx ? ctx.state : 'none', opened, started, failures: pullFailures };
    },
  };
})();
