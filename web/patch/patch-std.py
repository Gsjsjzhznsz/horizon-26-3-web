#!/usr/bin/env python3
"""Apply the Sunrise wasm std patch to a rust-src std checkout.

Usage: python3 web/patch-std.py <path-to-std-src>
  e.g. $RUSTUP_HOME/toolchains/nightly-2026-10-14-x86_64-unknown-linux-gnu/lib/rustlib/src/rust/library/std/src

New files are copied from web/patch/wasm/*.rs into std. Wiring edits are done
as exact-string replacements; each is asserted so a drifting upstream fails
loudly instead of silently producing a broken std. Every edit is idempotent
(re-runs are no-ops thanks to the SR_WASM_PATCH marker).
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
MARK = "SR_WASM_PATCH"

# (src_name, dest_rel)
COPIES = [
    ("pal_mod.rs",   "sys/pal/wasm/mod.rs"),      # overwrite upstream stub root
    ("pal_abi.rs",   "sys/pal/wasm/abi.rs"),      # host ABI: imports, exports, pools, threads
    ("pal_vfs.rs",   "sys/pal/wasm/vfs.rs"),      # shared-memory VFS + tar seeding
    ("args_wasm.rs",  "sys/args/wasm.rs"),
    ("env_wasm.rs",   "sys/env/wasm.rs"),
    ("paths_wasm.rs", "sys/paths/wasm.rs"),
    ("fs_wasm.rs",    "sys/fs/wasm.rs"),
    ("time_wasm.rs",  "sys/time/wasm.rs"),
    ("stdio_wasm.rs", "sys/stdio/wasm.rs"),
    ("thread_wasm.rs","sys/thread/wasm.rs"),      # replaces upstream stub
    ("sunrise_heap.rs","sunrise_heap.rs"),        # SR_R19: 公开堆水位读数（wasm32）
    # NOTE: do NOT patch library/vendor here. build-std resolves vendor crates
    # from ~/.cargo/registry (not the rust-src vendor dir), so vendor edits
    # silently never compile. All grow observability lives in std itself
    # (see alloc_trace_* in sys/pal/wasm/abi.rs + the sys/alloc/wasm.rs edits).
]

ARM = ('    all(target_family = "wasm", target_os = "unknown") => {\n'
       '        mod wasm;\n'
       '        pub use wasm::*;\n'
       '    }\n')

# (dest_rel, old, new)
EDITS = [
    # pal/wasm module visibility: sibling sys modules need crate-internal access
    ("sys/pal/mod.rs",
     '    target_family = "wasm" => {\n        mod wasm;\n        pub use self::wasm::*;\n    }',
     '    target_family = "wasm" => {\n        pub(crate) mod wasm;\n        pub use self::wasm::*;\n    }'),
    ("sys/args/mod.rs", "    _ => {\n        mod unsupported;\n        pub use unsupported::*;\n    }\n}",
     ARM + "    _ => {\n        mod unsupported;\n        pub use unsupported::*;\n    }\n}"),
    ("sys/env/mod.rs", "    _ => {\n        mod unsupported;\n        pub use unsupported::*;\n    }\n}",
     ARM + "    _ => {\n        mod unsupported;\n        pub use unsupported::*;\n    }\n}"),
    ("sys/stdio/mod.rs", "    _ => {\n        mod unsupported;\n        pub use unsupported::*;\n    }\n}",
     ARM + "    _ => {\n        mod unsupported;\n        pub use unsupported::*;\n    }\n}"),
    ("sys/fs/mod.rs", "    _ => {\n        mod unsupported;\n        use unsupported as imp;\n    }",
     '    all(target_family = "wasm", target_os = "unknown") => {\n'
     '        mod wasm;\n'
     '        use wasm as imp;\n'
     '    }\n'
     "    _ => {\n        mod unsupported;\n        use unsupported as imp;\n    }"),
    ("sys/time/mod.rs", "    _ => {\n        mod unsupported;\n        use unsupported as imp;\n    }",
     '    all(target_family = "wasm", target_os = "unknown") => {\n'
     '        mod wasm;\n'
     '        use wasm as imp;\n'
     '    }\n'
     "    _ => {\n        mod unsupported;\n        use unsupported as imp;\n    }"),
    ("sys/paths/mod.rs", "    _ => {\n        mod unsupported;\n        use unsupported as imp;\n    }",
     '    all(target_family = "wasm", target_os = "unknown") => {\n'
     '        mod wasm;\n'
     '        use wasm as imp;\n'
     '    }\n'
     "    _ => {\n        mod unsupported;\n        use unsupported as imp;\n    }"),
    # thread: replace the upstream wasm+atomics arm (stub Thread) with our real one.
    ("sys/thread/mod.rs",
     '    all(target_family = "wasm", target_feature = "atomics") => {\n'
     '        mod wasm;\n'
     '        pub use wasm::sleep;\n'
     '\n'
     '        #[expect(dead_code)]\n'
     '        mod unsupported;\n'
     '        pub use unsupported::{\n'
     '            DEFAULT_MIN_STACK_SIZE, Thread, available_parallelism, current_os_id, set_name,\n'
     '            yield_now,\n'
     '        };\n'
     '    }',
     '    all(target_family = "wasm", target_feature = "atomics") => {\n'
     '        mod wasm;\n'
     '        pub use wasm::{\n'
     '            DEFAULT_MIN_STACK_SIZE, Thread, available_parallelism, current_os_id, set_name,\n'
     '            sleep, yield_now,\n'
     '        };\n'
     '    }'),
    # process exit: host exit instead of abort_immediate.
    ("sys/exit.rs",
     "        _ => {\n            let _ = code;\n            crate::intrinsics::abort_immediate()\n        }",
     '        all(target_family = "wasm", target_os = "unknown") => {\n'
     '            crate::sys::pal::wasm::abi::host_exit(code)\n'
     '        }\n'
     "        _ => {\n            let _ = code;\n            crate::intrinsics::abort_immediate()\n        }"),
    # getpid: upstream's wasm stub panics ("no pids on this platform"), and the
    # engine uniques temp paths with std::process::id() everywhere (mod sprite
    # caches, server lists, ...) -- a panic in the resource loader aborts the
    # game. There is exactly one process on the web platform, so a constant is
    # both stable and unique enough for temp-path naming.
    ("sys/process/unsupported.rs",
     'panic!("no pids on this platform")',
     '// SR_WASM_PATCH: one process on the web; a constant pid is unique enough\n'
     '    // for the engine\'s temp-path uniquing (mod caches, server lists, ...).\n'
     '    1000'),
    # SR_WASM_PATCH: allocation liveness on the four sys::alloc entry points.
    # enter/exit wrap the locked region; exit runs after the lock is dropped
    # so a slow-op report can never recurse into the allocator. All trace
    # bookkeeping is atomics + host calls only (it must never allocate).
    # SR_R19: 公开堆水位模块——引擎 crate forbid(unsafe_code)，不能 extern C，
    # 经 std::sunrise_heap 读补丁版字节账本（native 构建无此模块）。
    ("lib.rs",
     "pub mod prelude;",
     '#[cfg(target_arch = "wasm32")]\n#[stable(feature = "rust1", since = "1.0.0")]\npub mod sunrise_heap;\n\npub mod prelude;'),
    # SR_R19: sys 层 re-export（pal 私有，sunrise_heap 模块从根路径够不到
    # crate::sys::pal::wasm::abi；从 sys 内部 pub use 抛出来）。
    ("sys/mod.rs",
     "pub mod alloc;",
     '#[cfg(all(target_family = "wasm", target_os = "unknown"))]\n'
     'pub use crate::sys::pal::wasm::abi::{live_bytes, total_alloc_bytes, total_free_bytes};\n\n'
     'pub mod alloc;'),
    ("sys/alloc/wasm.rs",
     '''#[inline]
pub unsafe fn alloc(layout: Layout) -> *mut u8 {
    // SAFETY: DLMALLOC access is guaranteed to be safe because the lock gives us unique and non-reentrant access.
    // Calling malloc() is safe because preconditions on this function match the trait method preconditions.
    let _lock = lock::lock();
    unsafe { (*DLMALLOC.get()).0.malloc(layout.size(), layout.align()) }
}''',
     '''#[inline]
pub unsafe fn alloc(layout: Layout) -> *mut u8 {
    // SR_WASM_PATCH: liveness trace (enter/exit are allocation-free).
    let tid = crate::sys::pal::wasm::abi::current_tid();
    crate::sys::pal::wasm::abi::alloc_trace_enter(tid, layout.size());
    let r = {
        // SAFETY: DLMALLOC access is guaranteed to be safe because the lock gives us unique and non-reentrant access.
        // Calling malloc() is safe because preconditions on this function match the trait method preconditions.
        let _lock = lock::lock();
        unsafe {
            // SR_R21: 堆金丝雀——真实请求 size+align+40，布防后交用户指针。
            // canary_* 只写内存+原子记账，全程无分配、无递归。
            let (total, a) = crate::sys::pal::wasm::abi::canary_plan(layout.size(), layout.align());
            let base = (*DLMALLOC.get()).0.malloc(total, a);
            if base.is_null() {
                base
            } else {
                crate::sys::pal::wasm::abi::canary_stamp(base, layout.size(), layout.align(), tid)
            }
        }
    };
    crate::sys::pal::wasm::abi::alloc_trace_exit(tid, layout.size(), !r.is_null());
    crate::sys::pal::wasm::abi::alloc_account(1, 0, layout.size(), !r.is_null());
    r
}'''),
    ("sys/alloc/wasm.rs",
     '''#[inline]
pub unsafe fn alloc_zeroed(layout: Layout) -> *mut u8 {
    // SAFETY: DLMALLOC access is guaranteed to be safe because the lock gives us unique and non-reentrant access.
    // Calling calloc() is safe because preconditions on this function match the trait method preconditions.
    let _lock = lock::lock();
    unsafe { (*DLMALLOC.get()).0.calloc(layout.size(), layout.align()) }
}''',
     '''#[inline]
pub unsafe fn alloc_zeroed(layout: Layout) -> *mut u8 {
    // SR_WASM_PATCH: liveness trace.
    let tid = crate::sys::pal::wasm::abi::current_tid();
    crate::sys::pal::wasm::abi::alloc_trace_enter(tid, layout.size());
    let r = {
        // SAFETY: DLMALLOC access is guaranteed to be safe because the lock gives us unique and non-reentrant access.
        // Calling calloc() is safe because preconditions on this function match the trait method preconditions.
        let _lock = lock::lock();
        unsafe {
            // SR_R21: 金丝雀层——calloc 真实请求（用户区仍全零），布防后再交。
            let (total, a) = crate::sys::pal::wasm::abi::canary_plan(layout.size(), layout.align());
            let base = (*DLMALLOC.get()).0.calloc(total, a);
            if base.is_null() {
                base
            } else {
                crate::sys::pal::wasm::abi::canary_stamp(base, layout.size(), layout.align(), tid)
            }
        }
    };
    crate::sys::pal::wasm::abi::alloc_trace_exit(tid, layout.size(), !r.is_null());
    crate::sys::pal::wasm::abi::alloc_account(1, 0, layout.size(), !r.is_null());
    r
}'''),
    ("sys/alloc/wasm.rs",
     '''#[inline]
pub unsafe fn dealloc(ptr: *mut u8, layout: Layout) {
    // SAFETY: DLMALLOC access is guaranteed to be safe because the lock gives us unique and non-reentrant access.
    // Calling free() is safe because preconditions on this function match the trait method preconditions.
    let _lock = lock::lock();
    unsafe { (*DLMALLOC.get()).0.free(ptr, layout.size(), layout.align()) }
}''',
     '''#[inline]
pub unsafe fn dealloc(ptr: *mut u8, layout: Layout) {
    // SR_WASM_PATCH: liveness trace.
    let tid = crate::sys::pal::wasm::abi::current_tid();
    crate::sys::pal::wasm::abi::alloc_trace_enter(tid, layout.size());
    {
        // SAFETY: DLMALLOC access is guaranteed to be safe because the lock gives us unique and non-reentrant access.
        // Calling free() is safe because preconditions on this function match the trait method preconditions.
        let _lock = lock::lock();
        unsafe {
            // SR_R21: 金丝雀校验+摘账。头坏（base 槽不可信）时跳过 free——
            // 宁可泄漏也不让 dlmalloc 在坏头上二次崩坏，现场保住继续取证。
            let base = crate::sys::pal::wasm::abi::canary_verify(ptr, layout.size(), layout.align(), tid);
            if !base.is_null() {
                let (total, a) = crate::sys::pal::wasm::abi::canary_plan(layout.size(), layout.align());
                (*DLMALLOC.get()).0.free(base, total, a);
            }
        }
    }
    crate::sys::pal::wasm::abi::alloc_trace_exit(tid, layout.size(), true);
    crate::sys::pal::wasm::abi::alloc_account(2, layout.size(), 0, true);
}'''),
    ("sys/alloc/wasm.rs",
     '''#[inline]
pub unsafe fn realloc(ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
    // SAFETY: DLMALLOC access is guaranteed to be safe because the lock gives us unique and non-reentrant access.
    // Calling realloc() is safe because preconditions on this function match the trait method preconditions.
    let _lock = lock::lock();
    unsafe { (*DLMALLOC.get()).0.realloc(ptr, layout.size(), layout.align(), new_size) }
}''',
     '''#[inline]
pub unsafe fn realloc(ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
    if new_size == layout.size() {
        return ptr;
    }
    // SR_WASM_PATCH: liveness trace.
    let tid = crate::sys::pal::wasm::abi::current_tid();
    crate::sys::pal::wasm::abi::alloc_trace_enter(tid, new_size);
    let r = {
        // SAFETY: DLMALLOC access is guaranteed to be safe because the lock gives us unique and non-reentrant access.
        // Calling realloc() is safe because preconditions on this function match the trait method preconditions.
        let _lock = lock::lock();
        unsafe {
            // SR_R21: 金丝雀层手动 realloc——verify 旧块 + 原样搬数据 + 布防
            // 新块 + 释放旧块。拷贝走 ptr::copy_nonoverlapping（新块已另取）。
            let (old_total, old_a) = crate::sys::pal::wasm::abi::canary_plan(layout.size(), layout.align());
            let (new_total, new_a) = crate::sys::pal::wasm::abi::canary_plan(new_size, layout.align());
            let old_base = crate::sys::pal::wasm::abi::canary_verify(ptr, layout.size(), layout.align(), tid);
            let new_base = (*DLMALLOC.get()).0.malloc(new_total, new_a);
            if new_base.is_null() {
                // 新块取不到：老账不摘（verify 已摘）——重新布防旧块再报失败，
                // 调用方拿到 null 会保留旧块继续用，旧块金丝雀必须恢复。
                if !old_base.is_null() {
                    crate::sys::pal::wasm::abi::canary_stamp(old_base, layout.size(), layout.align(), tid);
                }
                core::ptr::null_mut()
            } else {
                // SR_R21b 修正：先布防拿 user，payload 拷到 user——此前拷到
                // new_base 偏移错 24+ 字节（调用方读 user 处的未初始化内存），
                // Vec 扩容即错位垃圾 → tar 播种 raw_vec capacity overflow。
                // 旧 payload 无论头好坏都可读；仅当头坏（base 不可信）时跳过
                // 旧块 free（泄漏保现场）。
                let user = crate::sys::pal::wasm::abi::canary_stamp(
                    new_base, new_size, layout.align(), tid);
                let n = if new_size < layout.size() { new_size } else { layout.size() };
                core::ptr::copy_nonoverlapping(ptr, user, n);
                if !old_base.is_null() {
                    (*DLMALLOC.get()).0.free(old_base, old_total, old_a);
                }
                user
            }
        }
    };
    crate::sys::pal::wasm::abi::alloc_trace_exit(tid, new_size, !r.is_null());
    crate::sys::pal::wasm::abi::alloc_account(3, layout.size(), new_size, !r.is_null());
    r
}'''),
    # futex wait: browsers forbid Atomics.wait on the main thread (tid 0).
    # Main thread spin-polls the futex value with a wall-clock deadline;
    # workers keep the real atomic wait.
    # SR_R18: park 边界相位标记——冻结现场「谁在 park」可观测。prev 由
    # phase_futex_enter 存槽，退出时 CAS 恢复（不覆盖内层刚设置的相位）。
    ("sys/sync/futex/wasm.rs",
     'pub fn futex_wait(futex: &Atomic<u32>, expected: u32, timeout: Option<Duration>) -> bool {\n'
     '    let timeout = timeout.and_then(|t| t.as_nanos().try_into().ok()).unwrap_or(-1);\n'
     '    unsafe {\n'
     '        wasm::memory_atomic_wait32(\n'
     '            futex as *const Atomic<u32> as *mut i32,\n'
     '            expected as i32,\n'
     '            timeout,\n'
     '        ) < 2\n'
     '    }\n'
     '}',
     'pub fn futex_wait(futex: &Atomic<u32>, expected: u32, timeout: Option<Duration>) -> bool {\n'
     '    // SR_WASM_PATCH: browsers forbid Atomics.wait on the main thread\n'
     '    // (tid 0). There we spin-poll the futex value with a wall-clock\n'
     '    // deadline; workers keep the real atomic wait.\n'
     '    // SR_R18: park 边界相位标记（主线程=自旋 PH_MAIN_SPIN，worker=PH_PARK）\n'
     '    let tid = crate::sys::pal::wasm::abi::current_tid();\n'
     '    if tid == 0 {\n'
     '        crate::sys::pal::wasm::abi::phase_futex_enter(tid,\n'
     '            crate::sys::pal::wasm::abi::PH_MAIN_SPIN);\n'
     '        let r = {\n'
     '            let spin_start = crate::time::Instant::now();\n'
     '            let deadline = timeout.map(|t| spin_start + t);\n'
     '            loop {\n'
     '                if futex.load(crate::sync::atomic::Ordering::Acquire) != expected {\n'
     '                    break true;\n'
     '                }\n'
     '                if let Some(d) = deadline {\n'
     '                    if crate::time::Instant::now() >= d {\n'
     '                        break false;\n'
     '                    }\n'
     '                } else if spin_start.elapsed() >= Duration::from_secs(10) {\n'
     '                    crate::sys::pal::wasm::abi::phase_futex_exit(tid);\n'
     '                    panic!("[w0-SPIN] main thread deadlocked in futex_wait >10s (futex={:p}, expected={})", futex, expected);\n'
     '                }\n'
     '                core::hint::spin_loop();\n'
     '            }\n'
     '        };\n'
     '        crate::sys::pal::wasm::abi::phase_futex_exit(tid);\n'
     '        return r;\n'
     '    }\n'
     '    crate::sys::pal::wasm::abi::phase_futex_enter(tid,\n'
     '        crate::sys::pal::wasm::abi::PH_PARK);\n'
     '    let timeout = timeout.and_then(|t| t.as_nanos().try_into().ok()).unwrap_or(-1);\n'
     '    let r = unsafe {\n'
     '        wasm::memory_atomic_wait32(\n'
     '            futex as *const Atomic<u32> as *mut i32,\n'
     '            expected as i32,\n'
     '            timeout,\n'
     '        ) < 2\n'
     '    };\n'
     '    crate::sys::pal::wasm::abi::phase_futex_exit(tid);\n'
     '    r\n'
     '}'),
    # SR_R21D: 分配器自旋锁遥测——持有者镜像 + 等锁相位（8=alloc-wait）。
    # 楔死现场由协调器心跳区分：「有线程 PH_ALLOC（3）= 持锁者在 dlmalloc 内
    # 死循环 = 元数据损坏实锤（持有者被点名）」vs「全员 8 且锁空闲 = 调度饿
    # 死实锤」。等锁相位 swap/恢复，不覆盖 malloc 外层状态。
    ("sys/alloc/wasm.rs",
     '''#[cfg(target_feature = "atomics")]
mod lock {
    use crate::sync::atomic::Ordering::{Acquire, Release};
    use crate::sync::atomic::{Atomic, AtomicI32};

    static LOCKED: Atomic<i32> = AtomicI32::new(0);

    pub struct DropLock;

    pub fn lock() -> DropLock {
        loop {
            if LOCKED.swap(1, Acquire) == 0 {
                return DropLock;
            }''',
     '''#[cfg(target_feature = "atomics")]
mod lock {
    use crate::sync::atomic::Ordering::{Acquire, Release};
    use crate::sync::atomic::{Atomic, AtomicI32};

    static LOCKED: Atomic<i32> = AtomicI32::new(0);

    pub struct DropLock;

    pub fn lock() -> DropLock {
        // SR_R21D: 等锁相位（8=alloc-wait）+ 持有者镜像。
        // SR_R21E: 相位标记只在首圈做一次、持锁成功时才恢复（此前每圈
        // swap/恢复，相位振荡无诊断价值）；等锁改为 futex 阻塞（worker 可
        // Atomics.wait）+ 短自旋混合——纯 TAS 自旋在多线程高争用下烧核并
        // 饥饿持有者（r21d 本地探针：锁持有者待定但全员 PH_ALLOC/8 翻转、
        // ml 冻结）。主线程不能 wait，维持自旋。
        let tid = crate::sys::pal::wasm::abi::current_tid();
        let mut marked = false;
        let mut prev = 0u32;
        let mut spins = 0u32;
        // SR_R23: 镜像丢失（NONE）但 LOCKED==1 连续观测时长——死亡发生在
        // swap(1) 与 set_owner 之间的窗口时，持有者镜像永远为 NONE，r21f
        // 巡视看不见它；连续 45s 无主才强拆（正常 acquire 窗口只有两条指令，
        // 不可能连续命中 45s）。
        let mut ghost_since: Option<u32> = None;
        // SR_R23b: 持有者时长由巡视方本地记账（同一持有者两次巡视的间隔即
        // 持有时长下界）——锁路径零 JS 调用。r23a 把 now_ms 嵌进 set_owner，
        // 瞬态窗口拉宽后巡视误拆刚拿锁的线程，线上 emerg 290 次/100s。
        let mut owner_watch: Option<(u32, u32)> = None;
        // SR_R25: 三态 futex 锁（0=空闲 1=持锁无等待者 2=持锁有等待者）：
        // 无竞争快路径 CAS(0->1) 零 notify；有竞争时 swap(2) 并在 2 上 wait，
        // Drop 时仅当旧值==2 才 memory_atomic_notify 瞬时唤醒（消除 1ms 轮询迟滞）。
        if LOCKED.compare_exchange(0, 1, Acquire, crate::sync::atomic::Ordering::Relaxed).is_ok() {
            crate::sys::pal::wasm::abi::set_alloc_lock_owner(tid);
            crate::sys::pal::wasm::abi::lock_log_event(tid, 1);
            return DropLock;
        }
        loop {
            if LOCKED.swap(2, Acquire) == 0 {
                crate::sys::pal::wasm::abi::set_alloc_lock_owner(tid);
                crate::sys::pal::wasm::abi::lock_log_event(tid, 1); // SR_R21F
                if marked {
                    crate::sys::pal::wasm::abi::phase_restore_to(tid, prev);
                }
                return DropLock;
            }
            if !marked {
                prev = crate::sys::pal::wasm::abi::phase_enter(tid, 8);
                marked = true;
                crate::sys::pal::wasm::abi::lock_log_event(tid, 3); // SR_R21F: 进入等锁
            }
            // SR_R21F: 紧急释放巡视——持有者自等(8)/已退出(5) = 锁永远无人释放
            // （重入 bug 或死亡带锁），强拆降级为秒级抖动。合法持有者不可能
            // 处于这两种相位。
            // SR_R23: 巡视扩容——①持有者活着（相位 3）但冻死在 dlmalloc 内
            // （自由表死循环，r20b 实锤的元数据损坏终态、用户装载屏 1.5h
            // 卡死的形态）：持锁 >45s = 病态（r20b 移除大持有后不存在秒级
            // 以上的合法单次持锁），强拆让其余线程继续推进；②幽灵持有者
            // （NONE 镜像 + LOCKED==1）连续 45s 同样强拆。45s 闸门同时关闭
            // check-then-release 竞态：系统未完全楔死时巡视根本不触发，
            // 触发时不存在并发 acquire。
            spins = spins.wrapping_add(1);
            if spins & 0x3FF == 0 {
                let now = crate::sys::pal::wasm::abi::now_ms() as u32;
                let owner = crate::sys::pal::wasm::abi::alloc_lock_owner_tid();
                if owner != 0xFFFF_FFFF {
                    ghost_since = None;
                    owner_watch = match owner_watch {
                        Some((o, t0)) if o == owner => Some((o, t0)),
                        _ => Some((owner, now)),
                    };
                    let held = match owner_watch {
                        Some((_, t0)) => now.saturating_sub(t0),
                        None => 0,
                    };
                    let oph = crate::sys::pal::wasm::abi::phase_of(owner);
                    if (oph == 8 || oph == 5) && held > 3_000 {
                        // SR_R21F + SR_R23b: 不可能相位（自等8/已退出5）持续
                        // >3s 才强拆——立即强拆会命中「刚拿锁还没恢复相位」
                        // 的瞬态窗口（r23a 实锤：held_ms=0 的误拆风暴）。
                        crate::sys::pal::wasm::abi::report_lock_emerg(owner, held as u64, 1);
                        crate::sys::pal::wasm::abi::emergency_release_bump();
                        crate::sys::pal::wasm::abi::lock_log_event(owner, 4);
                        crate::sys::pal::wasm::abi::set_alloc_lock_owner(0xFFFF_FFFF);
                        LOCKED.swap(0, Release);
                        unsafe {
                            core::arch::wasm32::memory_atomic_notify(
                                core::ptr::addr_of!(LOCKED) as *mut i32,
                                u32::MAX,
                            );
                        }
                        owner_watch = None;
                    } else if oph == 3 && held > 45_000 {
                        // SR_R23: 持有者活着但冻死在 dlmalloc 内（自由表死循环
                        // 终态、用户装载屏 1.5h 卡死的形态）：持锁 >45s = 病态
                        // （r20b 移除大持有后不存在秒级以上的合法单次持锁），
                        // 强拆让其余线程继续推进。
                        crate::sys::pal::wasm::abi::report_lock_emerg(owner, held as u64, 2);
                        crate::sys::pal::wasm::abi::emergency_release_bump();
                        crate::sys::pal::wasm::abi::lock_log_event(owner, 4);
                        crate::sys::pal::wasm::abi::set_alloc_lock_owner(0xFFFF_FFFF);
                        LOCKED.swap(0, Release);
                        unsafe {
                            core::arch::wasm32::memory_atomic_notify(
                                core::ptr::addr_of!(LOCKED) as *mut i32,
                                u32::MAX,
                            );
                        }
                        owner_watch = None;
                    }
                } else {
                    owner_watch = None;
                    match ghost_since {
                        None => ghost_since = Some(now),
                        Some(t0) => {
                            if now.wrapping_sub(t0) > 45_000 {
                                crate::sys::pal::wasm::abi::report_lock_emerg(
                                    0xFFFF_FFFF,
                                    now.wrapping_sub(t0) as u64,
                                    3,
                                );
                                crate::sys::pal::wasm::abi::emergency_release_bump();
                                crate::sys::pal::wasm::abi::lock_log_event(owner, 4);
                                crate::sys::pal::wasm::abi::set_alloc_lock_owner(0xFFFF_FFFF);
                                LOCKED.swap(0, Release);
                                unsafe {
                                    core::arch::wasm32::memory_atomic_notify(
                                        core::ptr::addr_of!(LOCKED) as *mut i32,
                                        u32::MAX,
                                    );
                                }
                                ghost_since = None;
                            }
                        }
                    }
                }
            }
            if tid != 0 {
                // worker：futex 阻塞等释放（1ms 步进防漏 notify），不烧核。
                unsafe {
                    core::arch::wasm32::memory_atomic_wait32(
                        core::ptr::addr_of!(LOCKED) as *mut i32,
                        2,
                        1_000_000,
                    );
                }
            } else {
                core::hint::spin_loop();
            }'''),
    ("sys/alloc/wasm.rs",
     '''    impl Drop for DropLock {
        fn drop(&mut self) {
            let r = LOCKED.swap(0, Release);
            debug_assert_eq!(r, 1);''',
     '''    impl Drop for DropLock {
        fn drop(&mut self) {
            // SR_R25: 必须在释放 LOCKED 之前清除 owner 镜像，避免竞态抹掉下一持有者
            // 造成幽灵持有者；若旧值为 2（有等待者），立即 notify 唤醒。
            crate::sys::pal::wasm::abi::lock_log_event(
                crate::sys::pal::wasm::abi::current_tid(), 2); // SR_R21F
            crate::sys::pal::wasm::abi::set_alloc_lock_owner(0xFFFF_FFFF);
            let r = LOCKED.swap(0, Release);
            if r == 2 {
                unsafe {
                    core::arch::wasm32::memory_atomic_notify(
                        core::ptr::addr_of!(LOCKED) as *mut i32,
                        1,
                    );
                }
            }
            debug_assert!(r == 1 || r == 2);'''),
]


def apply(std_src: str) -> None:
    import glob as _glob
    for src_name, dest_rel in COPIES:
        src = os.path.join(HERE, "wasm", src_name)
        matches = sorted(_glob.glob(os.path.join(std_src, dest_rel)))
        if "*" in dest_rel:
            if not matches:
                raise SystemExit(
                    f"COPY WILDCARD UNRESOLVED for {dest_rel}: no vendor dir matches"
                )
            dst = matches[0]
        else:
            dst = os.path.join(std_src, dest_rel)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
        with open(src, "r", encoding="utf-8") as f:
            body = f.read()
        with open(dst, "w", encoding="utf-8") as f:
            f.write(body)
        print(f"copied {dest_rel} -> {dst} ({len(body)} bytes)")

    for dest_rel, old, new in EDITS:
        if "*" in dest_rel:
            import glob as _glob_edits
            matches = sorted(_glob_edits.glob(os.path.join(std_src, dest_rel)))
            if not matches:
                raise SystemExit(f"EDIT WILDCARD UNRESOLVED for {dest_rel}")
            dst = matches[0]
        else:
            dst = os.path.join(std_src, dest_rel)
        with open(dst, "r", encoding="utf-8") as f:
            text = f.read()
        if MARK in text and new.strip() in text:
            print(f"skipped (already patched) {dest_rel}")
            continue
        if old not in text:
            raise SystemExit(f"ANCHOR NOT FOUND in {dest_rel}:\n{old}")
        text = text.replace(old, new, 1)
        # tag the file so re-runs can detect patching
        if MARK not in text:
            text = f"// {MARK}: patched for wasm32-unknown-unknown (sunrise web port)\n" + text
        with open(dst, "w", encoding="utf-8") as f:
            f.write(text)
        print(f"edited {dest_rel}")

    print("STD-PATCH-OK")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    apply(sys.argv[1])
