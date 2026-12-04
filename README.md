# Sunrise Web（WASM 版）— GitHub Pages 站点

本分支是自动部署产物（gh-pages），请勿手动编辑。
源码与壳层开发在 `wasm-port` / 本地 `sunrise-web-deploy/`。

- 入口：`index.html`（`main.js` 手动实例化 wasm，`sw.js` 注入 COOP/COEP 以启用线程）
- WASM 交付形态为 gzip（托管平台单文件 100MB 上限），`main.js` 按魔数自适应解压
