# Horizon 26.3 浏览器版 · 中文 + MCPE 触屏

Horizon（Rust 重写的 Minecraft Java 26.3）的浏览器版，像 Eaglercraft 一样
打开网页就能玩。默认简体中文，手机触屏按 MC 基岩版（MCPE）像素复古风格操控。

> **项目现状（2026-12）**：原项目 Horizon 已由社区接棒更名为 **Sunrise**
> （github.com/sunrise-org/sunrise，playsunrise.net；旧 horizon-rust 组织已
> 停止解析）。本仓是 Horizon 末代 **web 构建**的持续维护版——Sunrise fork
> 已砍掉 web 目标（crates 全是原生桌面/服务器），官方不再发布浏览器版，
> 本仓的 wasm 快照就是全网唯一的 web 版本；页面壳层（市场/联机/输入）
> 由本仓持续更新。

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
| `touch.js` | MCPE 风格触屏 v12：死闭包免疫与守卫自愈（removeEventListener 对称包装）、虚拟指针锁、MCPE 手势（拖=视角/点=放置/长按=挖掘）、左半屏动态摇杆、快捷栏滑动换槽、跳跃/潜行/挖掘/放置/疾跑/丢弃/视角/背包/暂停/聊天/全屏/设置面板；winit 触摸桥接 |
| `audio.js` | WebAudio 手势解锁 v5：iOS 采样率被拒自动去选项重试（cpal 硬编码 44.1k vs iPhone 硬件 48k）、iOS resume 语义 + interrupted 状态 + 静音缓冲仪式 + “开启声音”悬浮按钮 |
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

### v12 · 死闭包免疫（"按键/点屏报错重启"根治）+ iOS 无声根治

沙箱里完整复现了真机的"报错重启"链路：游戏拆除窗口/事件循环时（设备丢失
自救失败、加载失败等），winit 会逐个 `removeEventListener` 卸载监听器——
但 v9–v11 只包装了 `addEventListener`：**DOM 里挂的是我们的 wrapped 函数，
winit 卸载时带的是原始函数，匹配不上，永远摘不掉**。闭包被 Rust 侧 drop
后，这些 wrapped 监听器仍挂在 window/画布上，此后任何真实触摸/鼠标事件、
以及桥直调的任何合成事件都会抛
`closure invoked recursively or after being dropped` → 全局错误处理判它
wasm 崩溃 →"游戏遇到内部错误,正在自动重启"＝真机上"按一下按键就报错
重启、点一下屏幕（触发右键）也报错"的全部根源。v12 四路同修 + 守卫扩展：

- **removeEventListener 对称包装**：原始函数→wrapped 翻译后再真正从 DOM
  摘除，并从桥的注册表同步摘除——引擎怎么拆都拆得干；
- **守卫全覆盖**：游戏注册的全部事件类型（指针 + keydown/touchstart/
  wheel/focus…）都套上守卫：真实事件（浏览器原生派发，外部拦不住异常）
  打中死闭包时，守卫把该监听器从 DOM 和注册表永久自我摘除，页面不再陪葬；
- **桥直调与键盘派发自愈**：合成事件打到死闭包 → 从注册表剔除该监听器；
  键盘派发路径同样吞掉死闭包（其余真错误照常冒给全局崩溃处理）；
- **trap() 鉴别**：死闭包错误不计数、不触发自动重启（它从不是游戏崩溃）；
  `canvasEl()` 改取 DOM 最后一个画布（引擎重建窗口后不再打向死画布）。
- **audio.js v5（iOS 无声根治）**：cpal 的 webaudio 宿主硬编码请求
  `new AudioContext({sampleRate: 44100})`，而 Safari 只接受硬件采样率
  （iPhone 是 48 kHz；Chrome 会重采样）→ `NotSupportedError` → 流构建
  失败 → 全程无声。包装类构造捕获后去掉选项重试，上下文落到硬件采样率；
  cpal 的 44100 缓冲由 WebAudio 逐缓冲重采样，音调与节拍不变。

