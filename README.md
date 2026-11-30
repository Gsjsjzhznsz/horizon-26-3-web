# Horizon 26.3 浏览器版 · 中文 + MCPE 触屏

Horizon（Rust 重写的 Minecraft Java 26.3）的浏览器版，像 Eaglercraft 一样
打开网页就能玩。默认简体中文，手机触屏按 MC 基岩版（MCPE）像素复古风格操控。

**在线游玩：https://gsjsjzhznsz.github.io/horizon-26-3-web/**

- 手机（iOS / Android）与电脑都用同一个网址；
- 首次打开会下载约 100 MB 资源（之后由 Service Worker 缓存，秒开）；
- iOS 需要 Safari 26+（设置 → Apps → Safari → 高级 → 功能标志 → WebGPU），
  或 Chrome / Edge / Firefox 最新版；
- 页面由 Service Worker 补充跨源隔离响应头（GitHub Pages 本身不发），游戏多线程因此可用。

## 本仓库是什么

在社区移植 nobuildersnotools/horizon-web（基于 horizon-rust/horizon）的
官方演示站逐字节镜像之上，增加页面层增强。游戏 wasm 本体保持原哈希
（`046b554bde911342`）一字未改，全部改动都在页面 / 资源层：

| 内容 | 说明 |
|---|---|
| `index.html` / `main.js` | 中文启动流程、视口钉正（防裁边）、双指缩放拦截、iOS WebGPU 诊断、图形设备丢失自救、默认 zh_cn |
| `touch.js` | MCPE 风格触屏 v8：虚拟指针锁（手势状态机在触摸设备上真正生效）、MCPE 手势（拖=视角/点=放置/长按=挖掘）、左半屏动态摇杆、快捷栏滑动换槽、跳跃/潜行/挖掘/放置/疾跑/丢弃/视角/背包/暂停/聊天/全屏/设置面板（大小/透明度/左手/灵敏度）；winit 触摸桥接 |
| `audio.js` | WebAudio 手势解锁 v3（iOS resume 语义 + interrupted 状态 + 静音缓冲仪式 + 接住 cpal 丢弃的 Promise 拒绝 + “开启声音”悬浮按钮） |
| `sw.js` / `worker.js` | 资源缓存 + 跨源隔离响应头（静态主机可用） |
| `fs/` | 官方资源：boot.tar.gz（原哈希 `bd0de3ef16aa8826`）、manifest、全部声音/语言/纹理松散文件（与官方 manifest 逐字节对账） |
| `pkg/` | 官方 wasm（未改动，原哈希）与胶水代码（仅 `setPointerCapture` 导入加防御） |
| `server.py` + `start.*` | 本地局域网游玩的备用启动器（支持 `--tls`，手机用 https 访问） |

## 主要修复（相对官方演示站）

0. **中文必出字（v8）**：实测本 wasm 构建的 unihex 字体通道在部分真机上不出字形
   （中文=方框）。本版在官方提供器之后追加 131 页 `unicode_page_XX.png` 字形页
   （由官方 unifont.zip 的 .hex 逐像素生成，原版 legacy_unicode 格式，
   `height=8, ascent=7`，显示度量与 unihex 完全一致）：unihex 可用走 unihex，
   不可用则字形页兜底——两条通道殊途同归，中文必定出字，且观感与 MC 原版
   unifont 一致。字形页打包为 `fs/font-unicode.tar.gz`（manifest 按官方
   worldgen 包同机制标 pack，首读一次拉齐）。
   同修：官方站把 worldgen.tar.gz / biome-parameters.tar.gz 放在 `fs/`
   （引擎按 `fs/res/../` 取），此前镜像错放 `fs/res/` 导致 404，进世界缺
   世界生成数据——已归位。

