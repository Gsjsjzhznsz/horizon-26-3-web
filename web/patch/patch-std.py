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
    # futex wait: browsers forbid Atomics.wait on the main thread (tid 0).
    # Main thread spin-polls the futex value with a wall-clock deadline;
    # workers keep the real atomic wait.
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
     '    if crate::sys::pal::wasm::abi::current_tid() == 0 {\n'
     '        let deadline = timeout.map(|t| crate::time::Instant::now() + t);\n'
     '        loop {\n'
     '            if futex.load(crate::sync::atomic::Ordering::Acquire) != expected {\n'
     '                return true;\n'
     '            }\n'
     '            if let Some(d) = deadline {\n'
     '                if crate::time::Instant::now() >= d {\n'
     '                    return false;\n'
     '                }\n'
     '            }\n'
     '            core::hint::spin_loop();\n'
     '        }\n'
     '    }\n'
     '    let timeout = timeout.and_then(|t| t.as_nanos().try_into().ok()).unwrap_or(-1);\n'
     '    unsafe {\n'
     '        wasm::memory_atomic_wait32(\n'
     '            futex as *const Atomic<u32> as *mut i32,\n'
     '            expected as i32,\n'
     '            timeout,\n'
     '        ) < 2\n'
     '    }\n'
     '}'),
]


def apply(std_src: str) -> None:
    for src_name, dest_rel in COPIES:
        src = os.path.join(HERE, "wasm", src_name)
        dst = os.path.join(std_src, dest_rel)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        with open(src, "r", encoding="utf-8") as f:
            body = f.read()
        with open(dst, "w", encoding="utf-8") as f:
            f.write(body)
        print(f"copied {dest_rel} ({len(body)} bytes)")

    for dest_rel, old, new in EDITS:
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
