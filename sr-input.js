// ============================================================================
// sr-input.js — 触屏输入桥:把壳层手势变成魔改版 winit(web 后端)真正消费的
// “鼠标语义”输入。修复“无法触碰”。对过 third_party/winit 源码的根因链:
//
//   1) winit web 后端只注册 pointerdown/pointerup/pointermove(PointerEvent)
//      与 keydown/keyup(KeyboardEvent)、wheel(WheelEvent);旧壳层派发的
//      MouseEvent('mousedown'/'mousemove')事件类型对不上,引擎一个都收不到。
//   2) 真实触摸(pointerType=touch)被 winit 转成 WindowEvent::Touch,而引擎
//      只消费鼠标语义 → 必须合成 pointerType="mouse" 的 PointerEvent。
//   3) 视角增量走 DeviceEvent::MouseMotion(窗口级 pointermove,读
//      movementX/Y);引擎只在 client.captured 为真时消费,captured 来自
//      set_cursor_grab(Locked) → canvas.requestPointerLock()。iOS Safari 没有
//      这个函数 → winit Err → captured 永远 false → 视角全废。装“虚拟锁”:
//      requestPointerLock 一律成功并置位,exitPointerLock 负责退出——触屏上
//      浏览器真锁本来就不存在,虚拟锁与引擎 capture(true/false) 一一对应。
//      (Chrome Android 真锁存在但无手势必失败,winit 不看结果,统一走虚拟锁
//      才有确定的锁状态可供壳层判断“游戏内/菜单”。)
//   4) DeviceEvents 默认 WhenFocused:设备事件只在画布持有焦点时派发 → 每次
//      合成 pointerdown 前先 canvas.focus()(winit 从 focus/blur 事件取焦点)。
//   5) 构造出来的 PointerEvent:getCoalescedEvents() 按规范返回空数组,winit
//      按合并事件迭代输入——空迭代=整条事件被丢弃;movementX/Y 也不在
//      PointerEventInit 里。两者都在实例上覆写(offsetX/offsetY 同理,不依赖
//      浏览器对合成事件的计算,Safari 才稳)。
// ============================================================================
(function () {
    "use strict";
    if (window.__SRInputReady) return;
    window.__SRInputReady = true;
    var diag = window.__SRInputDiag = { down: 0, up: 0, move: 0, dp: 0, ox: -1, oy: -1 };

    var IS_TOUCH = false;
    try {
        IS_TOUCH = (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) ||
            (navigator.maxTouchPoints > 0 && "ontouchstart" in window);
    } catch (e) { IS_TOUCH = "ontouchstart" in window; }

    var hzLock = false;   // 虚拟锁 = 引擎的 captured(游戏内抓取中)
    function fireLockChange() {
        try { document.dispatchEvent(new Event("pointerlockchange")); } catch (e) {}
    }
    var RESOLVED = typeof Promise !== "undefined" ? Promise.resolve() : null;

    if (IS_TOUCH) {
        // 触屏设备:锁的全套走虚拟(桌面不动,真锁照常)。
        HTMLCanvasElement.prototype.requestPointerLock = function () {
            if (!hzLock) { hzLock = true; fireLockChange(); }
            return RESOLVED;
        };
        Document.prototype.exitPointerLock = function () {
            if (hzLock) { hzLock = false; fireLockChange(); }
        };
        try {
            var realPLE = Object.getOwnPropertyDescriptor(Document.prototype, "pointerLockElement");
            if (realPLE && realPLE.get) {
                Object.defineProperty(Document.prototype, "pointerLockElement", {
                    configurable: true,
                    get: function () {
                        if (hzLock) {
                            var all = document.querySelectorAll("canvas");
                            if (all.length) return all[all.length - 1];
                        }
                        try { return realPLE.get.call(this); } catch (e) { return null; }
                    },
                });
            }
        } catch (e) {}
    }

    function lastCanvas() {
        try {
            var all = document.querySelectorAll("canvas");
            if (all.length) return all[all.length - 1];
        } catch (e) {}
        return document.querySelector("canvas");
    }

    /** 画布持有焦点(winit 设备事件/键盘都需要);失败不影响手势。 */
    function showTapDot(x, y) {
        try {
            var d = document.createElement('div');
            d.style.cssText = 'position:fixed;left:' + (x - 6) + 'px;top:' + (y - 6) + 'px;width:12px;height:12px;border-radius:50%;border:2px solid #ffeb3b;background:rgba(255,64,64,0.65);pointer-events:none;z-index:99999;';
            document.body.appendChild(d);
            setTimeout(function () { try { d.remove(); } catch (e) {} }, 1200);
        } catch (e) {}
    }
    function focusCanvas() {
        var c = lastCanvas();
        if (!c) return;
        try { if (document.activeElement !== c) c.focus({ preventScroll: true }); } catch (e) {
            try { c.focus(); } catch (e2) {}
        }
    }

    /**
     * 合成 PointerEvent(pointerType="mouse")并在画布上派发。
     * opts: { button, buttons, movementX, movementY, pointerId }
     * 落点 clientX/Y 直接给视口坐标;offsetX/offsetY/movementX/movementY/
     * getCoalescedEvents 全部实例覆写,不赌浏览器对合成事件的实现。
     */
    function sendPointer(type, x, y, opts) {
        opts = opts || {};
        var c = lastCanvas();
        if (!c) return;
        var isMove = type === "pointermove";
        var button = typeof opts.button === "number"
            ? opts.button : (isMove ? -1 : 0);
        var buttons = typeof opts.buttons === "number"
            ? opts.buttons : (isMove ? 0 : 1);
        var ev;
        try {
            ev = new PointerEvent(type, {
                bubbles: true, cancelable: true, composed: true,
                pointerId: opts.pointerId || 1,
                pointerType: "mouse",
                isPrimary: true,
                width: 1, height: 1,
                pressure: buttons ? 0.5 : 0,
                button: button, buttons: buttons,
                clientX: x, clientY: y,
            });
        } catch (e) {
            // 极老内核没有 PointerEvent 构造器:退化为 MouseEvent(聊胜于无)。
            ev = new MouseEvent(type, {
                bubbles: true, cancelable: true, composed: true,
                button: button, buttons: buttons, clientX: x, clientY: y,
            });
        }
        var r = null;
        try { r = c.getBoundingClientRect(); } catch (e) {}
        var ox = r ? (x - (r.left || 0)) : x;
        var oy = r ? (y - (r.top || 0)) : y;
        var mvx = opts.movementX || 0, mvy = opts.movementY || 0;
        try {
            Object.defineProperty(ev, "offsetX", { get: function () { return ox; } });
            Object.defineProperty(ev, "offsetY", { get: function () { return oy; } });
            Object.defineProperty(ev, "movementX", { get: function () { return mvx; } });
            Object.defineProperty(ev, "movementY", { get: function () { return mvy; } });
        } catch (e) {}
        try { ev.getCoalescedEvents = function () { return [ev]; }; } catch (e) {}
        if (type === 'pointerdown') { diag.down++; diag.ox = Math.round(ev.offsetX); diag.oy = Math.round(ev.offsetY); showTapDot(x, y); }
        else if (type === 'pointerup') diag.up++;
        else if (type === 'pointermove') diag.move++;
        focusCanvas();
        var notCanceled = c.dispatchEvent(ev);
        if (!notCanceled && (type === 'pointerdown' || type === 'pointerup')) diag.dp++;
        if (diag.down <= 5 && (type === 'pointerdown' || type === 'pointerup')) {
            console.log('[sr-input]', type, Math.round(ox) + ',' + Math.round(oy), 'dp=' + (!notCanceled));
        }
    }

    /**
     * 合成滚轮(deltaMode=LINE)给游戏菜单列表(背包/设置/创造物品栏)。
     * winit 的 wheel 监听按 deltaMode 折算 LineDelta,与桌面滚轮同路径。
     */
    function sendWheel(x, y, lines) {
        var c = lastCanvas();
        if (!c || !lines) return;
        var ev = new WheelEvent("wheel", {
            bubbles: true, cancelable: true, composed: true,
            deltaX: 0, deltaY: lines, deltaZ: 0, deltaMode: 1,
            clientX: x, clientY: y,
        });
        focusCanvas();
        c.dispatchEvent(ev);
    }

    /** 合成键盘事件(code/key 与桌面一致,keyCode/which 老引擎读)。 */
    function sendKey(code, key, down, keyCode) {
        var c = lastCanvas();
        if (!c) return;
        var ev = new KeyboardEvent(down ? "keydown" : "keyup", {
            code: code, key: key || "", bubbles: true, cancelable: true, composed: true,
        });
        try {
            Object.defineProperty(ev, "keyCode", { get: function () { return keyCode || 0; } });
            Object.defineProperty(ev, "which", { get: function () { return keyCode || 0; } });
        } catch (e) {}
        focusCanvas();
        c.dispatchEvent(ev);
    }

    window.SRInput = {
        isTouch: IS_TOUCH,
        /** 引擎当前是否抓取了指针(=游戏内;false=菜单/界面,拖动应折算滚轮)。 */
        isLocked: function () { return hzLock; },
        sendPointer: sendPointer,
        sendWheel: sendWheel,
        sendKey: sendKey,
        focusCanvas: focusCanvas,
    };
})();
