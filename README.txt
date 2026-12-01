Horizon 26.3 浏览器版 · 中文 + MCPE 触屏版(v13)
================================================

在线游玩(GitHub Pages,推荐): https://gsjsjzhznsz.github.io/horizon-26-3-web/
仓库: https://github.com/Gsjsjzhznsz/horizon-26-3-web
(本目录与线上逐字节一致;本地 server.py 仅作局域网备用。)

在社区移植 nobuildersnotools/horizon-web(基于 horizon-rust/horizon)的
官方演示站逐字节镜像之上,新增简体中文默认语言与 MCPE(基岩版)风格触屏
操控。65 MB 的游戏 wasm 本体保持原哈希,全部改动都在页面/资源层。

本版(v13)相对上一版的最新修复
  iOS 无声根治 v2(页面层 audio.js v6):
    1. Apple/Safari 上一律剥离 AudioContext 选项里的 sampleRate —— WebKit
       对"非硬件采样率上下文"有一整类"创建成功但输出静音"的 bug;现在
       上下文必为硬件采样率(iPhone 48 kHz);
    2. cpal 硬编码 44100 的 AudioBuffer 在 48k 上下文上不再依赖 Safari 的
       跨采样率播放:createBuffer 按上下文采样率建缓冲、copyToChannel 里
       线性重采样补满,时长/音调/节拍与 cpal 的时间数学完全一致;
    3. onended 保险丝:WebKit 部分版本缓冲播完的 ended 事件不触发,cpal
       的双缓冲调度链断一节即永久无声 —— 现在 ended 事件与超时看门狗双路
       驱动、严格单次,链条永不中断;
    4. 诊断:resume 拒绝等全部记入 __hzAudio.errors;"开启声音"按钮点按后
       播一声测试音(听到=解锁成功,听不到=多半是静音键/媒体音量),提示条
       带上音频状态;地址栏加 ?audio=1 显示右上角实时徽标,截图即可远程
       诊断。Node 单元测试 20 项全过(含 cpal 全链路仿真与音准校验)。

多人游戏(浏览器版怎么联机)
  游戏 wasm 内置三种联机方式,均无需改动本体:
  1. 共享世界(最简单,= Eaglercraft 的 LAN 世界,开箱即用):
     - 主机:进单人世界 → Esc 暂停菜单 → 「对局域网开放」→ 得到加入码
       (走 Eaglercraft 公共中继 relay.deev.is 等,WebRTC 打洞);
     - 朋友:标题界面 → 多人游戏/好友 → 输入加入码即可进同一世界;
     - 双方都是浏览器版即可,无需任何服务器;
     - 中继可在 horizon.txt 用 sharedWorldRelays= 换成自建中继
       (源码 crates/horizon-relay,一条命令可跑)。
  2. 直连服务器(多人游戏 → 直接连接):
     - 浏览器只能走 WebSocket:填 服务器IP:端口,引擎在 https 页面自动
       升级成 wss://(混合内容限制,明文 ws:// 会被浏览器拦);
     - 服务器三选一:
       a) Horizon 服务器(horizon-server,原生支持浏览器 WebSocket 连接);
       b) Eaglercraft 服务器:直接填 wss:// 地址(内置 Eagler 协议);
       c) 普通 Java 版服务器:前面加一层 "WebSocket↔TCP 二进制转发"
          (如 websockify)并配 TLS(如 nginx 反代 wss → 服务器 TCP)。
  3. 好友系统:标题界面「好友」按钮,浏览器上即共享世界加入码入口。

