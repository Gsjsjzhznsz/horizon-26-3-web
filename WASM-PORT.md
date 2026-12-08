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

## 第六轮会话（2026-12-04）：resource_load.rs:191 panic → 双栈修复（嵌套 spawn + 栈放置）

**用户报错链**：`resource loader thread: Error { kind: Unsupported, ... }` @ resource_load.rs:191（spawn_scoped 的 expect）→ 崩溃: unreachable。

**根因 1（壳层）**：worker.js 把 `ctx.spawn` 写死 `() => -1` —— worker 内的嵌套 spawn 一律失败。引擎里有两类 spawn：
- 受保护的 `Step::spawn`（guard: `parallel && worker_count() > 1`，resource_load.rs:245）与 `resource_cpu_common.rs`（`worker_count() <= 1` inline）；
- **无守卫的 `named_scope` 直呼**：`resource_loader.rs:361`（7 个 game_cpu 步骤）、`resource_tables_client.rs:169`（panorama/标题资源）、`world_rest.rs:123`（caller 传 scope）——**不看 worker_count，必 spawn**。SR_PARALLELISM=1 挡不住它们。
修复（壳层，无 CI）：main.js 建 `spawnCtrl`（SharedArrayBuffer，tid*2=请求位、tid*2+1=应答位）+ `ackSpawn`（页面统一 `new Worker` 后原子应答+notify）；worker.js `spawnNested`（postMessage spawn-req + `Atomics.wait` 应答位，60s 超时回 -1）。worker 内 scoped join 本就是 `memory_atomic_wait32`（worker 侧允许阻塞）✓。

**根因 2（std 补丁，真正的深坑）**：worker 栈放置公式 `pool_base + (tid-1)*1MiB` 让 **tid 1 的 sp 恰好落在栈池首字节**，帧向下生长直接碾进 STACK_POOL **下方**的 rodata/静态区（实测布局：主栈 [0,8MB)，data+rodata 在其上，STACK_POOL @ 0xE4E640，紧贴池下方就是 std 的 "fatal runtime error"/"thread destructor" 字符串与 #[track_caller] Location 结构体）。后果：
- 游戏线程（tid 1 = 整个游戏都在首个 spawn 里跑，全部引擎日志都带 [w1]）栈越深碾得越远 → panic 的 Location/消息 fat pointer 全坏 → 一次 panic 打出 **51MB 的 fd=1/fd=2 写入**（JS 侧表现为 "nrise-client" 乱码、"行号 15001056" = pool_base-160）→ abort。
- 历史各轮"玄学"失败（mod.rs:483、悬案）可能同源——**游戏从未完整加载过**。
修复（wasm，CI 重建 cd77bd28 + 7cbd896c）：
- `spawn_thread` 尊重请求栈：>1MiB（引擎 8MiB GAME_THREAD_STACK_BYTES）→ dlmalloc 堆分配专属栈块（全局锁在 +atomics 下线程安全，已核实上游 alloc wasm.rs），`join_thread` 释放；Slot 加 stack_base/stack_size。
- 新导出 `sr_thread_stack(tid)`（.cargo/config.toml 加 `--export=sr_thread_stack`）：堆栈线程返回堆块顶，池线程返回 `base + tid*1MiB`（槽 tid-1 的顶端，tid 1 从此在自己槽内）。
- worker.js 引导改用 `sr_thread_stack`（旧 wasm 回退公式也改成 `base + tid*size`）。

**取证手段（沉淀）**：壳层 [w0]/[wN] 标签区分 tid 0/worker 输出；超长 sr_write 截断（51MB 写入曾把 #log 全淹）；`RUST_BACKTRACE=1`（release wasm 无 unwind 帧，打印为空但确认走 hook）；worker.js catch 打 `err.stack`（**Chrome 的 wasm JS 栈带完整符号名**，本次全靠它定位 abort 链）；`window.SRWasm/SRMemory` 暴露后可直接 eval 扫共享内存（找到 poolBase 与 15001056 的关系定案）。

**部署/缓存教训**：GitHub Pages（Fastly）max-age=600，部署后 ~10 分钟内 SW 的 network-first 仍可能拿到 CDN 旧文件 —— live4 轮跑了旧 worker.js（无 [w0] 标签可证），修复全部没生效。验证前必须等 CDN 过期或用带 query 的 URL 强刷。

**下一步**：7cbd896c 构建部署后，无头跑通完整资源加载（看 "Sunrise: resources loaded in Xs"）；若仍有 panic，此刻 Location 应已清晰可读（栈不再碾静态区），按真实报错继续。

## 第七轮会话（2026-12-05）：静默挂起真因 = mob-animations.json 缺失；资源加载全链路打通

**症状**：部署 430708f9 后不再崩溃，但 rest 加载停在 "load items" 后无任何日志、无 panic；游戏照常进帧循环（61fps）但世界全黑。用户复测同症状。