沙箱实测：游戏拆除监听器后，真实鼠标/触摸、桥直调（左键/右键/视角增量）、
键盘派发全部 0 错误、不再自动重启；13+ 个残留死监听器被守卫自动修剪；
AudioContext 采样率被拒→重试成功。wasm 本体哈希不变（`046b554bde911342`）。

### v19.2 · 下载通道链 + 镜像补全（touch.js v19.2 / market/smods）

- **“无 CORS 头”下载失败修复**：两处根因。① 注册表里模组文件全挂在
  GitHub release 资产（**无 CORS 头**，浏览器 fetch 必败），内置镜像却只钉
  了旧版本号——Macaw's Trapdoors 注册表已发 1.2.0，选新版就会绕过镜像直接
  撞 GitHub → 报“无 CORS 头”；② 大陆网络访问 cdn.modrinth.com 时断时续，
  资源包下载同样阵亡。修复：
  1. **镜像补全**：`market/smods/` 现在带全 4 个文件（trapdoors
     1.1.6/1.1.9/1.2.0 + jrftl 0.1.1，全部 sha256 与注册表逐字节核对）；
     所选版本没有镜像时自动回退到镜像里的最新版并提示；
  2. **下载通道链**：每个文件先直连，失败自动走 allorigins 公共镜像代理
     （实测带 ACAO 且字节与原站一致），模组和资源包两条安装路径都接入；
     超时放宽（直连 120s / 镜像 420s）；完整性仍由哈希校验把关，代理
     篡改字节会在校验处被拒装。失败提示改为说明真实原因（网络无法直连
     vs 校验不符），资源包还提示可用“装本地”兜底。
- **“AOT 自建仓库存编译过的模组”调研结论（做不到，原因已钉死）**：
  桌面端的原生模组是 Rust 源码 + `uses.json` 哈希符号表，由启动器编译成
  **原生 dylib** 或 **wasm 客体组**（`sunrise-mod-wasm` crate，内嵌
  Wasmtime，fuel 配额 + epoch 中断，见上游设计文档
  `docs/design/wasm-group-faults.md`）。但本仓的 web wasm 里
  `instantiate`/`wasmi`/`wasmtime`/`uses.json`/`libloading` 字符串计数
  全为 0——**web 构建把模组代码运行时整个裁掉了**，只保留了包类型识别表
  （所以字符串里有 native-mod/mod.wasm，装进去也只会被跳过）。编译产物
  没有可执行的宿主，AOT 仓库救不了代码模组；它对本仓的价值就是已经在
  做的事：**内容模组（材质/数据，无代码）的自建镜像仓**，注册表每新增
  内容模组就随版本补充内置。若上游哪天恢复 web 目标（带 sunrise-mod-wasm），
  再评估编译管线。

### v19 · 市场接入 Sunrise 注册表 v2 + 图片预览/筛选/真实下载（touch.js v19 / main.js）

- **模组列表修复（“模组列表依旧不行”）**：旧 Horizon 注册表
  （horizon-rust.github.io）连同整个组织已死，但游戏被社区接棒 fork 成
  Sunrise 后，**新官方注册表是活的**：Sunrise 注册表 v2
  （sunrise-org.github.io/sunrise-mods/v2/index.json，CORS 全开、人工审核、
  每版带 sha256，125 个项目/19 个分类/3 个合集）。“模组”标签直连它：
  列表（图标/作者/下载量/分类）+ 搜索 + 分类筛选 + 详情（描述+截图画廊）
  + 版本列表（版本/日期/大小/校验和）。
