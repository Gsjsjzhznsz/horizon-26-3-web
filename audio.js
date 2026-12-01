// Browsers keep sound off until the player clicks or presses a key: the
// game's audio contexts (cpal's) start suspended and are resumed then. Loaded
// before the game's glue, which keeps the AudioContext class it finds.
//
// 解锁策略(基础):
//   - 真实用户手势(pointerdown/touchend/keydown/click...)里对所有已创建的
//     AudioContext 调 resume():这是 Safari/iOS 唯一承认的解锁方式;
//   - iOS/WebKit 附加仪式:手势内用 AudioBufferSource 起播几十毫秒静音缓冲,
//     部分 WebKit 版本只认"手势里真的起播过节点"的上下文;
//   - v3:cpal(Stream::play)会丢弃 resume() 的 Promise,包装类统一接住拒绝;
//   - 悬浮"开启声音"按钮 + 静音键/音量提示条;iOS 上点按后播一声测试音,
//     听到=解锁成功,听不到=多半是侧边静音键或媒体音量。
//
// v5:cpal 的 webaudio 宿主硬编码 new AudioContext({sampleRate:44100}),
//     Safari 只认硬件采样率 → NotSupportedError → 流构建失败 → 无声;
//     构造捕获后去选项重试。
//
// v6(iOS 无声根治 v2,针对"上下文正常、仍全程无声"的真机反馈):
//   1. Apple/Safari 上一律剥离选项里的 sampleRate(不再只靠抛错兜底):WebKit
//      对"非硬件采样率的 AudioContext"有一整类"创建成功但输出静音"的 bug
//     (iOS 17+ 多次报告)。剥离后上下文必为硬件采样率(iPhone 48 kHz);
//   2. 采样率自适配:cpal 还会向上下文申请 44100 的 AudioBuffer,原样播放
//      依赖 Safari 的跨采样率重采样(部分版本同样不出声/音调漂移)。包装
//      createBuffer 按上下文采样率建缓冲(长度按比例换算),copyToChannel
//      里线性重采样补满 —— 缓冲时长仍是 frames/44100 秒,cpal 的调度数学、
//      音调、节拍完全不变,但不再依赖 WebKit 的跨采样率播放;
//   3. onended 保险丝:cpal 用"缓冲播完的 ended 事件"驱动双缓冲调度链,
//      WebKit 部分版本该事件不触发(挂起期间调度过的源尤甚),链断一节
//      即永久无声。包装 createBufferSource:接住 onended 赋值,ended 事件
//      与超时看门狗双路触发、严格单次,链条永不中断;
//   4. 诊断:resume 拒绝、构造失败等全部记入 __hzAudio.errors;提示条带上
//      音频状态;?audio=1(或 localStorage.hzAudioDebug=1)显示右上角徽标
//     (上下文数/状态/最近错误),玩家截图即可远程定位。
//
// v7(iOS 无声根治 v3,检索到 iOS 17~26 的系统级行为后对症下药):
//   现象:上下文 running、测试音也没声,前六层修复全部无效 —— 因为 WebKit
//   的"音频会话"层把整个页面的输出压住了,WebAudio 内部再健康也到不了扬声器:
//   1. Audio Session API(Safari 16.4+):iOS 26 上静音键开启时 navigator-
//      .audioSession.type 从 auto 映射成 ambient(环境音,被静音键压住)→
//      AudioContext 正常 running 但系统不输出(howler.js #1767)。修:页面
//      加载即 type="playback"(媒体播放会话,不受静音键影响),并在手势/
//      回前台/定时里反复重申;
//   2. 无声伴播元素(老 iOS 兜底,unmute-ios-audio 同款):iOS 认 HTML-
//      MediaElement 在播才给 playback 会话 —— 手势内起播一段内嵌 base64
//      的 60ms 全零 WAV(loop),内容无声但把会话顶到 playback,同时满足
//      iOS 26 的"必须有元素在播";回前台/手势里发现暂停即续播;
//   3. interrupted 态拍打:来电/Siri/后台回来后部分 WebKit 版本 resume()
//      不生效(WebAudio/web-audio-api#2585)—— 对 interrupted 上下文做
//      suspend→resume 拍打,把状态机推回 running;
//   4. 诊断升级:audioSession.type 与伴播元素状态进提示条/徽标,一眼分清
//      "上下文没跑"还是"系统会话把声音压住了"。
const contexts = [];
const primed = new Set();   // 已做过"静音缓冲起播"仪式的上下文
const errors = [];          // 包装层捕获的最近音频错误(诊断用)
const record = (where, e) => {
    try {
        const text = `${where}: ${e && (e.message || e.name) || e}`;
        if (errors[errors.length - 1] !== text) {
            errors.push(text);
            if (errors.length > 10) errors.shift();
        }
    } catch (err) {}
};
// 接住 Promise 的拒绝(cpal 丢引用,不接会变成控制台报错)。
const hush = (p, where) => { try { if (p && p.catch) p.catch((e) => record(where || "promise", e)); } catch (e) {} return p; };

