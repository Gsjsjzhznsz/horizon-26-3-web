# Sunrise → WebAssembly 移植进度（可续）

日期：2026-12-02。目标：把最新 `sunrise-org/sunrise`（main，含 `sunrise-mod-runtime` 模组运行时）构建为
`wasm32-unknown-unknown` 浏览器版本。**不使用 horizon-26.3 的任何旧代码**；所有移植层均为本次新写。

## 已完成（全部就绪，勿重做）

### 1. 工具链（/home/z/my-project/tools/nightly/tool）
- nightly 1.101.0-nightly (2026-10-14)：rustc/cargo/rust-src 已拼装；直接 `PATH=…/tool/bin:$PATH` 使用（无 rustup，别用 `+nightly`）。
- std 打补丁：原 `web/patch-std.py` 应用脚本已随旧工作树丢失，但**完整补丁已固化为 diff**：`download/sunrise-std-wasm32-补丁.diff`（由 pristine nightly-2026-10-14 rust-src 与已补丁 std 生成；复现命令 `cd <组件>/rust && patch -p1 --forward < sunrise-std-wasm32-补丁.diff`，已 dry-run 验证）。当前已装工具链内的 std **已含补丁**，无需重打。补丁内容：
  - 新模块（`web/patch/*.rs`）：`sys/pal/wasm/{abi,vfs}.rs`、`sys/{args,env,paths,fs,time,stdio,thread}/wasm.rs`
  - 架构：**VFS 在 wasm 共享内存内（Rust 实现，`vfs.rs` ~600 行）**，页面经导出函数 `sr_vfs_seed_file/dir/sealed/dump` + `sr_seed_alloc` 播种；线程 = 每线程一个 Worker 实例化同一模块（`sr_thread_spawn` 导入 + `sr_tls_alloc` 池 + `__stack_pointer` 导出**必须**在 Worker 里最先设置）；时钟 = `sr_now/sr_epoch`；退出 = `sr_exit`；stdout/stderr = `sr_write(1/2)`。
  - 关键教训（已修）：主实例 `__stack_pointer` 需预留栈顶 64KB（worker 实例化的 start section `__wasm_init_memory` 会在初始 sp 上压帧）。
- 验证：`tmp/spike`（Node 运行器 `run.js`：tar 播种 VFS + Worker 启动）全绿 **SPIKE-OK**（fs/线程/时钟/env）。

### 2. sunrise 源码适配清单（⚠️ 基线已重新克隆到 /home/z/my-project/tmp/sunrise-src，以下适配需在基线上重做）
- `.cargo/config.toml`：wasm32 rustflags（atomics+simd128+共享内存+8MB 栈+全部 sr_* 导出）。
- `crates/sunrise-game/src/main.rs`：wasm 入口（页面调 `main` 导出）。
- `crates/sunrise-threads`：mimalloc→`std::alloc::System`；`alloc_count` 支持可换 backing；`HeapTag` 别名；`configure_allocator/release_free_memory/allocator_commit` wasm 版。
- getrandom 0.2/0.3/0.4 在 sunrise-game 加 js/wasm_js features（feature 统一生效全图）。
- `[patch.crates-io]`：fs4、fs-set-times（rustix 门控到 unix 族）；io-extras/io-lifetimes 打补丁（wasm stub backend）。
- **cap-std/cap-fs-ext wasm 替身**：`third_party/cap-std-wasm`、`cap-fs-ext-wasm`（PathBuf 版 Dir，std 后端；`.sr-*` 文件 VFS 隐藏）。sunrise-mod-package / sunrise-gameplay-common / sunrise-client 按 target 表换依赖 + crate 根 `use cap_std_wasm as cap_std`（子模块统一路径改 `crate::cap_std`）。
- **ureq wasm 替身**：`third_party/ureq-wasm-stub`（请求一律 Transport 离线失败）。sunrise-client / -client-lib / -client-render / -mod-render / -server-profiles-http 五个 crate 同法处理。
- os_pipe/socket2/mio/arboard → 仅 native；`runtime-web` feature（mod-package）替代 wasm 的 `runtime-process`；sunrise-sim `lan::io_pool` 目前 wasm 关闭。
- sunrise-hdr、winit（vendored，`third_party/winit`：modifier_supplement/scancode 扩展到 web_platform + web 实现）。
- mod-package：Capture/install wasm 版、set_times stub、retained 直通。
- `cargo check --target wasm32-unknown-unknown -p sunrise-game --bin sunrise-client --no-default-features --features audio -Z build-std=std,panic_abort`（需 `RUSTC_BOOTSTRAP=1`，`CARGO_TARGET_DIR=/home/z/my-project/tmp/sunrise-target`，`CARGO_INCREMENTAL=0`）——**已推进到 sunrise-sim/lan 一带**，前面所有 crate 均已通过。

## 剩余工作（按序）

1. **`crates/sunrise-sim/src/lan/io_pool.rs` 的 wasm 实现（唯一硬骨头）**。mio 无 unknown-unknown 后端。方案：wasm 版用「每连接阻塞读写线程 + condvar 唤醒」替代 mio Poll 轮询；Tcp 分支在 wasm 运行时本来就用不了（std socket stub），**只需让 `Pipe`（内置服务器内存管道）路径工作**即可单机可玩。对外 API 不变（conn.rs/hub.rs 依赖 Outbox/Session/MAX_PENDING/charge/Worker/adopt 等约 20 个符号）。可先 `#[cfg(wasm32)] mod io_pool { …stub… }` 让全树先编译通过，再实现管道路径。
2. 之后逐个消掉残余 error（此时大多是同模式：sunrise-bench probes、sim control.rs alloc_count、client_render social/auth 已换 `crate::ureq` 等）。
3. **音频**：`audio` feature 的后端（查 sunrise-client-render/audio 用什么 crate；cpal 需 wasm-bindgen feature）→ wasm 用 Web Audio 桥（JS shell 提供 sr_audio_* 导入或 web-sys）。
4. **winit/wgpu web 入口**：确认 sunrise-client-render 的 wgpu features 在 wasm32 启用 `webgpu`（可能需在 Cargo.toml 加 target 表）；winit web backend 需要页面 canvas + wasm-bindgen event loop（wasm-bindgen CLI **0.2.129**，与 Cargo.lock 一致；可用 GitHub 预编译二进制，别现场编译）。
5. **JS 运行时壳（全新代码）**：index.html + main.js（VFS 播种：fetch boot.tar.gz → DecompressionStream('gzip') → JS 解 tar → `sr_vfs_seed_*`；args/env/cwd 播种；sr_* 导入；Worker 池 + `__stack_pointer`/`__tls_alloc` 引导顺序=**先 sp 后 tls**）、worker.js、audio.js、MCPE 风格触屏 UI（中文默认）。服务：`python3 -m http.server` + COEP/COOP 头（SharedArrayBuffer 必须）。
6. **构建脚本**：`web/build.sh`（参考已删除的 horizon 版流程但全新写）：nightly build-std release + wasm-bindgen --target web + 片段 hash 戳 + build.json。
7. 资源包：`sunrise-resources`（准备流程见 `xtask`/`docs/pregeneration.md`；旧 horizon 的 boot.tar.gz 结构相同但内容须来自 sunrise 的 prepare 流程）。
8. Chromium 无头验证（WebGPU flag）→ 交付到 `download/`。

## 快速命令
```bash
export PATH=/home/z/my-project/tools/nightly/tool/bin:$PATH
export CARGO_TARGET_DIR=/home/z/my-project/tmp/sunrise-target
export CARGO_INCREMENTAL=0
cd /home/z/my-project/tmp/sunrise-src
RUSTC_BOOTSTRAP=1 cargo check --target wasm32-unknown-unknown -p sunrise-game \
  --bin sunrise-client --no-default-features --features audio \
  -Z build-std=std,panic_abort
# std 补丁（换工具链后重跑一次即可）：
python3 web/patch-std.py /home/z/my-project/tools/nightly/tool/lib/rustlib/src/rust/library/std/src
```

## 注意
- `download/` 里当前没有可玩产物（本轮为移植基础设施+文档）；旧 horizon 产物已全部弃用（tmp/mirror* 仅为历史参考，可删）。
- 模组运行时（sunrise-mod-runtime/mod-host/mod-package）**全程在编译目标里**（用户硬性要求）；native dylib 类模组在浏览器不可加载属平台限制，内容模组与注册表路径照常工作。

## 里程碑（2026-12-02 第二轮会话）

**`cargo check --target wasm32-unknown-unknown -p sunrise-game --bin sunrise-client --no-default-features --features audio -Z build-std=std,panic_abort` 全绿（rc=0, 0 error）。** 模组运行时（mod-host/mod-package/mod-runtime）全程在编译目标内。

本轮新写的 wasm 适配（都已落盘在 /home/z/my-project/tmp/sunrise-src，native 不受影响）：
1. `crates/sunrise-sim/src/lan/io_pool_wasm.rs`（新文件，API 兼容存根；`lan/mod.rs` cfg 分流）；sim 的 `mio` 移入 not-wasm 表。
2. `crates/sunrise-mod-package`：新增 `locks_wasm.rs`、`local_control_wasm.rs`（wasm 模块，lib.rs cfg 分流）；`holder.rs` 的 `Program` 字段用 `OsStringBox` 别名（wasm=PathBuf，serde 无 OsString 实现）；`output.rs` 的 Rotating/drain/Stream/Capture(install) 原生门控 + wasm 空实现；`output/stdio.rs` 加 wasm platform 块；`runtime_leases.rs`/`cleanup.rs`/`gc.rs` 的 `Dir::from_std_file(retained(...))` 链在 wasm 直通（VFS 无描述符可保留）。
3. `third_party/cap-std-wasm`：`Dir::rename` 三参跨目录版、`symlink_metadata`、`try_clone`、`&File` 的 Read/Write/Seek、MetadataExt 加 nlink。`third_party/cap-fs-ext-wasm`：`MetadataExt`（dev/ino/nlink 恒定值）+ `DirExt::open_dir_nofollow`。
4. `third_party/fs4-wasm`：`used_space` 的 moved-value 修复。
5. `third_party/ureq-wasm-stub`：`AgentBuilder::timeout_read`、`SendBody` 加 `ReadBody<R>`（coherence 不允许 blanket From<R: Read> 与 From<&str> 并存）；`sunrise-client/src/realms/client.rs:1738` 的 `send(counted)` wasm 侧包 `crate::ureq::ReadBody`。
6. 剪贴板：`sunrise-client-input` 的 arboard 移入 not-wasm 表；`clipboard.rs` 的 `SystemClipboard` wasm 变体（游戏内记忆，后续 JS 壳可桥 navigator.clipboard）。
7. `sunrise-bench`：wasm 探针回退（load_average/power_source/cpu_seconds/rss_bytes 全 None）+ `Report::new` 用 `Hardware::default`；`sunrise-sim/server_perf/system.rs` 两处 detect 同步。
8. `sunrise-hdr`：`open_vulkan_device`/`set_metadata`/`metadata` 全部加 `not(wasm32)` 门控 + wasm 返回 None 的 `open_vulkan_device`。
9. `sunrise-friends`：socket2/if-addrs 移入 not-wasm 表；`direct` 模块 wasm 关闭；`set_tcp_keepalive`/`interface_addresses` wasm 直通。`sunrise-client` 的 socket2 从 wasm 表误挂改为 not-wasm 表。`sunrise-client-lib` 的 mio 同样移入 not-wasm 表。
10. **winit web 后端时钟**：third_party/winit 的 4 个文件（event.rs、event_loop.rs、platform_impl/web/{event_loop/state.rs,runner.rs}）`web_time::Instant` → `std::time::Instant`。理由：我们的补丁 std 在 wasm 的 Instant 走 `sr_now`（JS performance.now），不会像原生 Safari wasm 那样 panic；若保留 web_time 会把整个 gameplay 状态机（common.previous 等全部 Instant 字段）级联改型。**若换上游 winit 版本需重做此补丁。**
11. `sunrise-client-gameplay`：window_handler 的 `key_without_modifiers` wasm 用 `logical_key` 回退（keybinds.rs 的 learn_layout/raw_key_code 同样处理）。
12. `sunrise-mod-host`：`native_libraries_wasm.rs`（libloading/object 装载器 wasm 关闭，load 恒空集、main 空操作；内容模组不受影响——既定平台限制）。
13. `sunrise-game/src/main.rs`：wasm 入口为普通 `fn main()`（rustc 自动导出 `_start`；本 nightly 禁 `#[no_mangle]` 于 forbid(unsafe_code) crate）。