- **模组格式迁移**：.hmod → .smod（同为 zip，唯一差别是清单文件名
  sunrise-mod.toml ↔ horizon-mod.toml）。安装 = 下载（带进度）→ sha256
  校验 → 浏览器内重打包（JS 解 zip 改清单名再重建）→ 写
  `/horizon-mods/<id>.hmod` → 写启用列表 `/horizon-mods.txt`（`mod.<id>:true`，
  与桌面启动器同款，游戏里模组默认停用）。注意：125 个项目里 123 个是
  **原生 Rust 模组**（只能桌面启动器编译加载），面板明确拒装并说明；
  2 个内容模组（Macaw's Trapdoors、Just Another Rotten Flesh to Leather）
  已内置镜像（`market/smods/`，本仓 Pages 同源分发）——GitHub release
  资产没有 CORS 头，浏览器直连下载不了，新内容模组随下次更新补充内置。
- **资源包三件事（“图片预览/筛选/下载一下子就完了其实没下好”）**：
  1. **图片预览**：详情页新增截图画廊（Modrinth /project gallery，缩略图
     点击全屏灯箱）；模组详情同样带注册表截图画廊；
  2. **筛选**：排序（最多下载/关注/相关/最新/最近更新，服务端 index）、
     分类（Modrinth resourcepack 分类 / 注册表分类，服务端 facets）、
     版本（26.3/26.2/…，服务端 versions facets，详情页版本列表同步过滤）；
  3. **真实下载**：改为流式读取（按 Content-Length 显示真实进度与字节数），
     SHA-1/SHA-512 校验后写入，**再读回对字节数**，不符就报错——不再
     “瞬间完成”也不假装装好。
- **装不上问题的真根因（main.js）**：游戏的存档装入器要求父目录先注册，
  而 `/resourcepacks/`、`/horizon-mods/` 不在 boot.tar 里——不补装目录，
  文件会被**静默丢弃**；页面侧“已装”列表读的是浏览器存储所以一直显示
  正常，游戏侧却从没收到文件。现在安装前逐层补注册父目录，并新增
  `__hzFiles.read` 读回校验；旧 iOS Safari 主线程无 OPFS
  `createWritable`，能力探测不过就整会话回退 IndexedDB。
- **COEP 图片修复**：页面是 COEP require-corp 隔离的，跨域 `<img>` 必须
  走 CORS 通道（`crossOrigin="anonymous"`，Modrinth CDN 与 GitHub Pages
  都有 ACAO:*）才不被静默拦截。
- 冒烟 53 项全过，含真实端到端：Sunrise 注册表加载 → 搜 Macaw's
  Trapdoors → 内置镜像下载 → sha256 → 重打包（1692 条目、清单改名、
  sunrise-mod.toml 已消失）→ 写入+启用列表+读回 → 原生模组拒装；
  Modrinth 搜 fresh animations → 26.3 facets → 下载 760.5 KB 校验+读回
  通过 → 已装可见。wasm 本体哈希不变。

#### 远程联机（与 Eaglercraft 同款架构，已内置）

wasm 胶水里带着**全套网络栈**（pkg/snippets/.../inline0.js，直接可读）：

1. **直连服务器**：多人游戏 → 直接连线，填 `ws://` 或 `wss://` 地址
   （http 页面自动升 https→wss）。浏览器不能开原始 TCP，所以走
   WebSocket；Eaglercraft 系服务器（EaglerXServer 等）的 wss 地址可直接用；
2. **共享世界（和好友玩）**：游戏内菜单 → 好友 → 开共享，得到邀请码；
   好友在同一菜单输码加入。协议是 **EaglerSPRelay 同款**（RelayPacket
   00/01/03/04/05/FE/FF，WebSocket 信令 + WebRTC DataChannel 传游戏流，
   端到端用邀请码里的密钥加密）；中继列表在游戏目录的“与好友玩的中继
   设置”里，可换成任何 EaglerSPRelay 兼容中继；
3. **局域网**：暂停菜单 → 对局域网开放，同一 Wi-Fi 的 vanilla/Sunrise
   客户端可直连（TCP 25580）。

