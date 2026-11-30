// Browsers keep sound off until the player clicks or presses a key: the
// game's audio contexts (cpal's) start suspended and are resumed then. Loaded
// before the game's glue, which keeps the AudioContext class it finds.
//
// 解锁策略:
//   - 真实用户手势(pointerdown/touchend/keydown/click...)里对所有已创建的
//     AudioContext 调 resume():这是 Safari/iOS 唯一承认的解锁方式;
//   - AudioContext 可能晚于手势创建(游戏在首次出声时才开流):构造函数里
//     若用户已交互过(userActivation.hasBeenActive)就立刻尝试 resume,再加
//     一个低频重试循环兜底(Chrome/Android 的粘性激活下有效);
//   - 老浏览器的 webkitAudioContext 也包一层:胶水代码找不到 AudioContext
//     时会退回 webkit 前缀类,包装后同样被捕获和解锁。
const contexts = [];
const wrap = (BrowserAudioContext) => class extends BrowserAudioContext {
    constructor(...args) {
        super(...args);
        contexts.push(this);
        // 用户已经交互过时新建的上下文:当场尝试解锁(手势后不久创建的场景)。
        try {
            if (this.state === "suspended" && navigator.userActivation?.hasBeenActive) {
                this.resume().catch(() => {});
            }
        } catch (e) {}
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
const unlock = () => {
    if (!contexts.length) return;
    for (const ctx of contexts) {
        if (ctx.state === "suspended") ctx.resume().catch(() => {});
    }
};
// 触屏(touchend/touchstart)与鼠标/键盘都算手势;capture 先于游戏监听器。
["pointerdown", "pointerup", "keydown", "touchstart", "touchend", "click", "contextmenu"]
    .forEach((t) => addEventListener(t, unlock, true));
document.addEventListener("visibilitychange", () => {
    if (!document.hidden) unlock();
});
// 兜底重试:有些声音流是在手势之后才创建的;粘性激活的浏览器里这样能救回。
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
};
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