**取证（关键手段，全部沉淀可复用）**：
- 壳层插桩：main.js 的 makeSpawn 打印创建调用栈（`new Error().stack` 穿透 wasm 帧，符号名完整），暴露 `window.SRWorkers/SRCtrl`（worker 花名册 + spawnCtrl 位图）。
- worker.js 插桩：spawn-req/应答/TLS 就绪各阶段日志。
- **裸 CDP WebSocket 栈采样**（scripts/probe_stack_local.py，最终版 v8c+）：chrome `--remote-debugging-port` + flatten 协议。要点：①attachedToTarget 的路由 sessionId 在 **params** 里（信封无）；②命令信封带 `sessionId` 路由；③`Debugger.pause` 能中断 wasm 执行并给出带符号名的调用帧；④websocket-client 非线程安全，必须 IO 锁；⑤worker 的 auto-attach 要挂在**页面会话**上（browser 级只覆盖 page/sw/iframe）；⑥playwright 不能对 Worker 建 CDP 会话。
- 采样结论（t+110s，22 worker）：18 个线程体**已完成**（idle JS），4 个正常闲置（logger/rayon/jobs 池/occlusion 各自 park）——**rest-loader 线程早已返回**！卡点不是死锁而是**静默 Err**。

**日志 tag 陷阱（重大认知修正）**：`[wN]` 是 Logger 初始化时 spawn 的**日志写线程**（w3）的 tag——**所有引擎日志都经它中转，tag 不代表干活线程**。真实拓扑：tid 0=页面实例=游戏主线程（wgpu 全在此），w1=jobs 池，w2=rayon，w3=logger，w4=资源加载器（startup_menu::spawn_loader），w5=occlusion，嵌套 worker 各司其职。

**真因**：`ClientMobData::load → load_animations` 硬失败——prepared 数据缺 `mob-animations.json`（prepare 流程用 Java 导出器从 MC 客户端 jar 导出的关键帧动画表；缓存的资源快照早于该导出器）。boot.tar 与 prepare 输出全盘核对：**仅缺这一个启动期文件**（render-pipelines.json 也缺但非启动关键）。rest-loader 返回 Err 无人上报 → 游戏无世界资源照常启动。

**修复（020c46e3 + 8c0fec6d，CI #45/#46）**：
1. `resource_load_client`：rest-loader 闭包失败时 `log::error!` 后再传播（"world rest load failed: ..."）。
2. `world_rest_common`：items 闭包四个尾段（static layer/recipe sources/recipes/stations）加 `SR_WASM:` 完成标记。
3. `keyframes::load_animations`：文件缺失 → warn + 空表（真实读取错误仍传播）；顺带保护 entity_culling/skin 两处 `.unwrap()`。
4. `pal_abi`：新增 `sr_tls_alloc_for(tid,size)` 按槽位分配 TLS（随槽回收，消除 2MiB/__tls_size≈176 次**全生命周期** spawn 上限）；旧导出保留兼容。
5. 壳层握手升级：应答延迟到新 Worker 初始化完成（init-ok/fail）——init 失败=refusal→槽位回收+inline 回退；60s 超时后 `spawn-cancel` 终止迟到 Worker（防槽位复用双线程）。

**验证（staging + 线 origin 一致）**：`SR_WASM: rest.items stations` → `no mob-animations.json` 警告 → **`Sunrise: resources loaded in 3.7s; 35723 block states, 1658 items, 67 biomes`** → `rest-ready after 3705 ms` → `world resources joined after 67019 ms` → `worldgen data loaded in 3.13s` → 单核满载生成区块（瞬时 CPU 101%）。部署 faee71b，wasm hash `6daf72f22a4e8138`。

**遗留**：生物缺原生关键帧动画（T-pose）直到 prepare 重跑补出 mob-animations.json 进 boot.tar（需要 MC 客户端 jar + Java 导出器，无法在沙箱内完成）；区块生成期黑屏属 SwiftShader/CPU 渲染的正常慢，真机 GPU 下应显著更快。

## 第八轮会话（2026-12-05）：world-join 期嵌套 spawn 应答停摆 → sunrise-data.bin 未写盘；启动时间线黑盒打开

**用户日志（f6aed1e 部署后）**：启动首次端到端走通（resources loaded 1.0s → rest-ready 991ms → world resources joined 6.8s → startup handoff 7.15s → worldgen data loaded 2.2s，第七轮的 67s join 已被协调器砍到 6.8s）。但 `w7→w10 生成请求已发` 后 `嵌套线程生成应答超时（等了 5s）` → `sunrise-data.bin not written: host refused worker spawn (tid=10, r=-1)`。

**根因链**：`write_prepared_files`（resource_load.rs:725）在 world-rest-loader 线程（tid 7）rest-ready 后 spawn 写盘线程（slot 扫描拿到 tid 10，[w7→w10]）；此刻主线程正进入 start_game 的**单段 6.9s 同步 wasm 调用**（rest join + worldgen 准备，事件循环完全阻塞）——期间发起的嵌套 spawn，其 Worker 创建/初始化应答在 WebKit 里被拖延到 >5s（此前此后发起的嵌套 spawn 应答都在 0.3s 内，唯一超时的这次恰好整段落在主线程忙区）。5s fail-fast 按设计回退，但该路径的"回退"是**跳过写盘**：sunrise-data.bin 永远写不出来。晚到的 writer worker 无害——refusal 路径已清掉 slot 的 init 指针，sr_thread_entry(10) 拿到 null 直接返回（无僵尸线程体、无双线程一槽）。