0.5 **v9 触屏与体验重做**：
   - **MCPE 手势**（v6 的“手指在屏幕上就一直在左键挖”根源：拖动被翻译成
     按住左键的鼠标拖动）。v7 手势状态机（游戏内=指针锁定后）：拖动=纯视角、
     轻点=放置/交互、长按 280ms=挖掘（松手停，挖掘中仍可转视角）；
     游戏内左半屏按下=动态原点摇杆（MCPE 式），推到外沿=疾跑。
   - **新按键**：挖掘、疾跑开关、丢弃(Q)、视角(F5)、全屏、设置(齿轮)。
   - **大屏适配**：全部控件尺寸乘 `--hzs`（按屏幕短边自动放大，iPad 上约
     1.8×），设置面板可调大小(小/标准/大/特大)、不透明度、左手镜像布局，
     存 localStorage。
   - **快捷栏换槽修复**：v6 的锁定判定引用了不存在的 `__hzShim`（永远失效），
     改为 `document.pointerLockElement`，游戏内点快捷栏直接换槽位。
   - **声音（iPad/WebKit 加强）**：手势内 resume + 静音缓冲起播仪式；
     进世界后若音频仍被系统挂起，顶部浮出“开启声音”按钮，点一下即在
     手势处理器内解锁。
   - **运行期崩溃自救**：游戏内 wasm 陷阱（Rust panic，页面报
     “Unreachable code should not be executed”）不再冒充“启动出错”：
     自动重启（限 2 次，20 秒稳定后计数清零），仍复现才给出“重新启动/复制
     错误”面板；`panicked at ...` 位置会被捕获展示。
   - **合成指针崩溃修复**：胶水的 `setPointerCapture` 导入加防御——触屏桥的
     假 pointerId 捕获必然抛 NotFoundError，吞掉即可（对真实指针零影响，
     wasm 本体哈希不变）。

0.6 **v10 虚拟指针锁（本次）**——对过 `horizon-os/src/web.rs` 与
   `horizon-client/src/game/window_handler.rs` 后找到的五个真凶，一次全修：
   - **手势全部失灵的真凶**：wasm 上引擎只在浏览器真锁
     （`document.pointerLockElement === canvas`）成立时才消费视角增量，
     且“要锁”时的窗口捕获钩子把所有真实 pointerdown/up 吞掉。触摸设备
     永远锁不上真锁 → 手势状态机从未激活、菜单被吞 → 点按=左键、长按=左键、
     滑动=左键（慢速拖动触发了兜底长按挖掘）、物品栏/快捷栏点不动。
     v8 在页面装“虚拟锁”：游戏调 `requestPointerLock()` = 进游戏内（记
     `hzLock` + 派发合成 `pointerlockchange`，引擎视角通道即刻打开）；
     游戏调 `exitPointerLock()` = 开菜单（清 `hzLock`，透传恢复）。
     触摸设备永不发起真锁——没有拒绝 Promise，没有报错。
   - **“按键就有 2 个报错”的真凶**：iOS Safari 没有 Pointer Lock API，
     winit 的 `set_cursor_grab(None)` → `document.exitPointerLock()`
     直接 TypeError → wasm panic → “正在自动重启(1/2、2/2)”。
     v10 给 Document 补齐安全的 request/exitPointerLock 实现，wasm 不再炸。
   - **音频报错源**：cpal 的 `Stream::play` 丢弃 `resume()` 的 Promise，
     自动播放策略拒绝时控制台多一条 Uncaught (in promise)；audio.js v3
     接管 resume/suspend/close 统一接住拒绝，并支持 iOS 17+ 的 interrupted
     状态（凡“不是 running”都尝试解锁）。
   - **快捷栏滑动换槽**：按下即切、滑过格子边界跟手切（MCPE 同款）。
   - **设置面板新增灵敏度**（0.5×/1×/1.5×/2×，存 localStorage，切挡时
     顶部有提示）；菜单里不再有“长按挖掘”（老兜底在菜单里只会造成误点）。
   - 桌面端（非触摸）全部原样放行，真锁行为一点不变。

1. **默认简体中文**（语言升级逻辑：老存档 en_us 自动升 zh_cn）。
2. **声音可听**：官方演示站的松散资源只带语言/缓存十几个文件，声音整体缺失
   导致完全无声；本仓库按官方 manifest 逐字节镜像了全部 4961 个声音文件；
   audio.js 处理 iOS 手势解锁。iOS 静音拨片拨到静音时无声是系统行为。
