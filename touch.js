// MCPE(基岩版)像素复古触屏操控层 v6。
//
// ============ 事件桥接(对过 winit 0.30.13 与 horizon 源码) ============
// 游戏只消费鼠标/键盘语义的输入;手机触摸(pointerType=="touch")在 winit 里
// 走 Touch 事件,horizon 的 game.rs 从不处理 → 触摸打过去没反应。
//
// v5 及更早的桥是"拦截真实触摸 + 合成鼠标事件派发",有三处致命伤(实测):
//   1) winit 对 pointermove 按浏览器 coalesced 事件列表逐个取坐标/增量
//      (event.rs: pointer_move_event)。合成 PointerEvent 的列表是空的
//      (现代 Chrome 的构造器也不收 coalescedEvents)→ 合成 move 既不产生
//      CursorMoved 也不产生 MouseMotion → 游戏内部光标永远 (0,0),
//      「点哪都没反应、单人游戏点不了」;转视角同样全灭。
//   2) 沙箱与真机浏览器版本不同,老 Chromium 没有 getCoalescedEvents,
//      winit 走"事件本身"兜底 → 本地测试全绿、真机全灭,差异被掩盖。
//   3) 合成事件没有真实 pointerId/命中目标,setPointerCapture 等一路异常。
//
// v6 桥 = 包装 EventTarget.addEventListener(在 wasm/胶水加载前):
//   winit 注册的每个 pointer 监听器,收到 pointerType=="touch" 的事件时,
//   传给它一个 duck-typed 的"鼠标事件"对象——offsetX/offsetY(相对画布)、
//   movementX/Y(真实触摸自带增量,缺失时自跟踪)、button/buttons、自引用
//   的 getCoalescedEvents(无论 winit 的支持探测缓存了哪个分支,都迭代到
//   本事件)→ 游戏原生消费,浏览器行为差异不再影响结果。
//   桌面鼠标(pointerType=="mouse")原样放行,零影响。
// 菜单点按:先经桥发一次 0 增量的定位 move(游戏按钮判定读内部光标,
//   不先移动光标点哪都不中),再让真实触摸按下/抬起自然流入。
// 转视角:锁定后真实触摸 move 的增量经桥成为 DeviceEvent::MouseMotion。
// 键盘(摇杆/跳跃/潜行/背包等)合成 KeyboardEvent 派发到画布并冒泡:
//   winit 的 WindowEvent 键盘监听在 canvas,DeviceEvent 在 window,都覆盖。
//
// 布局与样式 = MCPE 基岩版移动端:左下摇杆、右下跳跃/潜行/放置、快捷栏右端
// 背包键、顶部暂停+聊天;深色半透明底、白像素描边、box-shadow 像素画图标。
// 触屏设备自动启用;?touch=1 强制;?touchsens=1.4 调视角灵敏度。
(function () {
    "use strict";
    if (window.__hzTouch) return;
    var params = new URLSearchParams(location.search);
    var coarse = false;
    try {
        coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    } catch (e) {}
    var enabled = coarse || params.has("touch");
    var api = { enabled: enabled, debug: { keys: 0, bridges: 0, taps: 0 } };
    window.__hzTouch = api;

    var sens = Number(params.get("touchsens")) || 1.0;

    // ================= 桥接层(始终安装,enabled 才转换) =================
    var RAW_ADD = EventTarget.prototype.addEventListener;
    var BRIDGE_TYPES = { pointerdown: 1, pointerup: 1, pointermove: 1, pointerover: 1, pointerout: 1 };
    // winit 通过补丁后的 addEventListener 注册的监听器(按类型记录,供桥直驱)。
    var listeners = { pointerdown: [], pointerup: [], pointermove: [], pointerover: [], pointerout: [] };
    var tracked = {};   // pointerId → {x, y} 自跟踪增量兜底

    function canvasEl() { return document.querySelector("canvas"); }
    function canvasRect() {
        var c = canvasEl();
        return (c && c.getBoundingClientRect()) || { left: 0, top: 0 };
    }

    // duck-typed 鼠标事件:winit 只按属性读(offsetX/pointerType/buttons/…),
    // 不 require isTrusted;getCoalescedEvents 自引用,两个迭代分支都命中本事件。
    function makeFake(e, staticMove) {
        var rect = canvasRect();
        var id = typeof e.pointerId === "number" ? e.pointerId : 0;
        var mx = e.movementX || 0, my = e.movementY || 0;
        if (!staticMove && e.type === "pointermove" && !mx && !my) {
            var t = tracked[id];
            if (t) { mx = e.clientX - t.x; my = e.clientY - t.y; }
        }
        tracked[id] = { x: e.clientX, y: e.clientY };
        var fake = {
            pointerId: id, pointerType: "mouse", isPrimary: true,
            width: e.width || 1, height: e.height || 1,
            pressure: typeof e.pressure === "number" && e.pressure > 0 ? e.pressure : (e.buttons ? 0.5 : 0),
            button: typeof e.button === "number" ? e.button :
                (e.type === "pointermove" || e.type === "pointerover" || e.type === "pointerout" ? -1 : 0),
            buttons: typeof e.buttons === "number" ? e.buttons : (e.type === "pointermove" ? 1 : 0),
            offsetX: e.clientX - (rect.left || 0), offsetY: e.clientY - (rect.top || 0),
            clientX: e.clientX, clientY: e.clientY, screenX: e.screenX || 0, screenY: e.screenY || 0,
            movementX: mx, movementY: my,
            shiftKey: !!e.shiftKey, ctrlKey: !!e.ctrlKey, altKey: !!e.altKey, metaKey: !!e.metaKey,
            bubbles: true, cancelable: true, composed: true,
        };
        fake.preventDefault = function () {};
        fake.stopPropagation = function () {};
        fake.stopImmediatePropagation = function () {};
        fake.getCoalescedEvents = function () { return [fake]; };
        return fake;
    }

    EventTarget.prototype.addEventListener = function (type, fn, opts) {
        if (BRIDGE_TYPES[type] && typeof fn === "function" && !fn.__hzOwn) {
            var wrapped = function (e) {
                if (e && e.pointerType === "touch" && api.enabled) {
                    try { api.debug.bridges++; } catch (err) {}
                    return fn.call(this, makeFake(e, false));
                }
                return fn.call(this, e);
            };
            wrapped.__hzOrig = fn;
            RAW_ADD.call(this, type, wrapped, opts);
            if (listeners[type]) listeners[type].push({ target: this, fn: fn });
            return;
        }
        return RAW_ADD.call(this, type, fn, opts);
    };

    // 直接驱动游戏的桥(不经 DOM 派发,无浏览器行为差异):
    //   move(x, y):0 增量定位光标 → CursorMoved,菜单/列表用;
    //   button(type, b, x, y):右键按下/抬起(放置/使用)等。
    var bridge = {
        move: function (x, y) {
            var ls = listeners.pointermove, n = 0;
            if (!ls.length) return;
            var fake = makeFake({ type: "pointermove", pointerId: 880001, pointerType: "touch",
                clientX: x, clientY: y, button: -1, buttons: 0, movementX: 0, movementY: 0 }, true);
            for (var i = 0; i < ls.length; i++) {
                try { ls[i].fn.call(ls[i].target, fake); n++; }
                catch (err) { console.warn("Horizon touch bridge move:", err); }
            }
            api.debug.taps++;
            return n;
        },
        button: function (type, b, x, y) {
            var ls = listeners[type] || [];
            var fake = makeFake({ type: type, pointerId: 880002, pointerType: "touch",
                clientX: x, clientY: y, button: b, buttons: type === "pointerdown" ? b === 2 ? 2 : 1 : 0,
                movementX: 0, movementY: 0 }, true);
            for (var i = 0; i < ls.length; i++) {
                try { ls[i].fn.call(ls[i].target, fake); }
                catch (err) { console.warn("Horizon touch bridge " + type + ":", err); }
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
            if (e.cancelable) e.preventDefault();
        }, { capture: true, passive: false });
    });
    RAW_ADD.call(document, "dblclick", function (e) { e.preventDefault(); }, { capture: true });
    RAW_ADD.call(document, "contextmenu", function (e) { e.preventDefault(); }, { capture: true });

    if (!enabled) return;

    // ================= MCPE 像素复古控件 =================
    var TAP_MS = 220;
    function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

    var held = {};
    var KEYTEXT = { KeyW: "w", KeyA: "a", KeyS: "s", KeyD: "d", ControlLeft: "Control", ShiftLeft: "Shift", Space: " ", KeyE: "e", KeyT: "t", Escape: "Escape", Digit1: "1", Digit2: "2", Digit3: "3", Digit4: "4", Digit5: "5", Digit6: "6", Digit7: "7", Digit8: "8", Digit9: "9" };
    var KEYCODE = { KeyW: 87, KeyA: 65, KeyS: 83, KeyD: 68, ControlLeft: 17, ShiftLeft: 16, Space: 32, KeyE: 69, KeyT: 84, Escape: 27, Digit1: 49, Digit2: 50, Digit3: 51, Digit4: 52, Digit5: 53, Digit6: 54, Digit7: 55, Digit8: 56, Digit9: 57 };
    function codeToKey(code) { return KEYTEXT[code] || ""; }

    // 键盘事件:派发到 canvas 且冒泡——winit 的 WindowEvent 键盘监听器挂在
    // canvas 上,DeviceEvent 键盘监听器挂在 window 上,冒泡两边都覆盖。
    function key(code, down) {
        var c = canvasEl();
        if (!c) return;
        c.dispatchEvent(new KeyboardEvent(down ? "keydown" : "keyup", {
            key: codeToKey(code), code: code, keyCode: KEYCODE[code] || 0, which: KEYCODE[code] || 0,
            bubbles: true, cancelable: true,
        }));
        if (down) held[code] = 1; else delete held[code];
        api.debug.keys++;
    }
    function press(code) { if (!held[code]) key(code, true); }
    function release(code) { if (held[code]) key(code, false); }
    function tap(code) { key(code, true); key(code, false); }

    function focusGame() {
        var c = canvasEl();
        if (!c) return;
        try {
            if (!c.hasAttribute("tabindex")) c.setAttribute("tabindex", "0");
            c.focus({ preventScroll: true });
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
    };
    var css = [
        "#hzui{position:fixed;inset:0;pointer-events:none;z-index:2147483000;",
        "  -webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:rgba(0,0,0,0);",
        "  touch-action:none}",
        // 游戏画布禁用手势接管,否则拖动中浏览器会发 pointercancel 掐断输入。
        "canvas{touch-action:none}",
        ".hz-b{position:absolute;box-sizing:border-box;pointer-events:auto;",
        "  background:rgba(16,16,16,.42);border:2px solid rgba(255,255,255,.62);",
        "  border-radius:0;box-shadow:0 0 0 2px rgba(0,0,0,.28) inset}",
        ".hz-b.hz-on,.hz-b:active{background:rgba(255,255,255,.38)}",
        "#hz-stick{position:absolute;left:calc(14px + env(safe-area-inset-left));bottom:calc(14px + env(safe-area-inset-bottom));",
        "  width:138px;height:138px;border-radius:50%;",
        "  background:rgba(16,16,16,.30);border:2px solid rgba(255,255,255,.45);",
        "  pointer-events:auto;touch-action:none}",
        "#hz-knob{position:absolute;left:50%;top:50%;width:52px;height:52px;",
        "  margin:-26px 0 0 -26px;background:rgba(255,255,255,.42);",
        "  border:2px solid rgba(255,255,255,.9);box-shadow:0 0 0 2px rgba(0,0,0,.30) inset;",
        "  transition:transform .04s linear}",
        "#hz-jump{right:calc(14px + env(safe-area-inset-right));bottom:calc(64px + env(safe-area-inset-bottom));width:58px;height:58px}",
        "#hz-sneak{right:calc(84px + env(safe-area-inset-right));bottom:calc(64px + env(safe-area-inset-bottom));width:50px;height:50px}",
        "#hz-place{right:calc(14px + env(safe-area-inset-right));bottom:calc(134px + env(safe-area-inset-bottom));width:50px;height:50px}",
        "#hz-inv{right:calc(84px + env(safe-area-inset-right));bottom:calc(12px + env(safe-area-inset-bottom));width:44px;height:44px}",
        "#hz-pause{left:calc(8px + env(safe-area-inset-left));top:calc(8px + env(safe-area-inset-top));width:38px;height:38px}",
        "#hz-chat{left:calc(54px + env(safe-area-inset-left));top:calc(8px + env(safe-area-inset-top));width:38px;height:38px}",
        "@media (orientation:portrait){",
        "  #hz-jump{bottom:calc(118px + env(safe-area-inset-bottom))}",
        "  #hz-sneak{right:calc(14px + env(safe-area-inset-right));bottom:calc(186px + env(safe-area-inset-bottom))}",
        "  #hz-place{right:calc(84px + env(safe-area-inset-right));bottom:calc(118px + env(safe-area-inset-bottom))}",
        "}",
    ].join("");
    var ui = document.createElement("div");
    ui.id = "hzui";
    ui.style.cssText = "display:none";
    ui.innerHTML =
        '<div id="hz-stick"><div id="hz-knob"></div></div>' +
        '<div id="hz-jump" class="hz-b"></div>' +
        '<div id="hz-sneak" class="hz-b"></div>' +
        '<div id="hz-place" class="hz-b"></div>' +
        '<div id="hz-inv" class="hz-b"></div>' +
        '<div id="hz-pause" class="hz-b"></div>' +
        '<div id="hz-chat" class="hz-b"></div>';
    var style = document.createElement("style");
    style.textContent = css;
    document.head.appendChild(style);
    (document.body || document.documentElement).appendChild(ui);
    [["hz-jump", "jump"], ["hz-sneak", "sneak"], ["hz-place", "place"],
     ["hz-inv", "inv"], ["hz-pause", "pause"], ["hz-chat", "chat"]].forEach(function (p) {
        var el = document.getElementById(p[0]);
        if (el) el.appendChild(pixIcon(ICONS[p[1]], 3));
    });
    var showTimer = setInterval(function () {
        if (canvasEl()) { ui.style.display = ""; clearInterval(showTimer); }
    }, 500);
    setTimeout(function () { clearInterval(showTimer); }, 120000);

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

    // ---------- 手指路由 ----------
    // 固定按钮/摇杆/快捷栏:touch.js 独占(掐断传播,不进游戏)。
    // 世界/菜单区域:不拦截,让真实触摸流入 winit,由桥接层翻译。
    var fingers = {};
    var stickId = null;
    var sneakOn = false;

    function stickBase() { var r = rect("hz-stick"); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2, R: r.width / 2 } : null; }
    var knob = null;
    var stickKeys = { KeyW: 0, KeyS: 0, KeyA: 0, KeyD: 0, ControlLeft: 0 };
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
            ControlLeft: len > 0.94,
        };
        for (var k in want) {
            if (want[k] && !stickKeys[k]) { press(k); stickKeys[k] = 1; }
            else if (!want[k] && stickKeys[k]) { release(k); stickKeys[k] = 0; }
        }
    }
    function stickEnd() {
        for (var k in stickKeys) {
            if (stickKeys[k]) { release(k); stickKeys[k] = 0; }
        }
        if (knob) knob.style.transform = "";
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
            case "place":
                fx("hz-place", true);
                if (bridge.ready()) {
                    // 放置/使用 = 右键按下(十字准星处,坐标无关紧要)。
                    bridge.button("pointerdown", 2, x, y);
                }
                break;
            case "inv": tap("KeyE"); break;
            case "chat": tap("KeyT"); break;
            case "pause": tap("Escape"); break;
        }
    }

    function onDown(e) {
        if (e.pointerType !== "touch") return;
        var x = e.clientX, y = e.clientY;
        // 1) 固定按钮:独占处理,掐断传播(按钮在画布之上,事件本也到不了画布)。
        var btn = [["hz-jump", "jump"], ["hz-sneak", "sneak"], ["hz-place", "place"],
                   ["hz-inv", "inv"], ["hz-chat", "chat"], ["hz-pause", "pause"]];
        for (var i = 0; i < btn.length; i++) {
            if (inRect(rect(btn[i][0]), x, y, 12)) {
                e.preventDefault();
                e.stopPropagation();
                focusGame();
                var f = { role: btn[i][1] };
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
            fingers[e.pointerId] = { role: "stick" };
            stickMove(x, y);
            return;
        }
        // 3) 快捷栏(游戏自绘在底部中央):仅游戏内(锁定后)拦截,点按换槽位。
        //    菜单里底部中央是游戏的按钮(如资料屏的 Done),必须放行给游戏。
        var locked = !!(window.__hzShim && window.__hzShim.virt);
        var w = innerWidth, h = innerHeight;
        if (locked && y > h - Math.max(28, h * 0.075) && x > w * 0.28 && x < w * 0.72) {
            e.preventDefault();
            e.stopPropagation();
            fingers[e.pointerId] = { role: "hotbar", x: x, y: y };
            return;
        }
        // 4) 世界 / 菜单:不拦截,真实触摸流入游戏(桥接层翻译)。
        //    菜单(未锁定)先经桥把光标定位到指尖:游戏按钮判定读内部光标,
        //    光标不到位,按下再抬起点哪都不中。
        e.preventDefault();
        focusGame();
        if (!locked) bridge.move(x, y);
        fingers[e.pointerId] = { role: "world", t: Date.now() };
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
            case "jump": case "sneak": case "place": case "inv": case "chat": case "pause": case "hotbar":
                e.preventDefault();
                e.stopPropagation();
                break;
            case "world":
                // 菜单拖动/列表滚动与锁定后的转视角都交给游戏(真实事件流入)。
                e.preventDefault();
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
            case "place":
                if (bridge.ready()) bridge.button("pointerup", 2, e.clientX, e.clientY);
                fx("hz-place", false);
                e.preventDefault();
                e.stopPropagation();
                break;
            case "hotbar": {
                var w = innerWidth;
                var slot = clamp(Math.floor(((f.x - w * 0.28) / (w * 0.44)) * 9) + 1, 1, 9);
                tap("Digit" + slot);
                e.preventDefault();
                e.stopPropagation();
                break;
            }
            case "world":
                // 按下/抬起已经自然流入游戏,这里只收尾。
                e.preventDefault();
                break;
        }
    }

    // touch.js 自己的监听器走原始 addEventListener(不再被包装层二次处理)。
    RAW_ADD.call(window, "pointerdown", onDown, { capture: true, passive: false });
    RAW_ADD.call(window, "pointermove", onMove, { capture: true, passive: false });
    RAW_ADD.call(window, "pointerup", onUp, { capture: true, passive: false });
    RAW_ADD.call(window, "pointercancel", onUp, { capture: true, passive: false });

    // 切后台/失焦:松开全部按键,避免卡键。
    function releaseAll() {
        for (var c in held) key(c, false);
        fingers = {}; stickId = null; stickEnd();
        sneakOn = false;
        var el = document.getElementById("hz-sneak");
        if (el) el.classList.remove("hz-on");
    }
    RAW_ADD.call(window, "blur", releaseAll);
    RAW_ADD.call(document, "visibilitychange", function () { if (document.hidden) releaseAll(); });
})();