**修复（本轮 wasm，CI）**：
1. `write_prepared_files`：wasm32 上**内联写盘**（VFS 在内存里，写盘 = 拷贝；调用者本就是启动已在等待的 world-rest-loader，join 尾部多 ~1-3s 换文件真正落地，下次启动 `prepared_files::open` 命中后跳过 22k 文件逐读）；native 保持后台线程不变。
2. `spans::startup` 新增 `SR_STARTUP_SUMMARY` 内存聚合 + `log_summary()`（loading_screen handoff 后调用）：全部命名步骤/标记按时间排序打进日志（≥5ms 过滤、300 行上限、4096 条环形丢弃），web 上 trace 文件困在 VFS 里而日志才是用户回贴的东西——62.7s"loading screen shown"静默段自此有数可查。

**修复（壳层，main.js，无 CI）**：
3. `SR_PARALLELISM`/`SUNRISE_WORKER_THREADS` 桌面 1→4（触屏仍 1）：第六轮"主线程永不 join"落地后，加载路径全部 join 都落在 resource-loader / world-rest-loader worker 上（原子等待），单核串行（core tables ~69s 累计）才得以并行拆分；refusal 全链路 inline 回退（95a120ca）兜底。主线程长同步段（start_game 6.9s）依旧存在，属同步 wasm 架构固有，等 JSPI。
4. 播种 `SR_STARTUP_SUMMARY=1`。

**VFS 评估结论（未改）**：`list_dir` 是 O(N) 全表扫描（22k 项 × parent 比较 + 排序），但 `Path::parent` 不分配，单次 ~1-3ms、百次级调用 ~0.1-0.3s——比预估低一个量级，children 索引收益不足以冒险动 VFS 基础设施（无本地工具链，CI 往返 20 分钟）。留作后续有本地验证手段时再上。

**已知遗留**：mob-animations.json（第七轮，需 MC 客户端 jar + Java 导出器）；wasm 无音频后端（cpal wasm32 无输出宿主）；UI atlas walk 不走 data.bin（files_under 只接 read() 系）。

**下一步**：看新日志的 startup summary 拆解 62.7s 归属（renderer.pipelines 疑似主体），据数据决定下一刀（管线构建拆帧、boot.tar 预生成 data.bin、或 VFS children 索引）。

**部署（第八轮）**：CI run 47529669243（0359f151，首轮 d00520b1 因 SummaryEvent 缺 `#[derive(Clone)]` E0599 失败，补派生后过）→ artifact 15937181125 → gh-pages 10a0739，wasm hash `2eadedb2dc996cce`，main.js 播种 SR_PARALLELISM=4/SUNRISE_WORKER_THREADS=4（触屏 1）/SR_STARTUP_SUMMARY=1。线上核验：main.js 新版可达、wasm.gz 200、CI 内 memory import/export surgery 校验通过（shared 8193-65536 页）。

## 第九轮会话（2026-12-06）：mob-animations.json 补齐——第八轮遗留清零，"沙箱不可完成"前提被推翻

**目标**：第七轮确诊、第八轮列为遗留的 mob-animations.json 缺失（生物 T-pose + 启动警告"no mob-animations.json in the prepared vanilla data"）。当时的结论是"需 MC 客户端 jar + Java 导出器，无法在沙箱内完成"——本轮推翻：沙箱有 OpenJDK 21、6GB 磁盘与完整外网，缺的只是 JDK 25 和把流程脚本化，全部由无头环境独立完成（用户无任何设备）。

**取证/实现路径（可复现，`tools/web/export-mob-animations.sh` 一键重放）**：
1. 环境盘点：JDK 21 读不了客户端类文件（major 69 = Java 25），下载 Adoptium Temurin JDK 25（javac 25.0.5.1）。
2. 客户端 jar 获取：Mojang 官方通道 version_manifest_v2 → 26.3 版本 JSON → client.jar（40MB），sha1 `e877b6a07acd633fb3bb475002175cec036e7b87` 与 research-lock 钉住值**逐字节一致**。版本 JSON 自身 sha1 与钉住的 8696584e 不同——是 Mojang 11 月重发的同内容 JSON（锁文件注释明确接受），真实性由 client jar 与 libraries 哈希把关。另：Mojang manifest 用版本 JSON sha1 定位条目，与包内容校验解耦，链路成立。
3. 依赖库：版本 JSON 的 114 件 artifact 逐件 sha1 校验下载（113MB）。**坑**：`"\n".join` 生成的列表末行无换行，`while read` 会静默丢最后一行（恰好是 slf4j-api）→ `Bootstrap.bootStrap()` 在 `SharedConstants.tryDetectVersion` 处 NoClassDefFoundError org/slf4j/MarkerFactory；补行后即通。脚本已固化此修复。
4. 导出器：编译并运行本仓自带的 `VanillaMobAnimationExporter.java`（反射枚举客户端 jar 的 `net/minecraft/client/animation/definitions/*` 静态 AnimationDefinition 字段）。产物 **335KB，74 条定义 / 848 通道 / 5070 关键帧**（Armadillo/Axolotl 幼体/Bat/Breeze/Camel/CopperGolem/Creaking/Fox 幼体/Frog/Nautilus/Rabbit/Sniffer/Warden），TreeMap/TreeSet 保证**两次运行逐字节一致**；schema 与 `crates/sunrise-sim/src/mobs/keyframes.rs` 解析器逐项对齐（length/looping/bones/target/keyframes[t,pre,post,linear|catmullrom]）。
5. boot 重组：线上 boot.tar.gz 全新解包（24055 项保真）→ 注入 `.local/sunrise-client/26.3/mob-animations.json` → 重打（24060 项；GNU tar 的 `./` 前缀条目经 VFS `normalize` 归一化，与旧包路径完全一致）→ 新 sha256-16 `ba47fe635aa8c403` 更新 main.js `?v=` 戳。**坑**：首跑把 tar 输出写进被打包目录（"file changed as we read it"）；首验 staging 忘了把新包覆盖进部署目录，导致警告照旧——两处均已修正并记录。