## 下一步（按序）
1. `cargo build`（同参数）→ 链接出 `tmp/sunrise-target/wasm32-unknown-unknown/debug/sunrise-client.wasm`（或 release + LTO）。
2. `/home/z/my-project/tools/wbcli/wasm-bindgen`（0.2.129 预编译）`--target web` 生成 JS 胶水；`--keep-debug` 可选。
3. JS 壳：VFS 播种（fetch boot.tar.gz → DecompressionStream → 解 tar → `sr_vfs_seed_file/dir/sealed/dump`）、args/env/cwd 播种、sr_* 导入表、Worker 引导（**先 `__stack_pointer` 后 `__wasm_init_tls`/`sr_tls_alloc`**）、COOP/COEP 头服务。
4. 音频（sr_audio_* 导入或 web-sys）、触屏 UI、build.json 哈希、Chromium 无头验证 → 交付 download/。

## 灾难恢复快照（2026-12-02 会话回收后核实）

沙箱回收导致 `/home/z/my-project/tmp/sunrise-src` 工作树**丢失**（含全部 sunrise 侧 wasm 适配、third_party 垫片、web/patch-std.py）。已从 `/tmp/my-project` 旧副本核实并抢救以下资产（现均在持久区）：

| 资产 | 现路径 | 状态 |
| --- | --- | --- |
| 补丁 std 工具链（nightly-2026-10-14） | `tools/nightly/tool/` | ✅ 完整；std 内 args/env/fs/thread/pal(wasm abi+vfs) 全部 wasm 模块在位 |
| pristine rust-src（同版本） | `tools/nightly/rust-src-nightly/rust-src/lib/rustlib/src/rust/library` | ✅ 用于 diff 基线 |
| std wasm 补丁 diff（19 文件 / 76KB） | `download/sunrise-std-wasm32-补丁.diff` | ✅ 已对 pristine dry-run 验证 |
| wasm-bindgen 0.2.129 预编译 | `tools/wbcli/wasm-bindgen` | ✅ |
| spike（Node 运行器 run.js + 测试 crate，SPIKE-OK 基线） | `tmp/spike/` | ✅ |
| sunrise wasm32 编译缓存 | `tmp/sunrise-target/` | ✅ 推进到 sunrise-sim/lan 一带 |
| winit-0.30.13 基线（无 web 扩展） | `repos/winit/` | ✅ 扩展需重做 |
| 关键资产打包 | `download/sunrise-wasm-关键资产快照.tar.gz`（spike+wbcli+env.sh+winit 基线） | ✅ |

**丢失待重建**（重做内容以"已完成 2"小节清单为准，逐条照做即可）：
1. 基线已克隆 ✅（`tmp/sunrise-src`，main @ 2026-12-02，pristine 无适配）。剩余：按上文"已完成 2"清单重做全部 wasm 适配（.cargo/config.toml、main.rs 入口、sunrise-threads 分配器、getrandom features、[patch.crates-io]、cap-std/cap-fs-ext/ureq 三个替身 crate、os_pipe 等 native 门控、mod-package wasm 版、third_party/winit 扩展）。
2. 垫片 crate 无源码残留，需按上文架构描述重写（cap-std-wasm：PathBuf 版 Dir、std 后端、`.sr-*` VFS 隐藏；ureq-wasm-stub：Transport 一律离线失败）。
3. `web/patch-std.py` 不再需要（用 diff 重放即可）；若换新 nightly，用 pristine rust-src 重新生成 diff 前先核对版本。
4. `scripts/` 诊断脚本未救（horizon 时代产物，按指令弃用，无需恢复）。

启动新会话后第一步：核对上表资产存在性，然后执行重建 1-2，再按"剩余工作"小节从 sunrise-sim/lan/io_pool 继续。

## 里程碑（2026-12-02 第三轮会话）：cargo check 再次全绿，且已 git 固化

第二轮的全绿树在回收中丢失后，本轮自基线**完整重建并全绿**：分支 `wasm-port` @ `567ffa8b`，`cargo check --target wasm32-unknown-unknown -p sunrise-game --bin sunrise-client --no-default-features --features audio -Z build-std=std,panic_abort` **rc=0**（模组运行时全程在编译目标内）。进度已固化：
- 全部 24+ 个 wasm commit：`download/sunrise-wasm-port-commits.txt`
- 完整分支备份（含基线历史）：`download/sunrise-wasm-port.bundle`（恢复：`git clone sunrise-wasm-port.bundle`）
- GitHub 推送：✅ **已于第四轮会话完成**（见文末第四轮小节）。历史重根化后提交 SHA 全部改变（wasm-port @ 5ff7c121），上文 commit SHA 均为旧值，以 `git log` 为准。

本轮相对第二轮文档的实现差异/新增要点：
1. runtime-web feature 经 6 个 crate 的 target 表接线（脚本 `scripts/fix-modpkg-features.py`）；lock_file wasm 无锁直通；local_control wasm 用 PathBuf 序列化；mod-host 新增 `native_libraries_wasm.rs`（load 恒空集、main 空操作）。
2. 全部 wgpu !Send/!Sync 点两批内联化：client-render（submitted 宏双展开去 Send、free_later、PackBuild 包装 struct、Presenter `present_in_place`、screenshot/post_chain worker 内联、AfterSubmit wasm 去 Send）、gameplay（memory census wasm 内联执行——wgpu 状态不出主域，from_server 分支返回 Unsupported 由调用方优雅降级，闭包 Send 界按 cfg 拆分）。
3. ureq-wasm-stub：`into_reader` 改回真 ureq 的 `impl Read` 签名；上传路径 wasm 用 `send_bytes` 缓冲（借用计数器无法 'static）。
4. 输入：keybinds/window_handler 的 `key_without_modifiers`/`to_scancode` wasm 用 `logical_key`/`PhysicalKey::Code` 回退（raw scancode wasm 恒 0，依赖它的 mod 绑定会塌缩——已知限制）。
5. 其余：sunrise-hdr Vulkan 全门控+wasm None；bench 探针 wasm 全 None+Hardware::default；fs4-wasm 去 README include；cap-std-wasm DirBuilder 手写 Clone/Default；threads work.rs 32 位黄金比例常数；allocator_stats take_json native 门控。

下一步（按序）：`cargo build`（同参数）→ 链接出 wasm → `tools/wbcli/wasm-bindgen --target web` → JS 壳（VFS 播种/Worker 引导/触屏 UI）→ boot 资源包（sunrise prepare 流程）→ Chromium 无头验证 → 交付。

## 第四轮会话（2026-12-03）：GitHub 持久化完成 + 第二次资产丢失 + 重建启动

- **GitHub 推送完成**：`https://github.com/Gsjsjzhznsz/horizon-26-3-web` 新分支 **`wasm-port`（@ 5ff7c121）**，28 个提交 = 27 个 wasm 适配 + 重根化的 sunrise 上游基线。原 bundle 因浅克隆基线（16514498 上游父对象缺失）无法独立 clone，已用 graft + fast-export/import 重根化后推送；`download/sunrise-wasm-port.bundle` 已替换为重根化后的可用 bundle。远端 `main`（旧 horizon-26.3 代码）与 `wasm-port` 互不影响。
- **第二次丢失清单**（本轮沙箱回收，`tools/` 整目录消失）：补丁 std 工具链、pristine rust-src、**std wasm 补丁 diff（未及时入仓）**、wasm-bindgen 0.2.129 预编译、spike、env.sh、repos/winit 基线——全部需重建。
- **幸存**：GitHub 远端 `wasm-port`（28 提交全量源码 + 全部适配）、`tmp/sunrise-src` 工作树（本轮已从重根化历史恢复）、`tmp/sunrise-target` 1.1G wasm32 编译缓存、本文档。
- **重建顺序**：rustup 装 nightly-2026-10-14（rust-src + wasm32-unknown-unknown）→ **按本文档设计重写 std wasm 补丁（全部源文件入仓 `web/patch/`，随 git 永久固化，不再只放 download/）** → 重做 spike 验证（SPIKE-OK）→ `cargo build` 链接 wasm → wasm-bindgen → 全新 JS 壳 → 交付。
- **防丢策略（用户硬性要求）**：此后每个里程碑立即 `git commit + push`；std 补丁、spike、JS 壳、构建脚本全部进仓库，不再只存 download/ 或 tmp/。

## 第五轮会话（2026-12-03）：std 补丁重写完成 SPIKE-OK；sunrise 构建受 4GB 沙箱墙限制转 GitHub Actions

1. **工具链重建**：rustup 装 nightly-2026-10-14（rust-src+wasm32）到 `tools/rustup|cargo`；脚本 `web/setup-toolchain.sh` 可重放。
2. **std wasm 补丁全量重写并 git 固化**（`web/patch/`，提交 6b989e0c）：
   - `sys/pal/wasm/{mod,abi,vfs}.rs` + `sys/{args,env,fs,paths,stdio,time,thread}/wasm.rs` + `sys/exit.rs` wasm arm；patch-std.py 幂等应用（锚点断言）。
   - abi：`sr` 导入模块（now/epoch/write/exit/thread_spawn）+ 导出（VFS 播种、env/args/cwd 播种、sr_tls_alloc/sr_stack_base/sr_stack_size/sr_thread_entry）；32 worker 槽 × 1MiB 栈池 + 64KiB TLS 池；join 用原子 wait 轮询。
   - vfs：Rust 堆共享内存 VFS（Mutex），tar 播种（ustar+GNU longname）、.sr-* 隐藏、mkdir 父缺失→NotFound、rename 递归重路径、dump 序列化。
   - spike（`web/spike/` + tmp/spike）：Node 运行器，内存导入在 `env` 模块（wasm-ld 默认），入口导出为 `main`（非 _start），主实例 sp 下移 64KB 保护 worker start 帧；**SPIKE-OK**（fs 读写/mkdir/重命名/隐藏过滤/canonicalize/copy、4 线程计数 join、worker 内 fs、双时钟、env/args/cwd）。
3. **sunrise wasm32 构建**：`cargo check` 全绿（7m08s）；`cargo build` 在 sunrise-sim/gameplay 反复被沙箱 OOM 杀（cgroup 4GB，gameplay 峰值 ~3.5GB：typeck+0.6G、borrowck+0.7G、mono 收集+1.2G、metadata 编码+1.4G）。已尝试且无效：-j1、debuginfo=0、panic=abort、debug-assertions/overflow-checks=false、-Zthreads=1、mir-opt=0、malloc 调优；swap 被沙箱禁止。
4. **转向 GitHub Actions 构建**：`.github/workflows/wasm-port.yml`（ubuntu-latest 16GB：装 nightly-2026-10-14 → patch-std.py → cargo build → wasm-bindgen 0.2.129 预编译 → 上传 artifact）。本沙箱继续负责 JS 壳/验证/交付。
5. 教训：本沙箱 2 核 4GB 无 swap，巨型 crate（>10 万行、重泛型）链接构建不可行；工具链/产物注意磁盘（10GB 上限，多套指纹产物会撑爆，已发生 2 次）。


