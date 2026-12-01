// MCPE(基岩版)像素复古触屏操控层 v16(虚拟键盘面板 + 菜单滚动 + 音频按钮崩溃根治)。
//
// ============ v16 核心:三个真机反馈 ============
// 1) "点一下屏幕就报错重启(70+ 次) TypeError: null is not an object
//    (evaluating 'chip.remove')" —— 真凶在 audio.js 的悬浮"开启声音"
//    按钮:它悬浮在顶部居中 top:10px,恰好压住触屏 UI 的顶栏按钮(z 轴还
//    更高),玩家点键盘/设置按钮实际点中它;它的 act 同时挂
//    pointerdown/touchend/click 三条,唯一防线是 600ms 节流 —— 长按或慢
//    抬手时 touchend 在 600ms 后到达,二次执行走到 chip.remove(),此时
//    chip 已置 null → TypeError → 全局错误处理 → 重启循环。三路根治:
//    audio.js act 空指针守卫+先摘监听再移除+按钮下移到控件行下方;
//    index.html 全局错误处理增加页面层 JS 错误过滤器(这类错误只记
//    console 不再重启游戏,wasm 陷阱仍照旧重启)。
// 2) "许多触碰手势没有添加,怎么滑动" —— 游戏的背包/创造物品列表/设置页
//    只吃鼠标滚轮(winit 挂在画布上的 wheel 监听),触屏拖动此前只是移动
//    鼠标光标,列表根本滚不动。现在菜单/界面(非游戏内)单指拖动会把
//    增量折算成行(deltaMode=1,约 34px 一行)合成 WheelEvent 发给画布,
//    横向标签、纵向列表都能滚;游戏内拖动仍是纯转视角,不冲突。
// 3) "虚拟键盘按键,点击展开合上" —— 顶栏新增网格按钮(Pojav 风格):
//    点开一块 MCPE 风格虚拟键盘面板,覆盖顾不到的按键(全字母/数字行/
//    Esc·Tab·Ctrl·Shift·F3·F5·退格·回车/方向键),点一下=按一下那个键
//    (按下即发 keydown+keyup,与手势按键同路径),再点网格按钮合上。
//    面板内点按不透传游戏;面板外点按先合上面板再继续正常路由。
//
// ============ v15 核心:干掉可见输入条 ============
// v14 的输入法按钮会从屏幕底部弹一条 MCPE 式输入条(输入框+发送+×)。
// 玩家反馈:“输入法能不能不显示那个栏,就正常点击打开键盘,输入就行。”
// v15 把输入条整个拆掉,只留一个 1px 透明、不可见的媒介输入框:
//   - 点 ⌨(或聊天)按钮 → 手势内同步 focus 隐藏输入框 → 系统软键盘
//     直接弹出(浏览器只在手势里聚焦可编辑元素才弹键盘,不变);
//   - 打的字仍走 v14 的实时差量链路逐字符进游戏——游戏自己的聊天行/
//     输入框就是显示层,页面不再叠加任何 UI;
//   - 软键盘的 回车/发送 键 = 提交(Enter 进游戏并收起);用户手动收起
//     键盘(blur)= 静默收摊(Escape 关掉游戏聊天屏);打字时点屏幕任意
//     处同样收摊,不打断游戏。
//
// ============ v14 核心:输入法按钮(hz-kbd)+ 输入实时进游戏 ============
// 玩家要求:“推荐个输入法按钮,可以打开键盘自定义输入东西”。原聊天按钮
// 只在聊天场景给键盘;v14 在顶栏加一个像素键盘图标按钮:
//   - 游戏内:先 KeyT 开聊天屏(防字母误触动作键);
//   - 菜单/界面:直接打字进游戏焦点输入框
//     (世界名、服务器地址、告示牌…都能打);
//   - 提交 = 软键盘回车键,用于确认游戏聊天/对话框。
// 输入链路:“差量实时”发送 —— 输入框 input 事件时,把相对上次已发送
// 内容的增减逐字符打进游戏(删字发 Backspace);IME 组合中(isComposing)
// 不发,compositionend 提交后把整段候选词一次性送进去 —— 拼音过程中
// 游戏里只有最终汉字,与桌面端 IME 行为一致(含英文逐字上屏)。
//
// ============ v12 核心:死闭包免疫(“按键/点屏报错重启”的根治) ============
// 沙箱真机复现:游戏拆除窗口/事件循环时,winit 逐个 removeEventListener。
// 但 v9-11 只包装了 addEventListener:DOM 里挂的是我们的 wrapped 函数,
// winit 卸载时带的是原始函数 → 匹配不上 → 永远摘不掉。闭包被 Rust 侧 drop
// 后,这些 wrapped 监听器仍挂在 window/画布上——此后任何真实触摸/鼠标
// 事件、以及桥直调的任何合成事件,都会抛
//   "closure invoked recursively or after being dropped"
// → 全局错误处理判定 wasm 崩溃 → “游戏遇到内部错误,正在自动重启”
// = 按键一摁就报错重启、点击屏幕触发右键也报错的全部根源。
// v12 四路同修:
//   1) removeEventListener 对称包装:原始函数→wrapped 翻译后再从 DOM 摘除,
//      并从桥的注册表同步摘除(引擎怎么拆都拆得掉);
//   2) wrapped 自愈:真触摸事件路径打到死闭包时把自己从 DOM 和注册表里
//      永久摘除,不再让页面崩溃;
//   3) 桥直调自愈:合成事件打到死闭包时从注册表永久剔除该监听器;
//   4) trap() 鉴别:死闭包错误不计数、不触发自动重启(它从不是游戏崩溃);
//      键盘派发路径同样吞掉死闭包、其余真错误照常冒给全局处理。
// 另:canvasEl() 改取 DOM 里最后一个画布(引擎重建窗口后旧画布残留时,
// 键盘/聚焦/快捷栏几何不再打向死画布)。
//
// ============ v11 核心:手势状态机的"游戏内"信号改读引擎自己 ============
// 对过线上部署的胶水 snippet(pkg/snippets/.../inline1.js)发现:触屏模式下
// horizon_pointer_lock(want) 直接 virtualLock=want 并 return——从不调
// canvas.requestPointerLock()/document.exitPointerLock(),v10 页面 shim
// 靠这两个调用武装 hzLock → 永远不会发生 → 手势状态机从未激活 → 一切
// 触摸退化成裸鼠标点击(="滑动就左键/物品栏点不动"的全部根源)。
// 而 snippet 把引擎的锁状态暴露在 globalThis.__hzShim.virt(游戏抓取=真,
// 开菜单=假)——v11 直接读它,isGameplay() 终于成立,MCPE 手势全部生效;
// 页面 shim 保留作兑底(桌面触屏笔电/旧胶水)。
//   - 聊天输入条:游戏聊天靠键盘事件收文字,触屏没键盘 → 给一条真实输入框,
//     提交时逐字符合成 KeyboardEvent 打进游戏再回车(含中文)。
//   - 全屏按钮:iPhone 版 Safari 无全屏 API,改给提示不再静默无效。
//   - iOS 焦点保险:程序化 focus 后若 activeElement 不是画布,补一个合成
//     focus 事件(winit 的 has_focus 驱动引擎的视角通道)。
//   - 快捷栏几何:按引擎 hud.rs 的 gui_scale_for 同款公式算缩放,槽位不再偏。
//
// ============ 事件桥接(对过 winit 0.30.13 与 horizon 源码) ============
// 游戏只消费鼠标/键盘语义的输入;手机触摸(pointerType=="touch")在 winit 里
// 走 Touch 事件,horizon 的 game.rs 从不处理 → 触摸打过去没反应。
// 桥 = 包装 EventTarget.addEventListener:winit 注册的每个 pointer 监听器,
// 收到 pointerType=="touch" 的事件时,传给它一个 duck-typed 的"鼠标事件"
// (offsetX/offsetY/movement/buttons/getCoalescedEvents 全部自带)→ 游戏原生消费。
//   视角拖动一律 buttons:0,左/右键只由手势状态机与实体按键经 bridge 显式按下/抬起。
//
// ============ v8 核心:虚拟指针锁 ============
// 对过 horizon-os/src/web.rs 与 horizon-client/src/game/window_handler.rs 后确认,
// wasm 上游戏的两个命门都挂在"浏览器真锁"上:
//   1) 转视角:DeviceEvent::MouseMotion 只在 horizon_pointer_locked() 为真时被
//      消费,而它= document.pointerLockElement === canvas;触摸设备上真锁
//      永远锁不上 → 桥接的增量全被丢弃 → 手势转不了视角;
//   2) 吞事件:游戏要锁时(horizon_pointer_lock(true)),window 捕获层的钩子把
//      所有真实 pointerdown/up stopImmediatePropagation 掉(以为要拿去换锁)
//      → 菜单/物品栏/快捷栏点一个都点不进去。
// 加上 iOS Safari 根本没有 requestPointerLock / exitPointerLock:winit 的
// set_cursor_grab(None) → document.exitPointerLock() 直接 TypeError → wasm
// panic → "游戏遇到内部错误,正在自动重启(1/2、2/2)"(即"一按键就有 2 个报错")。
// v8 因此在页面里装一套"虚拟锁":
//   - 游戏(胶水)调 canvas.requestPointerLock() = 它要进游戏内 → 记 hzLock=true,
//     派发合成 pointerlockchange → 引擎的 horizon_pointer_locked() 读到真;
//   - 游戏调 document.exitPointerLock() = 它开了菜单 → hzLock=false → 派发
//     pointerlockchange → 菜单透传恢复,物品栏可点;
//   - pointerLockElement 改为 getter:hzLock 时回画布,否则原值;
//   - 触摸设备永不发起真锁:没有拒绝 Promise,没有未处理的报错;
//   - iOS 没有 exitPointerLock 时补一个定义,winit 不再炸。
// 桌面(触摸层未启用)全部原样放行,真锁行为一点不变。
//
// ============ MCPE 手势状态机(游戏内=虚拟/真锁任一成立) ============
//   拖动      = 纯转视角(不按键)
//   轻点      = 放置/交互(右键按下→抬起)
//   长按≥280ms= 开始挖掘(左键按下),松手停止;挖掘中仍可拖动视角
//   左半屏按下= 摇杆(动态原点,MCPE 式);右半屏 = 手势区
//   快捷栏    = 点按/滑动换槽位(按下即切,滑过即切,MCPE 同款)
// 菜单(未锁定)为纯透传:真实触摸经桥转成鼠标事件点菜单,不再有长按挖掘。
//
// ============ 大屏适配与扩展按键 ============
// 全部控件尺寸乘 --hzs(按屏幕短边自动放大,iPad 上约 1.8 倍);设置面板:
// 大小/透明度/左手/灵敏度(0.5~2,存 localStorage)。
(function () {
    "use strict";
    if (window.__hzTouch) return;
    var params = new URLSearchParams(location.search);
    var coarse = false;
    try {
        coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    } catch (e) {}
    var enabled = coarse || params.has("touch");
    var api = { enabled: enabled, debug: { keys: 0, bridges: 0, taps: 0, traps: 0, wheels: 0, worldMoves: 0 } };
    window.__hzTouch = api;

    var sens = Number(params.get("touchsens")) || 1.0;

    // ================= 桥接层(始终安装,enabled 才转换) =================
    var RAW_ADD = EventTarget.prototype.addEventListener;
    // v16 关键修复:v12 起这里就漏定义了 RAW_REM——包装过的
    // removeEventListener(引擎拆监听器必经)一调用就抛
    // "ReferenceError: RAW_REM is not defined"。引擎每次重建窗口/拆屏
    // (开关聊天、进出背包、开菜单…)的拆监听全数失败:残留死闭包靠
    // 守卫兜底,而抛出的 ReferenceError 不是死闭包错误,会被限流上报,
    // 凑满即触发"游戏遇到内部错误,正在自动重启"——这正是真机上
    // "点一下屏幕就报错重启(70+ 次)"与部分界面输入失灵的共同根源。
    var RAW_REM = EventTarget.prototype.removeEventListener;
    var BRIDGE_TYPES = { pointerdown: 1, pointerup: 1, pointermove: 1, pointerover: 1, pointerout: 1 };
    // 其余游戏会注册的事件类型:不做触摸转换,但同样套一层守卫——引擎拆掉
    // 闭包却没走到 remove 时,真实事件(原生派发,外部拦不住异常)打中死闭包
    // 也会把页面炸崩;守卫内自我摘除,页面与输入都不再陪葬。
    var GUARD_TYPES = { keydown: 1, keyup: 1, touchstart: 1, touchmove: 1, touchend: 1,
        wheel: 1, blur: 1, focus: 1, contextmenu: 1, pointercancel: 1, click: 1,
        dblclick: 1, visibilitychange: 1, pageshow: 1, pagehide: 1, mousedown: 1,
        mouseup: 1, mousemove: 1, gesturestart: 1, gesturechange: 1, gestureend: 1 };
    var listeners = { pointerdown: [], pointerup: [], pointermove: [], pointerover: [], pointerout: [] };
    var tracked = {};   // pointerId → {x, y} 自跟踪增量兜底
    var trapTimes = []; // 桥内 wasm 陷阱时刻(限流自动重启)

    // 原始监听器 → 桥的 wrapped 函数(removeEventListener 翻译用)。
    var wrappedByFn = new WeakMap();
    // 死闭包:wasm 侧 Closure 已 drop(引擎重建窗口/拆除事件循环后)。
    function isDeadClosure(err) {
        return /closure invoked recursively or after being dropped/i
            .test(String((err && err.message) || err));
    }
    // 从桥的注册表里删掉一个监听器(所有目标)。
    function dropListener(type, fn) {
        var ls = listeners[type];
        if (!ls) return;
        for (var i = ls.length - 1; i >= 0; i--) {
            if (ls[i].fn === fn) ls.splice(i, 1);
        }
    }

    // v12:canvasEl 取 DOM 里最后一个画布——引擎重建窗口后旧画布会残留,
    // 键盘/聚焦/快捷栏几何不能打向死画布(死监听器一碰就抛)。
    function canvasEl() {
        try {
            var all = document.querySelectorAll("canvas");
            if (all.length) return all[all.length - 1];
        } catch (e) {}
        return document.querySelector("canvas");
    }
    function canvasRect() {
        var c = canvasEl();
        return (c && c.getBoundingClientRect()) || { left: 0, top: 0 };
    }

    // ================= v8 虚拟指针锁 =================
    // hzLock=true 的含义:游戏以为浏览器真锁成立("游戏内")。引擎侧
    // horizon_pointer_locked() 由它监听的 pointerlockchange + pointerLockElement
    // 共同决定,两处都被这里的 shim 覆盖。
    var hzLock = false;
    var realPLE = null;
    try {
        realPLE = Object.getOwnPropertyDescriptor(Document.prototype, "pointerLockElement") ||
            Object.getOwnPropertyDescriptor(Document, "pointerLockElement");
    } catch (e) { realPLE = null; }
    function fireLockChange() {
        try { document.dispatchEvent(new Event("pointerlockchange")); } catch (e) {}
    }
    (function installLockShim() {
        if (Document.prototype.__hzLockShim) return;
        Document.prototype.__hzLockShim = true;
        try {
            Object.defineProperty(Document.prototype, "pointerLockElement", {
                configurable: true,
                get: function () {
                    if (hzLock) { var c = canvasEl(); if (c) return c; }
                    try { return realPLE && realPLE.get ? realPLE.get.call(this) : null; }
                    catch (e) { return null; }
                },
            });
        } catch (e) {}
        // 出口:游戏开菜单时必经这里(winit set_cursor_grab(None) → exitPointerLock)。
        // iOS 本来没有这个函数——补上,winit 才不会 TypeError 炸穿 wasm。
        var nativeExit = Document.prototype.exitPointerLock;
        Document.prototype.exitPointerLock = function () {
            var was = hzLock;
            hzLock = false;
            try { if (nativeExit) nativeExit.call(this); } catch (e) {}
            if (was) fireLockChange();
        };
        var RESOLVED = (typeof Promise !== "undefined") ? Promise.resolve() : null;
        var nativeReq = HTMLCanvasElement.prototype.requestPointerLock;
        if (nativeReq) {
            HTMLCanvasElement.prototype.requestPointerLock = function () {
                if (!api.enabled) return nativeReq.apply(this, arguments); // 桌面原样
                if (!hzLock) { hzLock = true; fireLockChange(); }
                return RESOLVED; // 永不真锁:没有拒绝,没有报错
            };
        } else {
            // iOS Safari:连 requestPointerLock 都没有。装假的:游戏要锁 = 进游戏内。
            HTMLCanvasElement.prototype.requestPointerLock = function () {
                if (api.enabled) { if (!hzLock) { hzLock = true; fireLockChange(); } }
                return RESOLVED;
            };
        }
    })();
    // "游戏内"判定:引擎的虚拟锁(胶水 snippet 在触屏模式下维护,游戏抓取
    // =真、开菜单=假)优先;页面 shim 的 hzLock 与真锁兑底。
    function engineVirt() {
        try { return !!(globalThis.__hzShim && globalThis.__hzShim.virt === true); }
        catch (e) { return false; }
    }
    function isGameplay() {
        if (engineVirt()) return true;
        if (hzLock) return true;
        var c = canvasEl();
        return !!(c && document.pointerLockElement === c);
    }

    // wasm 闭包在桥内崩溃的兜底:先吞掉(页面不死),短时间多次则交
    // index.html 的运行期崩溃处理(自动重启/错误面板)。
    function trap(where, err) {
        try {
            // 死闭包从不是游戏崩溃:不计数、不触发自动重启
            // (它只意味着一个已被引擎拆除的监听器被调用了)。
            if (isDeadClosure(err)) {
                console.warn("Horizon touch bridge " + where + " (stale listener):", err);
                return;
            }
            api.debug.traps++;
            var now = Date.now();
            trapTimes = trapTimes.filter(function (t) { return now - t < 10000; });
            trapTimes.push(now);
            console.warn("Horizon touch bridge " + where + ":", err);
            if (trapTimes.length >= 4 && typeof window.__hzRuntimeCrash === "function") {
                trapTimes = [];
                window.__hzRuntimeCrash(String(err));
            }
        } catch (e) {}
    }

    // duck-typed 鼠标事件:winit 只按属性读,不 require isTrusted;
    // getCoalescedEvents 自引用,两个迭代分支都命中本事件。
    // v7:buttons/button 由调用方显式给出(拖动视角=0,不再默认按住左键)。
    function makeFake(e, staticMove, over) {
        var rect = canvasRect();
        var id = typeof e.pointerId === "number" ? e.pointerId : 0;
        var mx = e.movementX || 0, my = e.movementY || 0;
        if (!staticMove && e.type === "pointermove" && !mx && !my) {
            var t = tracked[id];
            if (t) { mx = (e.clientX - t.x) * sens; my = (e.clientY - t.y) * sens; }
        }
        tracked[id] = { x: e.clientX, y: e.clientY };
        var type = e.type;
        var fake = {
            type: type,
            pointerId: id, pointerType: "mouse", isPrimary: true,
            width: e.width || 1, height: e.height || 1,
            pressure: typeof e.pressure === "number" && e.pressure > 0 ? e.pressure : 0,
            button: typeof e.button === "number" ? e.button : (type === "pointermove" || type === "pointerover" || type === "pointerout" ? -1 : 0),
            buttons: typeof e.buttons === "number" ? e.buttons : (type === "pointermove" ? 0 : 0),
            offsetX: e.clientX - (rect.left || 0), offsetY: e.clientY - (rect.top || 0),
            clientX: e.clientX, clientY: e.clientY, screenX: e.screenX || 0, screenY: e.screenY || 0,
            movementX: mx, movementY: my,
            shiftKey: !!e.shiftKey, ctrlKey: !!e.ctrlKey, altKey: !!e.altKey, metaKey: !!e.metaKey,
            bubbles: true, cancelable: true, composed: true,
        };
        if (over) { fake.buttons = over.buttons; fake.button = over.button; }
        fake.preventDefault = function () {};
        fake.stopPropagation = function () {};
        fake.stopImmediatePropagation = function () {};
        fake.getCoalescedEvents = function () { return [fake]; };
        return fake;
    }

    // 引擎拆除监听器时(winit 逐个 removeEventListener)带的是原始函数;
    // DOM 里挂的是我们的 wrapped——不翻译就永远摘不掉,闭包死后仍挂在
    // window/画布上,真实事件一来就抛死闭包错误把页面带崩(v12 核心修复)。
    EventTarget.prototype.removeEventListener = function (type, fn, opts) {
        var target = fn;
        if (fn && typeof fn === "function") {
            if (fn.__hzOrig) {
                // 带的是我们的 wrapped:DOM 可直接匹配,只同步注册表。
                dropListener(type, fn.__hzOrig);
                wrappedByFn.delete(fn.__hzOrig);
            } else {
                var w = wrappedByFn.get(fn);
                if (w) {
                    target = w;         // 原始函数 → wrapped,真正从 DOM 摘除
                    dropListener(type, fn);
                    wrappedByFn.delete(fn);
                }
            }
        }
        return RAW_REM.call(this, type, target, opts);
    };

    EventTarget.prototype.addEventListener = function (type, fn, opts) {
        var convert = !!BRIDGE_TYPES[type];
        if ((convert || GUARD_TYPES[type]) && typeof fn === "function" && !fn.__hzOwn) {
            var self = this;
            var pruned = false;
            var wrapped = null;
            function prune() {
                if (pruned) return;
                pruned = true;
                try { RAW_REM.call(self, type, wrapped, opts); } catch (e2) {}
                dropListener(type, fn);
                wrappedByFn.delete(fn);
                try { console.warn("Horizon touch bridge: pruned a stale " + type + " listener"); } catch (e2) {}
            }
            wrapped = function (e) {
                if (convert && e && e.pointerType === "touch" && api.enabled) {
                    try { api.debug.bridges++; } catch (err) {}
                    var fake;
                    try { fake = makeFake(e, false); } catch (err) { return; }
                    try {
                        return fn.call(this, fake);
                    } catch (err) {
                        // 游戏监听器内的 wasm 陷阱:吞掉并限流上报,页面不死;
                        // 死闭包则自我摘除,不再重试这个监听器。
                        if (isDeadClosure(err)) { prune(); return; }
                        trap(type, err);
                    }
                    return;
                }
                try {
                    return fn.call(this, e);
                } catch (err) {
                    // 真实事件路径也会打到死闭包(拆除不干净的残留):
                    // 自我摘除;其余错误照常冒给全局处理(游戏自身崩溃仍可见)。
                    if (isDeadClosure(err)) { prune(); return; }
                    throw err;
                }
            };
            wrapped.__hzOrig = fn;
            wrappedByFn.set(fn, wrapped);
            RAW_ADD.call(this, type, wrapped, opts);
            if (convert && listeners[type]) listeners[type].push({ target: this, fn: fn });
            return;
        }
        return RAW_ADD.call(this, type, fn, opts);
    };

    // 直接驱动游戏的桥(不经 DOM 派发,无浏览器行为差异):
    //   move(x, y, buttons, dx, dy):指定 buttons 的定位/视角事件,带增量
    //     (dx/dy 是本次相对上次的位移,引擎的转视角只认 MouseMotion 增量);
    //   button(type, b, x, y, id):左键 b=0 / 右键 b=2 的按下/抬起(放置/挖掘)。
    var bridge = {
        move: function (x, y, buttons, dx, dy) {
            var ls = listeners.pointermove, n = 0;
            if (!ls.length) return;
            var fake = makeFake({ type: "pointermove", pointerId: 880001, pointerType: "touch",
                clientX: x, clientY: y, button: -1, buttons: buttons || 0,
                movementX: dx || 0, movementY: dy || 0 }, true);
            for (var i = 0; i < ls.length; i++) {
                try { ls[i].fn.call(ls[i].target, fake); n++; }
                catch (err) {
                    if (isDeadClosure(err)) { ls.splice(i, 1); i--; continue; }
                    trap("move", err);
                }
            }
            api.debug.taps++;
            return n;
        },
        button: function (type, b, x, y, id) {
            var ls = listeners[type] || [];
            var fake = makeFake({ type: type, pointerId: id || 880010, pointerType: "touch",
                clientX: x, clientY: y, button: b, buttons: type === "pointerdown" ? (b === 2 ? 2 : 1) : 0,
                movementX: 0, movementY: 0 }, true);
            for (var i = 0; i < ls.length; i++) {
                try { ls[i].fn.call(ls[i].target, fake); }
                catch (err) {
                    if (isDeadClosure(err)) { ls.splice(i, 1); i--; continue; }
                    trap(type, err);
                }
            }
            api.debug.taps++;
        },
        // 游戏是否已注册(桥可用)。
        ready: function () { return listeners.pointermove.length > 0; },
    };
    api.bridge = bridge;

    // 阻止浏览器手势(无论触摸层是否启用,这是游戏页,不是网页):
    //   - iOS Safari 的双指捏合缩放走私有 gesturestart 系事件,不拦住它
    //     页面就会像网页一样被双指缩放;只 preventDefault touch 事件拦不住;
    //   - 双击缩放、长按菜单、下拉刷新由 touch/gesture preventDefault 覆盖;
    //   事件仍会照常发给游戏的监听器,不影响输入。
    ["gesturestart", "gesturechange", "gestureend"].forEach(function (t) {
        RAW_ADD.call(document, t, function (e) { e.preventDefault(); }, { capture: true, passive: false });
    });
    ["touchstart", "touchmove", "touchend"].forEach(function (t) {
        RAW_ADD.call(document, t, function (e) {
            // 隐藏键盘媒介输入框上放行:拦了 preventDefault iOS 就不弹软键盘了;
            // v16 虚拟键盘面板内放行 touchmove:面板超高时才能自身滚动。
            if (e.cancelable && !(e.target && e.target.closest && e.target.closest("#hz-chatinput,#hz-keyspanel"))) e.preventDefault();
        }, { capture: true, passive: false });
    });
    RAW_ADD.call(document, "dblclick", function (e) { e.preventDefault(); }, { capture: true });
    RAW_ADD.call(document, "contextmenu", function (e) { e.preventDefault(); }, { capture: true });

    if (!enabled) return;

    // ================= MCPE 像素复古控件 =================
    var TAP_MS = 260;      // 轻点判定上限
    var HOLD_MS = 280;     // 长按开始挖掘
    var MOVE_PX = 14;      // 判定"没怎么动"的半径
    try { sens = Number(localStorage.getItem("hzSens")) || sens; } catch (e) {}
    function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

    var held = {};
    var KEYTEXT = { KeyW: "w", KeyA: "a", KeyS: "s", KeyD: "d", ControlLeft: "Control", ShiftLeft: "Shift", Space: " ", KeyE: "e", KeyT: "t", KeyQ: "q", Escape: "Escape", F5: "F5", Digit1: "1", Digit2: "2", Digit3: "3", Digit4: "4", Digit5: "5", Digit6: "6", Digit7: "7", Digit8: "8", Digit9: "9" };
    var KEYCODE = { KeyW: 87, KeyA: 65, KeyS: 83, KeyD: 68, ControlLeft: 17, ShiftLeft: 16, Space: 32, KeyE: 69, KeyT: 84, KeyQ: 81, Escape: 27, F5: 116, Digit1: 49, Digit2: 50, Digit3: 51, Digit4: 52, Digit5: 53, Digit6: 54, Digit7: 55, Digit8: 56, Digit9: 57 };
    // v16:全键盘键位(虚拟键盘面板用):字母/数字/符号/方向/F3/Tab 等。
    // winit 主要读 e.code(物理键位),keyCode 尽量给标准值兜底。
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").forEach(function (ch) {
        var code = "Key" + ch;
        KEYTEXT[code] = ch.toLowerCase();
        KEYCODE[code] = 65 + (ch.charCodeAt(0) - 65);
    });
    [["Digit0", "0", 48], ["Minus", "-", 189], ["Equal", "=", 187],
     ["Comma", ",", 188], ["Period", ".", 190], ["Slash", "/", 191],
     ["Semicolon", ";", 186], ["Quote", "'", 222], ["Backslash", "\\", 220],
     ["BracketLeft", "[", 219], ["BracketRight", "]", 221],
     ["Tab", "Tab", 9], ["Backspace", "Backspace", 8], ["Enter", "Enter", 13],
     ["ArrowUp", "ArrowUp", 38], ["ArrowDown", "ArrowDown", 40],
     ["ArrowLeft", "ArrowLeft", 37], ["ArrowRight", "ArrowRight", 39],
     ["F3", "F3", 114]]
        .forEach(function (e3) { KEYTEXT[e3[0]] = e3[1]; KEYCODE[e3[0]] = e3[2]; });
    function codeToKey(code) { return KEYTEXT[code] || ""; }

    // 键盘事件:派发到 canvas 且冒泡——winit 的 WindowEvent 键盘监听器挂在
    // canvas 上,DeviceEvent 键盘监听器挂在 window 上,冒泡两边都覆盖。
    function key(code, down) {
        var c = canvasEl();
        if (!c) return;
        try {
            c.dispatchEvent(new KeyboardEvent(down ? "keydown" : "keyup", {
                key: codeToKey(code), code: code, keyCode: KEYCODE[code] || 0, which: KEYCODE[code] || 0,
                bubbles: true, cancelable: true,
            }));
        } catch (err) {
            // 死监听器在冒泡路径上抛出(引擎拆除后的残留):吞掉,
            // 键盘事件不再把页面带崩;其余真错误照常冒给全局崩溃处理。
            if (isDeadClosure(err)) return;
            throw err;
        }
        if (down) held[code] = 1; else delete held[code];
        api.debug.keys++;
    }
    function press(code) { if (!held[code]) key(code, true); }
    function release(code) { if (held[code]) key(code, false); }
    function tap(code) { key(code, true); setTimeout(function () { key(code, false); }, 40); }

    function focusGame() {
        var c = canvasEl();
        if (!c) return;
        try {
            if (!c.hasAttribute("tabindex")) c.setAttribute("tabindex", "0");
            c.focus({ preventScroll: true });
            // iOS 焦点保险:winit 靠画布的 focus 事件置 has_focus,引擎的
            // 视角通道要求它;程序化 focus 在部分 iOS 版本不派发事件。
            if (document.activeElement !== c) c.dispatchEvent(new FocusEvent("focus"));
        } catch (e) {}
    }

    // ---------- MCPE 像素图标(box-shadow 像素画,不依赖字体) ----------
    function pixIcon(rows, px) {
        var shadows = [];
        for (var r = 0; r < rows.length; r++) {
            for (var c = 0; c < rows[r].length; c++) {
                var ch = rows[r].charAt(c);
                if (ch === ".") continue;
                var col = ch === "#" ? "rgba(255,255,255,.95)" : "rgba(160,160,160,.75)";
                shadows.push((c * px) + "px " + (r * px) + "px 0 0 " + col);
            }
        }
        var s = document.createElement("i");
        s.style.cssText = "position:absolute;width:" + px + "px;height:" + px + "px;" +
            "left:50%;top:50%;margin:" + (-px * 4) + "px 0 0 " + (-px * 4) + "px;" +
            "box-shadow:" + shadows.join(",");
        return s;
    }
    var ICONS = {
        jump: [
            "........",
            "...##...",
            "..####..",
            ".######.",
            "...##...",
            "...##...",
            "...##...",
            "........",
        ],
        sneak: [
            "........",
            "........",
            "...##...",
            "..####..",
            ".######.",
            "........",
            "...##...",
            "..####..",
        ],
        place: [
            "........",
            "...##...",
            "...##...",
            ".######.",
            ".######.",
            "...##...",
            "...##...",
            "........",
        ],
        break: [
            ".####...",
            "#....#..",
            ".....#..",
            "....#...",
            "...#....",
            "..#.....",
            ".#......",
            "##......",
        ],
        inv: [
            "########",
            "#.#.#.#.",
            "########",
            "#.#.#.#.",
            "########",
            "#.#.#.#.",
            "########",
            "........",
        ],
        chat: [
            ".######.",
            "#......#",
            "#.#.#..#",
            "#......#",
            ".######.",
            "..#.....",
            ".#......",
            "........",
        ],
        pause: [
            "........",
            ".##..##.",
            ".##..##.",
            ".##..##.",
            ".##..##.",
            ".##..##.",
            ".##..##.",
            "........",
        ],
        drop: [
            "..###...",
            "...#....",
            "...#....",
            ".######.",
            ".#....#.",
            ".#....#.",
            ".######.",
            "........",
        ],
        view: [
            "........",
            "..####..",
            ".#....#.",
            "#..##..#",
            "#..##..#",
            ".#....#.",
            "..####..",
            "........",
        ],
        sprint: [
            "........",
            "..#..#..",
            "...#..#.",
            "....#..#",
            "....#..#",
            "...#..#.",
            "..#..#..",
            "........",
        ],
        gear: [
            "..#..#..",
            ".######.",
            "...##...",
            "#.####.#",
            "#.####.#",
            "...##...",
            ".######.",
            "..#..#..",
        ],
        full: [
            "##....##",
            "##....##",
            "........",
            "........",
            "........",
            "........",
            "##....##",
            "##....##",
        ],
        kbd: [
            "........",
            ".######.",
            "#.#.#.#.",
            "#......#",
            "#.#.#.#.",
            ".######.",
            "..###...",
            "........",
        ],
        keys: [
            "........",
            "##.##.##",
            "##.##.##",
            "........",
            "##.##.##",
            "##.##.##",
            "...##...",
            "........",
        ],
    };
    var css = [
        "#hzui{--hzs:1;--hzop:.42;position:fixed;inset:0;pointer-events:none;z-index:2147483000;",
        "  -webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:rgba(0,0,0,0);",
        "  touch-action:none}",
        // 游戏画布禁用手势接管,否则拖动中浏览器会发 pointercancel 掐断输入。
        "canvas{touch-action:none}",
        ".hz-b{position:absolute;box-sizing:border-box;pointer-events:auto;",
        "  background:rgba(16,16,16,var(--hzop));border:2px solid rgba(255,255,255,.62);",
        "  border-radius:0;box-shadow:0 0 0 2px rgba(0,0,0,.28) inset}",
        ".hz-b.hz-on,.hz-b:active{background:rgba(255,255,255,.38)}",
        "#hz-stick{position:absolute;left:calc(18px*var(--hzs) + env(safe-area-inset-left));bottom:calc(18px*var(--hzs) + env(safe-area-inset-bottom));",
        "  width:calc(150px*var(--hzs));height:calc(150px*var(--hzs));border-radius:50%;",
        "  background:rgba(16,16,16,calc(var(--hzop)*.75));border:2px solid rgba(255,255,255,.45);",
        "  pointer-events:auto;touch-action:none}",
        "#hz-knob{position:absolute;left:50%;top:50%;width:calc(56px*var(--hzs));height:calc(56px*var(--hzs));",
        "  margin:calc(-28px*var(--hzs)) 0 0 calc(-28px*var(--hzs));background:rgba(255,255,255,.42);",
        "  border:2px solid rgba(255,255,255,.9);box-shadow:0 0 0 2px rgba(0,0,0,.30) inset;",
        "  transition:transform .04s linear}",
        // 右下双列:跳/潜行,挖/放,丢弃/视角(全部随 --hzs 放大)。
        "#hz-jump{right:calc(18px*var(--hzs) + env(safe-area-inset-right));bottom:calc(18px*var(--hzs) + env(safe-area-inset-bottom));width:calc(64px*var(--hzs));height:calc(64px*var(--hzs))}",
        "#hz-sneak{right:calc(94px*var(--hzs) + env(safe-area-inset-right));bottom:calc(18px*var(--hzs) + env(safe-area-inset-bottom));width:calc(52px*var(--hzs));height:calc(52px*var(--hzs))}",
        "#hz-break{right:calc(18px*var(--hzs) + env(safe-area-inset-right));bottom:calc(96px*var(--hzs) + env(safe-area-inset-bottom));width:calc(56px*var(--hzs));height:calc(56px*var(--hzs))}",
        "#hz-place{right:calc(94px*var(--hzs) + env(safe-area-inset-right));bottom:calc(96px*var(--hzs) + env(safe-area-inset-bottom));width:calc(56px*var(--hzs));height:calc(56px*var(--hzs))}",
        "#hz-drop{right:calc(162px*var(--hzs) + env(safe-area-inset-right));bottom:calc(18px*var(--hzs) + env(safe-area-inset-bottom));width:calc(46px*var(--hzs));height:calc(46px*var(--hzs))}",
        "#hz-view{right:calc(162px*var(--hzs) + env(safe-area-inset-right));bottom:calc(78px*var(--hzs) + env(safe-area-inset-bottom));width:calc(46px*var(--hzs));height:calc(46px*var(--hzs))}",
        // 背包:快捷栏上方居中(MCPE 在快捷栏右端,这里居中避免与右键簇相撞)。
        "#hz-inv{left:50%;transform:translateX(-50%);bottom:calc(46px + env(safe-area-inset-bottom) + 7.5vh);width:calc(46px*var(--hzs));height:calc(46px*var(--hzs))}",
        // 顶部:左上暂停+聊天+输入法;右上疾跑/全屏/设置。
        "#hz-pause{left:calc(8px*var(--hzs) + env(safe-area-inset-left));top:calc(8px*var(--hzs) + env(safe-area-inset-top));width:calc(40px*var(--hzs));height:calc(40px*var(--hzs))}",
        "#hz-chat{left:calc(64px*var(--hzs) + env(safe-area-inset-left));top:calc(8px*var(--hzs) + env(safe-area-inset-top));width:calc(40px*var(--hzs));height:calc(40px*var(--hzs))}",
        "#hz-kbd{left:calc(120px*var(--hzs) + env(safe-area-inset-left));top:calc(8px*var(--hzs) + env(safe-area-inset-top));width:calc(40px*var(--hzs));height:calc(40px*var(--hzs))}",
        // v16:虚拟键盘面板开关(顶栏,输入法按钮右侧)。
        "#hz-keys{left:calc(176px*var(--hzs) + env(safe-area-inset-left));top:calc(8px*var(--hzs) + env(safe-area-inset-top));width:calc(40px*var(--hzs));height:calc(40px*var(--hzs))}",
        // v16:虚拟键盘面板(Pojav 风格):底部剪贴板上方,13 列网格,
        // 高度随 --hzs;超高时可滚动(touchmove 放行,见下方全局拦截)。
        "#hz-keyspanel{position:absolute;left:50%;transform:translateX(-50%);",
        "  bottom:calc(120px*var(--hzs) + env(safe-area-inset-bottom));",
        "  width:min(94vw,560px);max-height:44vh;overflow-y:auto;overscroll-behavior:contain;",
        "  display:none;pointer-events:auto;z-index:2;padding:6px;box-sizing:border-box;",
        "  background:rgba(12,12,14,.92);border:2px solid rgba(255,255,255,.6);",
        "  box-shadow:0 0 0 2px rgba(0,0,0,.4)}",
        "#hz-keyspanel .hz-krow{display:grid;grid-template-columns:repeat(13,1fr);gap:3px;margin:3px 0}",
        "#hz-keyspanel .hz-key{pointer-events:auto;box-sizing:border-box;height:calc(34px*var(--hzs));",
        "  display:flex;align-items:center;justify-content:center;",
        "  background:rgba(16,16,16,.6);border:2px solid rgba(255,255,255,.5);color:#fff;",
        "  font:600 calc(11px*var(--hzs))/1 system-ui,sans-serif;white-space:nowrap;overflow:hidden;",
        "  -webkit-tap-highlight-color:rgba(0,0,0,0);user-select:none;-webkit-user-select:none}",
        "#hz-keyspanel .hz-key.hz-on,#hz-keyspanel .hz-key:active{background:rgba(255,255,255,.38)}",
        "#hz-keyspanel .hz-key.hz-wide{grid-column:span 2}",
        "#hz-keyspanel .hz-key.hz-fn{font-size:calc(9px*var(--hzs))}",
        "#hz-sprint{right:calc(8px*var(--hzs) + env(safe-area-inset-right));top:calc(64px*var(--hzs) + env(safe-area-inset-top));width:calc(44px*var(--hzs));height:calc(44px*var(--hzs))}",
        "#hz-full{right:calc(8px*var(--hzs) + env(safe-area-inset-right));top:calc(8px*var(--hzs) + env(safe-area-inset-top));width:calc(40px*var(--hzs));height:calc(40px*var(--hzs))}",
        "#hz-gear{right:calc(64px*var(--hzs) + env(safe-area-inset-right));top:calc(8px*var(--hzs) + env(safe-area-inset-top));width:calc(40px*var(--hzs));height:calc(40px*var(--hzs))}",
        // v15:隐藏的键盘媒介输入框(1px 透明,不可见、不可点)。软键盘由
        // 它唤起,游戏自己的聊天行/输入框就是显示层,页面不再叠加输入条。
        // font-size:16px 防 iOS 聚焦自动放大;opacity:0 不拦焦点、不拦键盘。
        "#hz-chatinput{position:fixed;left:0;bottom:0;width:1px;height:1px;opacity:0;",
        "  border:0;padding:0;margin:0;background:transparent;color:transparent;",
        "  caret-color:transparent;font-size:16px;pointer-events:none;z-index:1;",
        "  -webkit-appearance:none;appearance:none}",
        "#hz-toast{position:absolute;left:50%;top:calc(120px + env(safe-area-inset-top));transform:translateX(-50%);",
        "  max-width:86vw;color:#fff;font:600 13px/1.5 system-ui,sans-serif;text-align:center;",
        "  background:rgba(12,12,14,.88);border:2px solid rgba(255,255,255,.55);padding:8px 12px;",
        "  display:none;pointer-events:none;z-index:3}",
        // 设置面板。
        "#hz-panel{position:absolute;left:50%;top:calc(58px + env(safe-area-inset-top));transform:translateX(-50%);",
        "  width:min(420px,86vw);background:rgba(12,12,14,.92);border:2px solid rgba(255,255,255,.6);",
        "  box-shadow:0 0 0 2px rgba(0,0,0,.4);padding:10px 12px 12px;display:none;pointer-events:auto}",
        "#hz-panel hz-row,#hz-panel .hz-row{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:8px 0}",
        "#hz-panel .hz-lab{color:#eee;font:600 13px/1.4 system-ui,sans-serif;white-space:nowrap}",
        "#hz-panel .hz-opts{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}",
        "#hz-panel .hz-opt{pointer-events:auto;background:rgba(255,255,255,.08);border:2px solid rgba(255,255,255,.4);",
        "  color:#fff;font:600 12px/1.3 system-ui,sans-serif;padding:6px 10px;min-width:44px;text-align:center}",
        "#hz-panel .hz-opt.hz-on{background:rgba(255,255,255,.34)}",
        "#hz-sens-ind{position:absolute;left:50%;top:calc(46px + env(safe-area-inset-top));transform:translateX(-50%);color:#fff;font:600 12px/1 system-ui,sans-serif;background:rgba(12,12,14,.7);border:2px solid rgba(255,255,255,.5);padding:4px 8px;display:none;pointer-events:none;z-index:2}",
        // 左手模式:整体镜像。
        "#hzui.hz-lefty #hz-stick{left:auto;right:calc(18px*var(--hzs) + env(safe-area-inset-right))}",
        "#hzui.hz-lefty #hz-jump{right:auto;left:calc(18px*var(--hzs) + env(safe-area-inset-left))}",
        "#hzui.hz-lefty #hz-sneak{right:auto;left:calc(94px*var(--hzs) + env(safe-area-inset-left))}",
        "#hzui.hz-lefty #hz-break{right:auto;left:calc(18px*var(--hzs) + env(safe-area-inset-left))}",
        "#hzui.hz-lefty #hz-place{right:auto;left:calc(94px*var(--hzs) + env(safe-area-inset-left))}",
        "#hzui.hz-lefty #hz-drop{right:auto;left:calc(162px*var(--hzs) + env(safe-area-inset-left))}",
        "#hzui.hz-lefty #hz-view{right:auto;left:calc(162px*var(--hzs) + env(safe-area-inset-left))}",
        "#hzui.hz-lefty #hz-pause{left:auto;right:calc(8px*var(--hzs) + env(safe-area-inset-right));top:calc(8px*var(--hzs) + env(safe-area-inset-top))}",
        "#hzui.hz-lefty #hz-chat{left:auto;right:calc(64px*var(--hzs) + env(safe-area-inset-right));top:calc(8px*var(--hzs) + env(safe-area-inset-top))}",
        "#hzui.hz-lefty #hz-kbd{left:auto;right:calc(120px*var(--hzs) + env(safe-area-inset-right));top:calc(8px*var(--hzs) + env(safe-area-inset-top))}",
        "#hzui.hz-lefty #hz-keys{left:auto;right:calc(176px*var(--hzs) + env(safe-area-inset-right));top:calc(8px*var(--hzs) + env(safe-area-inset-top))}",
        "#hzui.hz-lefty #hz-sprint{right:auto;left:calc(8px*var(--hzs) + env(safe-area-inset-left));top:calc(64px*var(--hzs) + env(safe-area-inset-top))}",
        "#hzui.hz-lefty #hz-full{right:auto;left:calc(8px*var(--hzs) + env(safe-area-inset-left));top:calc(8px*var(--hzs) + env(safe-area-inset-top))}",
        "#hzui.hz-lefty #hz-gear{right:auto;left:calc(64px*var(--hzs) + env(safe-area-inset-left));top:calc(8px*var(--hzs) + env(safe-area-inset-top))}",
        "@media (orientation:portrait){",
        "  #hz-break{bottom:calc(170px*var(--hzs) + env(safe-area-inset-bottom))}",
        "  #hz-place{right:calc(94px*var(--hzs) + env(safe-area-inset-right));bottom:calc(170px*var(--hzs) + env(safe-area-inset-bottom))}",
        "  #hz-drop{bottom:calc(96px*var(--hzs) + env(safe-area-inset-bottom))}",
        "  #hz-view{bottom:calc(160px*var(--hzs) + env(safe-area-inset-bottom))}",
        "}",
    ].join("");
    var ui = document.createElement("div");
    ui.id = "hzui";
    ui.style.cssText = "display:none";
    ui.innerHTML =
        '<div id="hz-stick"><div id="hz-knob"></div></div>' +
        '<div id="hz-jump" class="hz-b"></div>' +
        '<div id="hz-sneak" class="hz-b"></div>' +
        '<div id="hz-break" class="hz-b"></div>' +
        '<div id="hz-place" class="hz-b"></div>' +
        '<div id="hz-drop" class="hz-b"></div>' +
        '<div id="hz-view" class="hz-b"></div>' +
        '<div id="hz-inv" class="hz-b"></div>' +
        '<div id="hz-pause" class="hz-b"></div>' +
        '<div id="hz-chat" class="hz-b"></div>' +
        '<div id="hz-kbd" class="hz-b"></div>' +
        '<div id="hz-keys" class="hz-b"></div>' +
        '<div id="hz-sprint" class="hz-b"></div>' +
        '<div id="hz-full" class="hz-b"></div>' +
        '<div id="hz-gear" class="hz-b"></div>' +
        '<input id="hz-chatinput" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="send">' +
        '<div id="hz-toast"></div>' +
        '<div id="hz-keyspanel"></div>' +
        '<div id="hz-panel">' +
        '  <div class="hz-row"><span class="hz-lab">控件大小</span><span class="hz-opts" data-set="scale">' +
        '    <span class="hz-opt" data-v="0.85">小</span><span class="hz-opt" data-v="1">标准</span>' +
        '    <span class="hz-opt" data-v="1.2">大</span><span class="hz-opt" data-v="1.45">特大</span></span></div>' +
        '  <div class="hz-row"><span class="hz-lab">控件不透明度</span><span class="hz-opts" data-set="opacity">' +
        '    <span class="hz-opt" data-v="0.28">淡</span><span class="hz-opt" data-v="0.42">中</span>' +
        '    <span class="hz-opt" data-v="0.58">浓</span></span></div>' +
        '  <div class="hz-row"><span class="hz-lab">左手模式(镜像布局)</span><span class="hz-opts" data-set="lefty">' +
        '    <span class="hz-opt" data-v="0">右手</span><span class="hz-opt" data-v="1">左手</span></span></div>' +
        '  <div class="hz-row"><span class="hz-lab">视角灵敏度</span><span class="hz-opts" data-set="sens">' +
        '    <span class="hz-opt" data-v="0.5">0.5×</span><span class="hz-opt" data-v="1">1×</span>' +
        '    <span class="hz-opt" data-v="1.5">1.5×</span><span class="hz-opt" data-v="2">2×</span></span></div>' +
        '</div>';
    var style = document.createElement("style");
    style.textContent = css;
    document.head.appendChild(style);
    (document.body || document.documentElement).appendChild(ui);
    [["hz-jump", "jump"], ["hz-sneak", "sneak"], ["hz-break", "break"], ["hz-place", "place"],
     ["hz-drop", "drop"], ["hz-view", "view"], ["hz-inv", "inv"], ["hz-pause", "pause"],
     ["hz-chat", "chat"], ["hz-kbd", "kbd"], ["hz-keys", "keys"], ["hz-sprint", "sprint"], ["hz-full", "full"], ["hz-gear", "gear"]]
        .forEach(function (p) {
            var el = document.getElementById(p[0]);
            if (el) el.appendChild(pixIcon(ICONS[p[1]], 3));
        });
    // v16:虚拟键盘面板内容 —— 功能行/数字行/QWERTY 三排。data-code 是
    // 发给游戏的 KeyboardEvent.code(与桌面物理键一致),标签尽量短。
    (function buildKeysPanel() {
        var panel = document.getElementById("hz-keyspanel");
        if (!panel) return;
        var rows = [
            [["Esc", "Escape"], ["Tab", "Tab", 1], ["Ctrl", "ControlLeft", 1], ["Shift", "ShiftLeft", 1],
             ["F3", "F3"], ["F5", "F5"], ["\u232b", "Backspace", 1], ["\u21b5", "Enter", 1],
             ["\u2190", "ArrowLeft"], ["\u2191", "ArrowUp"], ["\u2193", "ArrowDown"], ["\u2192", "ArrowRight"]],
            [["1", "Digit1"], ["2", "Digit2"], ["3", "Digit3"], ["4", "Digit4"], ["5", "Digit5"],
             ["6", "Digit6"], ["7", "Digit7"], ["8", "Digit8"], ["9", "Digit9"], ["0", "Digit0"],
             ["-", "Minus"], ["=", "Equal"], ["/", "Slash"]],
            [["Q", "KeyQ"], ["W", "KeyW"], ["E", "KeyE"], ["R", "KeyR"], ["T", "KeyT"], ["Y", "KeyY"],
             ["U", "KeyU"], ["I", "KeyI"], ["O", "KeyO"], ["P", "KeyP"]],
            [["A", "KeyA"], ["S", "KeyS"], ["D", "KeyD"], ["F", "KeyF"], ["G", "KeyG"], ["H", "KeyH"],
             ["J", "KeyJ"], ["K", "KeyK"], ["L", "KeyL"]],
            [["Z", "KeyZ"], ["X", "KeyX"], ["C", "KeyC"], ["V", "KeyV"], ["B", "KeyB"], ["N", "KeyN"],
             ["M", "KeyM"], [",", "Comma"], [".", "Period"]],
        ];
        rows.forEach(function (row) {
            var div = document.createElement("div");
            div.className = "hz-krow";
            row.forEach(function (k) {
                var b = document.createElement("div");
                b.className = "hz-key" + (k[2] ? " hz-wide" : "");
                b.textContent = k[0];
                b.setAttribute("data-code", k[1]);
                div.appendChild(b);
            });
            panel.appendChild(div);
        });
    })();
    var showTimer = setInterval(function () {
        if (canvasEl()) { ui.style.display = ""; applyScale(); clearInterval(showTimer); }
    }, 500);
    setTimeout(function () { clearInterval(showTimer); }, 120000);

    // ---------- 尺寸缩放(大屏适配核心) ----------
    // --hzs = 屏幕短边基准 × 用户倍率:iPad 短边 ≥768 → 约 1.8 倍起步,
    // 手机短边 ~390 → 1.0 倍。设置面板可再调,存 localStorage。
    var userScale = Number(localStorage.getItem("hzUiScale")) || 1;
    var opacity = Number(localStorage.getItem("hzOpacity")) || 0.42;
    if (localStorage.getItem("hzLefty") === "1") ui.classList.add("hz-lefty");
    var sensIndTimer = null;
    function showSensInd() {
        var ind = document.getElementById("hz-sens-ind");
        if (!ind) return;
        ind.textContent = "灵敏度 " + sens + "×";
        ind.style.display = "block";
        clearTimeout(sensIndTimer);
        sensIndTimer = setTimeout(function () { ind.style.display = "none"; }, 1400);
    }
    ui.style.setProperty("--hzop", String(opacity));
    function applyScale() {
        var base = clamp(Math.min(innerWidth, innerHeight) / 420, 0.9, 2.4);
        ui.style.setProperty("--hzs", String(Math.round(base * userScale * 100) / 100));
        markOpts();
    }
    function markOpts() {
        ui.querySelectorAll(".hz-opt").forEach(function (o) {
            var set = o.parentElement.getAttribute("data-set");
            var v = o.getAttribute("data-v");
            var on = set === "scale" ? Number(v) === userScale
                : set === "opacity" ? Number(v) === opacity
                : set === "sens" ? Number(v) === sens
                : (localStorage.getItem("hzLefty") === "1" ? Number(v) === 1 : Number(v) === 0);
            o.classList[on ? "add" : "remove"]("hz-on");
        });
    }
    window.addEventListener("resize", applyScale);
    applyScale();
    // 设置面板的选项点按在 onDown 的窗口捕获层统一处理(见上),这里不再
    // 另挂监听:窗口层一旦 stopPropagation,元素层永远收不到。

    function rect(id) {
        var el = document.getElementById(id);
        return el ? el.getBoundingClientRect() : null;
    }
    function fx(id, on) {
        var el = document.getElementById(id);
        if (el) el.classList[on ? "add" : "remove"]("hz-on");
    }
    function inRect(r, x, y, pad) {
        return r && x >= r.left - (pad || 0) && x <= r.right + (pad || 0) &&
            y >= r.top - (pad || 0) && y <= r.bottom + (pad || 0);
    }
    // 快捷栏槽位:游戏按 gui_scale_for(hud.rs:auto=保持 320x240 的最大整数
    // 缩放,不降档)把 182px 宽的槽条画在底部居中,高 22px。按同款公式算。
    function guiScale() {
        var w = innerWidth, h = innerHeight, s = 1;
        while (Math.floor(w / (s + 1)) >= 320 && Math.floor(h / (s + 1)) >= 240) s++;
        return s;
    }
    function hotbarSlot(x, y) {
        var s = guiScale(), w = innerWidth, h = innerHeight;
        var bw = 182 * s, x0 = (w - bw) / 2;
        if (y < h - 26 * s) return 0;                 // 槽条 22px + 余量
        if (x < x0 - 4 || x > x0 + bw + 4) return 0;
        return clamp(Math.floor((x - x0) / (bw / 9)) + 1, 1, 9);
    }

    // ---------- 手指路由 ----------
    // 固定按钮/摇杆/快捷栏:touch.js 独占(掐断传播,不进游戏)。
    // 世界/菜单区域:手势状态机(游戏内=虚拟/真锁)或菜单透传(其余)。
    var fingers = {};
    var stickId = null;
    var stickDyn = null;   // 动态摇杆原点(游戏内左半屏按下时生成)
    var sneakOn = false;
    var sprintToggle = false, sprintStick = false, sprintOn = false;
    var mining = false;    // 手势长按挖掘(左键)状态

    function applySprint() {
        var want = sprintToggle || sprintStick;
        if (want && !sprintOn) { press("ControlLeft"); sprintOn = true; }
        else if (!want && sprintOn) { release("ControlLeft"); sprintOn = false; }
    }

    // 摇杆原点:动态原点优先,否则固定基座中心。
    function stickBase() {
        if (stickDyn) return stickDyn;
        var r = rect("hz-stick");
        return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2, R: r.width / 2 } : null;
    }
    var knob = null;
    var stickKeys = { KeyW: 0, KeyS: 0, KeyA: 0, KeyD: 0 };
    function stickMove(x, y) {
        var b = stickBase();
        if (!b) return;
        var dx = (x - b.x) / b.R, dy = (y - b.y) / b.R;
        var len = Math.sqrt(dx * dx + dy * dy);
        if (len > 1) { dx /= len; dy /= len; }
        if (!knob) knob = document.getElementById("hz-knob");
        if (knob) knob.style.transform = "translate(" + (dx * b.R * 0.5) + "px," + (dy * b.R * 0.5) + "px)";
        var TH = 0.34;
        var want = {
            KeyW: dy < -TH, KeyS: dy > TH, KeyA: dx < -TH, KeyD: dx > TH,
        };
        for (var k in want) {
            if (want[k] && !stickKeys[k]) { press(k); stickKeys[k] = 1; }
            else if (!want[k] && stickKeys[k]) { release(k); stickKeys[k] = 0; }
        }
        sprintStick = len > 0.94;   // 推到外沿 = 疾跑(MCPE 同款)
        applySprint();
    }
    function stickEnd() {
        for (var k in stickKeys) {
            if (stickKeys[k]) { release(k); stickKeys[k] = 0; }
        }
        sprintStick = false;
        applySprint();
        if (knob) knob.style.transform = "";
        if (stickDyn) {
            stickDyn = null;
            var el = document.getElementById("hz-stick");
            if (el) { el.style.left = ""; el.style.top = ""; el.style.bottom = ""; el.classList.remove("hz-dyn"); }
        }
    }

    // 长按挖掘:开始(左键按下)。
    function startMine(x, y) {
        if (mining) return;
        mining = true;
        if (bridge.ready()) bridge.button("pointerdown", 0, x, y, 880010);
    }
    function stopMine(x, y) {
        if (!mining) return;
        mining = false;
        if (bridge.ready()) bridge.button("pointerup", 0, x, y, 880010);
    }
    // 轻点放置:右键按下→80ms 后抬起。
    var placeTimers = [];
    function tapPlace(x, y) {
        if (!bridge.ready()) return;
        bridge.button("pointerdown", 2, x, y, 880011);
        placeTimers.push(setTimeout(function () {
            bridge.button("pointerup", 2, x, y, 880011);
        }, 80));
    }

    // ---------- 提示条与聊天输入条 ----------
    var toastTimer = null;
    function toast(msg) {
        var t = document.getElementById("hz-toast");
        if (!t) return;
        t.textContent = msg;
        t.style.display = "block";
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { t.style.display = "none"; }, 3200);
    }
    // 游戏聊天靠键盘事件收文字(触屏没键盘)。v14 输入链路:实时差量发送 ——
    // 输入框 input 事件时把相对上次已发送内容的增减逐字符打进游戏(删字发
    // Backspace);IME 组合中(isComposing)不发,compositionend 提交后把整段
    // 候选词一次送入 —— 拼音过程游戏里不会看到字母,与桌面 IME 行为一致。
    // 模式:"chat"=聊天按钮(先 KeyT 开游戏聊天屏);"kbd"=输入法按钮
    // (游戏内也先 KeyT 防字母误触动作键;菜单里直接往焦点输入框打字)。
    // v15 提交 = 软键盘自己的 回车/发送 键;取消 = 用户收起键盘(blur)
    // 或打字时点屏幕任意处,发 Escape 关掉游戏聊天屏。
    var chatMode = null;
    var sentLen = 0;          // 已打进游戏的字符数(差量游标)
    var kbdToastShown = false;
    function typeKey(c, key, code, kc) {
        try {
            c.dispatchEvent(new KeyboardEvent("keydown", { key: key, code: code, keyCode: kc, which: kc, bubbles: true, cancelable: true }));
            c.dispatchEvent(new KeyboardEvent("keyup", { key: key, code: code, keyCode: kc, which: kc, bubbles: true, cancelable: true }));
        } catch (err) {
            if (isDeadClosure(err)) return;
            throw err;
        }
    }
    function sendDelta(e) {
        var inp = document.getElementById("hz-chatinput");
        if (!inp || chatMode == null) return;
        // IME 组合中的 input 事件(e.isComposing=true)跳过:拼音字母不能进游戏;
        // compositionend 的 e.isComposing=false,整段候选词在这里一次送入。
        if (e && e.isComposing) return;
        var c = canvasEl();
        if (!c) { sentLen = 0; return; }
        var text = inp.value;
        var i;
        if (text.length < sentLen) {
            for (i = 0; i < sentLen - text.length; i++) typeKey(c, "Backspace", "Backspace", 8);
        } else if (text.length > sentLen) {
            for (i = sentLen; i < text.length; i++) typeKey(c, text.charAt(i), "", 0);
        }
        sentLen = text.length;
    }
    function chatSend() {
        sendDelta();   // 冲刷可能还没发的差量(个别 WebKit 的 compositionend 时序)
        closeChatbar(true);
        var c = canvasEl();
        if (c) typeKey(c, "Enter", "Enter", 13);
    }
    function closeChatbar(sent) {
        chatMode = null;           // 先清状态:随后 blur 不再二次收摊
        sentLen = 0;
        var inp = document.getElementById("hz-chatinput");
        if (inp) {
            inp.value = "";
            try { inp.blur(); } catch (e) {}   // 收起软键盘(若还开着)
        }
        focusGame();
        if (!sent) tap("Escape");   // 关掉游戏里已打开的聊天屏/输入屏
    }
    function openChatbar(mode) {
        var inp = document.getElementById("hz-chatinput");
        if (!inp) return;
        chatMode = mode;
        sentLen = 0;
        releaseAll();               // 松开移动/挖掘,别让走跑卡键
        if (!inp.dataset.hzLive) {  // 实时输入监听只挂一次
            inp.dataset.hzLive = "1";
            inp.addEventListener("input", sendDelta);
            inp.addEventListener("compositionend", sendDelta);
            // 软键盘的 回车/发送 键 = 确认:冲刷差量、Enter 进游戏、收键盘。
            inp.addEventListener("keydown", function (ev) {
                if (ev.key === "Enter" || ev.keyCode === 13) {
                    ev.preventDefault();
                    chatSend();
                }
            });
            // 键盘被用户手动收起(没按回车):静默收摊;Escape 关掉游戏
            // 聊天屏。chatSend 路径已先置 chatMode=null,不会走到这里。
            inp.addEventListener("blur", function () {
                if (chatMode != null) closeChatbar(false);
            });
        }
        inp.value = "";
        // iOS/Android 只在用户手势里 focus 可编辑元素才弹软键盘:这里
        // 本身就在 pointerdown 手势里,同步先聚焦;60ms 后再补一刀,
        // 兜住被引擎/其他代码抢走的焦点(部分 WebKit 手势窗口更宽)。
        try { inp.focus({ preventScroll: true }); } catch (e) {}
        setTimeout(function () {
            try { if (chatMode != null && document.activeElement !== inp) inp.focus({ preventScroll: true }); } catch (e) {}
        }, 60);
        if (mode === "kbd" && !kbdToastShown) {
            kbdToastShown = true;
            toast("键盘已打开:输入实时进游戏;回车键发送");
        }
    }

    // 世界手势状态机的一个手指。
    function worldDown(f, x, y) {
        f.x0 = x; f.y0 = y; f.t0 = Date.now(); f.moved = false; f.mining = false;
        // 游戏内:掐断真实触摸,一切经桥。左半屏 = 动态摇杆(MCPE)。
        if (isGameplay()) {
            f.gesture = true;
            if (x < innerWidth * (ui.classList.contains("hz-lefty") ? 0.55 : 0.45) && stickId === null) {
                f.role = "stick";
                stickId = f.id;
                var s = Math.max(140, 150 * (Number(ui.style.getPropertyValue("--hzs")) || 1));
                stickDyn = { x: x, y: y, R: s / 2 };
                var el = document.getElementById("hz-stick");
                if (el) {
                    el.style.left = (x - s / 2) + "px";
                    el.style.top = (y - s / 2) + "px";
                    el.style.bottom = "auto";
                    el.classList.add("hz-dyn");
                }
                stickMove(x, y);
                return;
            }
            f.holdTimer = setTimeout(function () {
                if (fingers[f.id] === f && !f.moved) {
                    f.mining = true;
                    startMine(f.lastX != null ? f.lastX : x, f.lastY != null ? f.lastY : y);
                }
            }, HOLD_MS);
            return;
        }
        // 菜单:光标预定位 + 真实事件透传。v8 不在菜单里长按挖掘了:游戏内
        // 判定已经可靠(虚拟锁),菜单里的长按只会造成误点。
        if (bridge.ready()) bridge.move(x, y, 0, 0, 0);
    }

    function worldMove(f, x, y) {
        api.debug.wmEntry = (api.debug.wmEntry || 0) + 1;
        f.lastX = x; f.lastY = y;
        if (Math.abs(x - f.x0) > MOVE_PX || Math.abs(y - f.y0) > MOVE_PX) f.moved = true;
        // 纯视角:buttons=0 + 真实增量(引擎只认 MouseMotion 的 movementX/Y)。
        var dx = x - (f.moveX != null ? f.moveX : x), dy = y - (f.moveY != null ? f.moveY : y);
        f.moveX = x; f.moveY = y;
        if (f.gesture && bridge.ready()) bridge.move(x, y, 0, dx * sens, dy * sens);
        else if (f.role === "world") {
            api.debug.worldMoves = (api.debug.worldMoves || 0) + 1;
            // v16:菜单/界面(背包、创造物品列表、设置页)单指拖动 = 滚轮。
            // 游戏列表只吃 winit 挂在画布上的 wheel 监听,触屏拖动此前只是
            // 移动鼠标光标,列表滚不动;把拖动增量折算成"行"(deltaMode=1,
            // 约 34px 一行,与桌面滚轮一格同量级)合成 WheelEvent 发给画布。
            // 游戏内(f.gesture)绝不发:那里拖动=转视角。不拿 bridge.ready()
            // 当门槛:引擎换屏时会整套拆装指针监听器,滚轮监听是独立的,
            // 没有指针监听≠没有滚轮监听,发给无人听就当无操作,无害。
            f.accX = (f.accX || 0) + dx;
            f.accY = (f.accY || 0) + dy;
            var LINE = 34;
            if (Math.abs(f.accX) >= LINE || Math.abs(f.accY) >= LINE) {
                var c = canvasEl();
                var wx = f.accX / LINE, wy = f.accY / LINE;   // 行数(带小数,平滑跟手)
                f.accX = 0; f.accY = 0;
                api.debug.wheels = (api.debug.wheels || 0) + 1;
                if (c) {
                    try {
                        c.dispatchEvent(new WheelEvent("wheel", {
                            deltaX: wx, deltaY: wy, deltaZ: 0,
                            deltaMode: 1,   // DOM_DELTA_LINE → winit LineDelta
                            clientX: x, clientY: y, bubbles: true, cancelable: true,
                        }));
                    } catch (err) {
                        if (!isDeadClosure(err)) throw err;
                    }
                }
            }
        }
    }

    function worldUp(f, x, y) {
        if (f.holdTimer) { clearTimeout(f.holdTimer); f.holdTimer = null; }
        var dt = Date.now() - f.t0;
        if (f.mining) {
            stopMine(x, y);
        } else if (f.gesture) {
            // 游戏内轻点 = 放置/交互;拖动 = 只转视角,松手无操作。
            if (dt < TAP_MS && !f.moved) tapPlace(x, y);
        }
        // 菜单轻点:真实按下/抬起已透传,无需处理。
    }

    function fingerDown(f, x, y) {
        switch (f.role) {
            case "jump": press("Space"); fx("hz-jump", true); break;
            case "sneak":
                sneakOn = !sneakOn;
                var el = document.getElementById("hz-sneak");
                if (el) el.classList.toggle("hz-on", sneakOn);
                if (sneakOn) press("ShiftLeft"); else release("ShiftLeft");
                break;
            case "break":
                fx("hz-break", true);
                startMine(x, y);
                break;
            case "place":
                fx("hz-place", true);
                if (bridge.ready()) bridge.button("pointerdown", 2, x, y, 880011);
                break;
            case "inv": tap("KeyE"); break;
            case "chat":
                if (isGameplay()) { tap("KeyT"); openChatbar("chat"); }
                else tap("KeyT");
                break;
            case "kbd":
                // 输入法按钮:游戏内先开聊天屏(防字母误触动作键),菜单里
                // 直接开键盘,实时打进游戏焦点输入框(世界名/服务器地址等)。
                if (isGameplay()) tap("KeyT");
                openChatbar("kbd");
                break;
            case "pause": tap("Escape"); break;
            case "drop": tap("KeyQ"); break;
            case "view": tap("F5"); break;
            case "keys":
                // v16:虚拟键盘面板开关(点开/合上)。展开时松开移动/挖掘,
                // 避免按键时角色还在跑跳;焦点始终留给游戏。
                var kp2 = document.getElementById("hz-keyspanel");
                if (kp2) {
                    var opening = kp2.style.display !== "block";
                    if (opening) releaseAll();
                    kp2.style.display = opening ? "block" : "none";
                }
                break;
            case "sprint":
                sprintToggle = !sprintToggle;
                fx("hz-sprint", sprintToggle);
                applySprint();
                break;
            case "full": {
                var de = document.documentElement;
                try {
                    if (document.fullscreenElement || document.webkitFullscreenElement) {
                        if (document.exitFullscreen) document.exitFullscreen();
                        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
                    } else if (de.requestFullscreen) {
                        var rr = de.requestFullscreen();
                        if (rr && rr.catch) rr.catch(function () { toast("此浏览器拒绝了全屏请求"); });
                    } else if (de.webkitRequestFullscreen) {
                        de.webkitRequestFullscreen();
                    } else {
                        // iPhone 版 Safari 从来没有全屏 API:给提示,不再静默无效。
                        toast("iPhone 版 Safari 不支持全屏:可把网页加到主屏幕再打开");
                    }
                } catch (e2) { toast("全屏请求失败"); }
                break;
            }
            case "gear": {
                var p = document.getElementById("hz-panel");
                if (p) p.style.display = p.style.display === "block" ? "none" : "block";
                break;
            }
        }
    }

    function onDown(e) {
        if (e.pointerType !== "touch") return;
        api.debug.downSeen = (api.debug.downSeen || 0) + 1;
        var x = e.clientX, y = e.clientY;
        // 0a) 音频悬浮按钮/提示条(audio.js 的自救入口):原样放行,别当
        //     游戏手势吃掉(游戏内的触摸会被这里拦截以免"一直左键")。
        if (e.target && e.target.closest && e.target.closest("#hz-snd,#hz-sndhint")) return;
        // 0) 设置面板:面板内的点按在这里直接处理(窗口捕获层不拦截就无法
        //    再传给面板,选项点按必须同层吃掉);面板外的点按先关面板。
        var panel = document.getElementById("hz-panel");
        var panelOpen = panel && panel.style.display === "block";
        if (panelOpen && inRect(rect("hz-panel"), x, y, 8)) {
            e.preventDefault();
            e.stopPropagation();
            var t = e.target;
            if (t && t.classList && t.classList.contains("hz-opt")) {
                var set = t.parentElement.getAttribute("data-set");
                var v = Number(t.getAttribute("data-v"));
                if (set === "scale") { userScale = v; localStorage.setItem("hzUiScale", String(v)); applyScale(); }
                else if (set === "opacity") { opacity = v; localStorage.setItem("hzOpacity", String(v)); ui.style.setProperty("--hzop", String(v)); }
                else if (set === "lefty") { ui.classList[v === 1 ? "add" : "remove"]("hz-lefty"); localStorage.setItem("hzLefty", v === 1 ? "1" : "0"); }
                else if (set === "sens") { sens = v; try { localStorage.setItem("hzSens", String(v)); } catch (e) {} showSensInd(); }
                markOpts();
            }
            return;
        }
        if (panelOpen) panel.style.display = "none";
        // 0b-2) v16 虚拟键盘面板:展开时,面板内点按=按一下那个键(按下即
        //      发 keydown+keyup);面板外点按先合上面板,再继续正常路由。
        //      点在面板开关按钮上则不在这里处理,放行给按钮分支去切换
        //      (否则会"合上又立刻展开"永远关不掉)。
        var kpanel = document.getElementById("hz-keyspanel");
        if (kpanel && kpanel.style.display === "block" && !inRect(rect("hz-keys"), x, y, 12)) {
            if (inRect(rect("hz-keyspanel"), x, y, 8)) {
                e.preventDefault();
                e.stopPropagation();
                fingers[e.pointerId] = { role: "keyspan", id: e.pointerId };
                var keyEl = (e.target && e.target.closest && e.target.closest(".hz-key")) || null;
                if (!keyEl) {
                    var under = document.elementFromPoint(x, y);
                    if (under && under.closest) keyEl = under.closest(".hz-key");
                }
                if (keyEl && keyEl.getAttribute("data-code")) {
                    tap(keyEl.getAttribute("data-code"));
                    keyEl.classList.add("hz-on");
                    (function (el) {
                        setTimeout(function () { el.classList.remove("hz-on"); }, 130);
                    })(keyEl);
                }
                return;
            }
            kpanel.style.display = "none";
        }
        // 0b) 键盘输入中(v15 已无输入条):点屏幕任意处 = 收摊 —— 收起
        //     软键盘、Escape 关掉游戏聊天屏,焦点还给游戏。媒介输入框是
        //     1px 不可见元素,无需任何命中检测;真打字路径是软键盘→input
        //     事件,不走 pointerdown。
        if (chatMode) {
            api.debug.branch = "chatMode";
            e.preventDefault();
            e.stopPropagation();
            closeChatbar(false);
            return;
        }
        // 1) 固定按钮:独占处理,掐断传播(按钮在画布之上,事件本也到不了画布)。
        var btn = [["hz-jump", "jump"], ["hz-sneak", "sneak"], ["hz-break", "break"],
                   ["hz-place", "place"], ["hz-drop", "drop"], ["hz-view", "view"],
                   ["hz-inv", "inv"], ["hz-chat", "chat"], ["hz-kbd", "kbd"], ["hz-keys", "keys"], ["hz-pause", "pause"],
                   ["hz-sprint", "sprint"], ["hz-gear", "gear"], ["hz-full", "full"]];
        for (var i = 0; i < btn.length; i++) {
            if (inRect(rect(btn[i][0]), x, y, 12)) {
                api.debug.branch = "btn:" + btn[i][0];
                e.preventDefault();
                e.stopPropagation();
                focusGame();
                var f = { role: btn[i][1], id: e.pointerId };
                fingers[e.pointerId] = f;
                fingerDown(f, x, y);
                return;
            }
        }
        // 2) 摇杆:命中左下角基座本体(含 24px 外沿),单指。
        if (inRect(rect("hz-stick"), x, y, 24) && stickId === null) {
            e.preventDefault();
            e.stopPropagation();
            focusGame();
            stickId = e.pointerId;
            fingers[e.pointerId] = { role: "stick", id: e.pointerId };
            stickMove(x, y);
            return;
        }
        // 3) 快捷栏(游戏自绘在底部中央):仅游戏内(引擎虚拟锁成立后)拦截,点按换槽位。
        //    菜单里底部中央是游戏的按钮(如资料屏的 Done),必须放行给游戏。
        var locked = isGameplay();
        if (locked) {
            var slot = hotbarSlot(x, y);
            if (slot) {
                api.debug.branch = "hotbar";
                e.preventDefault();
                e.stopPropagation();
                fingers[e.pointerId] = { role: "hotbar", x: x, y: y, id: e.pointerId, slot: slot };
                tap("Digit" + slot);   // 按下即切槽(MCPE 同款)
                return;
            }
        }
        // 4) 世界 / 菜单:手势状态机。游戏内掐断真实触摸——它会被桥翻译成
        //    "按住左键的鼠标拖动",这正是 v6"一直左键"的根源——一切经桥;
        //    菜单保持透传(菜单点按需要它)。
        e.preventDefault();
        var gesture = isGameplay();
        if (gesture) e.stopPropagation();
        focusGame();
        var wf = { role: "world", id: e.pointerId, gesture: gesture };
        fingers[e.pointerId] = wf;
        api.debug.lastDown = { x: x, y: y, gesture: gesture, pid: e.pointerId };
        worldDown(wf, x, y);
    }

    function onMove(e) {
        if (e.pointerType !== "touch") return;
        var f = fingers[e.pointerId];
        if (!f) { e.preventDefault(); return; }
        switch (f.role) {
            case "stick": {
                e.preventDefault();
                e.stopPropagation();
                stickMove(e.clientX, e.clientY);
                break;
            }
            case "jump": case "sneak": case "break": case "place": case "inv": case "chat":
            case "kbd": case "keys": case "keyspan": case "pause": case "drop": case "view": case "sprint": case "full": case "gear":
                e.preventDefault();
                e.stopPropagation();
                break;
            case "hotbar": {
                // 滑动换槽:滑过格子边界即切,跟手(MCPE 同款)。
                e.preventDefault();
                e.stopPropagation();
                f.x = e.clientX;
                var slot = hotbarSlot(f.x, f.y);
                if (slot && slot !== f.slot) { f.slot = slot; tap("Digit" + slot); }
                break;
            }
            case "world":
                e.preventDefault();
                if (f.gesture) e.stopPropagation();
                worldMove(f, e.clientX, e.clientY);
                break;
        }
    }

    function onUp(e) {
        if (e.pointerType !== "touch") return;
        var f = fingers[e.pointerId];
        if (!f) { e.preventDefault(); return; }
        delete fingers[e.pointerId];
        switch (f.role) {
            case "stick":
                if (stickId === e.pointerId) { stickId = null; stickEnd(); }
                e.preventDefault();
                e.stopPropagation();
                break;
            case "jump": release("Space"); fx("hz-jump", false); e.preventDefault(); e.stopPropagation(); break;
            case "break":
                stopMine(e.clientX, e.clientY);
                fx("hz-break", false);
                e.preventDefault();
                e.stopPropagation();
                break;
            case "place":
                if (bridge.ready()) bridge.button("pointerup", 2, e.clientX, e.clientY, 880011);
                fx("hz-place", false);
                e.preventDefault();
                e.stopPropagation();
                break;
            case "hotbar": {
                // 松手不再重复切:按下/滑动时已切到位。
                e.preventDefault();
                e.stopPropagation();
                break;
            }
            case "world":
                e.preventDefault();
                if (f.gesture) e.stopPropagation();
                worldUp(f, e.clientX, e.clientY);
                break;
            default:
                e.preventDefault();
                e.stopPropagation();
        }
    }

    // touch.js 自己的监听器走原始 addEventListener(不再被包装层二次处理)。
    RAW_ADD.call(window, "pointerdown", onDown, { capture: true, passive: false });
    RAW_ADD.call(window, "pointermove", onMove, { capture: true, passive: false });
    RAW_ADD.call(window, "pointerup", onUp, { capture: true, passive: false });
    RAW_ADD.call(window, "pointercancel", onUp, { capture: true, passive: false });

    // 切后台/失焦:松开全部按键,避免卡键。
    function releaseAll() {
        stopMine(0, 0);
        for (var c in held) key(c, false);
        fingers = {}; stickId = null; stickEnd();
        sneakOn = false;
        sprintToggle = false; sprintStick = false; applySprint();
        fx("hz-sneak", false);
        fx("hz-sprint", false);
        placeTimers.forEach(function (t) { clearTimeout(t); });
        placeTimers = [];
        var panel = document.getElementById("hz-panel");
        if (panel) panel.style.display = "none";
        var kpanel = document.getElementById("hz-keyspanel");
        if (kpanel && document.activeElement && document.activeElement.id !== "hz-chatinput") {
            // 切后台/失焦时合上虚拟键盘面板(输入法键盘打开时例外:别打断打字)。
            kpanel.style.display = "none";
        }
    }
    RAW_ADD.call(window, "blur", releaseAll);
    RAW_ADD.call(document, "visibilitychange", function () { if (document.hidden) releaseAll(); });
})();