> Eaglercraft 26.3（hatrix u1，已停更）的“远程联机”就是这个架构：浏览器
> 端把 MC 协议包封装进 WebSocket，由部署者的中继/代理（EaglerXServer）
> 转成 TCP 连真正的服务器；共享世界走公共中继 + WebRTC。本仓 wasm 自带
> 同款客户端栈，区别只是服务端生态要自己找 wss 地址或自建中继。

### v18 · 模组市场接入 Modrinth 资源包源（touch.js v18）——与其他启动器同源

- **背景**（"那其他安卓/iOS 的 rust 启动器是怎么有模组市场的"）：官方文档
  （playhorizon.dev/docs/mods）说得很明白——市场不在游戏里，在**启动器自己的
  Mods 页**，双数据源：① Horizon 官方注册表（playhorizon.dev/mods，人工审核，
  装前逐文件对注册表列的 SHA-256）；② **Modrinth 公开 API**（搜索"Horizon 能
  加载的资源包/整合包"，按 Modrinth 自带哈希校验后装进对应文件夹）。其他启动
  器的市场是壳层实现的，不依赖游戏 wasm 里那个已 404 的旧注册表，所以它们
  一直有货；我们 wasm 快照的内置浏览器指向旧地址，游戏内浏览才是空的。
- **v18 做法**：把同款双源结构搬进 v17 的市场面板，新增**"资源包"标签**：
  1. **Modrinth 真实搜索**：`api.modrinth.com/v2`（CORS 全开、浏览器直连、
     无需密钥），搜索面 `project_type:resourcepack` 与 wasm 内置 pack_browser
     同款；空关键词=热门榜，按下载量排序；列表带图标/作者/下载量/简介，
     搜索框配合 v15 输入法（回车=服务端搜索）；
  2. **详情/版本**：取版本列表（2026 年的 Modrinth 版本路由是单数 `/version`，
     旧复数 `/versions` 已下线——代码带双路由兜底），显示适配版本区间、文件
     大小、是否带校验和；
  3. **一键安装**：下载 → SHA-1/SHA-512 按 Modrinth 自带哈希校验（不符拒装）
     → 写进游戏虚拟文件系统 `/resourcepacks/<名字>.zip`（wasm 字符串证实的
     资源包目录）→ 重启后在游戏"设置 → 资源包"里启用；
  4. **随源联动**："装本地"按钮按标签收 .hmod/.zip 并装进对应目录；"已装"
     列表按标签列 `/horizon-mods` 或 `/resourcepacks`（可删除）；镜像输入框
     只在"模组"标签显示；
  5. **弱网兜底**：Modrinth 搜索失败 2 秒自动重试一次。
- 冒烟 47 项全过，含真实端到端：搜 fresh-animations → 详情 12 个版本 → 下载
  FreshAnimations_v1.11.2_26.1+.zip → 哈希校验 → 装进 `/resourcepacks` →
  已装列表可见 → UI 删除 → 切回"模组"标签。wasm 本体哈希不变。

### v17 · 双指上下滑动滚动 + 模组市场搬进网页（touch.js v17 / main.js）

- **双指上下滑动 = 滚动（"是双指上下滑动"）**：v16 的菜单滚动只认单指
  拖动，双指滑动会变成两根手指各自折算滚轮（速度翻倍）+ 互相抢光标。
  现在菜单/界面里第二根手指落下即与第一根组成"滚动对"：取两指**质心**
  的增量折算成行（`deltaMode=1`，与单指同一折算），合成 `WheelEvent`
  发给画布——速度正常、光标不动；抬起一根自动退回单指滚动（基线重置
  防跳变）；第三根起只跟随不产生输入。游戏内拖动仍是纯转视角。
