//! SR_R19: 堆水位公开读数（wasm32 专用）。
//!
//! 引擎 crate 普遍 `#![forbid(unsafe_code)]`，不能直接 `extern "C"` 声明
//! （第十七轮教训：心跳因此被迫移去 JS 壳层）。这里经由一个公开的 std 模块
//! 暴露补丁版分配账本，让装载期日志行能自带 `[live=M]` 内存水位。
//! native 构建没有这个模块（调用点 cfg 门控）。
//!
//! 根级 pub 项必须有 stability 属性——借用 rust1 stable 标记（wasm32 cfg 内，
//! 不污染其他 target 的 std API 面）。

/// 当前存活字节（所有线程的 Rust 分配合计：成功 alloc − free）。
#[stable(feature = "rust1", since = "1.0.0")]
pub fn live_bytes() -> u64 {
    crate::sys::live_bytes()
}

/// 累计成功分配的字节（进程启动以来）。
#[stable(feature = "rust1", since = "1.0.0")]
pub fn total_alloc_bytes() -> u64 {
    crate::sys::total_alloc_bytes()
}

/// 累计释放的字节（进程启动以来）。
#[stable(feature = "rust1", since = "1.0.0")]
pub fn total_free_bytes() -> u64 {
    crate::sys::total_free_bytes()
}