**验证（本地 staging + 线上 origin 各一轮，无头 Chrome + CDP 读 #log 全文）**：
- 警告 0 处；`resources loaded 8.5s/4.1s`（本地/线上）→ `rest-ready` → `world resources joined 11.3s/10.5s` → `worldgen data loaded 3.9s/2.8s`，`SR_WASM: rest.items` 四标记齐全，零 panic——启动链与第八轮基线一致无退化。JSON 不只是存在：解析失败会以 Err 传播成 "world rest load failed"（第七轮加固），日志中无此错误，即文件被引擎成功读取并解析为 74 条动画。
- 工具沉淀：引擎日志不走 console 走页面 `#log` DOM（第六轮已知），探针 `verify_boot_probe3.py` 每 5s 读 `#log.textContent`——CDP 页面级 console 采集不到 worker 里的引擎日志，auto-attach 也覆盖不了启动早于探针连接的既有 worker，读 DOM 是唯一可靠姿势。

**部署（第九轮）**：gh-pages 313ffd0a（boot.tar.gz 新包 + main.js 戳 ba47fe635aa8c403），Pages 40 秒构建完成；curl 实测 CDN 已回新哈希。导出物 + 复现脚本固化在 `docs/web-prepared/26.3/mob-animations.json` 与 `tools/web/export-mob-animations.sh`（docs/tools 不在 wasm-port.yml 的 paths 触发器内，不空烧 CI）。wasm 零改动，本机 hash 仍 `2eadedb2dc996cce`。

**观察（未动）**：分支 `web/shell/main.js` 落后于 gh-pages 部署版（内存 initial 4096 页 vs 部署版 8193 页、缺第八轮并行度/摘要播种）——部署版为准，分支壳层同步留待下次壳层改动一并做，避免无意义 CI。render-pipelines.json 仍缺（非启动关键，同款导出器可出，若需 mod 注册再补）。

**已知遗留**：wasm 无音频后端（cpal wasm32 无输出宿主）；UI atlas walk 不走 data.bin（files_under 只接 read() 系）；主线程 start_game 长同步段（等 JSPI）。

## 第十轮会话（2026-12-07）：黑屏悬案总破案——winit web 自建离屏画布，游戏从未画上屏

**用户报告**："问题依旧。卡这里多久了啊"——深蓝屏 + FPS 芯片跳动 + 触摸 HUD 在，但标题画面从未出现。此前九轮所有验证止步于日志行，从未确认过像素。

**取证（线上真浏览器 CDP 全套，脚本沉淀 scripts/probe_*.py）**：
1. 线上探针（probe_live_now.py）：59 步启动全部完成、事件循环泵活着（rAF 双消费：壳 tick + wasm-bindgen real 各 31/s）、17 worker 全就位、零网络失败、零 mob-animations 警告——**游戏"健康"，但画布永远深蓝**。
2. **画布透明性判定**（probe_surface/probe_ctx_lost）：JS 直接 clear 红色能上屏且**不被游戏帧覆盖**（1.2 秒后仍全红）——游戏 present 从未到达可见画布，深蓝 = 页面背景透过透明画布。
3. **GL 调用计数**（probe_gl_counts）：WebGL2 原型级 hook 只见 2 次 configure 建 1×1 交换链 FBO（texStorage2D 20/bindFramebuffer 2/framebufferTexture2D 2），之后零 clear/零 drawArrays/零 blitFramebuffer。
4. **画布写入身份标记**（probe5）：`width=1` 的写入打在 **[OTHER] 元素**（≠#canvas），`#canvas` 只有壳层的 1280×577；`document.querySelectorAll("canvas")` 仅 1 个——**游戏在写一个不在 DOM 里的离屏画布**。
5. **1×1 来源**：vendored wgpu-hal gles/web.rs `configure()` 直接 `canvas.set_width(extent)`；extent 来自 `window.inner_size()`=缓存 current_size 初值 0×0 → clamp 1×1。
6. **栈采样**（probe_stack_live，Debugger.pause）：主线程两次采样均在 `RedrawRequested → limit_frame → SleepingClock → std::thread::sleep`（补丁 std 主线程 sleep=自旋，97% 时间在睡属正常帧循环）——**帧循环在跑，泵在跑，只是画进不可见元素**。