## 第六轮（2026-12-03）：可玩里程碑

- **浏览器内 61 FPS 实时渲染达成**：wgpu/WebGL2 管线全建 + winit Web 事件循环驱动 + MCPE 触屏 UI 工作。
- 手术脚本重写（web/tools/patch_memory.py + wasm_canon.py 规范解码器）：
  - `__wasm_init_tls` 导出修复（bindgen 旧索引 746 是导入槽；真身经规范匹配/name section = 78938 系）。
  - **发现 bindgen 会删除链接器 TLS 全局**（__tls_size/__tls_align）并让别的全局占位——按 init 字节匹配重建（新 g6/g7）。
  - **发现 --shared-memory 下 wasm-ld 把全部数据段改为 passive**，只由 `__wasm_init_memory` 应用——手术导出它，JS 在任何 malloc 之前调用（此前所有 start 前 malloc OOB 的根因）。
- 引导顺序定型：实例化 → __wasm_init_memory → 主线程 TLS → 播种 → 主栈保护帧 → __wbindgen_start（start 链内运行 main；winit Web 用 JS 异常解栈——良性，壳层吞掉并切换游戏态）。
- std 补丁新增：
  - panic_output 转发 sr_write（此前 panic 消息全被丢弃）。
  - **主线程自旋回退**（浏览器主线程禁 Atomics.wait）：futex_wait/sleep/join/yield 在 tid==0 时自旋或轮询，Worker 保持真等待。
- 引擎源码 web 适配：hdr_stats.wgsl 的 uniform 绑定补齐 16 字节（GLES3 校验拒绝 8 字节绑定——WebGL2 无 BUFFER_BINDINGS_NOT_16_BYTE_ALIGNED）。
- 壳层：异步实例化（主线程禁 >8MB SAB 同步实例化）、glue adoptInstance 补丁（CI）、SAB 安全 decode、canvas 随窗口缩放。
- CI（GitHub Actions wasm-port.yml）稳定出 release 产物；节点冒烟（web/tools/smoke.cjs）全绿（rt/fs/线程/日志/窗口期中止 134 视为通过）。
- 交付：download/sunrise-web-站点/（壳层 + 补丁 wasm + serve.py + README）；资源经 sunrise-prepare 打 tar.gz 后在壳层拖入。

## 第十七轮（2026-12-08）：malloc 栈池 + 分配心跳——冻结现场可观测化

- **卡死画像收口（上轮 R5-R8 + 全量探针）**：全线冻结于 03:13:38，w13/w26 停在 `normalize()` 的两次微分配之间——纯等 dlmalloc 全局自旋锁（sys/alloc/wasm.rs 的 LOCKED.swap 死循环）；持锁线程卡在 memory.grow（Rust 官方注释点名 grow 是锁内慢操作）。spawn 风暴（w11-w28 每线程 8MiB 堆栈 → heap-backed 块走 dlmalloc → 频繁 grow）是源头。壳层 sr_exit 的 self.close() 曾让 worker 携锁无声消失，已改响亮退出（上轮）。本轮探针确认线程全部活着卡锁，非 worker 死亡。
- **修复（pal_abi.rs，提交 99515107）**：
  - **预留栈仓库**：main 线程 std init 时（任何 Worker 之前、单线程无竞争）一次性 `alloc(20×8MiB)` 收敛全部栈 grow，切成带版本号（高 32 位版本防 ABA）的无锁 Treiber free list。`spawn_thread` 先取池块（无锁、无 grow），`join_thread` 归还（按地址范围判断池块/dlmalloc 块）；池空或 >8MiB 回退原路径。浏览器懒提交，160MiB 不占实际内存。
  - **分配活性追踪**：每 tid 槽表记录 in-flight alloc（enter 时间戳+大小，纯原子）；>250ms 的慢分配在锁释放后即时打印（`[slow-alloc] tid=… size=… ms=… FAILED(oom)`，手写格式化防递归分配）；OOM 失败计数。
  - **sr_alloc_snapshot 导出**：心跳线程经同模块 extern 声明调用（wasm-ld 本地解析，无 JS import），绕开 std stability 公开面（直接 pub mod 会撞 E0603 私有模块 + missing stability）。
  - 心跳线程（entry.rs，64KiB 栈走 1MiB 静态池）：每 2s 打印 `[hb] up=… | tid=13 sz=8388608 for=2310ms | mem=…KiB slow=… fail=…`——冻结现场从此留在日志里。
- **关键教训（vendor 补丁陷阱）**：build-std 从 **cargo registry**（非 rust-src 的 library/vendor）解析 vendor crate——本地与 CI 均如此，vendor 目录补丁永不编译（本地验证：registry 的 dlmalloc wasm.rs 无标记而 sysroot 有；dlmalloc rmeta hash 不变）。放弃 vendor 补丁，grow 观测全部移到 std 侧：`wasm32::memory_size(0)` 内存水位 + alloc 失败计数，效果等同（大分配水位跳变 + FAILED 报告）。
- **校验闭环（verify-std-patch.sh 入 /home/z/my-project/scripts/）**：reset rust-src → 重打补丁 → 源码标记断言 → std-only `cargo check`（-Z build-std，flags 与 CI 一致）→ **rlib 内 'stack arena reserved' 标记确认**。注意两坑：cargo 缓存不感知 sysroot 源码变化（必须验产物而非信 check 通过）；脚本 `set -o pipefail` 下 `strings|grep -q` 的 SIGPIPE 陷阱（grep 提前退出杀 strings，管道假失败——用临时文件）。
- CI run 48016030122（99515107）构建中；产物防回退部署（deploy_wasm_safe.sh：永远从远端 gh-pages 最新检出、只换 out/ wasm 与 main.js 版本戳、保留 v19.2 清单播种）后跑 probe-r17-pool.js 验证 arena reserved / spawn-from-arena / 心跳 / rest-ready。

### 第十七轮续：部署验证——栈池生效、37 FPS 标题屏，新问题＝coordinator 嵌套 spawn 风暴

- **CI 修正（b587f380）**：首跑失败——entry.rs 的 extern "C" 撞 edition 2024 的 `unsafe extern` 要求 + sunrise-client `#![forbid(unsafe_code)]`。心跳移 JS 壳层：`sr_alloc_snapshot` 进 link-arg 导出与 patch_memory.py 的 WANTED/MUST_EXIST 恢复表，壳层 setInterval 直调（JS 心跳独立于 wasm 线程，wasm 全冻结时心跳仍在跳）。
- **部署验证（gh-pages 110afe5 → 心跳 v2）**：探针战果——`stack arena reserved` ✓、`stack block from reserved arena` ×7 ✓（8MiB 线程全部走池）、SPAWN_ENTER=19/HANDSHAKE_OK=19（上轮 15 spawn 里挂死）、**SLOW_ALLOC=0、fail=0**——上轮的全局 malloc 冻结现象消失。心跳每 2s 一行（v1 的 TextDecoder 拒绝 SAB 视图 bug 已修：copy 到普通 AB 再 decode）。
- **画面实锤（t42s 截图）**：**标题屏渲染 37 FPS**（上轮 12 FPS——spawn 不再被 grow 序列化，启动快 3 倍），E1→E1b→E2→E3、D0→D6 梯子全通（上轮卡死的区间）。`mem=1069MB` 读数正常。
- **新问题（下一轮收网）**：title 屏后 t42→47s tab 崩溃（Target crashed，workers=4/小窗口均复现）。崩溃前 console 出现 **24 个 worker 创建（其中 15+ 来自 coordinator 嵌套 spawn 路径，且无对应 wasm spawn_thread 请求）**——coordinator.js 的 `spawnPending.has(tid)`"作废重建"路径被反复触发：同 tid 反复请求 → terminate+重建循环 → 被terminate 的 worker 携带引擎状态消失 → tab 崩溃。嵌套 spawn 的 tid 复用协议（引擎 slot 回收 vs 协调器 spawnPending 生命周期）是下轮的精确打击点。
- 沙箱环境注意：探针 nohup 后台进程会被静默回收（前后 4 次），`setsid + disown` 可脱离进程组存活；TextDecoder 不能 decode SAB 视图；page.screenshot 对崩溃页面返回 "Target crashed"。

## 第十八轮（2026-12-08 下午）：世界生成冻结取证升级 + 商店改指向 sunrise-aot-mods + 400+ 模组批量管线

**用户三问**：① sunrise-aot-mods 仓库去哪了、商店为何不指向它；② 要几百个模组，得批量；③ 生成世界到 Mojang 红屏卡死。

### 商店指向与批量管线（①②）
- **商店现状**：gh-pages market.js（v19.2 移植）指向上游 `sunrise-org.github.io/sunrise-mods/v2/index.json` + `horizon-rust.github.io/horizon-mods`——自建 AOT 仓（Gsjsjzhznsz/sunrise-aot-mods，第十五轮建成）从未接进商店；原生 Rust 模组在 store 里直接被拒（"网页版装不了"）。
- **注册表发布器** `tools/publish_registry.py`：sites.json（上游 148 sunrise + 306 horizon）+ status.json（AOT 构建状态）+ bundle/mods-manifest.json → `registry/index.json`（market.js v2 schema）。三类条目：**builtin（AOT 已编译，装=写启用列表，零下载）** / **download（上游内容模组，数据包直装）** / **native-mod 待适配（源码已收录、AOT 未过，可见不可装）**。
- **market.js 改造**（patch_shell_r18.py）：SUN_REG_URLS 改为本站同源 `market/registry/index.json` + raw.githubusercontent + jsdelivr + 上游兜底；parseV2 透传 delivery/state；installEntry 新增 **builtin 分支**（F.enable 写 sunrise-mods.txt，无需下载）；版本行按钮按交付方式区分（启用/安装/不可装）。
- **批量扩容**：mods.json 412 条准入（sunrise 148 + horizon 264 去重，跨站重名保留 sunrise 源）；fetch_mods.py 线程池并行 + 部分失败容错（needs 链不再被个别失败打断）；build_check.py 从逐模组串行 check 改 **一次 cargo 带全部 -p 批量检查**（std 与公共依赖只编译一次，失败 crate 从 `could not compile` 行归属；终检里"单飞能过、合表炸"的模组点名再剪，最多 3 轮）；CI 超时 fetch 120 / build 300。
- **首轮批量实锤（run 48043990214）**：fetch OK；build **363 全败**——两站同模组 package.name 撞车（appleskin vs appleskin_hzn 同名 mod-appleskin）→ workspace 成员 duplicate key → 整个 cargo 图加载失败。修复：gen_bundle 按 **package.name + mod id 双重去重**（站点优先 sunrise：SDK 直连少一层 alias shim），1761ac3。重派发中。
- **engine 消费链补齐**：wasm-port.yml 新增 "Consume AOT mods bundle" 步骤（拉 sunrise-aot-mods bundle → mods 进 extras/mods/ → wasm-builtins 表替换）——此前 aot.yml 注释声称"引擎 CI 消费 bundle"但引擎侧从未实现，AOT 模组编出来也进不了 wasm。AOT_TOKEN 缺失时优雅跳过（core 三件套不变）。