- **模组市场（"把模组市场搬过来"）**：游戏 wasm 里本就内置模组系统
  （`horizon-mods` 文件夹的 `.hmod`、游戏内"设置 → 模组"页）与在线市场
  （"浏览模组"，读 wasm 内硬编码的官方注册表
  `horizon-rust.github.io/horizon-mods/index.json`）。但该注册表连同整个
  horizon-rust GitHub 组织当前线上 404，官方 playhorizon.dev/mods 也显示
  "The registry didn't answer"——游戏内的浏览按钮拿不到数据。v17 把市场
  搬到页面侧，顶栏新增**箱子按钮**（键盘面板按钮右侧，左手模式自动镜像），
  点开全屏 MCPE 像素风"模组市场"面板：
  1. **注册表镜像链**：官方地址 → jsDelivr → raw.githubusercontent 依次
     尝试（官方一恢复即自动可用），也支持玩家自填镜像地址（存
     localStorage）；
  2. **列表/搜索/详情**：图标（取不到时用首字方图兜底）、名称/作者/简介、
     版本列表与更新信息；搜索框是真实输入框，直接配合 v15 输入法（含
     中文 IME）；
  3. **一键安装**：下载 `.hmod` → sha256 校验（注册表给了校验和才验，
     不匹配拒装）→ 写进游戏虚拟文件系统 `/horizon-mods/<slug>.hmod`
     （main.js 新暴露 `__hzFiles`：装/删/列，OPFS/IndexedDB 持久化，
     wasm 本体哈希不动）→ 提示点"重启游戏"生效；游戏自己的"模组"页
     即可看到并启用；
  4. **本地安装**：官方源离线也不碍事——"装本地.hmod"从设备选文件
     （iOS 走"文件"App）直接装进游戏；
  5. **已装管理**：已装列表 + 删除（重启后彻底移除）+ 双击确认的重启
     按钮。装好的模组在游戏内"设置 → 模组"里开关，内容模组可热切换。

### v16 · 虚拟键盘面板 + 菜单滚动 + 音频按钮崩溃根治（touch.js v16 / audio.js v8 / index.html）

- **v12 遗留地雷拔除（重大）**：v12 的监听器生命周期对齐漏定义了
  `RAW_REM`（原始 removeEventListener 的保存）——包装过的
  `removeEventListener` 一调用就抛 `ReferenceError: RAW_REM is not
  defined`。引擎每次拆屏/重建窗口（开关聊天、进出背包、开菜单…）逐个
  摘监听器全数失败：残留死闭包靠守卫兜底，但抛出的 ReferenceError 不是
  死闭包错误，会被桥限流上报，凑满即触发"游戏遇到内部错误,正在自动
  重启"；拆装失败也会让部分界面输入失灵。定义 `RAW_REM` 后拆装真正
  生效,配合 v12 的对称翻译（原始函数→wrapped 才摘得掉）完整闭环。
- **"点一下屏幕就报错重启（70+ 次）"根治**：真凶是 audio.js 的悬浮
  "开启声音"按钮——它悬浮在顶部居中（top:10px），恰好压住触屏 UI 顶栏的
  键盘/设置按钮（z 轴还更高），玩家点顶栏实际点中它；其 `act` 同时挂
  `pointerdown/touchend/click` 三条监听，唯一防线是 600ms 节流——长按或
  慢抬手时 `touchend` 在 600ms 后到达，二次执行走到 `chip.remove()`，
  此时 `chip` 已置 `null` → `TypeError: null is not an object (evaluating
  'chip.remove')` → 全局错误处理 → 反复重启。三路根治：
  1. audio.js：`act` 开头空指针守卫 + 先摘三条监听再移除节点（双保险）；
  2. audio.js：按钮下移到 `top:64px`（控件行下方），不再遮挡/劫持顶栏按钮；
  3. index.html：全局错误处理加**页面层 JS 错误过滤器**——`TypeError/
     ReferenceError/SyntaxError/RangeError` 或来自页面文件的错误只记
     console，不再重启游戏（重启救不了确定性 JS bug，只会无限循环）；
     真正的 wasm 陷阱（RuntimeError/Unreachable）仍照旧自动重启。
     另：崩溃计数跨版本残留超限时自动清零，避免直接进恢复面板。