// Apple 系(含 iPadOS 桌面 UA)与桌面 Safari 共用同一 WebKit 音频栈,一并保守处理。
const ua = typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
const IS_SAFARI = /iP(hone|ad|od)/.test(ua) ||
    (typeof navigator !== "undefined" && navigator.platform === "MacIntel" && (navigator.maxTouchPoints || 0) > 1) ||
    (/Safari/.test(ua) && !/Chrom(e|ium)|CriOS|Edg|EdgiOS|Firefox|FxiOS|OPR/.test(ua));

// ---------- v7(1):音频会话声明为 playback(媒体播放) ----------
// iOS 26:静音键开 → auto 会话被映射成 ambient → WebAudio running 却无输出。
// 显式 playback 一劳永逸;会话状态会自己漂移,在手势/回前台/定时里反复重申。
// 无此 API 的浏览器原样跳过。
function audioSession() {
    try {
        const as = navigator.audioSession;
        if (as && "type" in as && as.type !== "playback") as.type = "playback";
        return as ? String(as.type) : null;
    } catch (e) { return null; }
}
const sessionNow = audioSession();
["pointerdown", "touchstart", "touchend", "keydown", "click"]
    .forEach((t) => addEventListener(t, audioSession, true));
document.addEventListener("visibilitychange", audioSession);
setInterval(audioSession, 3000);

// ---------- v7(2):无声伴播元素(老 iOS 兜底 + iOS 26 元素在播要求) ----------
// 内嵌 60ms 全零 PCM WAV(22050Hz/16bit 单声道,内容完全无声):手势内
// 起播 loop。iOS 给“有 HTMLMediaElement 在播”的页面 playback 会话,于是
// (a) WebAudio 不再被静音键压住;(b) iOS 26 的元素在播要求满足。元素本身
// 音量保持 1、不 muted —— muted/0 音量元素不算在播,旁路会失效。
const SILENT_WAV = "data:audio/wav;base64," + "UklGRnoKAABXQVZFZm10IBAAAAABAAEAIlYAAESsAAACABAAZGF0YVYKAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";
let mediaEl = null;
function ensureMedia() {
    if (mediaEl) return mediaEl;
    try {
        mediaEl = new Audio();
        mediaEl.src = SILENT_WAV;
        mediaEl.loop = true;
        mediaEl.volume = 1;
        mediaEl.setAttribute("playsinline", "");
        mediaEl.setAttribute("webkit-playsinline", "");
        mediaEl.preload = "auto";
        mediaEl.load();
    } catch (e) { mediaEl = null; }
    return mediaEl;
}
function kickMedia() {
    const m = ensureMedia();
    if (!m || !m.paused) return;
    try { hush(m.play(), "media.play"); } catch (e) {}
}
function mediaPlaying() { return !!(mediaEl && !mediaEl.paused && !mediaEl.ended); }
// 回前台/手势发现暂停即续播:已起播过的元素,程序化续播 iOS 也放行。
document.addEventListener("visibilitychange", () => { if (!document.hidden) kickMedia(); });
addEventListener("pagehide", () => { if (mediaEl) { try { mediaEl.pause(); } catch (e) {} } });
addEventListener("pageshow", kickMedia);
setInterval(kickMedia, 2500);

// v6(2):被 createBuffer 适配过的缓冲 → { frames, rate },写入端据此重采样。
const bufMeta = new WeakMap();