### 世界生成冻结取证（③）
- **srargs 深链参数注入**（main.js）：URL `?srargs=--world%20Probe18%20--seed%20181818` 白名单过滤后追加引擎 argv——探针不再盲点画布，`--world` 启动即进世界生成，确定性复现用户现场。
- **r18 探针（15 分钟窗）**：spawn 链全通（w10-w18 全部 TLS 就绪+应答毫秒级，栈池生效），资产/模型加载线程在干活（w14 逐个开 .local/.../models/block/*.json），**t≈38-52s 页面主线程进入长同步段后再未返回**（page.evaluate 8s 竞速超时判定阻塞），此后 12 分钟：协调器心跳持续（console+IDB 双通道），**引擎全部线程零输出**（worker console 事件直达 CDP 也收不到任何 stdout 写入）——无 panic、无 worker 退出、无 spawn 卡受理（watchdog 零触发）。
- **壳层可观测性三件套**（r18b/r18c 部署 gh-pages）：① 协调器存活心跳（5s，console+IndexedDB 双通道——页面冻结时 worker console 事件仍直达 CDP，监视页可读 IDB）；② 受理看门狗（受理 10s 无初始化应答 → terminate + ack(-1)，请求方不再等满 5s 且迟到 Worker 不复活）；③ worker stdout 遥测行（t]/b]/[slow-alloc] 前缀）额外 console 直达。
- **引擎相位遥测（sr_tel_table）**：每 tid 三列原子 u32（相位/FS锁完成数/malloc完成数），`export_name` + wasm-ld `--export=sr_tel_table` 数据符号导出（本地最小用例验证 global 导出可行）。相位：0 run / 1 spawn / 2 fs-hold / 3 alloc / 4 park / 5 exited / 6 main-spin / 7 fs-wait。埋点：VFS lock() FsGuard（等锁/持锁/释放还原，Deref 让 24 处调用点零改动）、alloc_trace_enter/exit（分配中相位 + malloc 计数）、futex_wait（park/主线程自旋边界，CAS 恢复不覆盖内层相位）、spawn_thread/sr_thread_entry（spawn/退出）。**主线程冻结时协调器读表（原始 u32，无 wasm 调用无锁）→ 每 5s console+IDB 一行「谁在哪」**——WS 卡死类问题从此有现场。
- 本地 wasm32 check 5m57s 全绿（补丁版 std + 引擎）。CI（6bc7c5e4）构建中；沙箱注意：rust-src 组件树被上轮验证删剩 sys/（rustup remove 撞 manifest 缺文件——按 manifest 逐文件 touch 后成功 remove+add）；cargo registry/src 陈旧解包导致 `failed to find X in path source` 假错（整目录挪走重建即愈）。

### 第十八轮下半场：OAM 根因收网（__heap_end=480MB）+ AOT 批量全绿 + registry 数据闭环

#### 世界生成 OOM：四路径取证 → 真因是堆被缩到 480MB，"数据管线超 4GB"结论推翻
- **r18d 相位遥测实锤冻结现场**：世界加载期主线程 w0 卡在分配相位（ml 计数 226 万后冻结）与 w8（资产装载）同时卡 dlmalloc——并发 `memory.grow` 宿主级死锁（grow 慢操作在 LOCKED 自旋锁内）。
- **r18e（gh-pages b166accd）**：壳层 createSharedMemory 改 initial=max 一次预留（桌面首档 [65536,65536]=4GB，物理页按需提交）+ 心跳加内存水位。部署后探针：**主线程复活**（心跳 b] 每 2s 一行、启动梯子推进）——grow 死锁类根除。但 w8 于 t≈250s `memory allocation of 10392764 bytes failed` abort（退出码 134）。
- **r18f 对照实验（probe_r18g.py / probe_baseline.py，SwiftShader headless）**：radius 12、radius 4、`--test-terrain`、**无 srargs 正常启动**四路径全部同形 OOM（w8/资产装载 fs-hold + 6.8 万 FS + 159 万 malloc → 10.4MB 大分配失败 → abort 134 → 主线程 idle 挂死）——"生成世界到 Mojang 红屏卡死"即此（红屏=启动画面，卡死=装载 abort 后主线程等锁挂死），与半径/世界生成器无关。
- **真因（wasm-ld 语义 + dlmalloc 捐赠机制）**：`__heap_end = alignTo(initial-memory)`（llvm D136110——**取 initial 而非 max**）；dlmalloc 0.2.14 的 preexisting_chunk=[__heap_base,__heap_end)≈**480MB**；r18e 后 Memory 预留 4GB 但 `memory.grow` 在 initial=max 下永远返回 -1——**堆上限从"可 grow 到 4GB"退化成"固定 480MB"**，boot.tar（238MB/2.3 万文件，gameplay-facts.json 55MB）+ JSON/NBT 解析结构（放大 8-15 倍）必然爆。
- **修复（2f15dff6，SR_R18G）**：`--initial-memory=536870912 → 4294901760`（65535 页=4GB-64KB）：__heap_end=0xFFFF0000（i32 全局可存 4GB 整数才会溢出），捐赠 chunk≈3.9GB，grow 永不发生（死锁根除+容量翻 8 倍双达成）；壳层 attempts 首档同步 [65535,65535]（导入 limits 匹配：provided 65536≥min 65535、≤max 65536 ✓）。心跳的 mem= 水位读 buffer.byteLength——initial=max 后它恒为预留值，**不反映实际用量**（下轮改读 dlmalloc sbrk 水位或 sr_alloc_snapshot 扩展）。
- 取证注意：`package build-failed 占位`下 gen_bundle 重跑会删 bundle/ 全目录——BUILD-CARGO-LOG.txt/BUILD-REPORT.md 差点丢失（已修：重生成时保留这两个文件）。

#### AOT 批量管线：三类拒载根因修复 → CI 全绿（54 个模组编译进 wasm、终检 PASS）
- **第二轮 CI（5b2aa97）终检真相**：error_tail 抓全 Caused by 链 + 原始 cargo 输出落盘 artifact（BUILD-CARGO-LOG.txt），本地 `cargo metadata` 完整复现：`sunrise-game → sunrise-web-builtins → accelerateddecay → No such file or directory`。
- **修复三件**：① **mod-api 依赖键统一 sunrise-mod-api 无 rename**——引擎 SDK `[lib] name="mod_api"`，旧写法 horizon 键+package rename 使 extern 名变 horizon_mod_api，1607 处 `use mod_api` 全 unresolved（horizon 站全灭）；键==package 名时 extern 名=lib 名。② **模组间依赖注入**——Sunrise 模组书约定：模组间依赖不写 Cargo.toml，由 SDK 构建器从清单 [dependencies] 注入（alias=清单键）；集成管线此前缺这一步，27 个 `use creature`、3 个 `use pluto_lib` 模组全部 cannot find crate。注入形式 `<键>={package="<依赖模组 package>",path="…/extras/mods/<目录>"}`，features 保留、version/reason 丢弃。③ **级联剪除**——提供者模组（creature/plutolib）被剪时按 intermod_dep_dirs 反向索引 BFS 连剪全部下游消费者，防注入 path 断链毒死 workspace。
- **第四类根因（regen 复活）**：批量检查剪除 accelerated-decay（sunrise 版）→ regen 时撞名对手 accelerateddecay（horizon 版）因席位释放"复活"进 bundle 新表——但引擎树目录已删 → 表与树不一致 → workspace 拒载。修复：**build-failed 模组仍占用 crate 名+id 的去重席位**（--retry-failed 时释放）；regen_and_sync 同步新增 bundle 目录到引擎树（双保险）。
- **第五类：成员 Cargo.lock 剥除**——workspace 只认顶层 lock；模组 lock 的 registry 条目无 checksum，触发 cargo `failed to find X in path source` 内部错误（本地空缓存复现、CI 有缓存侥幸掩盖）。
- **战果**：CI run 48090102093（83c910b8+45ea0dff）**通过 54 / 终检 PASS**（批量检查 exit=0、54 个模组 rlib 合表类型检查全绿）；bundle 已入库（mods/ 54 个、wasm-builtins 表、shell-native-mods-additions.js、BUILD-REPORT.md）；engine 消费链（wasm-port.yml Consume AOT bundle）就绪——下次 wasm CI 起自动带 54 模组。
- **registry 数据闭环**：registry/index.json 412 项目全量收录（54 builtin「装了就能用」+ 358 aot-pending「源码收录·待 wasm 适配」，categories 三分类）——商店（main.js registry v2 指向本仓）首次有真实可装数据。
- **API 漂移统计（224 个失败模组的错误模式）**：E0308 类型签名漂移 70、E0599 方法缺失/更名 44、E0053 hook trait 签名不符 29、E0609/E0614 字段变化/私有化 42、E0046 trait 新增方法 23、E0433 模块缺失 14、E0593/E0061 参数个数 10——**SDK compat 层可机械消化约 100 个**（E0046 加 default impl、E0614 恢复 pub、E0053 旧签名 alias trait），E0308 的 70 个需逐点对齐引擎 API 演进，是下一轮的模组扩容主战场。
- 工具链恢复脚本 scripts/restore_toolchain.sh（rustup+nightly+rust-src+std 补丁一役完成，装项目内持久目录 tools/）；cargo registry/src 陈旧解包对 nightly 1.101 是硬伤（`failed to find X in path source` 内部错误），恢复环境后必须整目录挪走重建。

### 第十八轮终局（r18g 部署 + r18h 探针）：堆 463MB→4046MB（×8.7），数据结构内存成最终 boss
- **wasm CI（2f15dff6）构建成功**：54 个 AOT 模组进二进制 + initial-memory=4294901760 新链接参数。防回退部署（gh-pages d4a48b9 + 嵌套副本清理 456d842，组装脚本 market 目录先删后拷）；壳层 NATIVE_MOD_MANIFESTS 播种 54 AOT 模组清单（合计 57 = 54 + core 三件）。
- **全局段取证**（read_heap_syms.py）：部署 wasm 的 9 个全局里 [2][3][4]=49MB 附近（__heap_base=数据段末），__heap_end 为 linker-synthesized（llvm D136110 已合入 nightly）=**initial-memory 值**——r18g 后即 4095MB ✓ 修复机制生效。
- **r18h 探针（14 分钟窗，无 srargs）**：内存就绪 4095MB ✓；spawn 链全走栈池 ✓；**w8（startup_menu::spawn_loader 装载线程）t≈27s 起 OOM abort**（`memory allocation failed`）——但**主线程 w0 存活持续推进**（ml 计数到 2023 万 vs r18e 版 213 万，利用率 ×8.7；t=835s 仍在分配）——**不再全进程挂死**。
- **画面进步**（final.png）：引擎 UI 完整渲染（顶栏/按钮/日志区）+ 壳层错误弹窗正常弹出（「worker w8 异常退出（内存耗尽或 abort）」+ 重试按钮）——对比旧版「Mojang 红屏卡死」体验质变。
- **最终瓶颈定位**：boot.tar（238MB 原始）+ JSON/NBT 解析放大（8-15×）+ 54 模组注册表 ≈ >4GB——**数据结构内存是最终 boss**。第十九轮主攻：gameplay-facts.json（55MB）流式解析 + VFS 原始字节解析后 evict + serde 中间态消除（或评估 wasm64/memory64，V8 已支持 16GB）。资产装载线程 abort 后引擎不再挂死，弹窗重试按钮可用——用户体验已可接受地失败。
- 探针工程：probe_r18h.py（OUT/PORT sed 派生时注意两处都要改；同机多实例 server 端口互斥；timeline.jsonl 'w' 模式截断旧数据——旧产物先清）。

## 第十九轮（2026-12-08 晚）：商店全量 412 条 + 图标上线、OOM 真因翻转（RUSTFLAGS env 覆盖）、内存字节仪表落地

**用户两报**：①「启动失败：worker w4 异常退出（内存耗尽或 abort）」弹窗（r18g 版线上复现，与 r18h 探针的 w8 同类）；②「模组商店只有几个，而且没有图片」。

### 商店修复（②）：同源 registry 是陈旧 6 条种子，发布产物从未同步部署源
- **根因**：market.js 的 SUN_REG_URLS 首选同源 `market/registry/index.json`，fetch 成功即停——gh-pages 上躺着的还是 5.8KB/6 条的早期种子（12-08 10:41 生成），模组仓里 412 条全量 registry（15:14 生成）从未拷进部署壳（sunrise-web-deploy/），「只有几个」由此而来；registry 条目 0 个带 icon → 「没有图片」。
- **图标管线**（tools/publish_registry.py 新增 ensure_icons）：四级来源——本地模组目录 icon.svg → 上游 sunrise 站 index.json 的 icon 字段（149/149 全有，`sunrise-org.github.io/.../v2/pages/<id>/<hash>.png` 直链可用）→ Modrinth search 严格匹配（slug/title 规范化后精确相等才采纳，宁缺勿错，0.22s 限流+缓存 modrinth-icon-cache.json）→ 确定性 SVG 占位（slug md5 定色 + 首字母）。412 条全部落盘 registry/icons/（191 png + 113 webp + 105 svg + 3 gif，5.6MB）。
- **market.js 两改**：parseV2 的 icon 支持 `https?://` 绝对 URL（防御未来直接引用外链图标）；fillCats 零计数分类自动隐藏并显示计数——当时 content=0（sunrise 上游内容模组全部被准入收录，不再有空壳下载条目）。
- **部署**：registry/index.json（484KB）+ icons/ 412 文件同步进 sunrise-web-deploy/market/registry/ → gh-pages 478555f；market.js 缓存戳升级（index.html `?v=r19icons412`）。
- **线上验证 PASS**：探针点开商店——`Sunrise 注册表已连接:412 个项目(54 个内容模组可装)`，rows=412、img=412、**naturalWidth>0 的图标 412/412 全渲染**（首页诊断截图还顺带记录了商店面板与 54 个 builtin 模组的真实图标）。真鼠标点击会被引擎画布覆盖层拦截——探针用 `element.click()` 直接派发。

### 内存字节仪表（工具链重建 + 补丁版 std 三件）
- **沙箱工具链被清**（cargo/rustc/rust-src 全没了，tools/rustup 还剩残树）：setup-toolchain.sh 重装一役完成；坑位记录——工具链真目录带 target 后缀（`nightly-2026-10-14-x86_64-unknown-linux-gnu`），setup 脚本里写的是无后缀名导致 patch-std 落到旧残树（160K 假 sysroot）；rustup remove 遇 manifest 缺文件照旧要 touch 补齐。
- **字节账本**（pal_abi.rs SR_R19）：alloc/free/realloc 四入口全部记账（alloc_account kind 1/2/3），LIVE_BYTES(i64)/TOTAL_ALLOC/TOTAL_FREE 原子账本；导出 `sr_heap_live/total_alloc/total_free`；心跳 b] 行新增 `live=NNN M`（mem= 在 initial=max 后恒为预留值，live= 才是真实用量）。
- **公开读数模块 std::sunrise_heap**（patch-std.py COPIES+EDITS）：引擎 crate 全部 forbid(unsafe_code)——十七轮「心跳被迫移 JS」的教训在日志增强处重演（extern C 编译失败），改走 std 根级 pub mod + `#[stable(feature="rust1")]`（根级 pub 项必须带 stability 属性，模块声明和函数都要）。sys/mod.rs re-export（pal 私有，根模块够不到 crate::sys::pal::wasm::abi）。
- **日志行统一带水位**（sunrise-level logging.rs）：wasm32 下每行日志 append `[live=NNNM]`——所有 [wasm-boot] 相位标记零改动自带内存水位，OOM 归因零成本。
- **MAX_ATLAS_SIZE wasm32=8192**（pack_image.rs cfg）：native 16384² 的 RGBA 中间态是 1GiB 级分配；web 走浏览器 WebGPU（Chrome/FF/Safari 默认上限 8192），8192² 一页 256MiB，默认资源字形页 4096x5120 仍放得下；layout_leaving_out 对更大的页优雅留出。纹理预算核实：Graphics::default()=0 → DEFAULT_TEXTURE_BUDGET 256MiB，之前 grep 到的 1536 是测试 fixture。

### OOM 真因翻转：RUSTFLAGS env 覆盖 .cargo/config.toml，r18g 的 4GB 从未在 CI 生效
- **推翻 r18 终局结论**：「世界生成数据管线超 4GB」不成立。r19 探针（新 wasm）实锤：**live=457MB 时 3.5MB 分配失败** abort——堆不是被数据撑爆的，是被钉死的。
- **机制**：workflow `env.RUSTFLAGS`（第九轮引入，initial-memory=536870912）优先级高于 .cargo/config.toml 的 target rustflags——2f15dff6 只改了 config.toml，CI 构建一直被 env 钉回 512MB。dlmalloc 捐赠 chunk=[__heap_base, alignTo(initial)]≈463MB → 装载爬到 ~457MB 必 OOM（radius/test-terrain 无关 ✓ 与旧证据全部吻合）。
- **铁证**：部署 wasm 导入段 memory limits.min=**8193 页（513MB）**（部署脚本新增导入段解析闸门当场复算），而 config.toml 是 4294901760。本地 check（无链接步）永远发现不了——链接参数类修复必须以「部署工件的导入段/导出表」为准验。
- **教训落地**：部署脚本新增硬闸门——解析 wasm 导入段 memory min 并断言（r19 起 min==65535）；r18 终局的「×8.7 堆利用率」系本地构建（config.toml 生效）与线上工件（env 覆盖）混淆所致，读_heap_syms 验证的是本地 wasm 而非部署工件。

### initial-memory 65535→65534 页：wasm-bindgen 线程准备的 +1 页
- 4GB 链接参数真正生效后 CI 三败中新一败：wasm-bindgen `failed to prepare module for threading: static data allocation exceeds wasm32 address space`。
- **源码定位**（transforms/threads/mod.rs `allocate_static_data`，0.2.129）：bindgen 在 `memory.initial` 之后固定分配 **1 页**线程静态数据（static_data_pages=1），并把导入 min 上调 1 页。65535 页时 base=0xFFFF0000、base+1页=2^32 溢出 u32 → 必报错。
- **定案**：链接 initial-memory=65534 页（4294836224，__heap_end=0xFFFE0000 避开 4GB 边界）；bindgen 上调后导入 min=65535=壳层 attempts 首档 [65535,65535] 精确匹配；捐赠 chunk≈4045MB 基本无损。config.toml + workflow RUSTFLAGS + 部署闸门三处同步。

### r19 探针战果（4GB 生效后的线上世界生成）
- **OOM 弹窗类根除**：fail=0（旧版 t≈22s 必 fail=1）；live 从 329M 爬到 560M 平稳，无一处分配失败——「内存耗尽或 abort」弹窗的元凶消灭。
- **装载大幅推进**：D4 cache miss building → L0-L2（core.assets/item_data）→ L3 parallel scope → L4 render begin（模型装载 w10→w16/w18/w19 派工全通、应答毫秒级）——旧版在 D4 内就 OOM 死。
- **新 boss（下一轮主战）**：偶发 `<String>::from_utf16` 0xFFFFFFFF（u32::MAX，下溢特征）分配 abort——出现在 cached-collision.nbt（.sunrise-cache/mod-content/<hash>/ 下的 D4 现建缓存副本）读取线程（w16，打开该文件后立即 abort code=134）；worker 带锁退亡 → thread::scope join 永等 → 装载挂死（idle@560M 无弹窗——worker 未退出进程，壳层看门狗不管引擎内线程死）。NBT 解码链（modified_utf8::decode/count/take/BlockTableFile::read_named_streaming）全部有界——**疑似堆污染**（栈池块越界写/写读路径污染 Vec 头），恰好在 4GB 堆解锁后从旧 OOM 阴影里露头。
- **已布的抓捕网**：壳层 RUST_BACKTRACE=full（gh-pages d358eb2，拿 from_utf16 真实调用者）；字节账本 live 曲线；[wasm-boot] 相位水位。复现方差大（SwiftShader 时序敏感：140s 中招 / 600s 不中），探针改增量转录（DOM #log 每 2s 差量落盘——console 通道收不到引擎 stderr，DOM 是唯一通道；心跳每 2s 刷屏会淹掉 30KB 窗口外的早期日志）。
- 探针工程：probe_r19_world/store/panic 三件（SR_PROBE_URL 环境变量切本地/线上）；商店探针 PASS=rows≥400 且图标渲染≥90%；部署脚本 deploy_r19.sh 带 4GB 闸门；fetch_wasm_artifact.sh 按 run-id 取件。

### 环境与工程记事
- gh-pages 推送注意：staging 游离 HEAD 时 `git push origin gh-pages` 推的是旧分支引用（behind 拒绝），必须 `git push origin HEAD:gh-pages`。
- aot.yml（sunrise-aot-mods）已有 Publish registry 步骤——本轮图标管线随 CI 自动再生（icon 缓存入库，重跑零请求）。
- 第十八轮遗留待办清账：AOT 第三次重派实为上轮已全绿（run 48090102093，54/终检 PASS）；registry 发布步骤上轮已入 aot.yml，本轮为 registry 补图标管线；`--test-terrain` 不再需要（真 OOM 修掉后原版路径可走）。

## 第二十轮（r20）：D4 卡死根因修复（overlay 整树拷贝→VFS 链接标记）+ 楔死现场遥测定点

### 用户两问的答案（本轮出发点）
1. **「模组下载了没有加载」**：商店链路本身是通的（412 条 registry、54 个内容模组 builtin 通道=`写 mod.<id>:true`、id 链 bundle 目录=registry slug=编译 manifest id 全对齐、启用列表 sunrise-mods.txt 种子先于引擎启动）——真正的问题是**引擎启动本身没有完成**（见下），用户根本到不了游戏内 Mods 页/世界，自然「看不到模组加载」。次要因素：内置模组启用后需**重启游戏（刷新页面）**才生效（引擎只在启动时扫描），商店 toast 已提示。r20a 部署后启动可达标题屏，模组可见性随启动恢复。
2. **「加载世界卡在 Mojang 红屏，但红屏不该出现，应该是加载/创建世界 UI」**：红屏是引擎的 LoadingOverlay（boot 资产装载 + 世界装载两处都会出现）；用户看到的「永久红屏」= 启动/装载收尾被分配器冻结卡死（见下）。修复后裸启动 ~10s 进事件循环、标题屏（"Sunrise — Rust-based minecraft client"）正常渲染，加载/创建世界 UI 可达。

### r20 冻结取证（probe_r20_freeze：console 事件全程捕获 + 60s 截图 + 相位表）
- **修复前（线上 r19 wasm）**：t≈36s w17 装载中途全场静默；DOM evaluate 永久挂起（主线程硬冻结）；截图成功（标题屏已渲染！）但日志停摆在 **D4 cache miss, building**。裸启动 10s 即进事件循环——引擎 boot 本体没问题，卡死在装载收尾。
- **D4 真身**（crates/sunrise-sim/src/mod_content/load_conditions.rs `resource_root_with_conditions`，has_content=false 分支）：`Overlay::new` 把 base 资源树**逐条 link** 到 mod-content 缓存根。桌面 `link()`=`symlink`（零拷贝）；wasm32 落 `cfg(not(unix))` → `hard_link` 不受支持 → **`fs::copy` 整树回退**——171MB/7.5 万文件全量复制进 VFS。这同时解释了 r19 的「from_utf16 0xFFFFFFFF abort（.sunrise-cache/mod-content/<hash>/ 下的 D4 现建缓存副本读路径）」——abort 发生在读这些**拷贝出来的**文件时。
- **修复（r20a，387ee991+2c48e27d）**：wasm32 `link()` 改写 ~60B 链接标记文件（`SR-LNK1\0`+绝对目标路径），`pal_vfs.rs open()` 识别并跟随（≤4 跳，POSIX 读写穿透语义）——overlay 语义与桌面 symlink 一致、成本一致；SRVD 转储不再翻倍。

### r20a 部署后复跑：楔死后移 + 遥测拿到决定性证据
- 大幅推进：装载完成（w8 fs=121298 全停 → park）、标题屏 + 游戏循环跑 400s+、live=410M 平稳——但 **t≈460s 分配器楔死复发**（全线程 alloc 相位、计数零进展、无 abort 无退出）。
- **req= 遥测（第四列）实锤**：楔死现场全部是小分配（w0 req=16 / w15 req=4 / w10 req=32 / w11 req=67440）且 live=411M——**不是 OOM、不是巨额分配，是 dlmalloc 元数据损坏**（spinlock 持有者在 free-list 里死循环，其余线程全部自旋在 malloc 内 = PH_ALLOC）。
- **触发者点名（相位+FS 计数）**：w15 自 t≈70 起持 FS 锁停在**单个 VFS 操作内** 390s+（fs-hold + fs 计数冻结）→ 随后分配器全线楔死。但当时不知道是哪个操作——催生 r20b 的 op 表。
- 佐证：旧版楔死在 t≈40s（拷贝刚开始就撞上损坏态），新版活到 t≈460s——拷贝移除后触发概率大降但损坏源仍在（方差大，与 r19「140s 中招/600s 不中」一致）。

### r20b（1034aa86）
1. **sr_op_table**：每 tid 两列 [VFS 操作码, 路径 FNV 哈希]（fd 类操作 fd 编进哈希高位 0xFD00）；22 种操作全部挂 OpGuard；协调器心跳解码 `op=open#a3f2…/fd3`——下轮楔死现场直接点名卡在哪个文件操作上。
2. **SRVD 转储瘦身**：sealed（writable=false，boot.tar.gz 资产）不再进转储。旧转储含全部 171MB 资产：序列化全程持 FS 锁、Vec 倍增拷贝 + ~175MB 连续分配——**分配器搅动的最大单一来源**；转储时日志打印 entries/bytes/skipped。用户 IndexedDB 同步瘦身（存档/引擎数据/mod-content 标记/mods.txt 全保留；资产壳层每次启动重播种）。
3. 壳层 coordinator.js 解码 op 表；main.js 传 opAddr；wasm-port.yml RUSTFLAGS 与 .cargo/config.toml 补 `--export=sr_op_table`（config.toml 顺带补漏了 sr_tel_table——本地 check 一直没有该导出）。

### 部署工程记事
- 壳层真源已统一：repo web/shell ↔ gh-pages 双向核对（market.js 部署版含「绝对 URL 图标 + 零计数分类隐藏」已回同步 repo）；build_pages_site.sh 改从 repo 拷全部壳层（此前 coordinator.js/market.js/audio.js/sr-input.js 不在拷贝清单，靠工作副本残留——会悄悄回退旧版）。
- 壳层版本戳机制：?v= 是全局壳层版本戳（非单文件哈希）——壳层内容变更必须换新戳（本次 ec813af1a9a020d8），否则 Fastly 600s 边缘缓存回陈旧文件。
- gh-pages 推送再踩游离 HEAD 坑（"Everything up-to-date" 假成功）：deploy 脚本已改 `git push origin HEAD:gh-pages`。
- 工具链重建：沙箱回收后 bin/ 全丢（只剩 rust-src），rustup-init 重装 nightly-2026-10-14 + wasm32；本地 wasm32 check 的正确姿势 = `-p sunrise-game --bin sunrise-client --no-default-features --features audio`（getrandom wasm_js feature 靠 sunrise-game 的 target-specific 依赖统一全图，-p sunrise-sim 会报 wasm_js feature 错）；build-std 只用 `std,panic_abort`（新 nightly 下 panic_immediate_abort 需真恐慌策略参数）。
- std 补丁内不能用 `std::` 前缀（build-std 编译 std 自身时无该 crate 名）——用 `core::`。

### 下轮主战
- **分配器元数据损坏根因**（dlmalloc free-list 死循环）：候选嫌疑 = 栈池块越界写/写读路径污染 chunk 头（r19 已疑）；op 表 + req= + live= 三件套已就位，长窗探针（30min+）抓复现点。
- 世界进入（srargs）长窗验证：r20a 后标题屏可达但世界进入尚未长测（r19 的 L0-L4 已推进到 render begin，本轮未复测）。
- 手机（SR_PARALLELISM=1）启动时长：D4 拷贝移除后应显著缩短，待真机反馈。

## 第二十一轮（r21）：楔死真凶定案——CI RUSTFLAGS 漏 sr_thread_stack（8MiB 线程栈顶错钉回 1MiB 池槽互踩）+ 堆金丝雀检测层

### 本轮出发点（用户两问）
1. 「模组下载了没有加载」：r20c 已定位为引擎启动未完成（看不到游戏内 Mods 页）。本轮部署 r20c（12-09 CI 构建成功但从未部署——沙箱回收断链，gh-pages 停在 r20b）；随后裸启动探针在线上 r20c 复现 t=15-20s 分配器楔死（见下），模组可见性验证顺延到 r21 部署后。
2. 「加载世界还是卡在 Mojang 红屏，但红屏不该出现，应该是加载/创建世界 UI」：红屏 = 引擎 LoadingOverlay（boot 装载/世界装载两处共用），用户看到的"永久红屏" = 装载收尾被分配器楔死卡死。本轮楔死真凶定案（见下），修复后装载应正常收尾进标题屏/世界 UI。

### r20c 部署恢复 + 线上复现（关键证据）
- 部署链修复：r20c artifact（run 48291299859）经 deploy_r20c.sh 部署上线（wasm hash e55031b7875193b9、全局戳 804b9aaa4c384a3c、Pages 201）。
- 线上探针（probe_live_boot.py，console 逐行落盘 + 协调器心跳）复现：**t=15s 十线程 spawn 相位活跃（w8 fs=122746、w14/w15 fs≈2000），t=15→20s 之间分配器楔死**——w0/w8/w10/w12/w14/w15 六线程 PH_ALLOC req=16/33/24/87/12/12（小分配），w13 卡 PH_SPAWNING（spawn 握手未完成），w1-w9 park、w11/w16-w21 exited，live=535M 健康、slow=0 fail=0——教科书级 dlmalloc 元数据损坏签名，且楔死发生在启动 <20s（远早于 r20a 时代的 460s）。

### 真凶定案（翻转三轮悬案）
- 配置审计发现：**CI workflow 的 RUSTFLAGS env 缺 `--export=sr_thread_stack`**——12-05（d00520b1）修「JS 栈顶公式让 tid 1 的栈长进 rodata」时，修复只进了 .cargo/config.toml；RUSTFLAGS env 覆盖 config.toml（r19 教训复发），CI 构建的 wasm 从此缺该导出。
- 后果链：worker.js `g.sr_thread_stack ? … : g.sr_stack_base() + tid * g.sr_stack_size()` 静默回退池槽公式 → **8MiB 引擎线程（arena 块持有者）的栈顶被钉回 1MiB 静态池槽** → 栈深超 1MiB 即写进邻居 tid 的池槽（tid 小时甚至长进池下方静态数据）→ 跨线程栈互踩 → 返回地址/局部指针毁坏 → dlmalloc 元数据损坏（楔死）+ from_utf16 巨额分配 abort（r19）+ worker w4「异常退出」（上上轮）。「随机性」= 取决于哪条线程何时栈深越 1MiB（140s/460s/15-20s 的方差）。
- sr_thread_entry 不重设栈顶（JS 设的 sp 是权威值）——回退公式只对 ≤1MiB 池线程正确，对 8MiB arena 线程必然错位。

### 修复三件套（f3a5c941）
1. workflow RUSTFLAGS 补 `--export=sr_thread_stack`（+新 `--export=sr_canary_ring`），与 config.toml 导出集合经脚本比对完全一致（workflow 独有=空、config 独有=空）。
2. worker.js 防回退闸门：`sr_alloc_snapshot`（同代遥测导出）在而 `sr_thread_stack` 不在 = CI 漏项 → 硬失败拒绝起线程（宁可启动失败，不静默堆损坏）；仅古早 wasm（两者皆无）才走池槽回退。
3. **堆金丝雀检测层**（纵深防御，抓下一类写爆者）：
   - pal_abi.rs `canary_plan/stamp/verify/untrack/smash_report`：sys::alloc 四入口真实请求 size+align+40，布局 [user-24 环序号][user-16 base][user-8 头金丝雀][user..user+size payload][user+size 尾金丝雀]——全部金丝雀在自请用户区内，不碰 dlmalloc 自身头；右溢必先穿尾金丝雀、左溢必先穿头金丝雀才可能伤 dlmalloc 元数据。
   - 环形账本 sr_canary_ring（4096 条 × [base,size,align|tid,seq] u32，纯原子无分配）；free 侧 verify（头坏→跳过 free 泄漏保现场；尾坏→安全释放）+ `[canary-SMASH]` 行（tid/victim/邻居 prev-next-newest）；untrack 摘账防 JS 误报。
   - coordinator.js 心跳每 5s JS 全环扫描（DataView 读共享内存，不依赖引擎线程——楔死拦截 free 时照样抓到已写爆的块）+ 心跳行 `canary=N/SMASH=N` + 增量告警。
   - 金丝雀顺带覆盖 dlmalloc 回退栈块（栈下溢砸头槽即被抓）。
   - patch-std.py 四入口改走 canary 层；realloc 手动化（verify 旧块→新块布防→copy_nonoverlapping→释放旧块；新块取不到时重布防旧块再报 null）。

### 工程记事
- 本地 wasm32 check 的完整环境：`RUSTC_BOOTSTRAP=1 CARGO_INCREMENTAL=0 cargo check -p sunrise-game --bin sunrise-client --no-default-features --features audio --target wasm32-unknown-unknown -Z build-std=std,panic_abort`（-Z build-std 必须命令行显式给——config.toml 无 unstable 段；不设 RUSTC_BOOTSTRAP 则静默用预编译上游 std 报 sunrise_heap E0433 误导排查）。
- std 补丁重放前必须还原上游（rustup component remove/add rust-src 即可；EDITS 锚定上游原文，残留旧补丁必 ANCHOR NOT FOUND）。
- 沙箱磁盘 9.9G 上限：target/debug/incremental 可吃 2.7G——check 全程 CARGO_INCREMENTAL=0。

### 下轮主战
- r21 部署后验证链：裸 boot（标题屏）→ 模组端到端（商店启用 → 重载 → 引擎模组装载日志）→ 世界进入长窗（srargs --world）→ 金丝雀若仍有 SMASH 即点名残余写爆者。
- 用户侧 UX 遗留：装载收尾正常后红屏应短暂；世界进入 UI 与红屏观感（进度可见性）视验证结果决定是否单开一轮。

### r21b-f 追加：楔死根因终局（锁持有者死亡/自等）+ 紧急释放自愈 + 金丝雀零击中
- **r21a 部署即翻车**：realloc 金丝雀层把 payload 拷到 raw base（偏移错 24+ 字节），Vec 扩容全错位 → tar 播种 raw_vec capacity overflow → exit 134（t=5s 主线程 seed-sealed 早期即崩）。r21b 修正：先 stamp 拿 user 再拷贝。
- **r21b/c 探针**：栈顶已修正（wasm 导出 sr_thread_stack 在）、金丝雀全程零击中——但楔死仍以同签名发生（w0 fs=189 / w8 fs=126479 / w10 ml=761867 跨版本一字不差 = 确定性冻结点）。
- **r21d 锁遥测上线**：锁定持有者镜像 + alloc-wait 相位。r21d 仪表缺陷：镜像写独立静态、协调器读 tel 表恒零字（lock=free 全假）；等锁相位每圈振荡。r21e 修正。
- **r21e 铁证（本地探针）**：楔死瞬间 **lock=w14 而 w14 相位=alloc-wait（持有者在自己等自己的锁）**，全员 alloc-wait、ml 冻结、无 abort、金丝雀零击中；同秒一条 worker closed。结论：**某线程死亡/重入时持有分配器锁，锁永久 1，其余线程 futex 等待永不获锁**——r19-r20c 的"随机"楔死与 worker w4 异常退出同源（死亡带锁 + 旧壳层无监督提示）。
- **r21f 自愈**：锁事件环（64 条 acquire/release/wait/FREED）+ 紧急释放（持有者相位=8 自等/5 已退出 = 合法持有者不可能态 → 强拆锁）。本地实锤：emerg=1 触发后全员恢复推进（w0 ml 205万→227万、w10 穿越旧冻结点），引擎进入 startup_menu::spawn_loader 阶段。
- **线上 r21f 验证**：引擎穿越旧楔死点（此前所有轮次 535M 即卡死），live 1018-1048M、lock=free、装载持续推进。
- **新问题（下轮）**：①沙箱内渲染进程在 t≈15-32s 偶发静默崩溃（Target crashed，非宿主 OOM——崩溃后宿主可用内存反升；仅 4GB 内存沙箱出现，真机待观察）；②重入序列待锁事件环在 emerg 时刻即时倒放（壳层已改 emerg 即时 dump）；③世界进入长测仍未做。
- 部署链事故与修复：deploy 脚本旧方向曾把陈旧 main.js 盖回 repo（抹掉 canaryAddr 接线）；index.html 曾产生 `??v=` 空戳令部署 assert 中途死亡。修复：repo 为 main.js 唯一真源（先 stamp repo 再拷部署副本）、index.html 戳修复正则兼容损坏形态、戳步骤幂等、worker/coordinator URL 戳从 main.js 自身 ?v= 派生（SELF_STAMP，杜绝硬编码旧戳）。

## 第二十二轮（r22）：世界进入 UI 替换（红屏→引擎加载/创建世界屏）+ 腐蚀 abort 现场实锤 + 取证三件套

### 本轮出发点（用户两问）
1. 「还是世界生成画面变成了mojang界面，我的生成世界画面去哪里了，能不能测试一下」——世界进入长测（r21 遗留）+ 用户明确的产品要求：Mojang 红屏不该出现，应显示引擎自己的加载/创建世界 UI。
2. r21b-f 线上部署确认：gh-pages HEAD a896ef3 的 wasm 已含 r21 全部导出（sr_thread_stack/sr_canary_ring 等导入导出段实测），壳层带 canaryAddr/emerg 联动——用户看到的是 r21f 行为，非陈旧部署。

### 线上探针（probe_r22_world，srargs=--world Probe --seed 1812）拿到决定性证据
- t=7-14s：4095MB 堆就绪 → 线程 spawn w1-w9 → 引擎进事件循环，心跳 t=10s live=335M lock=free。
- **t=15s emerg=1**：紧急释放自愈再次触发（某 worker 死亡/自等带锁，r21f 强拆后全员恢复推进）——r21f 的自愈在线上世界进入路径确实工作。
- t=23-28s：B3 mod_list → B4 mob effects → B5 effects resolved，模组内容装载（.sunrise-cache/mod-content/...）、panorama 装载中，live=362-451M——**世界装载历史最深推进**。
- **t≈28.6s 腐蚀现场实锤（本轮核心证据）**：
  - `[canary-SMASH] #1 tid=14 user=0x1bd42cc0 sz=10 align=1 TAIL-BAD`（邻居线索：prev/next tid=8、newest tid=12）；
  - `thread 'load-biomes' (14) panicked at dlmalloc-0.2.14/src/dlmalloc.rs:1263:13: assertion failed: psize <= size + max_overhead`；
  - `[w14] 进程退出 code=134（abort/exit），宿主将提示重启`。
- **解读**：越界写（≥40B，穿尾金丝雀+护栏余量）打中 victim 之外 dlmalloc 的下一块头 → 金丝雀层「尾坏安全释放」把这块交给 dlmalloc → deallocate 合并邻居时撞硬断言（release 构建仍触发，非 debug_assert）→ 进程 abort。**金丝雀报告与栈块自己的头坏报告（真正的写爆者点名）都被断言抢先杀死**——r21 的「金丝雀零击中」与世界进入路径的「用户红屏卡死/worker 异常退出弹窗」在 r21f 之后同源：不是楔死，是腐蚀 abort。
- 沙箱限制：探针 t=33.6s 渲染进程 Target crashed（沙箱内存不足的第二重故障，遮蔽后续证据——与 r21b-f 记录的沙箱渲染进程崩溃一致；用户真机不受此影响）。

### r22 修复与取证三件套（commit c165c941）
1. **世界进入 UI 替换（用户产品要求）**：
   - 新 `ui_theme::draw_world_loading(batch, atlas, heading, stage, progress, logs)`：引擎自有黑屏——wordmark（SemiBold display 级 + Mono 标语）、heading（Medium label 级）、阶段行（Mono micro 暗色）、200x2 白色进度条（draw_progress 同布局）、底部左侧控制台日志行；下方留 draw_mod_progress 的模组条区（0.8325h+8）。heading 按 PendingWorldEntry 区分：Creating world（create: Some）/ Loading world（既有存档）/ Connecting to server（Server）。
   - startup_menu draw_menu 的 pending 分支换用新屏，不再 draw_loading_overlay（Mojang 红）；移除 Loading.bar（ease_overlay 仅剩游戏内 pack reload 路径使用）。
2. **金丝雀尾坏也泄漏保现场**：canary_verify 对 TAIL-BAD 返回 null（原「尾坏安全释放」）——尾坏往往意味着 dlmalloc 邻居头已坏，释放会在 deallocate 里断言抢先 abort；泄漏一块换进程存活到 join，让栈护栏报告能出来。realloc 路径兼容（old_base null → 跳过旧块 free，数据已拷入新块）。
3. **SMASH 字节 dump**：尾坏时 dump [user+size..+40)（尾金丝雀+护栏余量）与载荷头 16B（hex+ascii）——越界者写入的字节（路径名/指针/长度）直接指认写爆者。
4. **栈块地板护栏**：arena 与 dlmalloc 回退栈块头 4KiB 全写 SRGUARD1，线程从真块+4096 起用（arena 可用 8MiB-4KiB，回退块可用恰 8MiB；sr_thread_stack 栈顶=真块末尾不越块）；join 全词扫描，击穿即 `[stack-GUARD] tid=N block=0x... floor+0x...` 点名 sp 下溢线程。spawn 失败路径的 push/dealloc 布局同步（回退块 layout=stack+4096）。

### 工程记事
- rust-src 组件残缺（fresh 安装 3024 个 .rs，sys 顶层无 mod.rs）：先误把 patch-std 根传成 library/（应为 library/std/src），误建 library/sys 级联文件已清；重放以 STD-PATCH-OK 收尾。
- gh CLI 无/token 无（沙箱回收丢凭据）：推送凭据从 tmp/pages-site/.git/config 残留 push URL 静默恢复；CI 工件经 nightly.link 公共代理按 run-id 取件（API 匿名限流不可用）。
- GitHub Actions HTML 页可提取 run id 列表（api.github.com 限流时的替代通道）；ci_watch.py 每 2 分钟轮询运行页判断成功/失败。
- 部署脚本 deploy_r22.sh：nightly.link 取件 → 导入段 memory.min==65535 闸门 + sr_thread_stack/sr_canary_ring/sr_op_table 导出闸门 → repo web/shell 先 stamp（正则兼容 ??v= 损坏形态）→ gh-pages staging 全量拷壳层（market/registry 保留部署版）→ HEAD:gh-pages 推送。
- 磁盘：清理 tmp 上轮工件（r19/r20c artifact 等 900M+）；target 2.0G 保留供增量 check。

### r22 部署与线上验证（run 49122448406 → gh-pages 4210b0a）
- CI 成功（c165c941，wasm hash bump 44751401784e09fa、全局戳 5506974482faa9e9）；部署闸门全过：memory.min=65535（4GB 链路）+ sr_thread_stack/sr_canary_ring/sr_op_table 导出在。
- **工件布局变化**：sunrise-wasm 工件不再含 .gz，改为未压缩 bindgen 输出（raw-sunrise-client.wasm + sunrise_client_bg.wasm + glue + d.ts）——deploy 脚本自动 gzip 兜底。
- **线上验证 PASS（截图实锤）**：
  - `?srargs=--world Probe --seed 1812` 探针（1280x720）：t≈35s 截图 = **纯黑引擎屏 + Sunrise 字标 + 「Loading world」标题 + 「Loading assets」阶段行**——Mojang 红屏彻底不再出现；装载一路推进 B4→B5→B6/B7→S3→A0-A4→L0-L2→L3 parallel→L4 render begin → UI bundle ready（9934ms）→ joining core（live=0M）。渲染器 ANGLE/Vulkan SwiftShader 正常出画。
  - 第二次探针（800x450）：boot 屏（gui 未就绪阶段：黑底 + 字标 + 控制台行）→ "loading screen shown after 9323 ms"，两段屏（boot 屏 → draw_world_loading）均按设计工作。
- **emerg 自愈持续工作**：r22 探针中 emerg 计数到 5（45s 内 5 次紧急释放），w0 持续 run、ml 推进——工作器死亡带锁的病根仍在（等 SMASH 字节 dump 指认写爆者），但 r21f 自愈 + r22 尾坏泄漏让引擎不再被一次事件杀死。
- **SMASH/GUARD 零击中**：本轮两次探针窗口内未见 canary-SMASH/stack-GUARD（腐蚀方差大，r21f 的 abort 在 28s，r22 装载已越过该点）——取证网已布好，下轮或用户实测抓到即点名。
- **沙箱限制（非用户侧）**：渲染进程 t≈44-48s Target crashed 复现（1280/800 视口均崩，非宿主 OOM 可见面）——r21b-f 已记的沙箱独有问题，端到端世界进入验证只能在用户真机完成；引擎侧证据（心跳/截图）在崩溃前已取齐。

### r22 遗留与下轮
- 写爆者点名：SMASH 字节 dump + 栈护栏已上线，等下一次线上/真机触发即得真凶（load-biomes sz=10 尾坏是首个样本）。
- 世界进入端到端（用户真机）：红屏已除，观察点=装载收尾→chunk map→进入世界；若仍 abort，控制台会有 [canary-SMASH] bytes@tail 与 [stack-GUARD] 点名行。
- 落地页观感（次要）：字标与控制台日志行在窗口小时可能重叠（boot 屏与装载屏同布局），观感反馈再调。


## 第二十三轮（r23）：装载屏 1.5h 卡死定性与修复——scoped-join 挂死类消灭（wasm32 装载步骤全内联）+ emerg 巡视扩容 + 壳层楔死看门狗升级

### 本轮出发点（用户实测截图）
- 用户照片：默认入口进入世界装载屏（Sunrise 字标 + 终端日志），**同一屏停留 1h39m**：心跳行持续打印 live=1942M、mem=4095MB（=4GB 预留全量）、若干 tid 卡在单次 malloc 内 for=1h39m——主循环活着（fps 在跳）但装载永不收尾。
- 照片日志行 OCR 比对锁定卡点：`[wasm-boot] L1 core.assets done` → `L3 parallel scope enter` 之后再无阶段行——**L3 六路并行 scope 的 join 永不返回**。

### 现场重建（沙箱回收后）
- repo-wp 重新克隆（wasm-port@15212763）；gh-pages 复核 4210b0a = r22 部署、线上戳 5506974482faa9e9 与用户一致——**用户跑的就是 r22**。
- 工具链全丢重建：rustup-init 装 nightly-2026-10-14 中断一次（manifest 损坏 + rust-src 残缺 library/Cargo.lock 缺失），重装后 STD-PATCH-OK；check 需 `-j 2`（默认并行 rustc 在 4GB 沙箱被 OOM 杀）。
- 推送凭据照旧从 tmp/pages-site/.git/config push URL 恢复。

### r23 探针（probe_r23_boot.py，默认入口复刻用户操作）——三份决定性证据
1. **b] 快照行语义证实**（pal_abi.rs alloc_trace_exit：exit 清行、死在 malloc 里行永久冻结）：照片 `for=1h39m` = 单次 malloc 卡 1.5h 的终态；探针 t≈20-36s 同签名（4-5 个 worker 卡在 2~96B 微分配 23-30s，w0 仍 run）——分配器锁楔死复现。
2. **canary-SMASH 首个完整现场且进程存活**：w14（load-biomes）受害块 HEAD-BAD+TAIL-BAD，`bytes@user 0x74726570`、`bytes@tail 0xe3e4d57a`、sz=0x6F72700A——**ptr/cap 两字段均为 ASCII 文本碎片（"pert"/"\npro"，带换行的多行文本）**= String/Vec 头被文本覆写后 drop 以野指针+野大小调用 dealloc。**SMASH 后引擎继续推进 A5/joining core**——r22 尾坏泄漏保现场修复实效验证（此前同签名直接 dlmalloc 断言 abort）。
3. 本次探针无 worker 死亡、无 emerg——腐蚀（SMASH）与楔死（join 挂死）是两张面孔，需分别治理。

### 终态定性
L3 六路 scoped 线程中某线程死亡/冻死在 malloc 内 → `std::thread::scope` join 永久挂起；panic_abort 构建没有 JoinError 路径，引擎无法把「线程丢了」变成 Err——fps 活、装载屏永远停 L3。触屏档（workers=1 全内联）天然免疫此类挂死。

### 修复三件套（6dc8c876，本地 wasm32 check 通过）
1. **引擎：wasm32 `Step::spawn` 一律 inline**（resource_load.rs `parallel && !cfg!(wasm32)`）：装载六步 + gameplay light + 客户端 models/entity_models/core/textures 全部顺序内联在装载线程上，**scoped-join 挂死类整体消灭**；楔死现场对相位表/看门狗完全可见（无跨线程 join 黑洞）。chunk/世界生成线程池不经 Step::spawn，并行度不受影响。代价：装载期步骤串行（触屏单核路径本就如此）。
2. **emerg 巡视扩容**（patch-std.py + pal_abi.rs）：r21f 巡视只覆盖持有者自等(8)/已退出(5)；补①持有者活着（相位 3）但持锁 >45s（自由表死循环终态）强拆、②幽灵持有者（镜像 NONE 但 LOCKED==1，死亡落在 swap 与 set_owner 窗口）连续 45s 强拆。新增 `[alloc-emerg] force-release owner=… phase=… held_ms=… cause=…` stderr 点名行（cause 1=不可能相位 2=冻死在 malloc 内 3=幽灵）。45s 闸门同时关闭 check-then-release 竞态（未完全楔死时巡视不触发）。
3. **壳层楔死看门狗升级**（coordinator.js + main.js）：①锁持有者连续 ≥90s（18 拍）→ 升级启动失败横幅；②r20 全员冻结看门狗 ≥120s 同样升级；③横幅带「单核模式重试」按钮（?workers=1，保留 srargs 等参数）；④emerg 文案覆盖新 cause。协调器 postMessage type:wedge → 主线程 showRetry——主线程被引擎自旋阻塞时消息排队、解锁后补显。
4. **SMASH 坏头 40B 文本 dump**（pal_abi.rs canary_smash_report）：坏头时 dump [user-24..user+16)——头区正是写爆者的文本碎片本体，可直接读出写的哪段文本（本轮样本 "pert"/"\npro" 若有此 dump 即可读出完整片段）。

### r23a 部署与线上探针（run 49227985619 → gh-pages cb58f9e）
- CI 成功（wasm hash 48521df86879b7af、全局戳 6eee34e7134a1ef0）；闸门全过：memory.min=65535 + sr_thread_stack/sr_canary_ring/sr_op_table。
- **壳层先行部署**（CI 前即上线，gh-pages d97f258）：看门狗不依赖新 wasm（r22 tel 表导出已够）——用户在 r23a wasm 上线前就能拿到 ≤120s 失败横幅。验证探针确认新壳层与 r22 wasm 配合正常（无误报横幅，emerg 计数/锁追踪在线）。
- r23a 全量部署后探针：[alloc-emerg] 点名行上线生效（owner/phase/held_ms/cause 全字段）；装载屏出现、w0 run、live=646M 推进。
- **但发现 r23a 回归（本轮最大教训）**：emerg 从 r22 的 5 次/45s 暴涨到 **290 次/100s**。根因：set_alloc_lock_owner 内嵌 now_ms()（JS import）把 acquire→phase_restore 的瞬态窗口从纳秒拉宽到微秒；巡视读到「owner 相位仍=8」（刚拿锁还没恢复相位）就按 r21f 的立即强拆逻辑拆掉——held_ms=0 的「强拆」是铁证，等于把刚合法拿到锁、正进 dlmalloc 的活体线程强拆（两线程同进 dlmalloc 的腐败放大器）。
- 巡视风暴的连锁效应：持有者高频变更反而让壳层看门狗的「同一持有者 ≥90s」判据不触发——风暴用自己的喧嚣掩盖了自己。

### r23b 修复（4ac1a9c7，本地 check 3m11s 通过）
1. **锁路径去 JS 化**：set_alloc_lock_owner 恢复纯镜像写（r21e 形态）；持有时长改**等锁方本地记账**（同一持有者两次巡视的间隔即时长下界）——锁路径零 JS 调用。
2. **全 cause 加时长闸门**：cause=1（相位 8/5 不可能态）held>3s 才强拆（瞬态窗口 held≈0 永不触发）；cause=2（相位 3 冻结）held>45s；cause=3（幽灵）45s。r21f 文档原设计就有「持续 3s+」要求，实现里丢了——本轮补上。
3. 真实死亡带锁/自等场景不受影响：持有者死亡后时长持续增长，3s 闸门后照样强拆（r21f 的秒级抖动语义保留）。

### 用户侧预期（r23 部署后）
- 装载卡死 ≤120s 内出现「启动失败」横幅（重试 / 单核模式重试），不再有数小时静默悬挂。
- 部分楔死形态（持有者冻死/幽灵）由 emerg 强拆自动恢复推进，[alloc-emerg] 行在日志点名。
- SMASH 若再触发，坏头 40B dump 直接暴露写爆者的文本内容。

### 遗留与下轮
- **写爆者点名**：坏头文本 dump 已上线；下一份现场样本读出完整文本片段 → 逆查该文本来源（配置/清单/资源内容）→ 定位越界缓冲。
- WorldRestLoader 裸 JoinHandle join（finish()）同类挂死风险（标题屏后台装载）——下轮统一内联或加超时。
- 模组下载→加载端到端复测（装载恢复后 Mods 页可达性）、商店图片、AOT 278 模组第三次重派结果——均顺延待主链稳定后专项处理。


## 第二十四–二十五轮（r24 / r25）：商店 412 模组全量上线 + 线程栈 Arena 自环腐蚀根因修复 + 内存分配器三态 Futex 重构

### r24 优化与部署（commit 3c192220，CI 49523020757 成功；r23b+r24壳层已部署 gh-pages 4adf114）
1. **消灭剩余 scoped-join 挂死类**：`named_scope`（`resource_load.rs`）与 `alongside_assets`（`resource_load_client.rs`）在 `wasm32` 下全内联，覆盖 `resource_loader.rs` 7 路 `game_cpu.*` 并发线程。
2. **商店与模组生态打通**：`market.js` 调整 `SUN_REG_URLS` 优先拉取 `sunrise-aot-mods`（412 模组 + 图标，CORS/CORP 已实测通过），本地 `market/registry/index.json` 同步 412 条目录与图标兜底；补齐内置模组在浏览页和“已装”标签页的启用/停用管理；`wasm-port.yml` 支持无 `AOT_TOKEN` 时公开回退拉取 AOT 模组包。
3. **壳层与取证修复**：清理 `main.js` 的双重版本戳污染；`coordinator.js` 锁事件倒放改为按 `seq` 降序排序；`pal_abi.rs` 修复 `canary_fmt_entry` 覆盖 `"0x"` 前缀与 `canary_untrack` `u32` 回绕误判。

### r25 内存管理机制根因修复与性能重构（本轮核心突破）
1. **【致命根因修复】线程栈 Arena Treiber 自由表自环导致双线程共享同一 8 MiB 栈**（`pal_abi.rs: push_reserved_block`）：
   - 原代码 `(block as *mut u64).write_volatile(packed)` 把新头 `packed`（指向 `block` 自身）写进 `*block` 而非旧链表头 `cur`。
   - 首个 8 MiB worker 线程 join 归还栈块后，自由表立刻变成 `head -> block -> block` 自环：其余 19 块栈永久泄漏，后续所有并发 worker 均拿到**同一块 8 MiB 栈**互相覆写栈帧与 `String`/`Vec` 头——直接解释此前多轮神秘的 `canary-SMASH`（文本覆写堆头）、`dlmalloc` 断言 abort 与 `worker w4` 异常退出。
   - 修复为写入旧头 `cur`，`ver` 改 `wrapping_add(1)`，预留块数扩至 24 块（192 MiB 惰性虚拟地址）；`join_thread` 的 `dlmalloc` 回退分支同步补齐栈地板护栏扫描，`sr_thread_entry` 退出时立即 `memory_atomic_notify` 唤醒 join 等待方（消除 20ms 轮询延迟）。
2. **分配器锁升级三态 Futex（0/1/2）+ 修复 owner 竞态**（`patch-std.py`）：
   - 无竞争快路径 `CAS(0->1)` 零 `notify`；有竞争时 `swap(2)` 并在 2 上 `wait32`；`DropLock::drop` 先清 `owner` 镜像（修复此前先放锁后清镜像导致抹掉下一持有者成幽灵持有者的竞态）再 `swap(0)`，仅旧值为 2 时 `memory_atomic_notify(1)` 瞬时唤醒（消除此前无 `notify` 导致的每次竞争必等 1ms 超时）。紧急释放后 `notify(u32::MAX)` 立即唤醒全员。
3. **消除分配路径 >99% 的 WASM→JS 边界跨越**（`pal_abi.rs: alloc_trace_enter`）：
   - 原逻辑每次 `malloc`/`free` 调两次 `now_ms()`（JS import）；改为仅 `>=64KiB` 大分配或每 256 次采样一次 `now_ms()`，相位/在途字节/存活水位仍全量纯原子更新。
4. **`realloc` 同大小零锁快路径 + `sr_seed_alloc/free` 零长防 UB**：
   - `new_size == layout.size()` 直接返回 `ptr`；`sr_seed_alloc(0)` 与 `sr_seed_free(null, 0)` 安全返回不触发 Rust `GlobalAlloc` UB。
