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
| `touch.js` | MCPE 风格触屏：左下摇杆、右下跳跃/潜行/放置、快捷栏、背包/暂停/聊天；winit 触摸桥接（合成鼠标语义） |
| `audio.js` | WebAudio 手势解锁（iOS resume 语义、webkit 兜底、低频重试） |
| `sw.js` / `worker.js` | 资源缓存 + 跨源隔离响应头（静态主机可用） |
| `fs/` | 官方资源：boot.tar.gz（原哈希 `bd0de3ef16aa8826`）、manifest、全部声音/语言/纹理松散文件（与官方 manifest 逐字节对账） |
| `pkg/` | 官方 wasm 与胶水代码（未改动） |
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