const wrap = (BrowserAudioContext) => class extends BrowserAudioContext {
    constructor(...args) {
        const opts = args[0];
        const custom = !!(opts && typeof opts === "object" && opts.sampleRate != null);
        const withoutRate = () => {
            const rest = { ...opts };
            delete rest.sampleRate;
            return rest;
        };
        if (custom && IS_SAFARI) {
            // v6(1):WebKit 对非硬件采样率上下文"创建成功但静音" —— Apple
            // 平台一律落到硬件采样率,不再依赖抛错兜底。
            try {
                super(withoutRate());
            } catch (e) {
                try { super(); } catch (e2) { record("AudioContext", e2); throw e2; }
            }
        } else {
            try {
                super(...args);
            } catch (e) {
                // v5:构造抛错(Safari 对自定义采样率给 NotSupportedError)→
                // 去掉采样率重试,再不行就全默认。
                if (custom) {
                    try {
                        super(withoutRate());
                    } catch (e2) {
                        try { super(); } catch (e3) { record("AudioContext", e3); throw e3; }
                    }
                } else {
                    try { super(); } catch (e2) { record("AudioContext", e2); throw e2; }
                }
            }
        }
        contexts.push(this);
        // 用户已经交互过时新建的上下文:当场尝试解锁(手势后不久创建的场景)。
        try {
            if (this.state !== "running" && navigator.userActivation?.hasBeenActive) {
                hush(this.resume(), "resume(new)");
            }
        } catch (e) {}
    }
    resume(...args) { return hush(super.resume(...args), "resume"); }
    suspend(...args) { return hush(super.suspend(...args), "suspend"); }
    close(...args) {
        const i = contexts.indexOf(this);
        if (i >= 0) contexts.splice(i, 1);
        return hush(super.close(...args), "close");
    }
    // v6(2):cpal 申请固定采样率(44100)的缓冲而上下文是硬件采样率时,按
    // 上下文采样率建缓冲、长度按比例换算;写入端(copyToChannel 包装)把
    // frames 个样本重采样补满整段缓冲。时长不变(仍是 frames/44100 秒),
    // cpal 的调度与音调不偏,且完全不依赖 WebKit 的跨采样率播放。
    createBuffer(channels, frames, rate) {
        try {
            const real = this.sampleRate;
            if (!rate || rate === real || !frames) return super.createBuffer(channels, frames, rate);
            const length = Math.max(frames, Math.ceil((frames * real) / rate));
            const buffer = super.createBuffer(channels, length, real);
            try { bufMeta.set(buffer, { frames: frames, rate: rate }); } catch (e) {}
            return buffer;
        } catch (e) {
            record("createBuffer", e);
            return super.createBuffer(channels, frames, rate);
        }
    }
    // v6(3):ended 事件 + 超时看门狗双路驱动 cpal 的双缓冲链,WebKit 漏发
    // ended 时链条照转;严格单次,事件先到则看门狗作废。
    createBufferSource() {
        const source = super.createBufferSource();
        let handler = null;
        let fired = false;
        const fire = () => {
            if (fired || !handler) return;
            fired = true;
            try {
                handler.call(source, new Event("ended"));
            } catch (e) {
                setTimeout(() => record("onended-handler", e), 0);
            }
        };
        try {
            Object.defineProperty(source, "onended", {
                configurable: true,
                get() { return handler; },
                set(v) { handler = typeof v === "function" ? v : null; },
            });
            source.addEventListener("ended", fire);
        } catch (e) {}
        const nativeStart = source.start.bind(source);
        source.start = (when) => {
            try {
                nativeStart(when);
            } catch (e) {
                record("source.start", e);
                return;
            }
            try {
                const duration = source.buffer ? source.buffer.duration : 0;
                const wait = (Math.max(0, (when || 0) - this.currentTime) + duration) * 1000 + 500;
                setTimeout(fire, wait);
            } catch (e) {}
        };
        return source;
    }
};
if (globalThis.AudioContext) {
    globalThis.AudioContext = wrap(globalThis.AudioContext);
} else if (globalThis.webkitAudioContext) {
    // 胶水在找不到 AudioContext 时退回 webkitAudioContext:先包好并顶上,
    // 让两条路都走到同一个包装类。
    globalThis.AudioContext = wrap(globalThis.webkitAudioContext);
    globalThis.webkitAudioContext = globalThis.AudioContext;
}