- **菜单/界面拖动滚动（"怎么滑动"）**：游戏的背包、创造物品列表、设置页
  只吃鼠标滚轮（winit 挂在画布上的 wheel 监听），触屏拖动此前只是移动
  鼠标光标，列表滚不动。现在非游戏内单指拖动把增量折算成"行"
  （`deltaMode=1`，约 34px 一行）合成 `WheelEvent` 发给画布，纵向列表、
  横向标签都能滚；游戏内拖动仍是纯转视角，互不干扰。
- **虚拟键盘面板（Pojav 风格，点开/合上）**：顶栏新增网格按钮（输入法
  按钮右侧），点开一块 MCPE 风格键盘面板，覆盖之前顾及不到的按键：
  Esc/Tab/Ctrl/Shift/F3/F5/退格/回车/方向键 + 数字行（含 `-` `=` `/`）+
  全字母 QWERTY。点一下＝按一下那个键（与手势按键同路径发
  keydown+keyup，winit 主要读 `e.code`），键帽按下高亮，再点网格按钮
  合上；面板外点按先合上面板再继续正常路由；面板超高（小屏横屏）可
  自身滚动。KEYTEXT/KEYCODE 扩展为全键盘（字母/数字/符号/方向/F3/Tab）。

### v13–v15 · iOS 无声根治 v3（audio.js v7）+ 输入法（touch.js v14→v15）

- **iOS 无声根治 v3（audio.js v7）**：检索确认 iOS 17~26 的"音频会话"层
  行为——iOS 26 静音键开启时 `navigator.audioSession.type` 从 `auto` 映射成
  `ambient`（环境音，被静音键压住），AudioContext 显示 `running` 但系统
  不输出（howler.js #1767）；此前 v5/v6 修的都是 WebAudio 内部，够不到这一层。
  三路对症：
  1. 页面加载即声明 `audioSession.type = "playback"`（媒体播放会话，不受
     静音键影响），并在手势/回前台/定时里反复重申（Safari 16.4+ 的
     Audio Session API）；
  2. 无声伴播元素兜底（unmute-ios-audio 同款）：手势内起播一段内嵌
     base64 的 60ms 全零 WAV（loop、不 muted）——iOS 给"有媒体元素在播"
     的页面 playback 会话，老系统顺带绕过静音键，iOS 26 的"必须有元素在播"
     也一并满足；回前台发现暂停即续播；
  3. interrupted 态拍打：来电/Siri/后台回来后部分 WebKit 版本 `resume()`
     不生效，对 `interrupted` 上下文做 suspend→resume 推回 `running`。
  声音诊断（`?audio=1` 徽标 / 提示条）现在同时显示上下文状态、会话类型与
  伴播元素状态，一眼分清"上下文没跑"还是"系统会话把声音压住了"。
  注意：若手机媒体音量为 0 或系统级静音，网页无论如何发不出声。
- **输入法（touch.js v14→v15）**：顶栏像素键盘图标按钮——游戏内先开
  聊天屏（防字母误触动作键），菜单/界面里直接打字，可往世界名、服务器
  地址、告示牌等任何游戏输入框打字。输入链路为**实时差量发送**：英文
  逐字上屏；中文 IME 组合中不进游戏（`isComposing` 跳过），候选词提交
  后整段一次性送入；删字发 `Backspace` 补差量——与桌面端输入行为一致。
  **v15 按玩家反馈去掉可见输入条**：点 ⌨/聊天按钮后不再从底部弹
  “输入框+发送+×”那条栏，而是直接弹出系统软键盘——背后由一个 1px
  透明、不可见不可点的媒介输入框负责唤起与接收（手势内同步 focus，
  iOS/Android 才肯弹键盘）；游戏自己的聊天行/输入框就是显示层，页面
  不再叠加任何输入 UI。提交＝软键盘的 回车/发送 键（`enterkeyhint=send`）；
  用户手动收起键盘（blur）或打字时点屏幕任意处＝静默收摊（Escape 关掉
  游戏聊天屏，焦点还给游戏）。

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