本版(v7)相对上一版(v6)的关键修复
  1. 声音无输出(头号根因,资源层):
     官方交付里 boot.tar.gz 不含任何声音,manifest 把 4961 个 ogg 列为
     松散文件、游戏播放时按需从 fs/res/ 同步拉取。此前镜像只带了语言/
     缓存等十几个文件,声音目录整体缺失 → 每次播放都 404 → 完全无声。
     v7 已把全部 4961 个声音文件(约 377 MB)按官方 manifest 逐字节镜像
     进 fs/res/assets/minecraft/sounds/。同时 audio.js 增强:老浏览器的
     webkitAudioContext 也纳入捕获;解锁事件补齐 touchend/touchstart/
     click;用户已交互过时新建的 AudioContext 当场尝试 resume;另有低频
     重试兜底。iOS 注意:静音拨片(铃铛)拨到静音时 WebAudio 无声,这是
     系统行为,把音量键拨回响铃即可。
  2. 字体不像 MC 原版(根因,资源层):
     之前某版把 boot.tar.gz 里的官方 unifont.zip(1,559,654 字节,unifont
     17.0.01 全量字形)换成了残缺版(833,815 字节)→ 游戏的 unihex 字体
     通道加载出残缺字形,中文只能落到后补的 8px 位图页兜底,看起来又小又
     平滑,完全不是 MC 的样子。v7 已将 boot.tar.gz 还原为官方原件
     (sha256 bd0de3ef16aa8826,与官方演示站逐字节一致),并删除 unicode_zh
     位图页、manifest 与 default-font.json 均还原官方版。中文现在与
     MC Java 版完全一致(unifont,即原版简中实际使用的字体)。
     浏览器存储里的旧字体覆盖(unicode_page / unicode_zh 残留)会在启动
     时被自动清掉,老用户无需手动清数据。
  3. 边缘被吞(分辨率/视口,页面层):
     画布此前用 100vw/100vh 定宽高,而手机浏览器的 100vh 是"含地址栏的
     大视口":画布底边被推出屏幕外,加上 viewport-fit=cover 把画面铺进
     刘海/圆角区,游戏 HUD 的边缘就被"吞"掉了。v7 改为 fixed + inset:0
     跟随布局视口,并用 visualViewport 把画布尺寸钉到实际可视像素(工具
     栏收展、键盘、旋转都会自动跟随),撤销 viewport-fit=cover。
  4. 双指捏合缩放(页面层):
     iOS Safari 的页面缩放走私有 gesturestart 系事件,只拦 touch 事件拦
     不住,触摸层未启用的设备更是完全没拦。v7 把手势拦截移到无条件安装
     段:gesturestart/gesturechange/gestureend、touchstart/move/end、
     双击、长按菜单全部 preventDefault,并给 html/body 加
     touch-action:none + overscroll-behavior:none。这是游戏页,不再表现
     成"可以缩放的网页"。事件仍会照常到达游戏监听器,输入不受影响。
  5. iOS 明明支持 WebGPU 却提示"不支持"(检测提示,页面层):
     WebGPU 只在安全上下文(https:// 或 localhost)暴露:用 http://
     局域网地址访问 iOS Safari,navigator.gpu 根本不存在,旧提示会误导
     成"浏览器太旧"。v7 的启动诊断/看门狗会区分这两种情况,并给出操作
     指引。server.py 新增 --tls 模式:python3 server.py 8080 --tls 用
     自签证书以 HTTPS 启动(openssl 自动生成 .cert.pem/.key.pem),手机
     浏览器提示证书风险时选「高级 → 继续访问」即可;iOS 请务必用打印出来
     的 https:// 地址访问。
  6. 保留 v6 的全部修复:winit 触摸桥接(菜单点按先定位光标、转视角增量、
     画布聚焦)、摇杆 position:absolute、快捷栏热区只在游戏内生效、图形
     设备丢失自动重载、默认 lang=zh_cn。

验证(Playwright + 真实 CDP 触摸/键盘注入)
  - 全链路:触摸点击资料屏名字框 → 键入 → Done → 玩家名落盘;桌面鼠标
    行为与官方镜像一致;
  - 资源完整性:boot.tar.gz/manifest.txt 与官方演示站哈希一致;声音文件
    逐字节与 manifest 长度核对;wasm 哈希 046b554bde911342 未变;
  - 启动后检查:无图集超限报错、无 "font sheet could not be read"、音频
    上下文被创建且首次手势后进入 running 状态。

触屏操作(MCPE 基岩版移动端布局)
  - 左下摇杆:推杆方向=行走方向,推满外圈=疾跑(左 Ctrl)
  - 屏幕手势:拖动=转视角(锁定后),点按=鼠标点击语义(菜单点按钮/
    游戏内攻击),按住=持续挖掘
  - 右侧按钮:跳跃(按住连跳)、潜行(开关式)、放置/使用(右键语义)
  - 底部快捷栏右端:背包(E);游戏内点按快捷栏本体=数字键 1-9
  - 顶部左侧:暂停(Escape)、聊天(T)
  - 地址栏 ?touch=1 强制开启(触屏设备自动启用),?touchsens=1.4 调
    视角灵敏度;桌面端不注入任何触屏代码

与原版镜像的差异(全部为 JS/资源层,wasm 与官方资源保持原哈希)
  - index.html          视口修复(visualViewport 跟随)、启动诊断与看门狗
  - main.js             默认 lang=zh_cn、字体恢复(存档装载之后)+残留清扫、
                        WebGPU 检测区分安全上下文、设备丢失自动重载
  - audio.js            AudioContext 解锁(手势 resume/构造时 resume/重试)
  - touch.js            MCPE 触控层 + 事件桥接 + 浏览器手势拦截(无条件)
  - server.py           本地服务器:COOP/COEP 隔离头 + wasm MIME + --tls
  - fs/boot.tar.gz      官方原件(v6 曾被替换过 unifont.zip,已还原)
  - fs/manifest.txt     官方原版
  - default-font.json   官方字体配置(自动恢复用)
  - fs/res/…/sounds/    官方 4961 个声音文件(v7 新增,声音的来源)

语言说明:boot.tar.gz 内置 en_us;fs/res 内置简/繁/港中文语言文件,可在
设置 → 语言 正常切换。其余 139 个官方语言文件(约 90 MB)未随包,切到
那些语言会回落到英文键名;需要完整多语言可再补。

浏览器要求:WebGPU(Chrome/Edge 113+、Firefox 141+、Safari 26);
跨源隔离(本包 server.py 已带头)。
  - 电脑:python3 server.py(或 start 脚本),用 http://localhost 访问;
  - 手机(含 iOS):python3 server.py 8080 --tls,用打印出的 https://
    局域网地址访问,证书提示选「高级 → 继续访问」;
  - iOS:设置 → Apps → Safari → 高级 → 功能标志 里确认 WebGPU 已开启;
    静音拨片会静音游戏声音(系统行为)。

「卡在 Starting…」排障(仍适用)
  - 用 file:// 双击打开不行是浏览器限制,请用一键脚本(server.py);
  - 确认浏览器支持 WebGPU(chrome://gpu 看 WebGL/WebGPU 项);
  - 第一次访问要下载 65 MB wasm + 15 MB 资源,进度条会跑两轮;
  - 若游戏提示图形设备丢失并自动重载,属正常自救;连续两次说明设备/驱动
    不稳定,请更新显卡驱动或换 Chrome/Edge。

玩法:进游戏后点「单人游戏」创建世界;手机横屏体验最佳。
从 v4/v5/v6 升级:直接覆盖即可,首次启动会自动修复浏览器里的旧残留
(旧字体覆盖、旧语言配置)。