// v6(2):适配过的缓冲,写入后线性重采样补满(cpal 逐声道写入,这里逐声道处理)。
if (globalThis.AudioBuffer) {
    const nativeCopy = AudioBuffer.prototype.copyToChannel;
    AudioBuffer.prototype.copyToChannel = function (data, channel, offset) {
        const at = offset ?? 0;
        const result = nativeCopy.call(this, data, channel ?? 0, at);
        const meta = bufMeta.get(this);
        if (!meta || this.length === meta.frames) return result;
        try {
            const frames = meta.frames;
            const view = this.getChannelData(channel ?? 0);
            const out = new Float32Array(this.length);
            const step = frames / this.length;
            for (let i = 0; i < this.length; i++) {
                const t = i * step;
                const i0 = Math.min(frames - 1, t | 0);
                const frac = t - i0;
                const a = view[i0];
                out[i] = i0 + 1 < frames ? a + (view[i0 + 1] - a) * frac : a;
            }
            return nativeCopy.call(this, out, channel ?? 0, at);
        } catch (e) {
            record("copyToChannel", e);
            return result;
        }
    };
}

// iOS/WebKit 的解锁仪式:在调用者所处的事件处理器里,给该上下文起播一段
// 静音缓冲。必须同步发生在手势处理器内(不能 Promise.then),所以 resume
// 与 prime 一起同步调用,起播前不管 state。
function prime(ctx) {
    if (primed.has(ctx)) return;
    try {
        const rate = ctx.sampleRate || 44100;
        const buf = ctx.createBuffer(1, Math.max(1, Math.floor(rate * 0.03)), rate);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ctx.destination);
        src.start(0);
        primed.add(ctx);
    } catch (e) {}
}

const unlock = () => {
    audioSession();   // v7:手势里顺手重申 playback 会话
    kickMedia();      // v7:伴播元素没在播就当场起播/续播(同一手势内)
    if (!contexts.length) return;
    for (const ctx of contexts) {
        try {
            if (ctx.state !== "running") {
                ctx.resume().catch(() => {});
                prime(ctx);   // 仪式与 resume 同一手势内
            } else if (!primed.has(ctx)) {
                prime(ctx);
            }
        } catch (e) {}
    }
};
// v7(3):interrupted 态拍打 —— 来电/Siri/后台归来后部分 WebKit 版本的
// resume() 不生效;suspend→resume 把会话状态机推回 running。只碰
// interrupted 的上下文,running/suspended 的不折腾。
setInterval(() => {
    if (document.hidden) return;
    for (const ctx of contexts) {
        try {
            if (ctx.state === "interrupted") {
                hush(ctx.suspend().then(() => {
                    setTimeout(() => hush(ctx.resume(), "resume(interrupted)"), 120);
                }), "suspend(interrupted)");
            }
        } catch (e) {}
    }
}, 4000);
// 触屏(touchend/touchstart)与鼠标/键盘都算手势;capture 先于游戏监听器。
["pointerdown", "pointerup", "keydown", "touchstart", "touchend", "click", "contextmenu"]
    .forEach((t) => addEventListener(t, unlock, true));
document.addEventListener("visibilitychange", () => {
    if (!document.hidden) unlock();
});
// 兜底重试:有些声音流是在手势之后才创建的;粘性激活的浏览器里这样能救回
// (Chrome/Android);iOS 上无效,由下面的喇叭按钮补救。
setInterval(() => {
    if (!navigator.userActivation || navigator.userActivation.hasBeenActive) unlock();
}, 2000);

// Each context's sound goes through one gain before the speakers, so a recording can hear all of
// it (horizon-os web.rs's recorder taps `horizonAudioMasters`).
globalThis.horizonAudioMasters = [];
// 测试/诊断探针:列出已创建的音频上下文与各自状态。
globalThis.__hzAudio = {
    get count() { return contexts.length; },
    states() { return contexts.map((c) => c.state); },
    errors,
    safari: IS_SAFARI,
    unlock,
    prime,
    session: sessionNow,          // 页面加载时的会话类型(有无 audioSession)
    sessionType: audioSession,    // 读当前值
    get mediaPlaying() { return mediaPlaying(); },
    kickMedia,
};