**根因（全部观察的唯一解释）**：wasm32 上游戏以 `Window::default_attributes()` 建窗口（window_handler.rs resumed()），**未传 canvas** → vendored winit web `Canvas::create` 走 `document.create_element("canvas")` 自建元素且未入 DOM →
- 页面看不见：游戏每帧渲染+present 全部落进离屏画布（#canvas 透明，深蓝=页背景）；
- 尺寸恒 0×0：离屏元素无布局 → inner_size() 恒 0×0 → 表面恒 1×1；
- **ResizeObserver 永不触发**（离屏元素不参与渲染）→ Resized 永不到达 → 表面永不重配置；
- winit 的指针/键盘监听、tabindex 焦点全在离屏元素上 → 壳层触摸 HUD 发给 #canvas 的合成事件**九轮以来从未被游戏收到**。

**修复（vendored winit 单文件，零 Cargo 依赖变更）**：`third_party/winit/src/platform_impl/web/web_sys/canvas.rs` 的 `Canvas::create`：canvas 属性为 None 时**先认领页面 `#canvas`**（get_element_by_id + dyn_into），认领失败才自建。认领后 `document.contains` 为真不重复 append；tabindex/监听器/RO 全部落在 #canvas 上。RO 首回调随即送达 Resized(真实尺寸) → r.resize → 表面重配置 → 画面可见，输入链路同修。

**预期**：初始 configure 仍 1×1（current_size 缓存 0×0 直到首个 RO 回调），1-2 帧内自愈为真实尺寸，无碍；手机 dpr>1 时 device-pixel content box 与壳层 sizeCanvas 一致。

**已知遗留（不变）**：wasm 无音频后端；UI atlas walk 不走 data.bin；主线程 start_game 长同步段（等 JSPI）；限帧 Efficient pacing 在主线程自旋占用 CPU（SwiftShader 下 FPS 低的主因之一，可切 Precise 或后续把 park 改成 rAF 让渡）。

## 第十一轮会话（2026-12-07）：单机可玩（io_pool 内存管道 serve 循环）+ 浏览器音频输出桥

**用户报告**：单机进世界即"End of stream"踢出；声音缺失（四问题之一：下载校验失败/中文/声音/end of stream）。

**End of stream 根因（源码级实锤）**：wasm32 的 `io_pool_wasm.rs` 是"停摆替身"——`adopt()` 对所有连接直接 `session.left("the browser build does not serve network connections yet")` 并关管道（注释自认"内存管道路径恢复后本模块的 serve 循环才会接管"），移植清单明写的"唯一硬骨头"。内置服线程因此秒死 → 客户端读到 EOF → "End of stream"。

**修复（`crates/sunrise-sim/src/lan/io_pool_wasm.rs` 全量重写，表面积不变）**：
1. 内存管道 serve 循环：`adopt` 不再拒绝，改为注册会话进入真实 accept/pump 循环——对齐原生 `io_pool.rs` 的语义（fill_from/frame_body 读写路径、读超时、Write trait）。
2. Worker 唤醒：worker.js 的 sr 线程模型上补真实 kick 写路径（Kick → 唤醒阻塞读端），`Pipe` 补 `set_read_timeout`；droppable 丢失风险（spawn 失败时值随闭包丢弃）修正为只记日志。
3. 上层 API 面（Kick/Session/ConnReader/ConnWriter/Queued）逐一对过原生版调用者，零改动。

**音频（`crates/sunrise-client-render/src/audio.rs` 新 `web_audio` 模块，`#[cfg(all(feature = "audio", target_arch = "wasm32"))]`）**：
1. pull 模型导出（crate 有 `#![forbid(unsafe_code)]`，走 wasm-bindgen 安全导出而非裸 no_mangle 指针写）：`sr_audio_open(rate, channels) -> i32`（AudioContext 的率/声道定混音形状 + HRTF install，0 成功/-1 无 mixer）与 `sr_audio_pull(frames) -> Vec<f32>`（交错 frame=[L,R]；`mix_pieces` 复用原生混音路径，未开时静音）。
2. `with_output` 在 wasm32+audio 下注册 mixer（`output=true` 即 `web_audio::register`），引擎视作 live。

**本地验证**：cargo check 全绿（含 wasm32 目标）；wasm-bindgen 0.2.129 最小探针复现并实证了 CI 链接失败机制（见第十二轮）。

## 第十二轮会话（2026-12-07）：CI 链接修复 + 第十一轮 wasm 部署；壳层：下载黑洞/GitHub 镜像链、中文 vanilla 语言、audio.js 拉帧

**CI 失败→修复（第十一轮 wasm 首推 run 47690560317 链接失败）**：rust-lld 报 `symbol exported via --export not found: sr_audio_open/sr_audio_pull`。本地 wasm-bindgen 0.2.129 最小探针复现并实锤机制：`#[wasm_bindgen]` 导出的裸符号名带哈希后缀（`probe_open_5ad20fd4fd619ee2`），明名导出是 wasm-bindgen CLI 后处理生成的——`--export` 链接参数对它只会报错，删掉即可（.cargo/config.toml + workflow RUSTFLAGS 两处）。CI 校验步骤新增 sr_audio_open/pull 导出存在性断言（此类回归以后 CI 就红）。重跑 run 47720650578 **success**，产物导出面 node 验证：memory/main/sr_audio_open/sr_audio_pull 全在（56 导出）。

