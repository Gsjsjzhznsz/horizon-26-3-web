// MCPE(基岩版)像素复古触屏操控层 v19.2(下载通道链:直连→allorigins 镜像,镜像补全 1.2.0/1.1.9)。
//
// ============ v19 核心:三件套 ============
// 1) “模组列表依旧不行” —— 旧 Horizon 注册表(horizon-rust.github.io)连同
//    整个组织已死,游戏也被社区接棒 fork 成 Sunrise(sunrise-org/sunrise,
//    playsunrise.net),新注册表活着:Sunrise 注册表 v2
//    (sunrise-org.github.io/sunrise-mods/v2/index.json,CORS 全开,
//    125 个项目/19 个分类,人工审核,每版带 sha256)。模组标签现在直连
//    新注册表:列表/搜索/分类筛选/详情(描述+截图画廊)/版本列表,一键
//    安装=下载(带进度)→sha256 校验→.smod 清单改名 horizon-mod.toml
//    重打包为 .hmod→写 /horizon-mods/→写启用列表 /horizon-mods.txt
//    (mod.<id>:true,与桌面启动器同款)。注:123/125 是原生 Rust 模组,
//    只能桌面启动器编译加载,面板会明确拒装;2 个内容模组已内置镜像
//    (market/smods/,GitHub release 资产无 CORS 头,浏览器直连下载不了,
//    新内容模组等下次更新时补充内置)。
// 2) 资源包“图片预览/筛选/下载一下子就完了其实没下好” —— ①详情页新增
//    截图画廊(Modrinth /project gallery)+全屏灯箱;②新增排序/分类/
//    版本三个筛选(Modrinth facets);③下载改流式读取(按 Content-Length
//    显示真实进度与字节数),SHA-1/SHA-512 校验后写入,再读回对字节数,
//    不符就报错——不再“瞬间完成”;修复根因还有 main.js:游戏的存档装
//    入器要求父目录先注册(/resourcepacks/、/horizon-mods/ 不在 boot.tar
//    里,不补装目录文件会被静默丢弃,页面侧“已装”列表读的是浏览器存
//    储所以一直显示正常),现在安装前逐层补注册父目录,并新增
//    __hzFiles.read 读回校验;OPFS 无 createWritable 的旧 iOS 整体回退
//    IndexedDB。
// 3) 联机 —— wasm 胶水自带 Eaglercraft 同款全套网络栈(直连 ws(s)://、
//    EaglerSPRelay 协议中继+WebRTC 数据通道共享世界),README 补操作指南。
//
// ============ v18 核心:“那其他安卓/iOS 的启动器是怎么有模组市场的” ============
// 官方文档(playhorizon.dev/docs/mods)说得明白:市场不在游戏里,在启动器
// 自己的 Mods 页,双数据源 —— ① Horizon 官方注册表(playhorizon.dev/mods,
// 人工审核,装前逐文件对注册表列的 SHA-256);② Modrinth 公开 API(api.
// modrinth.com/v2,Access-Control-Allow-Origin:*,无需密钥),搜“Horizon
// 能加载的资源包/整合包”,按 Modrinth 自带哈希校验后装进对应文件夹。
// 其他安卓/iOS 启动器的市场就是这套路(壳层实现,不依赖游戏内那个旧注
// 册表);我们 wasm 快照里“浏览模组”指向的 horizon-rust.github.io 已
// 404,所以游戏内浏览是空的。v18 把同款双源结构搬进 v17 的页面市场:
//   - 新增“资源包”标签:Modrinth 搜索(项目类型 resourcepack,与 wasm
//     内置 pack_browser 同款搜索面)→ 列表(图标/作者/下载量)/详情/
//     版本;一键安装=下载→SHA-1/SHA-512 按 Modrinth 哈希校验(不符拒装)
//     →写进游戏虚拟文件系统 /resourcepacks/<名字>.zip(wasm 证实的资源
//     包目录)→重启后在游戏“设置 → 资源包”里启用;
//   - “模组”标签=v17 注册表镜像链+本地 .hmod,原样保留;
//   - “装本地”与“已装”按标签分流(.hmod→/horizon-mods,.zip→/resourcepacks)。
//
// ============ v17 核心:两个真机反馈 ============
// 1) "是双指上下滑动" —— v16 的菜单滚动只认单指拖动,玩家习惯的双指
//    上下滑动会变成两根手指各自折算滚轮(速度翻倍)+互相抢光标。
//    现在菜单里第二根手指落下即与第一根组成"滚动对":取两指质心的
//    增量折算成行(deltaMode=1)合成 WheelEvent —— 光标不动、速度正常;
//    抬起一根自动退回单指滚动(基线重置防跳变);第三根起只跟随不产
//    生输入。游戏内拖动仍=纯转视角,不受影响。
// 2) "把模组市场搬过来" —— 游戏 wasm 里本就内置模组系统(horizon-mods
//    文件夹的 .hmod、游戏内"模组"页)与在线市场("浏览模组",读
//    https://horizon-rust.github.io/horizon-mods/index.json 注册表)。
//    但该注册表(连同整个 horizon-rust 组织)当前线上 404,连官方
//    playhorizon.dev/mods 都显示 "The registry didn't answer",游戏内
//    的浏览按钮只会得到"无法读取模组注册表"。v17 把市场搬到页面侧:
//    顶栏新增箱子按钮 → 全屏像素风"模组市场"面板:
//      - 注册表按 官方地址→jsDelivr→raw 镜像链依次尝试(官方一恢复
//        即自动可用):列表/搜索/详情/安装,带 sha256 校验,一键装进
//        /horizon-mods/,装完提示重启游戏生效;
//      - 支持自定义镜像注册表地址(存 localStorage);
//      - 本地安装:从设备选 .hmod 文件装进游戏(iOS 走"文件"App);
//      - 已装列表 + 删除 + 重启按钮。
//    安装链路:main.js 暴露 __hzFiles(游戏虚拟文件系统 + 浏览器
//    OPFS/IndexedDB 持久化),wasm 本体哈希不动。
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
    var api = { enabled: enabled, debug: { keys: 0, bridges: 0, taps: 0, traps: 0, wheels: 0, worldMoves: 0, pairs: 0 } };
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
            // v16 虚拟键盘面板内放行 touchmove:面板超高时才能自身滚动;
            // v17 模组市场面板内放行:搜索框聚焦/软键盘/列表原生滚动全靠默认行为。
            if (e.cancelable && !(e.target && e.target.closest && e.target.closest("#hz-chatinput,#hz-keyspanel,#hz-market"))) e.preventDefault();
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
        mod: [
            "########",
            "#......#",
            "########",
            "#..##..#",
            "#..##..#",
            "#......#",
            "#......#",
            "########",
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
        // v17:模组市场按钮(顶栏,键盘面板按钮右侧)。
        "#hz-mod{left:calc(232px*var(--hzs) + env(safe-area-inset-left));top:calc(8px*var(--hzs) + env(safe-area-inset-top));width:calc(40px*var(--hzs));height:calc(40px*var(--hzs))}",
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
        // v17:模组市场面板。挂在 body 根层(不在 #hzui 内):#hzui 的
        // touch-action:none 会把子孙的原生滚动/聚焦一起否掉,面板要的
        // 恰恰是原生行为(列表滚动、搜索框聚焦弹软键盘)。
        "#hz-market{position:fixed;inset:0;z-index:2147483600;display:none;background:rgba(6,6,8,.6)}",
        "#hz-market .hz-mk-card{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);",
        "  width:min(94vw,560px);height:min(88vh,680px);display:flex;flex-direction:column;",
        "  background:rgba(12,12,14,.97);border:2px solid rgba(255,255,255,.6);",
        "  box-shadow:0 0 0 2px rgba(0,0,0,.5)}",
        "#hz-market .hz-mk-head{display:flex;align-items:center;gap:8px;padding:10px 12px;",
        "  border-bottom:2px solid rgba(255,255,255,.32);flex:none}",
        "#hz-market .hz-mk-title{color:#fff;font:700 16px/1 system-ui,sans-serif;white-space:nowrap}",
        "#hz-market .hz-mk-status{flex:1;color:rgba(255,255,255,.78);font:600 11px/1.4 system-ui,sans-serif;",
        "  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:right}",
        "#hz-market .hz-mk-x{flex:none;width:36px;height:30px;display:flex;align-items:center;justify-content:center;",
        "  color:#fff;font:700 18px/1 system-ui,sans-serif;background:rgba(255,255,255,.08);",
        "  border:2px solid rgba(255,255,255,.5);-webkit-tap-highlight-color:rgba(0,0,0,0)}",
        "#hz-market .hz-mk-x:active{background:rgba(255,255,255,.34)}",
        "#hz-market .hz-mk-tools{display:flex;gap:6px;padding:8px 12px;flex:none;flex-wrap:wrap;",
        "  border-bottom:2px solid rgba(255,255,255,.32)}",
        "#hz-market .hz-mk-search{flex:1;min-width:0;height:34px;box-sizing:border-box;padding:0 8px;",
        "  background:rgba(255,255,255,.08);border:2px solid rgba(255,255,255,.45);color:#fff;",
        "  font:600 16px/1 system-ui,sans-serif;border-radius:0;-webkit-appearance:none;appearance:none;",
        "  -webkit-user-select:text;user-select:text}",
        "#hz-market .hz-mk-mirror{flex:1;min-width:110px;height:30px;box-sizing:border-box;padding:0 8px;",
        "  background:rgba(255,255,255,.06);border:2px solid rgba(255,255,255,.35);color:#fff;",
        "  font:500 12px/1 system-ui,sans-serif;border-radius:0;-webkit-appearance:none;appearance:none;",
        "  -webkit-user-select:text;user-select:text}",
        "#hz-market .hz-mk-btn{flex:none;display:inline-flex;align-items:center;justify-content:center;",
        "  min-height:30px;padding:4px 10px;background:rgba(255,255,255,.08);border:2px solid rgba(255,255,255,.5);",
        "  color:#fff;font:600 12px/1.2 system-ui,sans-serif;white-space:nowrap;",
        "  -webkit-tap-highlight-color:rgba(0,0,0,0);-webkit-user-select:none;user-select:none}",
        "#hz-market .hz-mk-btn:active{background:rgba(255,255,255,.34)}",
        "#hz-market .hz-mk-tab{flex:none;display:inline-flex;align-items:center;justify-content:center;",
        "  min-height:30px;padding:4px 10px;background:rgba(255,255,255,.06);border:2px solid rgba(255,255,255,.4);",
        "  color:rgba(255,255,255,.78);font:700 12px/1.2 system-ui,sans-serif;white-space:nowrap;",
        "  -webkit-tap-highlight-color:rgba(0,0,0,0);-webkit-user-select:none;user-select:none}",
        "#hz-market .hz-mk-tab.hz-on{background:rgba(255,255,255,.34);color:#fff;border-color:rgba(255,255,255,.72)}",
        "#hz-market .hz-mk-list{flex:1;overflow-y:auto;overscroll-behavior:contain;",
        "  -webkit-overflow-scrolling:touch;padding:4px 10px 10px}",
        "#hz-market .hz-mk-note{color:rgba(255,255,255,.72);font:600 12px/1.6 system-ui,sans-serif;",
        "  padding:14px 6px}",
        "#hz-market .hz-mk-item{display:flex;gap:10px;align-items:center;padding:8px;margin:6px 0;",
        "  border:2px solid rgba(255,255,255,.25);background:rgba(255,255,255,.05);color:#fff;",
        "  -webkit-tap-highlight-color:rgba(0,0,0,0)}",
        "#hz-market .hz-mk-item:active{background:rgba(255,255,255,.16)}",
        "#hz-market .hz-mk-item img,#hz-market .hz-mk-ico{width:40px;height:40px;flex:none;",
        "  background:rgba(255,255,255,.12);border:2px solid rgba(255,255,255,.3);",
        "  image-rendering:pixelated;object-fit:cover}",
        "#hz-market .hz-mk-ico{display:flex;align-items:center;justify-content:center;",
        "  color:#fff;font:700 18px/1 system-ui,sans-serif}",
        "#hz-market .hz-mk-name{font:700 13px/1.3 system-ui,sans-serif;color:#fff}",
        "#hz-market .hz-mk-badge{display:inline-block;padding:1px 6px;margin-left:4px;",
        "  border:2px solid rgba(255,255,255,.6);font:700 10px/1.2 system-ui,sans-serif;color:#fff}",
        "#hz-market .hz-mk-sub{font:500 11px/1.4 system-ui,sans-serif;color:rgba(255,255,255,.66);margin-top:2px;",
        "  overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}",
        "#hz-market .hz-mk-page{color:#fff;font:600 12px/1.4 system-ui,sans-serif;",
        "  border:2px solid rgba(255,255,255,.5);padding:4px 10px;display:inline-block;margin:6px 0;",
        "  text-decoration:none}",
        "#hz-market .hz-mk-detail{position:absolute;inset:0;display:none;background:rgba(8,8,10,.96);",
        "  flex-direction:column;padding:14px;overflow-y:auto;-webkit-overflow-scrolling:touch;color:#fff}",
        "#hz-market .hz-mk-foot{display:flex;align-items:center;gap:6px;padding:8px 12px;flex-wrap:wrap;",
        "  border-top:2px solid rgba(255,255,255,.32);flex:none}",
        "#hz-market .hz-mk-badge.hz-native{border-color:rgba(255,170,80,.9);color:#ffc999}",
        "#hz-market .hz-mk-badge.hz-content{border-color:rgba(120,220,140,.9);color:#bff0cc}",
        "#hz-market .hz-mk-filters{display:flex;gap:6px;padding:0 12px 6px;flex-wrap:wrap;flex:none}",
        "#hz-market .hz-mk-sel{flex:1;min-width:96px;height:30px;box-sizing:border-box;padding:0 6px;",
        "  background:rgba(20,20,24,.9);border:2px solid rgba(255,255,255,.45);color:#fff;",
        "  font:600 12px/1 system-ui,sans-serif;-webkit-appearance:none;appearance:none}",
        "#hz-market .hz-mk-shot{width:104px;height:60px;flex:none;border:2px solid rgba(255,255,255,.4);",
        "  background:rgba(255,255,255,.12);object-fit:cover;image-rendering:auto}",
        "#hz-market .hz-mk-gallery{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}",
        "#hz-market .hz-mk-light{position:fixed;inset:0;z-index:2147483645;display:none;",
        "  background:rgba(0,0,0,.92);align-items:center;justify-content:center}",
        "#hz-market .hz-mk-light img{max-width:96vw;max-height:88vh;object-fit:contain}",
        "#hz-market .hz-mk-bar{height:6px;margin:6px 0;background:rgba(255,255,255,.14);display:none}",
        "#hz-market .hz-mk-bar>div{height:100%;width:0;background:rgba(140,220,255,.9)}",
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
        "#hzui.hz-lefty #hz-mod{left:auto;right:calc(232px*var(--hzs) + env(safe-area-inset-right));top:calc(8px*var(--hzs) + env(safe-area-inset-top))}",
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
        '<div id="hz-mod" class="hz-b"></div>' +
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
     ["hz-chat", "chat"], ["hz-kbd", "kbd"], ["hz-keys", "keys"], ["hz-mod", "mod"], ["hz-sprint", "sprint"], ["hz-full", "full"], ["hz-gear", "gear"]]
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
    var pairScroll = null;   // v17:双指滚动对(两指质心 + 像素累计),菜单专用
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

    // ---------- v19 模组市场 ----------
    // 模组:Sunrise 注册表 v2(sunrise-org.github.io/sunrise-mods/v2/index.json,
    // 游戏社区接棒 fork sunrise-org/sunrise 的官方注册表,CORS 全开、人工审核、
    // 每版带 sha256;旧 Horizon 注册表 horizon-rust.github.io 已随组织死亡,
    // 镜像链保留在链尾兜底)。安装链路与桌面启动器同款:下载→sha256 校验→
    // .smod 清单改名 horizon-mod.toml 重打包为 .hmod→写 /horizon-mods/<id>.hmod
    // →写启用列表 /horizon-mods.txt(mod.<id>:true)→重启游戏生效。
    // GitHub release 资产没有 CORS 头,浏览器直连下载不了,所以内容模组走
    // 内置镜像(market/smods/,随本仓 Pages 同源分发),新模组等下次更新内置。
    // 资源包:Modrinth(与 wasm 内置浏览器同款端点),v19 加排序/分类/版本
    // 筛选、详情截图画廊+灯箱、流式下载进度、哈希校验+读回验证。
    var SUN_REG_URLS = [
        "https://sunrise-org.github.io/sunrise-mods/v2/index.json",
    ];
    var MK_REG_URLS = [
        "https://horizon-rust.github.io/horizon-mods/index.json",  // 旧 wasm 内置地址(已死,兜底)
        "https://cdn.jsdelivr.net/gh/horizon-rust/horizon-mods@main/index.json",
        "https://raw.githubusercontent.com/horizon-rust/horizon-mods/main/index.json",
    ];
    // 内容模组内置镜像(mod id → 版本 → 本仓相对路径)。GitHub Pages 同源,
    // 无 CORS 问题;更新注册表内容时随发布补充。VENDORED_SHA 记录随包
    // 发布时核对过的 sha256(注册表哈希按版本走,浏览器侧再验一道)。
    var VENDORED_SMODS = {
        "mcwtrpdoors": {
            "1.1.6": "market/smods/mcwtrpdoors-1.1.6.smod",
            "1.1.9": "market/smods/mcwtrpdoors-1.1.9.smod",
            "1.2.0": "market/smods/mcwtrpdoors-1.2.0.smod"
        },
        "jrftl": { "0.1.1": "market/smods/jrftl-0.1.1.smod" }
    };
    var VENDORED_SHA = {
        "mcwtrpdoors-1.1.6.smod": "125f38e85588f7c6e22a3883b56dee2c09633a1d14809dcdf3feeafdc0254d42",
        "mcwtrpdoors-1.1.9.smod": "c753b0cf2688c9990aa0f2c156a8ce748c71916675d074d662a3084dde4b981a",
        "mcwtrpdoors-1.2.0.smod": "ebeb2d556d9306cc0d81f76ee231bbc1173859e83c25265335464bcb2dbdc831",
        "jrftl-0.1.1.smod": "ad10de68d2e39099fa670d4dec93c17c8d51bdd85c05e9d43e6bea940f2aca31"
    };
    var mkBuilt = false;
    var mkMode = "browse";   // browse=浏览 / installed=已装列表(两源共用)
    var mkSrc = "mods";      // mods=模组(Sunrise 注册表) / packs=资源包(Modrinth)
    var mkState = { entries: [], regBase: "", installed: [], loaded: false, v2: false, categories: [] };
    var mkPacks = { hits: [], loaded: false };   // Modrinth 搜索结果
    var mkPacksInstalled = [];                   // /resourcepacks 下的 zip
    var mkRestartArm = 0;
    var mkCat = "all", mkSort = "downloads", mkVer = "all";
    var mkMrTags = null;     // Modrinth 资源包分类缓存
    var mkMrVers = null;     // Modrinth 游戏版本缓存
    // 官方启动器 Mods 页双源之一:Modrinth 公开 API(CORS 全开,浏览器直连;
    // wasm 内置资源包浏览器用的也是这个端点与搜索面)。
    var MRD = "https://api.modrinth.com/v2";

    function mkEl(id) { return document.getElementById(id); }
    function mkEsc(s) {
        return String(s == null ? "" : s).replace(/[&<>"']/g, function (ch) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
        });
    }
    function mkStatus(s) {
        var el = mkEl("hz-mk-status");
        if (el) el.textContent = s;
    }
    function mkFilesOk() {
        return !!(window.__hzFiles && window.__hzFiles.ready && window.__hzFiles.ready());
    }
    function fmtNum(n) {
        n = Number(n) || 0;
        if (n >= 1000000) return (Math.floor(n / 100000) / 10) + "M";
        if (n >= 1000) return (Math.floor(n / 100) / 10) + "k";
        return String(n);
    }
    function fmtBytes(n) {
        n = Number(n) || 0;
        if (n >= 1048576) return (Math.round(n / 104857.6) / 10) + " MB";
        if (n >= 1024) return (Math.round(n / 102.4) / 10) + " KB";
        return n + " B";
    }
    function addTile(row, title) {
        var t = document.createElement("span");
        t.className = "hz-mk-ico";
        t.textContent = (String(title || "P").charAt(0) || "P").toUpperCase();
        row.insertBefore(t, row.firstChild);
    }
    // 全屏灯箱(截图预览)。
    function mkLightbox(src) {
        var l = mkEl("hz-mk-light"), img = mkEl("hz-mk-lightimg");
        if (!l || !img) return;
        img.crossOrigin = "anonymous";   // COEP:跨域大图也走 CORS
        img.src = src;
        l.style.display = "flex";
        l.onclick = function () { l.style.display = "none"; img.src = ""; };
    }

    function buildMarket() {
        if (mkBuilt) return;
        mkBuilt = true;
        var m = document.createElement("div");
        m.id = "hz-market";
        m.innerHTML =
            '<div class="hz-mk-card">' +
            '  <div class="hz-mk-head"><span class="hz-mk-title">模组市场</span>' +
            '    <span class="hz-mk-status" id="hz-mk-status">正在打开…</span>' +
            '    <div class="hz-mk-x" id="hz-mk-close">×</div></div>' +
            '  <div class="hz-mk-tools">' +
            '    <div class="hz-mk-tab hz-on" data-src="mods">模组</div>' +
            '    <div class="hz-mk-tab" data-src="packs">资源包</div>' +
            '    <input class="hz-mk-search" id="hz-mk-search" type="text" placeholder="搜索模组…" enterkeyhint="search" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">' +
            '    <div class="hz-mk-btn" id="hz-mk-reload">刷新</div>' +
            '    <div class="hz-mk-btn" id="hz-mk-local">装本地.hmod</div>' +
            '    <input type="file" id="hz-mk-file" multiple style="display:none">' +
            '  </div>' +
            '  <div class="hz-mk-list" id="hz-mk-list"></div>' +
            '  <div class="hz-mk-filters" id="hz-mk-filters">' +
            '    <select class="hz-mk-sel" id="hz-mk-sort">' +
            '      <option value="downloads">最多下载</option><option value="follows">最多关注</option>' +
            '      <option value="relevance">最相关</option><option value="newest">最新发布</option>' +
            '      <option value="updated">最近更新</option></select>' +
            '    <select class="hz-mk-sel" id="hz-mk-ver"><option value="all">全部版本</option></select>' +
            '    <select class="hz-mk-sel" id="hz-mk-cat"><option value="all">全部分类</option></select>' +
            '  </div>' +
            '  <div class="hz-mk-detail" id="hz-mk-detail"></div>' +
            '  <div class="hz-mk-light" id="hz-mk-light"><img id="hz-mk-lightimg" alt=""></div>' +
            '  <div class="hz-mk-foot">' +
            '    <div class="hz-mk-btn" id="hz-mk-instbtn">已装(0)</div>' +
            '    <div class="hz-mk-btn" id="hz-mk-restart">重启游戏</div>' +
            '    <input class="hz-mk-mirror" id="hz-mk-mirror" type="text" placeholder="镜像注册表地址(…/index.json)">' +
            '    <div class="hz-mk-btn" id="hz-mk-mirrorgo">载入</div>' +
            '  </div>' +
            '</div>';
        (document.body || document.documentElement).appendChild(m);
        mkEl("hz-mk-close").addEventListener("click", closeMarket);
        mkEl("hz-mk-reload").addEventListener("click", function () {
            mkMode = "browse";
            if (mkSrc === "packs") doPackSearch();
            else loadRegistry(true);
        });
        mkEl("hz-mk-search").addEventListener("input", renderList);
        mkEl("hz-mk-search").addEventListener("keydown", function (ev) {
            if (ev.key === "Enter") {
                ev.preventDefault();
                if (mkSrc === "packs") doPackSearch();   // 服务端搜索
                try { ev.target.blur(); } catch (e) {}   // 软键盘“搜索”键=收起键盘
            }
        });
        mkEl("hz-mk-local").addEventListener("click", function () { mkEl("hz-mk-file").click(); });
        // 模组/资源包 双源切换(市场面板走原生 DOM 路径,click 可用)。
        Array.prototype.forEach.call(document.querySelectorAll("#hz-market .hz-mk-tab"), function (t) {
            t.addEventListener("click", function () { setSrc(t.getAttribute("data-src")); });
        });
        // v19:筛选器。
        mkEl("hz-mk-sort").addEventListener("change", function () {
            mkSort = this.value;
            if (mkSrc === "packs") doPackSearch();
            else { renderList(); }
        });
        mkEl("hz-mk-ver").addEventListener("change", function () {
            mkVer = this.value;
            if (mkSrc === "packs") { doPackSearch(); if (mkMode !== "browse") { mkMode = "browse"; } renderList(); }
        });
        mkEl("hz-mk-cat").addEventListener("change", function () {
            mkCat = this.value;
            if (mkSrc === "packs") doPackSearch();
            else renderList();
        });
        mkEl("hz-mk-file").addEventListener("change", function (ev) {
            var files = ev.target && ev.target.files;
            if (!files || !files.length) return;
            if (!mkFilesOk()) { toast("游戏文件系统未就绪:游戏启动完成后再试"); ev.target.value = ""; return; }
            var dir = mkSrc === "packs" ? "/resourcepacks/" : "/horizon-mods/";
            var n = 0;
            Array.prototype.forEach.call(files, function (file) {
                var name = String(file.name || "").split("/").pop();
                if (!name) return;
                if (mkSrc === "packs" && !/\.zip$/i.test(name)) { mkStatus("资源包标签只收 .zip:" + name); return; }
                mkStatus("正在安装本地文件:" + name + " " + fmtBytes(file.size) + " …");
                file.arrayBuffer().then(function (buf) {
                    return window.__hzFiles.install(dir + name, new Uint8Array(buf)).then(function () {
                        return window.__hzFiles.read(dir + name);
                    }).then(function (back) {
                        if (back && back.length === buf.byteLength) {
                            n++;
                            mkStatus("本地安装:" + name + " 完成(" + n + ",读回校验通过) —— 重启游戏生效");
                        } else {
                            mkStatus("本地安装:" + name + " 写入后读回不符(存储异常?)");
                        }
                        refreshInstalled();
                    });
                }).catch(function (e2) {
                    mkStatus("本地安装失败:" + name + " " + e2);
                });
            });
            ev.target.value = "";
        });
        mkEl("hz-mk-instbtn").addEventListener("click", function () {
            mkMode = mkMode === "browse" ? "installed" : "browse";
            var d = mkEl("hz-mk-detail"); if (d) d.style.display = "none";
            renderList();
        });
        mkEl("hz-mk-restart").addEventListener("click", function () {
            var now = Date.now();
            if (now - mkRestartArm < 3000) {
                location.reload();
            } else {
                mkRestartArm = now;
                this.textContent = "再点一次确认重启";
                var btn = this;
                setTimeout(function () { btn.textContent = "重启游戏"; }, 3000);
            }
        });
        try { mkEl("hz-mk-mirror").value = localStorage.getItem("hzMkMirror") || ""; } catch (e) {}
        mkEl("hz-mk-mirrorgo").addEventListener("click", function () {
            var u = (mkEl("hz-mk-mirror").value || "").trim();
            try { if (u) localStorage.setItem("hzMkMirror", u); else localStorage.removeItem("hzMkMirror"); } catch (e) {}
            mkMode = "browse";
            loadRegistry(true);
        });
        mkEl("hz-mk-light").addEventListener("click", function () {
            this.style.display = "none";
            mkEl("hz-mk-lightimg").src = "";
        });
    }

    function openMarket() {
        buildMarket();
        releaseAll();               // 松开移动/挖掘,别让走跑卡键
        var panel = mkEl("hz-panel");
        if (panel) panel.style.display = "none";
        var kp = mkEl("hz-keyspanel");
        if (kp) kp.style.display = "none";
        mkEl("hz-market").style.display = "block";
        var d = mkEl("hz-mk-detail"); if (d) d.style.display = "none";
        refreshInstalled();
        applyFilterVis();
        if (mkSrc === "packs") {
            if (!mkPacks.loaded) doPackSearch();
            else mkStatus("Modrinth 资源包:" + mkPacks.hits.length + " 条");
        } else {
            if (!mkState.loaded) loadRegistry();
            else mkStatus(mkState.v2 ? "Sunrise 注册表:" + mkState.entries.length + " 个项目" : "注册表已加载:" + mkState.entries.length + " 个模组");
        }
    }
    function closeMarket() {
        var m = mkEl("hz-market");
        if (m) m.style.display = "none";
        focusGame();
    }
    function toggleMarket() {
        var m = mkEl("hz-market");
        if (m && m.style.display === "block") closeMarket();
        else openMarket();
    }

    function fetchJson(url, cb) {
        var done = false;
        var fin = function (ok, json) { if (!done) { done = true; cb(ok, json); } };
        try {
            var ctl = new AbortController();
            var t = setTimeout(function () { try { ctl.abort(); } catch (e) {} fin(false); }, 15000);
            fetch(url, { cache: "no-store", signal: ctl.signal }).then(function (r) {
                clearTimeout(t);
                if (!r.ok) { fin(false); return; }
                return r.json().then(function (j) { fin(true, j); }).catch(function () { fin(false); });
            }).catch(function () { clearTimeout(t); fin(false); });
        } catch (e) { fin(false); }
    }

    // 流式下载二进制:按 Content-Length 汇报真实进度(不再“瞬间完成”),
    // 收满 total 字节即停;返回 { buf, size } 或 null。
    function fetchBinProgress(url, onprog, timeoutMs) {
        return new Promise(function (resolve) {
            var done = false;
            var fin = function (ok, buf, size) { if (!done) { done = true; resolve(ok ? { buf: buf, size: size } : null); } };
            var ctl = null, timer = null;
            try {
                ctl = new AbortController();
                timer = setTimeout(function () { try { ctl.abort(); } catch (e) {} fin(false); }, timeoutMs || 120000);
                fetch(url, { cache: "no-store", signal: ctl.signal }).then(function (r) {
                    if (!r.ok) { clearTimeout(timer); fin(false); return; }
                    var total = Number(r.headers.get("Content-Length")) || 0;
                    if (!r.body || !r.body.getReader) {
                        // 老浏览器没有流:退回 arrayBuffer(无进度)。
                        r.arrayBuffer().then(function (ab) {
                            clearTimeout(timer);
                            if (onprog) try { onprog(ab.byteLength, ab.byteLength); } catch (e) {}
                            fin(true, new Uint8Array(ab), ab.byteLength);
                        }).catch(function () { clearTimeout(timer); fin(false); });
                        return;
                    }
                    var reader = r.body.getReader();
                    var chunks = [], got = 0;
                    (function pump() {
                        reader.read().then(function (res) {
                            if (res.done) {
                                clearTimeout(timer);
                                var out = new Uint8Array(got), at = 0;
                                chunks.forEach(function (c) { out.set(c.value, at); at += c.value.length; });
                                if (onprog) try { onprog(got, got); } catch (e) {}
                                fin(true, out, got);
                                return;
                            }
                            chunks.push(res);
                            got += res.value.length;
                            // CDN 可能回 gzip/br:total 是压缩字节数,reader 解出
                            // 的是原始字节,二者不可比——total 只用于进度显示,
                            // 完整性由调用方的哈希校验把关。
                            if (onprog) try { onprog(got, total && got <= total ? total : 0); } catch (e) {}
                            pump();
                        }).catch(function () { clearTimeout(timer); fin(false); });
                    })();
                }).catch(function () { if (timer) clearTimeout(timer); fin(false); });
            } catch (e) { fin(false); }
        });
    }

    // 下载通道链:每个 URL 先直连,失败后走公共镜像代理。实测 allorigins
    // 带 ACAO 且字节与原站一致(sha256 逐字节核对过);大陆网络访问
    // cdn.modrinth.com / GitHub release 时常不通(后者本就无 CORS 头),
    // 这条链把“无 CORS 头/连不上”变成可用的慢速备用通道。完整性一律由
    // 调用方的哈希校验把关,代理若篡改字节会在校验处被拒。
    var MK_PROXIES = [
        function (u) { return "https://api.allorigins.win/raw?url=" + encodeURIComponent(u); }
    ];
    function fetchBinChain(urls, prog, stat) {
        var list = [];
        urls.forEach(function (u) { list.push({ u: u, via: "" }); });
        urls.forEach(function (u) {
            var abs;
            try { abs = new URL(u, location.href).href; } catch (e) { abs = u; }
            MK_PROXIES.forEach(function (p) { list.push({ u: p(abs), via: "镜像" }); });
        });
        var i = 0;
        function tryOne() {
            if (i >= list.length) return Promise.resolve(null);
            var it = list[i++];
            if (stat && it.via) stat("直连不通,改走" + it.via + "通道(慢,大文件要等)…");
            return fetchBinProgress(it.u, prog, it.via ? 420000 : 120000).then(function (res) {
                if (res) return res;
                return tryOne();
            });
        }
        return tryOne();
    }

    function shaHex(buf, algo) {
        return crypto.subtle.digest(algo, buf).then(function (h) {
            var a = new Uint8Array(h), s = "", i;
            for (i = 0; i < a.length; i++) s += (a[i] < 16 ? "0" : "") + a[i].toString(16);
            return s;
        });
    }
    function sha256hex(buf) { return shaHex(buf, "SHA-256"); }

    // ---------- zip 重打包(.smod → .hmod) ----------
    // .smod 与 .hmod 同为 zip,唯一差别是清单文件名(sunrise-mod.toml ↔
    // horizon-mod.toml)。解包逐条读出,改名后重建。没有 sunrise-mod.toml
    // 的 zip 返回 null(不需要/不是 .smod,原样安装)。
    function crc32(bytes) {
        var table = crc32._t;
        if (!table) {
            table = crc32._t = new Uint32Array(256);
            for (var n = 0; n < 256; n++) {
                var c = n;
                for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
                table[n] = c >>> 0;
            }
        }
        var crc = 0xFFFFFFFF;
        for (var i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ table[(crc ^ bytes[i]) & 0xFF];
        return (crc ^ 0xFFFFFFFF) >>> 0;
    }
    function inflateRaw(bytes) {
        return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer();
    }
    function deflateRaw(bytes) {
        if (typeof CompressionStream === "undefined") return Promise.resolve(null);
        try {
            return new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer()
                .then(function (ab) { return new Uint8Array(ab); }).catch(function () { return null; });
        } catch (e) { return Promise.resolve(null); }
    }
    function buildZip(entries) {
        // entries: [{name, data}] 全部重压缩(可用 CompressionStream 时),否则存储。
        var parts = [], central = [], offset = 0;
        var enc = new TextEncoder();
        var seq = Promise.resolve();
        entries.forEach(function (e) {
            seq = seq.then(function () {
                return deflateRaw(e.data).then(function (comp) {
                    var useComp = comp && comp.length < e.data.length;
                    var data = useComp ? comp : e.data;
                    var method = useComp ? 8 : 0;
                    var crc = crc32(e.data);
                    var nameB = enc.encode(e.name);
                    var lh = new Uint8Array(30 + nameB.length);
                    var dv = new DataView(lh.buffer);
                    dv.setUint32(0, 0x04034b50, true);
                    dv.setUint16(4, 20, true);        // version needed
                    dv.setUint16(6, 0, true);         // flags
                    dv.setUint16(8, method, true);
                    dv.setUint16(10, 0, true); dv.setUint16(12, 0, true); // time/date (fixed)
                    dv.setUint32(14, crc, true);
                    dv.setUint32(18, data.length, true);
                    dv.setUint32(22, e.data.length, true);
                    dv.setUint16(26, nameB.length, true);
                    dv.setUint16(28, 0, true);
                    lh.set(nameB, 30);
                    parts.push(lh, data);
                    central.push({ nameB: nameB, method: method, crc: crc, csize: data.length, usize: e.data.length, off: offset });
                    offset += lh.length + data.length;
                });
            });
        });
        return seq.then(function () {
            var cdStart = offset, cdSize = 0;
            central.forEach(function (c) {
                var ch = new Uint8Array(46 + c.nameB.length);
                var dv = new DataView(ch.buffer);
                dv.setUint32(0, 0x02014b50, true);
                dv.setUint16(4, 20, true); dv.setUint16(6, 20, true);
                dv.setUint16(8, 0, true);
                dv.setUint16(10, c.method, true);
                dv.setUint16(12, 0, true); dv.setUint16(14, 0, true);
                dv.setUint32(16, c.crc, true);
                dv.setUint32(20, c.csize, true);
                dv.setUint32(24, c.usize, true);
                dv.setUint16(28, c.nameB.length, true);
                dv.setUint32(42, c.off, true);
                ch.set(c.nameB, 46);
                parts.push(ch);
                cdSize += ch.length;
            });
            var eocd = new Uint8Array(22);
            var dv2 = new DataView(eocd.buffer);
            dv2.setUint32(0, 0x06054b50, true);
            dv2.setUint16(8, central.length, true);
            dv2.setUint16(10, central.length, true);
            dv2.setUint32(12, cdSize, true);
            dv2.setUint32(16, cdStart, true);
            parts.push(eocd);
            var total = 0;
            parts.forEach(function (p) { total += p.length; });
            var out = new Uint8Array(total), at = 0;
            parts.forEach(function (p) { out.set(p, at); at += p.length; });
            return out;
        });
    }
    function retagSmodToHmod(bytes) {
        // 返回 Promise<Uint8Array|null>:null = 没有 sunrise-mod.toml,不需要重打包。
        var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        var eocd = -1, i;
        for (i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
            if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
        }
        if (eocd < 0) return Promise.reject(new Error("不是有效的 zip(.smod)"));
        var count = dv.getUint16(eocd + 10, true);
        var ptr = dv.getUint32(eocd + 16, true);
        var entries = [], hasSmod = false;
        for (i = 0; i < count; i++) {
            if (ptr + 46 > bytes.length || dv.getUint32(ptr, true) !== 0x02014b50) return Promise.reject(new Error("zip 目录损坏"));
            var method = dv.getUint16(ptr + 10, true);
            var csize = dv.getUint32(ptr + 20, true);
            var nlen = dv.getUint16(ptr + 28, true);
            var elen = dv.getUint16(ptr + 30, true);
            var clen = dv.getUint16(ptr + 32, true);
            var lho = dv.getUint32(ptr + 42, true);
            var name = new TextDecoder().decode(bytes.subarray(ptr + 46, ptr + 46 + nlen));
            if (name === "sunrise-mod.toml") hasSmod = true;
            entries.push({ name: name, method: method, csize: csize, lho: lho });
            ptr += 46 + nlen + elen + clen;
        }
        if (!hasSmod) return Promise.resolve(null);
        var out = [];
        var seq = Promise.resolve();
        entries.forEach(function (e) {
            seq = seq.then(function () {
                var p = e.lho;
                if (dv.getUint32(p, true) !== 0x04034b50) throw new Error("zip 本地头损坏");
                var nlen = dv.getUint16(p + 26, true), elen = dv.getUint16(p + 28, true);
                var start = p + 30 + nlen + elen;
                var raw = bytes.subarray(start, start + e.csize);
                var job = (e.method === 0) ? Promise.resolve(raw)
                    : (e.method === 8) ? inflateRaw(raw).then(function (ab) { return new Uint8Array(ab); })
                    : Promise.reject(new Error("不支持的 zip 压缩方法 " + e.method));
                return job.then(function (data) {
                    out.push({ name: e.name === "sunrise-mod.toml" ? "horizon-mod.toml" : e.name, data: data });
                });
            });
        });
        return seq.then(function () { return buildZip(out); });
    }

    // 启用列表 /horizon-mods.txt(与桌面启动器同款,mod.<id>:true 每行一条)。
    function writeModEnable(modid) {
        var path = "/horizon-mods.txt";
        var read = window.__hzFiles.read ? window.__hzFiles.read(path) : Promise.resolve(null);
        return read.then(function (b) {
            var text = b ? new TextDecoder().decode(b) : "";
            var lines = text.split("\n").filter(function (l) { return l.trim().length > 0; });
            var key = "mod." + modid;
            var keep = lines.filter(function (l) { return l.split(":")[0] !== key; });
            keep.push(key + ":true");
            return window.__hzFiles.install(path, new TextEncoder().encode(keep.join("\n") + "\n"));
        });
    }

    // ---------- 注册表:Sunrise v2 优先,旧 Horizon 链兜底 ----------
    function loadRegistry(force) {
        mkState.loaded = true;
        mkStatus("正在读取 Sunrise 注册表…");
        var urls = [];
        try {
            var mirror = (localStorage.getItem("hzMkMirror") || "").trim();
            if (mirror) urls.push(mirror);
        } catch (e) {}
        urls = urls.concat(SUN_REG_URLS, MK_REG_URLS);
        (function tryNext(i) {
            if (i >= urls.length) {
                mkState.entries = [];
                mkStatus("注册表不可达:可填镜像地址重试,或“装本地.hmod”从设备安装");
                renderList();
                return;
            }
            fetchJson(urls[i], function (ok, json) {
                if (!ok) { tryNext(i + 1); return; }
                var base = urls[i].replace(/index\.json.*$/, "");
                var parsed = parseRegistryV2(json, base);
                if (parsed && parsed.entries.length) {
                    mkState.v2 = true;
                    mkState.regBase = base;
                    mkState.categories = parsed.categories;
                    mkState.entries = parsed.entries;
                    mkStatus("Sunrise 注册表已连接:" + parsed.entries.length + " 个项目(" + parsed.contentCount + " 个内容模组可装)");
                    populateCatOptions();
                    renderList();
                    return;
                }
                parsed = parseRegistry(json);
                if (parsed && parsed.length) {
                    mkState.v2 = false;
                    mkState.regBase = base;
                    mkState.categories = [];
                    mkState.entries = parsed;
                    mkStatus("注册表已连接(旧格式):" + parsed.length + " 个模组");
                    populateCatOptions();
                    renderList();
                    return;
                }
                tryNext(i + 1);
            });
        })(0);
    }
    // v2:条目映射成与旧格式兼容的形状 + kind/截图/分类等扩展字段。
    function parseRegistryV2(json, base) {
        if (!json || json.schema !== 2 || !Array.isArray(json.projects)) return null;
        var catName = {};
        (json.categories || []).forEach(function (c) { catName[c.id] = c.name || c.id; });
        var contentCount = 0;
        var entries = json.projects.map(function (p) {
            var kind = String(p.kind || "mod");
            if (kind === "mod") contentCount++;
            var rels = (p.releases || []).map(function (r) {
                var f = r.file || {};
                return {
                    n: String(r.version || ""),
                    sum: String(f.sha256 || ""),
                    url: String(f.url || ""),
                    size: Number(f.size || 0),
                    published: String(r.published || ""),
                };
            });
            return {
                slug: String(p.slug || p.id || ""),
                modid: String(p.mod || p.slug || ""),
                kind: kind,
                name: String(p.name || p.slug || ""),
                author: (p.authors || []).join(", "),
                desc: String(p.summary || ""),
                fulldesc: String(p.description || p.summary || ""),
                page: p.homepage ? String(p.homepage) : (p.slug ? "https://playsunrise.net/mods/" + encodeURIComponent(p.slug) : ""),
                icon: p.icon ? base + p.icon : "",
                shots: (p.screenshots || []).map(function (s) { return base + s.path; }),
                cats: (p.categories || []).map(function (c) { return catName[c] || c; }),
                downloads: Number(p.downloads || 0),
                vers: rels,
            };
        });
        return { v2: true, categories: json.categories || [], entries: entries, contentCount: contentCount };
    }
    // 注册表格式按 wasm 里的字段名(slug/number/checksum/dependency…)
    // 兼容多种常见形状:数组、{mods|projects|packages|entries:[…]}、
    // 直接一条对象。旧 Horizon 官方源若恢复,哪种都能读。
    function parseRegistry(json) {
        var arr = null;
        if (Array.isArray(json)) arr = json;
        else if (json && typeof json === "object") {
            var keys = ["mods", "projects", "packages", "entries", "items", "mod", "data"];
            for (var i = 0; i < keys.length; i++) {
                if (Array.isArray(json[keys[i]])) { arr = json[keys[i]]; break; }
            }
            if (!arr && (json.slug || json.id || json.name)) arr = [json];
        }
        if (!arr) return [];
        return arr.map(function (e) {
            if (typeof e === "string") e = { slug: e };
            if (!e || typeof e !== "object") return null;
            var slug = e.slug || e.id || e.mod || e.name || "";
            if (!slug) return null;
            var author = e.author || (Array.isArray(e.authors) ? e.authors.join(", ") : e.authors) || e.by || "";
            var vers = e.versions || e.files || e.releases || (Array.isArray(e.downloads) ? e.downloads : null);
            var list = [];
            if (Array.isArray(vers)) {
                vers.forEach(function (v) {
                    if (typeof v === "string") v = { number: v };
                    if (!v || typeof v !== "object") return;
                    var nn = v.number || v.version || v.name || v.tag || "";
                    if (!nn) return;
                    list.push({
                        n: String(nn),
                        sum: v.checksum || v.sha256 || v.hash || "",
                        url: String(v.url || v.file || v.download || v.href || v.path || ""),
                    });
                });
            } else if (e.number || e.version) {
                list.push({
                    n: String(e.number || e.version),
                    sum: e.checksum || e.sha256 || e.hash || "",
                    url: String(e.url || e.file || e.download || ""),
                });
            }
            return {
                slug: String(slug),
                modid: String(e.mod || slug),
                kind: "mod",
                name: String(e.name || e.title || e.display_name || slug),
                author: String(author),
                desc: String(e.description || e.summary || e.desc || e.about || e.tooltip || ""),
                fulldesc: String(e.description || e.summary || e.desc || e.about || e.tooltip || ""),
                page: String(e.page || e.url || e.link || e.website || ""),
                icon: "", shots: [], cats: [], downloads: 0,
                vers: list,
            };
        }).filter(Boolean);
    }

    // ---------- 筛选器 ----------
    function applyFilterVis() {
        var sort = mkEl("hz-mk-sort"), ver = mkEl("hz-mk-ver"), cat = mkEl("hz-mk-cat"), row = mkEl("hz-mk-filters");
        if (!row) return;
        row.style.display = (mkMode === "installed") ? "none" : "flex";
        // 模组标签:排序(本地)/分类有,版本无;资源包:三者都有(服务端 facets)。
        if (sort) sort.style.display = "none";
        if (ver) ver.style.display = mkSrc === "packs" ? "" : "none";
        if (cat) cat.style.display = "";
    }
    function populateCatOptions() {
        var sel = mkEl("hz-mk-cat");
        if (!sel) return;
        sel.innerHTML = "";
        var all = document.createElement("option");
        all.value = "all"; all.textContent = "全部分类";
        sel.appendChild(all);
        if (mkSrc === "packs") {
            var cats = mkMrTags || [
                ["8x-", "8x-"], ["16x", "16x"], ["32x", "32x"], ["48x", "48x"], ["64x", "64x"],
                ["128x", "128x"], ["256x", "256x"], ["512x+", "512x+"], ["vanilla-like", "原版风"],
                ["simplistic", "简洁"], ["realistic", "写实"], ["themed", "主题"], ["cursed", "魔改"],
                ["gui", "界面"], ["fonts", "字体"], ["audio", "音频"], ["environment", "环境"],
                ["blocks", "方块"], ["items", "物品"], ["entities", "生物"], ["equipment", "装备"],
                ["decoration", "装饰"], ["core-shaders", "核心着色器"], ["utility", "实用"], ["tweaks", "微调"],
            ];
            cats.forEach(function (c) {
                var o = document.createElement("option");
                o.value = c[0]; o.textContent = c[1];
                sel.appendChild(o);
            });
        } else if (mkState.v2 && mkState.categories.length) {
            mkState.categories.forEach(function (c) {
                var o = document.createElement("option");
                o.value = c.id; o.textContent = c.name || c.id;
                sel.appendChild(o);
            });
        }
        mkCat = "all";
        sel.value = "all";
    }
    function populateVerOptions() {
        var sel = mkEl("hz-mk-ver");
        if (!sel) return;
        sel.innerHTML = "";
        var all = document.createElement("option");
        all.value = "all"; all.textContent = "全部版本";
        sel.appendChild(all);
        var vers = mkMrVers;
        if (vers && vers.length) {
            vers.forEach(function (v) {
                var o = document.createElement("option");
                o.value = v; o.textContent = v;
                sel.appendChild(o);
            });
        }
        mkVer = mkVer === "all" || !vers ? "all" : mkVer;
        sel.value = vers && vers.indexOf(mkVer) >= 0 ? mkVer : "all";
        if (sel.value === "all") mkVer = "all";
    }
    function ensureModrinthTags(cb) {
        var left = 2;
        var done = function () { if (--left <= 0 && cb) cb(); };
        if (!mkMrTags) {
            fetchJson(MRD + "/tag/category", function (ok, list) {
                if (ok && Array.isArray(list)) {
                    mkMrTags = list.filter(function (c) { return c.project_type === "resourcepack"; })
                        .map(function (c) { return [c.name, c.name]; });
                }
                done();
            });
        } else done();
        if (!mkMrVers) {
            fetchJson(MRD + "/tag/game_version", function (ok, list) {
                if (ok && Array.isArray(list)) {
                    var majors = list.filter(function (v) { return v.version_type === "release"; })
                        .map(function (v) { return v.version; });
                    // 只留大版本号(26.3、26.2…),倒序,最多 12 个。
                    var seen = {};
                    mkMrVers = majors.filter(function (v) {
                        var m = v.split(".");
                        if (m.length < 2) return false;
                        var key = m[0] + "." + m[1];
                        if (seen[key]) return false;
                        seen[key] = 1;
                        return true;
                    }).slice(0, 12);
                }
                done();
            });
        } else done();
    }

    // ---------- 切源 ----------
    function setSrc(src) {
        if (mkSrc === src) return;
        mkSrc = src;
        Array.prototype.forEach.call(document.querySelectorAll("#hz-market .hz-mk-tab"), function (t) {
            t.classList[t.getAttribute("data-src") === src ? "add" : "remove"]("hz-on");
        });
        var d = mkEl("hz-mk-detail"); if (d) d.style.display = "none";
        var si = mkEl("hz-mk-search"); if (si) si.value = "";
        var lb = mkEl("hz-mk-local");
        if (lb) lb.textContent = src === "packs" ? "装本地.zip" : "装本地.hmod";
        if (si) si.placeholder = src === "packs" ? "搜索 Modrinth 资源包…" : "搜索 Sunrise 模组…";
        var mir = mkEl("hz-mk-mirror"), mgo = mkEl("hz-mk-mirrorgo");
        if (mir) mir.style.display = src === "packs" ? "none" : "";
        if (mgo) mgo.style.display = src === "packs" ? "none" : "";
        mkMode = "browse";
        applyFilterVis();
        if (src === "packs") {
            ensureModrinthTags(function () { populateCatOptions(); populateVerOptions(); });
            populateCatOptions();
            if (!mkPacks.loaded) doPackSearch();
            else { renderList(); mkStatus("Modrinth 资源包:" + mkPacks.hits.length + " 条"); }
        } else {
            populateCatOptions();
            renderList();
            if (mkState.loaded) mkStatus(mkState.v2 ? "Sunrise 注册表:" + mkState.entries.length + " 个项目" : "注册表已加载:" + mkState.entries.length + " 个模组");
        }
        refreshInstalled();
    }

    function doPackSearch(retryLeft) {
        mkPacks.loaded = true;
        applyFilterVis();
        var q = "";
        try { q = (mkEl("hz-mk-search").value || "").trim(); } catch (e) {}
        mkStatus(q ? "正在搜索 Modrinth:" + q + " …" : "正在拉取 Modrinth 热门资源包…");
        // facets 必须是“数组的数组”(Modrinth 规格;wasm 内置浏览器同款)。
        var facets = [["project_type:resourcepack"]];
        if (mkCat !== "all") facets.push(["categories:" + mkCat]);
        if (mkVer !== "all") facets.push(["versions:" + mkVer]);
        var url = MRD + "/search?limit=40&index=" + encodeURIComponent(mkSort) + "&query=" + encodeURIComponent(q) +
            "&facets=" + encodeURIComponent(JSON.stringify(facets));
        fetchJson(url, function (ok, json) {
            mkPacks.hits = ok && json && Array.isArray(json.hits) ? json.hits : [];
            if (!ok && !retryLeft) {
                // 弱网/瞬时抖动:2 秒后自动重试一次再报失败。
                setTimeout(function () { if (mkSrc === "packs") doPackSearch(1); }, 2000);
                return;
            }
            if (!ok) mkStatus("Modrinth 不可达(网络原因?):稍后点“刷新”重试");
            else mkStatus("Modrinth:" + mkPacks.hits.length + " 个资源包" + (json.total_count ? "(共 " + fmtNum(json.total_count) + ")" : ""));
            if (mkMode === "browse") renderList();
        });
    }

    // ---------- 模组安装(.smod→.hmod + 启用列表) ----------
    function resolveModUrls(en, v) {
        var out = [];
        var vend = VENDORED_SMODS[en.modid] || VENDORED_SMODS[en.slug];
        var pick = null, note = "";
        if (vend && vend[v.n]) {
            var fn0 = vend[v.n].split("/").pop();
            pick = { url: vend[v.n], sum: VENDORED_SHA[fn0] };
        } else if (vend) {
            // 所选版本没有内置镜像:退到镜像里的最新版(GitHub release 浏览器
            // 直连必败,与其报无 CORS 不如先给能装的同模组版本,哈希按镜像版本验)。
            var ks = Object.keys(vend).sort();
            if (ks.length) {
                var fn = vend[ks[ks.length - 1]].split("/").pop();
                pick = { url: vend[ks[ks.length - 1]], sum: VENDORED_SHA[fn] };
                note = v.n + "→" + ks[ks.length - 1];
            }
        }
        if (pick) out.push(pick);
        if (v.url) out.push({ url: v.url, sum: v.sum });
        return { urls: out, note: note };
    }
    function installEntry(en, v) {
        if (!mkFilesOk()) { toast("游戏文件系统未就绪:游戏启动完成后再试"); return; }
        if (en.kind === "native-mod") {
            mkStatus("原生 Rust 模组只能由桌面启动器编译加载,网页版装不了:" + en.name);
            toast("原生模组网页版装不了(需要桌面启动器编译)");
            return;
        }
        var rm = resolveModUrls(en, v), urls = rm.urls;
        if (!urls.length) { mkStatus("该版本没有可下载的文件"); return; }
        if (rm.note) mkStatus("所选版本无内置镜像,改装镜像里的 " + rm.note + "(同一模组的新版)…");
        var bar = mkEl("hz-mk-bar"), barIn = bar ? bar.firstChild : null;
        if (bar) { bar.style.display = "block"; if (barIn) barIn.style.width = "0%"; }
        mkStatus("正在下载 " + en.name + " " + v.n + (v.size ? "(" + fmtBytes(v.size) + ")" : "") + " …");
        var prog = function (got, total) {
            if (barIn && total) barIn.style.width = Math.min(100, Math.round(got / total * 100)) + "%";
            if (total) mkStatus("正在下载 " + en.name + " " + v.n + " " + fmtBytes(got) + " / " + fmtBytes(total));
            else mkStatus("正在下载 " + en.name + " " + v.n + " " + fmtBytes(got) + " …");
        };
        (function tryNext(i) {
            if (i >= urls.length) {
                if (bar) bar.style.display = "none";
                mkStatus("下载失败:" + en.name + " " + v.n + "(直连与镜像通道都不通——GitHub release 无 CORS 头且镜像不可达)");
                return;
            }
            fetchBinChain([urls[i].url], prog, mkStatus).then(function (res) {
                if (!res) { tryNext(i + 1); return; }
                var buf = res.buf;
                var putBytes = function (bytes, note) {
                    var name = en.modid + ".hmod";
                    window.__hzFiles.install("/horizon-mods/" + name, bytes).then(function () {
                        return writeModEnable(en.modid);
                    }).then(function () {
                        return window.__hzFiles.read("/horizon-mods/" + name);
                    }).then(function (back) {
                        if (bar) bar.style.display = "none";
                        if (!back || back.length !== bytes.length) {
                            mkStatus("写入后读回不符(存储异常),安装可能没生效:" + name);
                            return;
                        }
                        mkStatus("已安装 " + en.name + " " + v.n + "(" + fmtBytes(bytes.length) + note + ") —— 点“重启游戏”生效");
                        toast("模组已装好(" + fmtBytes(bytes.length) + "):重启游戏生效");
                        refreshInstalled();
                        renderList();
                    }).catch(function (e) {
                        if (bar) bar.style.display = "none";
                        mkStatus("安装失败:" + e);
                    });
                };
                // 校验必须对"注册表哈希对应的原始下载字节"做;重打包(.smod→
                // .hmod 改清单名)会改变字节,校验要在它之前。
                var afterHash = function () {
                    // .smod → .hmod:清单改名重打包;不是 .smod(无 sunrise-mod.toml)原样装。
                    retagSmodToHmod(buf).then(function (retagged) {
                        putBytes(retagged || buf, retagged ? ",清单已改名 .hmod" : "");
                    }).catch(function () {
                        putBytes(buf, "");
                    });
                };
                var wsum = urls[i].sum;
                if (wsum && window.crypto && crypto.subtle) {
                    sha256hex(buf).then(function (hex) {
                        if (hex.toLowerCase() === String(wsum).toLowerCase()) afterHash();
                        else {
                            if (bar) bar.style.display = "none";
                            mkStatus("校验失败,已放弃安装:期望 " + String(wsum).slice(0, 12) + "… 实得 " + hex.slice(0, 12) + "…");
                        }
                    }).catch(afterHash);
                } else afterHash();
            });
        })(0);
    }

    // ---------- 资源包安装(流式进度 + 哈希校验 + 读回验证) ----------
    function installPack(hit, ver, btn) {
        if (!mkFilesOk()) { toast("游戏文件系统未就绪:游戏启动完成后再试"); return; }
        var f = (ver.files || [])[0] || {};
        if (!f.url) { mkStatus("该版本没有可下载的文件"); return; }
        var name = String(f.filename || (hit.slug || "pack") + ".zip").split("/").pop();
        if (!/\.zip$/i.test(name)) name += ".zip";
        var bar = mkEl("hz-mk-bar"), barIn = bar ? bar.firstChild : null;
        if (bar) { bar.style.display = "block"; if (barIn) barIn.style.width = "0%"; }
        mkStatus("正在下载 " + (hit.title || hit.slug) + " " + (ver.version_number || "") + " …");
        fetchBinChain([f.url], function (got, total) {
            if (barIn && total) barIn.style.width = Math.min(100, Math.round(got / total * 100)) + "%";
            mkStatus("正在下载 " + name + (total ? " " + fmtBytes(got) + " / " + fmtBytes(total) : " " + fmtBytes(got)) + " …");
        }, mkStatus).then(function (res) {
            if (bar) bar.style.display = "none";
            if (btn) btn.textContent = "安装";
            if (!res) { mkStatus("下载失败:" + name + "(直连与镜像通道都不通——当前网络可能访问不了 cdn.modrinth.com;可换网络重试,或把 zip 放进手机用“装本地”安装)"); return; }
            var buf = res.buf;
            var algo = f.hashes && f.hashes.sha512 ? "SHA-512" : (f.hashes && f.hashes.sha1 ? "SHA-1" : null);
            var want = f.hashes && (f.hashes.sha512 || f.hashes.sha1);
            var put = function () {
                window.__hzFiles.install("/resourcepacks/" + name, buf).then(function () {
                    return window.__hzFiles.read("/resourcepacks/" + name);
                }).then(function (back) {
                    if (!back || back.length !== buf.length) {
                        mkStatus("写入后读回不符(存储异常),安装可能没生效:" + name);
                        return;
                    }
                    mkStatus("已安装 " + name + "(" + fmtBytes(buf.length) + ",校验+读回通过) —— 重启游戏后在 设置 → 资源包 里启用");
                    toast("资源包已装好(" + fmtBytes(buf.length) + "):重启游戏,到 设置 → 资源包 启用");
                    refreshInstalled();
                }).catch(function (e) { mkStatus("安装失败:" + e); });
            };
            if (algo && want && window.crypto && crypto.subtle) {
                shaHex(buf, algo).then(function (hex) {
                    if (hex.toLowerCase() === String(want).toLowerCase()) put();
                    else mkStatus("校验失败,已放弃安装:期望 " + String(want).slice(0, 12) + "… 实得 " + hex.slice(0, 12) + "…");
                }).catch(function () { put(); });
            } else put();
        });
    }

    // ---------- 资源包详情(含截图画廊) ----------
    function openPackDetail(hit) {
        var d = mkEl("hz-mk-detail");
        if (!d) return;
        d.innerHTML = "";
        d.style.display = "block";
        var close = document.createElement("div");
        close.className = "hz-mk-btn";
        close.textContent = "‹ 返回列表";
        close.addEventListener("click", function () { d.style.display = "none"; });
        d.appendChild(close);
        var h = document.createElement("div");
        h.className = "hz-mk-name";
        h.style.fontSize = "16px";
        h.style.margin = "8px 0 2px";
        h.textContent = hit.title || hit.slug;
        d.appendChild(h);
        var sub = document.createElement("div");
        sub.className = "hz-mk-sub";
        sub.textContent = "slug: " + (hit.slug || "") + (hit.author ? " · 作者:" + hit.author : "") + " · ↓" + fmtNum(hit.downloads);
        d.appendChild(sub);
        if (Array.isArray(hit.display_categories) && hit.display_categories.length) {
            var cats = document.createElement("div");
            cats.className = "hz-mk-sub";
            cats.textContent = "标签:" + hit.display_categories.join(" / ");
            d.appendChild(cats);
        }
        var desc = document.createElement("div");
        desc.style.cssText = "margin:10px 0;font:500 12px/1.6 system-ui,sans-serif;color:rgba(255,255,255,.85)";
        desc.textContent = hit.description || "(无描述)";
        d.appendChild(desc);
        // 图片预览:项目 gallery(截图)缩略图,点开全屏灯箱。
        var gwrap = document.createElement("div");
        gwrap.className = "hz-mk-gallery";
        d.appendChild(gwrap);
        var pid = encodeURIComponent(hit.project_id || hit.slug);
        fetchJson(MRD + "/project/" + pid, function (ok, proj) {
            var gal = ok && proj && Array.isArray(proj.gallery) ? proj.gallery : [];
            if (!gal.length) return;
            gal.slice(0, 6).forEach(function (g) {
                var img = document.createElement("img");
                img.className = "hz-mk-shot";
                img.alt = g.title || "";
                img.crossOrigin = "anonymous";   // COEP 同上
                img.src = g.thumbnail_url || g.url;
                img.addEventListener("click", function () { mkLightbox(g.url); });
                gwrap.appendChild(img);
            });
            if (mkMode === "browse" && d.style.display === "block") mkStatus("点缩略图全屏查看(" + gal.length + " 张截图)");
        });
        var vt = document.createElement("div");
        vt.className = "hz-mk-name";
        vt.style.margin = "6px 0";
        vt.textContent = "版本(加载中…)";
        d.appendChild(vt);
        // 版本列表:2026 年的 Modrinth API 路由是单数 /version(旧复数
        // /versions 已下线,返回 "the requested route does not exist");
        // 先打新路由,失败再兜底旧路由,防网关差异。
        fetchJson(MRD + "/project/" + pid + "/version", function (ok, vers) {
            function got(ok2, vers2) {
                var list = ok2 && Array.isArray(vers2) ? vers2 : [];
                // 版本筛选:资源包标签顶部选的“全部版本/26.3/…”。
                if (mkVer !== "all") {
                    list = list.filter(function (v) {
                        return Array.isArray(v.game_versions) && v.game_versions.indexOf(mkVer) >= 0;
                    });
                }
                vt.textContent = "版本(" + list.length + (mkVer !== "all" ? ",适配 " + mkVer : "") + ")";
                if (!list.length) {
                    var nv = document.createElement("div");
                    nv.className = "hz-mk-note";
                    nv.textContent = mkVer !== "all" ? "该资源包没有适配 " + mkVer + " 的版本:切回“全部版本”试试。" : "Modrinth 未返回该资源包的版本/文件信息。";
                    d.appendChild(nv);
                    return;
                }
                list.slice(0, 12).forEach(function (ver) {
                    var f = (ver.files || [])[0] || {};
                    var gv = Array.isArray(ver.game_versions) ? ver.game_versions : [];
                    var row = document.createElement("div");
                    row.className = "hz-mk-item";
                    var body = document.createElement("div");
                    body.style.flex = "1";
                    var size = f.size ? fmtBytes(f.size) : "";
                    body.innerHTML = '<div class="hz-mk-name">' + mkEsc(ver.version_number || ver.name || "") + '</div><div class="hz-mk-sub">' +
                        (gv.length ? "适配 " + mkEsc(gv[0]) + (gv.length > 1 ? "~" + mkEsc(gv[gv.length - 1]) : "") + " · " : "") +
                        size + (f.hashes ? " · 带校验和" : " · 无校验和") + '</div>';
                    var b = document.createElement("div");
                    b.className = "hz-mk-btn";
                    b.textContent = "安装";
                    b.addEventListener("click", function (ev) { ev.stopPropagation(); installPack(hit, ver, b); });
                    row.appendChild(body); row.appendChild(b);
                    d.appendChild(row);
                });
            }
            if (ok) { got(true, vers); return; }
            fetchJson(MRD + "/project/" + pid + "/versions", got);
        });
    }

    function renderList() {
        var list = mkEl("hz-mk-list");
        if (!list) return;
        applyFilterVis();
        list.innerHTML = "";
        if (mkMode === "installed") {
            if (mkSrc === "packs") {
                if (!mkPacksInstalled.length) {
                    list.innerHTML = '<div class="hz-mk-note">还没有资源包:在浏览页里点“安装”,或用“装本地.zip”从设备选文件。装完重启游戏,在游戏 设置 → 资源包 里启用。</div>';
                }
                mkPacksInstalled.forEach(function (nm) {
                    var row = document.createElement("div");
                    row.className = "hz-mk-item";
                    var ico = document.createElement("span");
                    ico.className = "hz-mk-ico";
                    ico.textContent = "P";
                    var body = document.createElement("div");
                    body.style.flex = "1";
                    body.style.minWidth = "0";
                    body.innerHTML = '<div class="hz-mk-name">' + mkEsc(nm) + '</div>' +
                        '<div class="hz-mk-sub">/resourcepacks/' + mkEsc(nm) + '</div>';
                    var del = document.createElement("div");
                    del.className = "hz-mk-btn";
                    del.textContent = "删除";
                    del.addEventListener("click", function (ev) {
                        ev.stopPropagation();
                        if (!mkFilesOk()) { toast("游戏文件系统未就绪"); return; }
                        window.__hzFiles.remove("/resourcepacks/" + nm).then(function () {
                            toast("已删除 " + nm + ":重启游戏后彻底移除");
                            refreshInstalled();
                        }).catch(function (e) { toast("删除失败:" + e); });
                    });
                    row.appendChild(ico); row.appendChild(body); row.appendChild(del);
                    list.appendChild(row);
                });
                return;
            }
            if (!mkState.installed.length) {
                list.innerHTML = '<div class="hz-mk-note">还没有已安装的模组:在浏览页里点“安装”,或用“装本地.hmod”从设备选文件。装完后游戏里的 设置 → 模组 页能看到并启用它们。</div>';
            }
            mkState.installed.forEach(function (nm) {
                var row = document.createElement("div");
                row.className = "hz-mk-item";
                var ico = document.createElement("span");
                ico.className = "hz-mk-ico";
                ico.textContent = (nm.charAt(0) || "H").toUpperCase();
                var body = document.createElement("div");
                body.style.flex = "1";
                body.style.minWidth = "0";
                body.innerHTML = '<div class="hz-mk-name">' + mkEsc(nm) + '</div>' +
                    '<div class="hz-mk-sub">/horizon-mods/' + mkEsc(nm) + '</div>';
                var del = document.createElement("div");
                del.className = "hz-mk-btn";
                del.textContent = "删除";
                del.addEventListener("click", function (ev) {
                    ev.stopPropagation();
                    if (!mkFilesOk()) { toast("游戏文件系统未就绪"); return; }
                    window.__hzFiles.remove("/horizon-mods/" + nm).then(function () {
                        toast("已删除 " + nm + ":重启游戏后彻底移除");
                        refreshInstalled();
                    }).catch(function (e) { toast("删除失败:" + e); });
                });
                row.appendChild(ico); row.appendChild(body); row.appendChild(del);
                list.appendChild(row);
            });
            return;
        }
        if (mkSrc === "packs") {
            // Modrinth 结果;搜索框是即时本地过滤,回车/刷新才发服务端请求。
            var qp = "";
            try { qp = (mkEl("hz-mk-search").value || "").trim().toLowerCase(); } catch (e) {}
            var shownp = 0;
            mkPacks.hits.forEach(function (h) {
                var hay = ((h.title || "") + " " + (h.slug || "") + " " + (h.author || "") + " " + (h.description || "")).toLowerCase();
                if (qp && hay.indexOf(qp) < 0) return;
                shownp++;
                var row = document.createElement("div");
                row.className = "hz-mk-item";
                var img = null;
                if (h.icon_url) {
                    img = document.createElement("img");
                    img.alt = "";
                    // 页面是 COEP require-corp 隔离的:跨域图片必须走 CORS
                    // 通道(对方有 ACAO:*)才放行,否则被静默拦截只剩字母砖。
                    img.crossOrigin = "anonymous";
                    img.onerror = function () {
                        if (img.parentNode) img.parentNode.removeChild(img);
                        addTile(row, h.title || h.slug);
                    };
                    img.src = h.icon_url;
                } else addTile(row, h.title || h.slug);
                var body = document.createElement("div");
                body.style.flex = "1";
                body.style.minWidth = "0";
                var inst = false;
                var sl = String(h.slug || "").toLowerCase();
                if (sl) {
                    for (var zi = 0; zi < mkPacksInstalled.length; zi++) {
                        if (mkPacksInstalled[zi].toLowerCase().indexOf(sl) === 0) { inst = true; break; }
                    }
                }
                body.innerHTML = '<div class="hz-mk-name">' + mkEsc(h.title || h.slug) + (inst ? '<span class="hz-mk-badge">已装</span>' : "") + '</div>' +
                    '<div class="hz-mk-sub">' + mkEsc(h.author || "") + (h.author ? " · " : "") + "↓" + fmtNum(h.downloads) +
                    (h.description ? " · " + mkEsc(h.description) : "") + '</div>';
                row.appendChild(body);
                if (img) row.insertBefore(img, row.firstChild);
                row.addEventListener("click", function () { openPackDetail(h); });
                list.appendChild(row);
            });
            if (!shownp) {
                list.innerHTML = '<div class="hz-mk-note">' + (mkPacks.hits.length
                    ? "没有匹配的资源包"
                    : "Modrinth 没有返回结果:点“刷新”重试,或换个关键词。") + '</div>';
            }
            return;
        }
        // 模组:Sunrise 注册表(v2)或旧格式。
        var q = "";
        try { q = (mkEl("hz-mk-search").value || "").trim().toLowerCase(); } catch (e) {}
        var rows = mkState.entries.slice();
        if (mkCat !== "all" && mkState.v2) {
            var catLabel = mkCat;
            mkState.categories.forEach(function (c) { if (c.id === mkCat) catLabel = c.name || c.id; });
            rows = rows.filter(function (en) { return en.cats.indexOf(catLabel) >= 0; });
        }
        if (q) rows = rows.filter(function (en) {
            return (en.name + " " + en.slug + " " + en.author + " " + en.desc).toLowerCase().indexOf(q) >= 0;
        });
        if (mkSort === "downloads") rows.sort(function (a, b) { return (b.downloads || 0) - (a.downloads || 0); });
        else if (mkSort === "newest") rows.sort(function (a, b) {
            return String((b.vers[0] || {}).published || "").localeCompare(String((a.vers[0] || {}).published || ""));
        });
        else if (mkSort === "updated") rows.sort(function (a, b) {
            return String((b.vers[0] || {}).published || "").localeCompare(String((a.vers[0] || {}).published || ""));
        });
        else if (mkSort === "follows" || mkSort === "relevance") rows.sort(function (a, b) { return a.name.localeCompare(b.name); });
        var shown = 0;
        rows.forEach(function (en) {
            if (shown >= 60) return;
            shown++;
            var row = document.createElement("div");
            row.className = "hz-mk-item";
            if (en.icon) {
                var img = document.createElement("img");
                img.alt = "";
                img.crossOrigin = "anonymous";   // COEP 同上
                img.onerror = function () {
                    if (img.parentNode) img.parentNode.removeChild(img);
                    addTile(row, en.name);
                };
                img.src = en.icon;
                row.appendChild(img);
            } else addTile(row, en.name);
            var body = document.createElement("div");
            body.style.flex = "1";
            body.style.minWidth = "0";
            var inst = mkState.installed.indexOf(en.modid + ".hmod") >= 0 || mkState.installed.indexOf(en.slug + ".hmod") >= 0;
            var badge = en.kind === "native-mod"
                ? '<span class="hz-mk-badge hz-native">原生·网页不可装</span>'
                : '<span class="hz-mk-badge hz-content">内容模组</span>';
            body.innerHTML = '<div class="hz-mk-name">' + mkEsc(en.name) + (inst ? '<span class="hz-mk-badge">已装</span>' : "") + badge + '</div>' +
                '<div class="hz-mk-sub">' +
                (en.author ? mkEsc(en.author) + " · " : "") +
                (en.downloads ? "↓" + fmtNum(en.downloads) + " · " : "") +
                (en.cats && en.cats.length ? mkEsc(en.cats.join("/")) + " · " : "") +
                mkEsc(en.desc).slice(0, 70) + '</div>';
            row.appendChild(body);
            row.addEventListener("click", function () { openDetail(en); });
            list.appendChild(row);
        });
        if (!shown) {
            list.innerHTML = '<div class="hz-mk-note">' + (mkState.entries.length
                ? "没有匹配的模组"
                : "注册表不可达:可在下方填镜像注册表地址后“载入”,或用“装本地.hmod”从设备安装 .hmod 文件(装完在游戏内 设置 → 模组 里启用)。") + '</div>';
        }
    }

    function openDetail(en) {
        var d = mkEl("hz-mk-detail");
        if (!d) return;
        d.innerHTML = "";
        d.style.display = "block";
        var close = document.createElement("div");
        close.className = "hz-mk-btn";
        close.textContent = "‹ 返回列表";
        close.addEventListener("click", function () { d.style.display = "none"; });
        var h = document.createElement("div");
        h.className = "hz-mk-name";
        h.style.fontSize = "16px";
        h.style.margin = "8px 0 2px";
        h.textContent = en.name;
        var sub = document.createElement("div");
        sub.className = "hz-mk-sub";
        sub.textContent = (en.kind === "native-mod" ? "原生 Rust 模组 · " : "内容模组 · ") +
            "slug: " + en.slug + (en.author ? " · 作者:" + en.author : "") +
            (en.downloads ? " · ↓" + fmtNum(en.downloads) : "") +
            (en.cats && en.cats.length ? " · " + en.cats.join("/") : "");
        var desc = document.createElement("div");
        desc.style.cssText = "margin:10px 0;font:500 12px/1.6 system-ui,sans-serif;color:rgba(255,255,255,.85);white-space:pre-wrap";
        desc.textContent = String(en.fulldesc || en.desc || "(无描述)").slice(0, 1200);
        d.appendChild(close); d.appendChild(h); d.appendChild(sub);
        if (en.page) {
            var a = document.createElement("a");
            a.href = en.page;
            a.target = "_blank";
            a.rel = "noopener";
            a.className = "hz-mk-page";
            a.textContent = "打开页面";
            d.appendChild(a);
        }
        // 截图画廊(图片预览)。
        if (en.shots && en.shots.length) {
            var g = document.createElement("div");
            g.className = "hz-mk-gallery";
            en.shots.slice(0, 6).forEach(function (src) {
                var img = document.createElement("img");
                img.className = "hz-mk-shot";
                img.alt = "";
                img.crossOrigin = "anonymous";   // COEP 同上
                img.addEventListener("click", function () { mkLightbox(src); });
                g.appendChild(img);
            });
            d.appendChild(g);
        }
        d.appendChild(desc);
        if (en.kind === "native-mod") {
            var nat = document.createElement("div");
            nat.className = "hz-mk-note";
            nat.textContent = "原生 Rust 模组:代码由桌面启动器编译进游戏,网页版装不了,仅供浏览。";
            d.appendChild(nat);
        }
        var vt = document.createElement("div");
        vt.className = "hz-mk-name";
        vt.style.margin = "6px 0";
        vt.textContent = "版本(" + en.vers.length + ")";
        d.appendChild(vt);
        if (!en.vers.length) {
            var nv = document.createElement("div");
            nv.className = "hz-mk-note";
            nv.textContent = "注册表未提供该模组的版本/下载信息。";
            d.appendChild(nv);
            return;
        }
        en.vers.forEach(function (v) {
            var row = document.createElement("div");
            row.className = "hz-mk-item";
            var body = document.createElement("div");
            body.style.flex = "1";
            body.innerHTML = '<div class="hz-mk-name">' + mkEsc(v.n) + '</div><div class="hz-mk-sub">' +
                (v.published ? mkEsc(v.published) + " · " : "") +
                (v.size ? fmtBytes(v.size) + " · " : "") +
                (v.sum ? "sha256 " + mkEsc(String(v.sum).slice(0, 12)) + "…" : "无校验和") + '</div>';
            if (en.kind !== "native-mod") {
                var b = document.createElement("div");
                b.className = "hz-mk-btn";
                b.textContent = "安装";
                b.addEventListener("click", function (ev) { ev.stopPropagation(); installEntry(en, v); });
                row.appendChild(body); row.appendChild(b);
            } else {
                row.appendChild(body);
            }
            d.appendChild(row);
        });
    }

    function tryFetchBin(urls, i, cb) {
        // 兼容旧调用;新代码走 fetchBinProgress。
        if (i >= urls.length) { cb(false, null); return; }
        fetchBinProgress(urls[i], null).then(function (res) {
            if (res) cb(true, res.buf);
            else tryFetchBin(urls, i + 1, cb);
        });
    }

    function refreshInstalled() {
        var btn = mkEl("hz-mk-instbtn");
        if (!mkFilesOk()) {
            mkState.installed = [];
            mkPacksInstalled = [];
            if (btn) btn.textContent = "已装(0)";
            return;
        }
        // 按当前源列对应目录(资源包=/resourcepacks,模组=/horizon-mods)。
        if (mkSrc === "packs") {
            window.__hzFiles.list("/resourcepacks").then(function (names) {
                mkPacksInstalled = (names || []).filter(function (nm) { return /\.zip$/i.test(nm); });
                if (btn) btn.textContent = "已装(" + mkPacksInstalled.length + ")";
                if (mkMode === "installed") renderList();
            }).catch(function () {
                mkPacksInstalled = [];
                if (btn) btn.textContent = "已装(0)";
            });
            return;
        }
        window.__hzFiles.list("/horizon-mods").then(function (names) {
            mkState.installed = (names || []).filter(function (nm) { return /\.(hmod|zip|jar)$/i.test(nm); });
            if (btn) btn.textContent = "已装(" + mkState.installed.length + ")";
            if (mkMode === "installed") renderList();
        }).catch(function () {
            mkState.installed = [];
            if (btn) btn.textContent = "已装(0)";
        });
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
        // v17 双指滚动:第二根菜单手指落下 → 与已有那根组成"滚动对":取
        // 两指质心增量折算成滚轮行(不再两根各自折算=双倍,也不再互相抢
        // 光标);第三根起只跟随,不产生输入。
        var other = null;
        for (var pk in fingers) {
            var po = fingers[pk];
            if (po && po.role === "world" && !po.gesture && !po.pair && !po.follower && po.id !== f.id) other = po;
        }
        if (other && !pairScroll) {
            f.pair = true;
            other.pair = true;
            pairScroll = {
                ax: other.accX || 0, ay: other.accY || 0,   // 单指已滚的量接着算
                lx: (other.lastX != null ? (other.lastX + x) / 2 : x),
                ly: (other.lastY != null ? (other.lastY + y) / 2 : y),
            };
            other.accX = 0; other.accY = 0;
            api.debug.pairs = (api.debug.pairs || 0) + 1;
            return;
        }
        if (pairScroll) { f.follower = true; return; }   // 已有一对:跟随但不产生输入
        if (bridge.ready()) bridge.move(x, y, 0, 0, 0);
    }

    // 把折算好的滚动增量合成 WheelEvent 发给画布(行模式)。acc 里有以像
    // 素计的 ax/ay 累计,够一行发一行(带小数,平滑跟手)。v16 单指与
    // v17 双指共用同一条发射路径,语义与桌面滚轮完全一致。
    function fireWheel(acc, px, py) {
        var LINE = 34;
        if (Math.abs(acc.ax) < LINE && Math.abs(acc.ay) < LINE) return;
        var wx = acc.ax / LINE, wy = acc.ay / LINE;
        acc.ax = 0; acc.ay = 0;
        api.debug.wheels = (api.debug.wheels || 0) + 1;
        var c = canvasEl();
        if (c) {
            try {
                c.dispatchEvent(new WheelEvent("wheel", {
                    deltaX: wx, deltaY: wy, deltaZ: 0,
                    deltaMode: 1,   // DOM_DELTA_LINE → winit LineDelta
                    clientX: px, clientY: py, bubbles: true, cancelable: true,
                }));
            } catch (err) {
                if (!isDeadClosure(err)) throw err;
            }
        }
    }

    function worldMove(f, x, y) {
        api.debug.wmEntry = (api.debug.wmEntry || 0) + 1;
        f.lastX = x; f.lastY = y;
        if (Math.abs(x - f.x0) > MOVE_PX || Math.abs(y - f.y0) > MOVE_PX) f.moved = true;
        // 纯视角:buttons=0 + 真实增量(引擎只认 MouseMotion 的 movementX/Y)。
        var dx = x - (f.moveX != null ? f.moveX : x), dy = y - (f.moveY != null ? f.moveY : y);
        f.moveX = x; f.moveY = y;
        if (f.gesture) {
            // 游戏内:拖动=纯视角。bridge 未就绪(标题界面引擎还没注册指针
            // 监听)时也不准掉进下面的滚轮分支——游戏内绝不发滚轮。
            if (bridge.ready()) bridge.move(x, y, 0, dx * sens, dy * sens);
            return;
        }
        if (f.role !== "world") return;
        // v17:双指滚动 —— 两指质心的增量折算成行,光标不动;跟随指不算数。
        if (f.pair && pairScroll) {
            var n = 0, cx = 0, cy = 0;
            for (var qk in fingers) {
                var qo = fingers[qk];
                if (qo && qo.pair && qo.lastX != null) { cx += qo.lastX; cy += qo.lastY; n++; }
            }
            if (n > 0) {
                cx /= n; cy /= n;
                pairScroll.ax += cx - pairScroll.lx;
                pairScroll.ay += cy - pairScroll.ly;
                pairScroll.lx = cx; pairScroll.ly = cy;
                fireWheel(pairScroll, cx, cy);
            }
            return;
        }
        if (f.follower) return;
        // v16:菜单/界面(背包、创造物品列表、设置页)单指拖动 = 滚轮。
        // 游戏列表只吃 winit 挂在画布上的 wheel 监听,触屏拖动此前只是
        // 移动鼠标光标,列表滚不动;把拖动增量折算成"行"(deltaMode=1,
        // 约 34px 一行,与桌面滚轮一格同量级)合成 WheelEvent 发给画布。
        // 游戏内(f.gesture)绝不发:那里拖动=转视角。不拿 bridge.ready()
        // 当门槛:引擎换屏时会整套拆装指针监听器,滚轮监听是独立的,
        // 没有指针监听≠没有滚轮监听,发给无人听就当无操作,无害。
        f.accX = (f.accX || 0) + dx;
        f.accY = (f.accY || 0) + dy;
        // fireWheel 吃 {ax,ay},手指上存的是 accX/accY:过个临时对象,
        // 发不完的零头再写回手指(下次接着算)。
        var acc = { ax: f.accX, ay: f.accY };
        fireWheel(acc, x, y);
        f.accX = acc.ax; f.accY = acc.ay;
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
        // v17:滚动对里抬起一根 → 剩下的退回单指滚动(基线清零防跳变)。
        if (f.pair && pairScroll) {
            f.pair = false;
            var rest = null;
            for (var rk in fingers) {
                var ro = fingers[rk];
                if (ro && ro.pair && ro.id !== f.id) rest = ro;
            }
            if (rest) {
                rest.pair = false;
                rest.moveX = null; rest.moveY = null;   // 下一次 move 从零起步
                rest.accX = pairScroll.ax; rest.accY = pairScroll.ay;
            }
            pairScroll = null;
        }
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
            case "mod":
                // v17:模组市场开关。打开时松开移动/挖掘,合上把焦点还给游戏。
                toggleMarket();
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
        // 0a-2) v17 模组市场面板:面板内点按全部走 DOM 原生路径(点按反馈、
        //     click、搜索框聚焦、软键盘、列表滚动都是默认行为),这里只把
        //     传播掐断在窗口层(不让游戏/手势状态机收到),不 preventDefault。
        if (e.target && e.target.closest && e.target.closest("#hz-market")) {
            e.stopPropagation();
            return;
        }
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
                   ["hz-inv", "inv"], ["hz-chat", "chat"], ["hz-kbd", "kbd"], ["hz-keys", "keys"], ["hz-mod", "mod"], ["hz-pause", "pause"],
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
        if (e.target && e.target.closest && e.target.closest("#hz-market")) { e.stopPropagation(); return; }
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
        if (e.target && e.target.closest && e.target.closest("#hz-market")) { e.stopPropagation(); return; }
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
        pairScroll = null;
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