// ---------- 悬浮"开启声音"按钮(iPad/WebKit 无声的自救入口) ----------
// 显示条件:页面已有画布(游戏跑起来了)且(还没有任何音频上下文,或全部
// 仍 suspended)且用户交互过且已进入 8 秒。点按 = 手势,当场解锁+起播。
let chip = null;
let chipDismissed = false;
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent || "") ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
// 提示条(点按后仍无声时的最后一步:静音键/音量检查)。
function hint(text) {
    let el = document.getElementById("hz-sndhint");
    if (!el) {
        el = document.createElement("div");
        el.id = "hz-sndhint";
        el.style.cssText =
            "position:fixed;left:50%;top:calc(52px + env(safe-area-inset-top));transform:translateX(-50%);" +
            "max-width:86vw;z-index:2147483100;pointer-events:none;padding:8px 12px;display:none;" +
            "background:rgba(12,12,14,.88);border:2px solid rgba(255,255,255,.55);color:#fff;" +
            "font:600 13px/1.5 system-ui,sans-serif;text-align:center;white-space:pre-line;" +
            "-webkit-tap-highlight-color:rgba(0,0,0,0)";
        (document.body || document.documentElement).appendChild(el);
    }
    let shown = text;
    try {
        // 玩家截图即可远程诊断:音频状态 + 会话类型 + 伴播元素 + 最近错误。
        const st = contexts.map((c) => c.state).join(",") || "无上下文";
        const ss = audioSession();
        shown += `\n音频诊断: ${st}` +
            `\n会话: ${ss == null ? "无API" : ss} 伴播: ${mediaPlaying() ? "播" : "停"}` +
            (errors.length ? `\n${errors[errors.length - 1]}` : "");
    } catch (e) {}
    el.textContent = shown;
    el.style.display = "block";
    clearTimeout(hint.timer);
    hint.timer = setTimeout(() => { el.style.display = "none"; }, 9000);
}
function audioStuck() {
    if (chipDismissed || document.hidden || !navigator.userActivation?.hasBeenActive) return false;
    if (!document.querySelector("canvas")) return false;
    if (!contexts.length) return true;   // 游戏迟迟没开音频流:也给个入口
    return contexts.every((c) => c.state !== "running");
}
// 手势里的一声短测试音:听到=解锁成功;听不到=静音键/媒体音量(而不是网页)。
function testTone(ctx) {
    try {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = 660;
        gain.gain.value = 0.12;
        osc.connect(gain);
        osc.start();
        osc.stop(ctx.currentTime + 0.15);
    } catch (e) {}
}
function ensureChip() {
    if (chip || !audioStuck()) return;
    chip = document.createElement("button");
    chip.id = "hz-snd";
    chip.type = "button";
    chip.textContent = isIOS ? "开启声音(iPhone/iPad)" : "开启声音";
    chip.style.cssText =
        // v16:下移到控件行下方(顶栏那一行是暂停/聊天/键盘/设置按钮)。
        // 此前按钮悬浮在 top:10px 居中,恰好压住触屏 UI 的键盘/设置按钮——
        // 玩家点顶栏按钮实际点到的是它,再叠加 chip 双触发空指针,
        // 表现为“点一下屏幕就报错重启”。
        "position:fixed;left:50%;top:calc(64px + env(safe-area-inset-top));transform:translateX(-50%);" +
        "z-index:2147483100;pointer-events:auto;padding:10px 18px;background:rgba(16,16,16,.55);" +
        "border:2px solid rgba(255,255,255,.7);color:#fff;font:600 14px/1 system-ui,sans-serif;" +
        "box-shadow:0 0 0 2px rgba(0,0,0,.3);-webkit-tap-highlight-color:rgba(0,0,0,0)";
    let acted = 0;
    const act = (e) => {
        // v16:chip 已被上一次触发收摊(null)时绝不二次进入——iOS 上同一根
        // 手指的 pointerdown/touchend(尤其长按>600ms 抬手)会先后打中同一条
        // 已摘除节点的监听,此前第二次会走到 chip.remove() 并抛
        // "TypeError: null is not an object (evaluating 'chip.remove')"。
        if (!chip) return;
        // 点按本身就是用户手势:resume 必须同步发生在这一处理器里。
        // iOS 老版本只认 touchend/click 的激活,三条路都接住。
        e.preventDefault();
        e.stopPropagation();
        const now = Date.now();
        if (now - acted < 600) return;
        acted = now;
        const node = chip;   // 捕住本节点:后续统一摘监听、移除
        unlock();          // v7:内含 audioSession 重申 + 伴播起播
        for (const ctx of contexts) prime(ctx);
        if (!contexts.length) {
            // 游戏还没建任何音频上下文(cpal 流没开起来):手势里当场建一个
            // 兜底上下文并做仪式,把 iOS 的音频会话热起来。
            try {
                const fb = new AudioContext();
                prime(fb);
                testTone(fb);
            } catch (err) {}
        } else {
            for (const ctx of contexts) testTone(ctx);
        }
        chipDismissed = true;
        // 先摘掉三条监听再移除节点:长按/慢抬手的 touchend、以及迟到的
        // click 都不再能打进已收摊的处理器(双保险,上面 !chip 也是)。
        ["pointerdown", "touchend", "click"].forEach((t) => node.removeEventListener(t, act));
        node.remove();
        if (chip === node) chip = null;
        // 2 秒后仍无 running 上下文:多半是 iPhone 静音键/媒体音量。
        setTimeout(() => {
            if (!contexts.some((c) => c.state === "running")) {
                hint(isIOS
                    ? "仍无声?请检查 iPhone/iPad 的静音键(侧边小开关)与媒体音量。\n再次点按屏幕任意处可重试解锁。"
                    : "仍无声?请检查浏览器标签页是否被静音(右键标签页)与系统音量。\n再次点按屏幕任意处可重试解锁。");
                chipDismissed = false;   // 让悬浮按钮还能再出现,用户可重试
            }
        }, 2000);
    };
    chip.addEventListener("pointerdown", act);
    chip.addEventListener("touchend", act);
    chip.addEventListener("click", act);
    (document.body || document.documentElement).appendChild(chip);
}
setInterval(() => {
    if (audioStuck()) ensureChip();
    else if (chip && !audioStuck()) { chip.remove(); chip = null; }
}, 1500);
setTimeout(() => {
    if (audioStuck()) ensureChip();
}, 8000);
// 世界里曾经出过声(有 running 上下文)就不再打扰。
setInterval(() => {
    if (contexts.some((c) => c.state === "running")) chipDismissed = true;
}, 4000);