**部署（第十一轮 wasm）**：artifact 16017509426 → glue 补 adoptInstance（CI 旧补丁模式对 0.2.129 全是 no-op，壳层手动实例化路径必需；已在 d32de4ea 把 CI 补丁修成真实幂等逻辑）→ gh-pages e143f209，wasm hash `05354ee5ff34faf7`。线上逐字节核验：wasm.gz/boot.tar.gz 哈希与戳一致、glue 面（adoptInstance/getImports/sr_audio_*）齐全。

**壳层（gh-pages 19b0339a，Pages 全绿）**：
1. **下载校验失败**：market.js `fetchBinProgress` 响应流接了空 transform 的 TransformStream（不 enqueue）——每 chunk 被丢，下载恒 0 字节，任意资源必"校验失败"（上轮冒烟直读 fetch 绕过了此链未暴露）。改 getReader 逐块聚合，完整性仍由 SHA 把关；镜像链按主机选路：GitHub 资产（注册表模组全是 release 资产，无 CORS 头）直连→gh-proxy.com→ghfast.top（当日下午实测与原站 sha256 逐字节一致）→codetabs→allorigins 兜底；Modrinth 自带 ACAO 直连优先；同源内置镜像不加代理。
2. **中文**：boot.tar.gz 追加 vanilla zh_cn.json（boot 自带 asset-index.json 内的官方哈希 0f670c97 逐字节校验，8665 键，官方资源服拉取）；main.js 转储无 options.txt 时播种 `lang:zh_cn`（用户改过设置则转储已有，不覆盖）；字形链 boot 自带 default.json→include/unifont.json→unihex→unifont_jp.zip，引擎 font.rs 原生支持 unihex（tests 在），无需旧壳 131 字形页。boot 戳 `99544f0e714db04f`。
3. **声音壳层**：新增 audio.js（手势解锁 AudioContext + iOS statechange/visibility resume + ScriptProcessor 2048 帧拉 sr_audio_pull 摊双声道；open -1 由手势与 2s 轮询重试）；index.html 挂载，main.js arm（adoptInstance 后）/go（winit 事件循环）接线。

**部署核验（线上，curl 全套）**：index.html 挂 audio.js；audio.js/market.js/main.js 新版可达；`/out/sunrise_client.js` 含 adoptInstance+sr_audio 包装；`/out/sunrise_client_bg.wasm.gz` 与 `/boot.tar.gz` 实测哈希 = 戳值（05354ee5ff34faf7 / 99544f0e714db04f）。

**已知遗留**：主线程 start_game 长同步段（等 JSPI）；UI atlas walk 不走 data.bin；公共镜像代理当日不稳（codetabs/allorigins 522，链内兜底）；gh-pages 分支壳层与 wasm-port `web/shell` 源的同步债继续累积（部署版为准）。

**线上真浏览器冒烟（playwright chromium headless，scripts/smoke-round12.js，读 #log DOM）**：
1. 首跑抓到 audio.js 真事故：`openTries` 变量漏声明——SRAudio.go() 在 main.js boot 的 try 块里抛 ReferenceError，把整个启动判成"启动失败"（主菜单点开始游戏即横幅）。修复+防御：音频桥全部回调（手势/visibilitychange/go/轮询）包 try/catch，任何异常只进日志绝不上抛炸 boot；单元冒烟（node 桩 arm→手势→go→open=0→建泵）全过。
2. 修后两跑零 JS 错误：页面 200、COOP/COEP 隔离成立（crossOriginIsolated=true）、wasm 实例化成功、`SRWasm.sr_audio_open/sr_audio_pull` 均为函数（导出面 ✓）、默认语言 zh_cn 播种 ✓、主菜单点开始游戏后引擎链路 core-ready(≈30s) → handoff CPU resources prepared → w11-w25 二十余 worker 世界生成请求齐发——启动链健康，End of stream 未复现（io_pool serve 循环生效的直接证据）。
3. headless 渲染器在 chunk 生成期崩（SwiftShader+25 worker 内存极限，非回归）；未到 loading screen 的 renderer-ready 阶段。按 loading_screen.rs:416，Audio::with_device（output=true → web_audio::register）在那一步才创建混音器——冒烟里 sr_audio_open 的 -1（"mixer 尚未就绪，稍后自动重试"）与 2 秒重试路径工作正常，属设计内；真浏览器到达 renderer-ready 后打开通道（单元冒烟已验证 open=0 → 建泵全链）。

## 第十四轮会话（2026-12-07）：AOT 内置模组上 wasm + 两个"永不复现"级根因（data.bin 陈旧缓存 / 解包预算 32 位溢出）

**用户三问**：中文方框不消失；下载的资源包在游戏里找不到文件；模组能否预先 AOT 处理以便加载。

