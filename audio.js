// Browsers keep sound off until the player clicks or presses a key: the
// game's audio contexts (cpal's) start suspended and are resumed then. Loaded
// before the game's glue, which keeps the AudioContext class it finds.
//
// 解锁策略(v2,针对 iPad/WebKit 加强):
//   - 真实用户手势(pointerdown/touchend/keydown/click...)里对所有已创建的
//     AudioContext 调 resume():这是 Safari/iOS 唯一承认的解锁方式;
//   - iOS/WebKit 附加仪式:首次解锁时在"手势处理函数内"用 AudioBufferSource
//     播放一段几十毫秒的静音缓冲(经典 unlock ritual),部分 WebKit 版本只认
//     "手势里真的起播过一次节点"的上下文,否则 resume 后依然不出声;
//   - AudioContext 可能晚于手势创建(游戏在首次出声时才开流):构造函数里
//     若用户已交互过(userActivation.hasBeenActive)就立刻尝试 resume,再加
//     一个低频重试循环兜底(Chrome/Android 的粘性激活下有效;iOS 上无效是
//     预期内 —— resume 必须发生在手势处理器里,靠悬浮"开启声音"按钮补救);
//   - iOS 17+ 多了 interrupted(被打断)状态:v3 起凡是"不是 running"都
//     尝试 resume,不再只认 suspended;
//   - v3:cpal(Stream::play)会直接丢弃 resume() 返回的 Promise:自动播放
//     策略拒绝时控制台多一条"Uncaught (in promise) NotAllowedError"。包装
//     类接管 resume/suspend/close,统一接住拒绝;close 时从上下文表摘除。
//   - 老浏览器的 webkitAudioContext 也包一层:胶水代码找不到 AudioContext
//     时会退回 webkit 前缀类,包装后同样被捕获和解锁。
//   - 悬浮喇叭按钮:进入世界 8 秒后若所有上下文仍 suspended(或一个都还没建),
//     显示"开启声音";点按本身就是手势,当场 resume+起播静音缓冲。
//   - v5(iOS 无声根治):cpal 的 webaudio 宿主硬编码请求
//     new AudioContext({sampleRate: 44100});Safari 只认硬件采样率(iPhone
//     48 kHz),直接 NotSupportedError → 流构建失败 → 无声。包装类的构造
//     捕获后去掉选项重试,上下文落到硬件采样率,cpal 的 44100 缓冲由
//     WebAudio 逐缓冲重采样,音调不变。
//   - v4(真机无声加强):
//     · 悬浮按钮点按后若一个上下文都还没建(cpal 流没开起来),当场在手势里
//       new AudioContext() 兜底一个并做解锁仪式,把 iOS 的音频会话热起来;
//     · iPhone/iPad 上文案直接提示静音键:iOS 的硬件静音键开着时 WebAudio
//       照样"running"但完全无声,这是网页游戏"没声音"最常见的原因;
//     · 点按后 2 秒仍无任何 running 上下文 → 弹一条"检查静音键/媒体音量"
//       的提示条(音频链路能自检的部分已全部自检完)。
const contexts = [];
const primed = new Set();   // 已做过"静音缓冲起播"仪式的上下文
// 接住 Promise 的拒绝(cpal 丢引用,不接会变成控制台报错)。
const hush = (p) => { try { if (p && p.catch) p.catch(() => {}); } catch (e) {} return p; };
const wrap = (BrowserAudioContext) => class extends BrowserAudioContext {
    constructor(...args) {
        try {
            super(...args);
        } catch (e) {
            // v5(Safari/iOS 无声的根治):cpal 的 webaudio 宿主硬编码请求
            // new AudioContext({sampleRate: 44100}),而 Safari 只接受硬件采样
            // 率(Chrome 会重采样;iPhone 是 48 kHz)——NotSupportedError → 流构建
            // 失败 → 全程无声。这里去掉选项重试:上下文用硬件自己的采样率,
            // cpal 的缓冲仍按 44100 生成,WebAudio 逐缓冲重采样,音调与节拍不变。
            super();
        }
        contexts.push(this);
        // 用户已经交互过时新建的上下文:当场尝试解锁(手势后不久创建的场景)。
        try {
            if (this.state !== "running" && navigator.userActivation?.hasBeenActive) {
                hush(this.resume());
            }
        } catch (e) {}
    }
    resume(...args) { return hush(super.resume(...args)); }
    suspend(...args) { return hush(super.suspend(...args)); }
    close(...args) {
        const i = contexts.indexOf(this);
        if (i >= 0) contexts.splice(i, 1);
        return hush(super.close(...args));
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
    unlock,
    prime,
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
    el.textContent = text;
    el.style.display = "block";
    clearTimeout(hint.timer);
    hint.timer = setTimeout(() => { el.style.display = "none"; }, 7000);
}
function audioStuck() {
    if (chipDismissed || document.hidden || !navigator.userActivation?.hasBeenActive) return false;
    if (!document.querySelector("canvas")) return false;
    if (!contexts.length) return true;   // 游戏迟迟没开音频流:也给个入口
    return contexts.every((c) => c.state !== "running");
}
function ensureChip() {
    if (chip || !audioStuck()) return;
    chip = document.createElement("button");
    chip.id = "hz-snd";
    chip.type = "button";
    chip.textContent = isIOS ? "开启声音(iPhone/iPad)" : "开启声音";
    chip.style.cssText =
        "position:fixed;left:50%;top:calc(10px + env(safe-area-inset-top));transform:translateX(-50%);" +
        "z-index:2147483100;pointer-events:auto;padding:10px 18px;background:rgba(16,16,16,.55);" +
        "border:2px solid rgba(255,255,255,.7);color:#fff;font:600 14px/1 system-ui,sans-serif;" +
        "box-shadow:0 0 0 2px rgba(0,0,0,.3);-webkit-tap-highlight-color:rgba(0,0,0,0)";
    chip.addEventListener("pointerdown", (e) => {
        // 点按本身就是用户手势:resume 必须同步发生在这一处理器里。
        e.preventDefault();
        e.stopPropagation();
        unlock();
        for (const ctx of contexts) prime(ctx);
        if (!contexts.length) {
            // 游戏还没建任何音频上下文(cpal 流没开起来):手势里当场建一个
            // 兜底上下文并做仪式,把 iOS 的音频会话热起来。
            try {
                const fb = new AudioContext();
                prime(fb);
            } catch (err) {}
        }
        chipDismissed = true;
        chip.remove();
        chip = null;
        // 2 秒后仍无 running 上下文:多半是 iPhone 静音键/媒体音量。
        setTimeout(() => {
            if (!contexts.some((c) => c.state === "running")) {
                hint(isIOS
                    ? "仍无声?请检查 iPhone/iPad 的静音键(侧边小开关)与媒体音量。\n再次点按屏幕任意处可重试解锁。"
                    : "仍无声?请检查浏览器标签页是否被静音(右键标签页)与系统音量。\n再次点按屏幕任意处可重试解锁。");
                chipDismissed = false;   // 让悬浮按钮还能再出现,用户可重试
            }
        }, 2000);
    });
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