// ---------- 诊断徽标:?audio=1 或 localStorage.hzAudioDebug=1 时显示 ----------
let badge = null;
function wantBadge() {
    try {
        if (new URLSearchParams(location.search).has("audio")) return true;
        return localStorage.getItem("hzAudioDebug") === "1";
    } catch (e) { return false; }
}
setInterval(() => {
    const want = wantBadge();
    if (want && !badge) {
        badge = document.createElement("div");
        badge.id = "hz-audiobadge";
        badge.style.cssText =
            "position:fixed;right:8px;top:calc(6px + env(safe-area-inset-top));z-index:2147483100;" +
            "pointer-events:none;padding:4px 7px;background:rgba(0,0,0,.62);border:1px solid rgba(255,255,255,.4);" +
            "color:#9f9;font:600 10px/1.4 monospace;max-width:46vw;white-space:pre-wrap";
        (document.body || document.documentElement).appendChild(badge);
    } else if (!want && badge) {
        badge.remove();
        badge = null;
        return;
    }
    if (!badge) return;
    const st = contexts.map((c) => c.state).join(",") || "无上下文";
    const ss = audioSession();
    badge.textContent = `音${contexts.length}: ${st} 会话:${ss == null ? "无API" : ss} 伴播:${mediaPlaying() ? "播" : "停"}` +
        (errors.length ? `\n${errors[errors.length - 1]}` : "");
}, 1000);

if (globalThis.AudioNode) {
    const connect = AudioNode.prototype.connect;
    const masters = new Map();
    AudioNode.prototype.connect = function (target, ...rest) {
        if (target instanceof AudioDestinationNode && target.context === this.context) {
            let master = masters.get(this.context);
            if (!master) {
                master = this.context.createGain();
                connect.call(master, target);
                masters.set(this.context, master);
                globalThis.horizonAudioMasters.push(master);
            }
            return connect.call(this, master, ...rest);
        }
        return connect.call(this, target, ...rest);
    };
}