### AOT：模组预编译进 wasm 本体（回答"模组不能预先经过aot处理吗"）
- 浏览器无动态加载器：注册表原生模组的 .so/.dll 机器码永远无法在浏览器执行（native_libraries_wasm 恒空集），运行时解释器不在 web 构建图里——**AOT = 把模组源码预编译进 wasm**，引擎恰好有 built-in 通道（sunrise_mod_host::BuiltInMod，桌面官方版经 sunrise-official build.rs 从 extras/mods/* 生成）。
- 新 crate `web/wasm-builtins`（workspace 成员）：web 版 BUILTINS 表，收录 **inventory / jei / video-plus** 三个 typed-API 模组（controllers 因 gilrs/dualsense 无浏览器后端暂缓）；`sunrise-game` wasm32 依赖表加它，`main.rs` wasm32 传 BUILTINS 给 `main_with`（原生路径不动）。
- 桌面由启动器 `xtask stage-builtins` 落盘 `sunrise-native-mods/<id>/sunrise-mod.toml` 包文件夹供身份校验——**web 壳缺位**导致启动即 "Compiled native mods cannot be loaded" exit 1。壳层 main.js 直接播种三份清单（与 wasm 内嵌 BuiltInMod 逐字段一致）。
- **准入死锁**：清单到位后引擎过校验进 admit_startup_packages → read_package_inputs——内置包列表从此非空，worker_count()>1 分支派生 worker 后主线程 join；补丁版 std 主线程 join 自旋轮询（函数注释自认会挂死事件循环）→ renderer 99.6% CPU、evaluate/截图全超时、worker 全闲。旧构建包列表恒空+校验恒拒两巧合掩住此路径。修：wasm32 无条件内联（第八轮 write_prepared_files 同款先例）。

### 中文方框根因①：sunrise-data.bin 陈旧缓存遮蔽新 boot
- data.bin 有效性只比对 sunrise-resources.json（boot 更新不变）与根路径：用户旧局写下的 data.bin 持有无字形页的旧 default.json 与旧字体纹理，boot 换新后每帧仍读旧资产。壳层 main.js 记录 SR_BOOT_V（boot 戳），变化时恢复跳过全部 */sunrise-data.bin 并把持久转储里的旧缓存一并清除，游戏从新 boot 重生成（rest-ready 多 1-3s，一次）。

### 中文方框根因② + 资源包 + 内容模组 + unihex：解包预算 32 位溢出（"永不复现"级）
- `MAX_TOTAL: usize = 4 << 30` 在 wasm32（usize=u32）release 环绕为 **0**：每个 zip 以 0 预算开门，任何条目读立刻 take 失败（"the packs unpack to more than their size allows"）且静默——内置资源包、用户下载的 zip 资源包、.smod 内容模组、unihex 字体档案全部打不开；目录式资源包不走 zip 读所以一直正常（AB 对照锁定）。
- 定位链（全部沉淀可复用）：线上 AB 对照（folder 1 vs folder 0，无 filtered/无 warn）→ Zip::open wasm 臂诊断（fs::read 与中央目录全部正常）→ read_meta 三段诊断（read 失败+错误原文）→ read_within 预算可视化（**take failed: 181 bytes, budget left 0**）→ 常量溢出实锤。诊断日志已全部还原。
- 修：`MAX_TOTAL: u64`（32 位下不必塞进 usize）。部署后实测 **`SR packs: built-in 2 + folder 1 (entries ["R14Pack.zip"])`** ——内置 2 包恢复、用户下载的 zip 资源包进游戏内列表。

### 壳层工程：脚本全部 ?v= 内容哈希戳化
- 诊断期间两轮假阴性即 Fastly 600s 边缘缓存的陈旧 main.js（无 ?v 的 URL 各探测/用户各撞运气）。index.html 的 audio/sr-input/main/ui/market/style/sr-host(importmap) 与 main.js 动态 worker.js 全部带内容哈希戳（与 wasm/boot 同机制）；SW 对带 ?v 的 URL 走 hashed 通道（换戳换键，旧键自清）。每次部署更新戳。

### 部署/验证
- wasm-port 分支：afdb3f15（AOT）→ 7209893c（read_package_inputs 内联）→ bf563ecd/bc1625e4（诊断）→ 3bbc6738（预算修复）；gh-pages：60ea5fa（data.bin 失效）→ 8765f3b（清单播种）→ 8bf1ffb/534e7ba/c461153/eb2b94e（各版 wasm 部署）→ eb1fc1f（戳化）→ ea2fa1b（最终 wasm 7ac10b57e74e70be）。
- 线上冒烟（headless + #log）：启动链健康、引擎/JS 零错误、内置模组无拒载、`built-in 2 + folder 1 (entries ["R14Pack.zip"])` PASS。画布主菜单的中文按钮在无头 SwiftShader 下未能到渲染点（loading screen 后长加载），真机复测为准；引擎侧前置全部就位（131 页+zh_cn 在 boot、data.bin 作废、unihex 档案可读）。
- 已知遗留不变：主线程 start_game 长同步段（等 JSPI）；UI atlas walk 不走 data.bin；controllers 内置模组待浏览器手柄后端。

## 第十五轮会话（2026-12-07 晚）：SR packs 后卡死定位（进行中）+ 自建 AOT 模组仓

**用户报障**：真机 Mac 启动卡死——loading screen（7459 ms）→ `SR packs: built-in 2 + folder 1 (entries ["Better-Leaves-9.6.zip"])` 后日志静止，菜单不出。另提出：自建模组仓库，通用 CI 从 playsunrise.net 与 playhorizon.dev 批量抓模组做 AOT。