3. **字体为 MC 原版**：boot.tar.gz 为官方原件，中文走官方 unifont
   （unihex 按需栅格化，与 MC Java 简中实际字体一致，不膨胀图集）。
4. **画布不裁边**：撤销 100vw/100vh（手机上含地址栏会把 HUD 顶出屏幕），
   改为 fixed+inset:0 并用 visualViewport 钉到实际可视像素。
5. **禁双指缩放**：gesturestart 系 + touch + 双击 + 长按全部拦截，
   html/body `touch-action:none`——这是游戏页，不是网页。
6. **iOS WebGPU 诊断**：区分"非安全上下文(http://)拿不到 navigator.gpu"
   与"浏览器真不支持"，不再误报。
7. **触屏桥接**（v6 起）：winit 只消费鼠标/键盘语义，触摸直打无效；
   桥接层把触摸翻译为鼠标语义（含 coalesced 兼容），菜单点按先定位光标。

### v11 · 手势真机修复（读引擎自己的虚拟锁）+ iOS 适配

v9/v10 的手势在真机上"依旧失败"的根源终于找到：线上胶水的指针锁代码
（pkg/snippets/horizon-os-*/inline1.js）在触屏模式下 `virtualLock = want`
后直接 return——从不调用 `canvas.requestPointerLock()` /
`document.exitPointerLock()`，而 v10 页面 shim 只靠这两个调用武装 `hzLock`，
所以手势状态机从未激活，一切触摸退化成裸鼠标点击（＝"滑动就左键、
点按长按都左键、物品栏点不动"的全部根源）。v11：

- **手势状态机改读引擎自己的锁**：胶水把锁状态暴露在
  `globalThis.__hzShim.virt`（游戏抓取＝真、开菜单＝假），touch.js 直接
  读它 → 拖动＝纯转视角、轻点＝放置/交互、长按≥280ms＝挖掘、左半屏
  动态摇杆、快捷栏点按换槽——全部真正生效；页面 shim 保留兜底。
- **快捷栏几何修正**：按引擎 hud.rs `gui_scale_for` 同款公式算 GUI 缩放，
  182×s 宽的槽条逐格命中，不再用屏宽百分比瞎猜。
- **聊天输入条**：游戏聊天靠键盘事件收文字而触屏没键盘——聊天按钮先发
  KeyT 开游戏聊天屏，再弹一条真实输入框（软键盘可用，含中文），提交时
  逐字符合成 KeyboardEvent 打进游戏再回车；取消发 Escape。
- **全屏按钮**：iPhone 版 Safari 从来没有全屏 API，现在给提示
  （建议加到主屏幕），不再静默无效。
- **iOS 焦点保险**：程序化 focus 后若画布不是 activeElement，补一个合成
  focus 事件（winit 的 has_focus 驱动引擎视角通道）。
- **audio.js v4**：悬浮"开启声音"点按后若一个音频上下文都没建
  （cpal 流没开起来），当场在手势里兜底建一个并做解锁仪式；iPhone/iPad
  文案直接提示静音键；点按后仍无声则弹"检查静音键/媒体音量"提示条。
  iOS 硬件静音键开着时 WebAudio 照样 running 但完全无声——这是网页游戏
  "没声音"最常见的原因，页面无法关闭它，只能提醒。
- **audio/touch 版本化加载**：main.js 按 build.json 内容哈希带 `?v=` 动态
  import，浏览器/Service Worker 的旧 JS 缓存不再可能让修复到不了真机。

## 本地运行（可选）

线上地址即为完整部署。本地局域网玩（同一 WiFi 的手机）：

```
python3 server.py 8080          # 电脑浏览器 http://localhost:8080
python3 server.py 8080 --tls    # 手机用打印出的 https:// 地址
```

任何支持 COOP/COEP 响应头的静态服务器也可直接托管本目录。

## 版权说明

游戏本体为第三方开源项目 Horizon（horizon-rust/horizon）的社区 web 构建；
Minecraft 资源版权归 Mojang/Microsoft 所有，本仓库仅按官方演示站同样的
方式镜像其资源用于浏览器运行，请持有正版。