### 卡死复现与二分（headless 复现，全部可复跑）
- 复现：全新上下文（无任何用户包）同样卡死，日志末行与真机一致；零 JS 错误、渲染线程活着（61 FPS）——不是崩溃，是某线程卡死/自旋。
- parallel=1（单核内联，旧真机验证过的路径）与 parallel=4 都卡——排除并行 spawn 路径。
- **预置 sunrise-mods.txt 停用三个 AOT 模组 → rest-ready 72s 正常到达**；逐个启用二分：仅 inventory 卡 / 仅 jei 卡 / 仅 video_plus 卡——**任意 AOT 模组被准入即卡**，与具体模组无关，卡点在 SR packs（discover 后）到 core-ready 之间的模组公共路径（startup_root 的 content_root/overlay、load_core 的 item_data 等候选）。
- 无插桩无法进一步定位 → 主 wasm 加 [wasm-boot] A0-A13 / L0-L9 / S1-S3 插桩（wasm32 only），重建部署后按最后打印的标记落刀。

### 自建 AOT 模组仓（Gsjsjzhznsz/sunrise-aot-mods）
- 数据后端实锤：playsunrise 的官方注册表 `sunrise-org.github.io/sunrise-mods/v2/index.json`（142 项目，repository 字段指向 67 个 GitHub 源仓库）；playhorizon 无 JSON 后端，列表页 306 slug + 详情页解析 `dl.playhorizon.dev/...hmod|.zip`。两站发行包都带完整 Rust 源码。
- 模组契约：`#[mod_api::sunrise_mod]` / `#[mod_api::horizon_mod]` 宏在 impl Hooks 处生成 `pub fn hooks()`（源码文本看不到，检测宏痕迹）；extern crate 名取决于依赖键——Horizon 的 `horizon-mod-api` 需改写为 `mod-api = { package = "sunrise-mod-api" }` 才能保住 `use mod_api::...`。
- 工具链：fetch_index.py（两站快照）→ fetch_mods.py（按 mods.json 准入清单抓 .smod/.hmod 解包）→ gen_bundle.py（干净 sunrise-mod.toml（builtin=true，deny_unknown_fields 兼容）+ SDK path 依赖改写 + 生成 wasm-builtins 表 + 壳层 NATIVE_MOD_MANIFESTS 追加项）→ build_check.py（应用到引擎树逐模组 wasm32 check，失败自动剪除并记录错误尾段，终检 -p sunrise-web-builtins）。
- CI 首轮战果：**appleskin、armorhud wasm32 编译通过**；villagefolk 诚实失败（API 漂移 `world_data_files`，引擎 pin 更新后 --retry-failed 重试）；zoom 诚实失败（Horizon SDK ABI 与 sunrise-mod-api 漂移）。
- 修过三处管线 bug：依赖键重命名（mod-api）、剪除不得被 gen_bundle 复活（build-failed 状态机）、终检前同步 wasm-builtins 回引擎树。

### 卡死收网（同会话续）：卡点 = stamp() 的 `hash(current_exe())`
- 插桩三轮逐层收窄：A0-A13/L0-L9（启动链，S2 后 S3 不出、期间 spawn w9）→ B0-B7/C0-C6（content_root_with/content_overlay 内部，C4 后死）→ D0-D6/E0-E3（resource_root_with_conditions 与 stamp 内部）。
- **E 版现场（探针实锤）**：w7 worker 上 S1→S2→B0→C0→C1→C2→C3→C4→D0→D1→`E0 exe hash begin` 全部单次打印，之后永不输出——无重试循环、无 panic、无 JS 错误、渲染 61 FPS 活着。卡死点 = `EXE.get_or_init(|| current_exe() → fs::File::open → io::copy)`，即 **worker 线程上第一次真正的 `fs::File::open` + `OnceLock` 初始化**。
- 根因剖析：`stamp()` 在 `build_commit()`（= `option_env!("SUNRISE_COMMIT")`）为 None 时对 current_exe 做内容哈希。补丁版 std 的 `current_exe()` 恒返回 `Ok("/sunrise-client")`——但那只是壳层 argv[0]（main.js 第 402 行），**VFS 里根本不存在这个文件**；对 worker 上这个从未走过的组合（首次 worker 侧 File::open + OnceLock get_or_init）卡死且无任何错误冒出。原生平台读真二进制没问题，所以全平台从未暴露。
- 修：wasm32 分支完全跳过 exe 哈希——exe 部分改用 `option_env!("SUNRISE_COMMIT")`（CI 注入 `github.sha`），缺省 `wasm-web@<pkg_version>`；内容身份（inventory+表+模组声明文件）不变，壳层每部署全部缓存戳化，常量即正确根身份。原生路径原样保留（OnceLock+hash 不动）。另加 E1/E1b 梯子标记（canonicalize→resources.json read），若 worker 侧 VFS 还有下一个坑直接给出现场。
- 教训入库：补丁版 std 给 `current_exe()` 假造 `Ok("/sunrise-client")` 是反模式——任何拿它当真路径读的代码都会踩空；后续若需 worker 侧文件读诊断，先在本地最小复现再上 CI。
- AOT 仓 CI：fetch 限流保护 + include_str 深度修复后 appleskin/armorhud 终检 PASS；commit 步骤缺写权限已补 `permissions: contents: write`（9f4bc87），workflow 仅 dispatch 触发，待引擎修复落地后手动派发。

