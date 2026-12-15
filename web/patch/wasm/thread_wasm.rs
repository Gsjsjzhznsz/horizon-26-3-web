//! Threads for wasm32-unknown-unknown (SR_WASM_PATCH).
//! Each std thread = one host Worker running the same module; the worker sets
//! `__stack_pointer` + TLS and calls `sr_thread_entry(tid)`.

use crate::ffi::CStr;
use crate::io;
use crate::num::NonZero;
use crate::sys::pal::wasm::abi;
use crate::thread::ThreadInit;
use crate::time::Duration;

pub struct Thread {
    tid: u32,
}

pub const DEFAULT_MIN_STACK_SIZE: usize = 64 * 1024;

impl Thread {
    // unsafe: see thread::Builder::spawn_unchecked for safety requirements
    pub unsafe fn new(_stack: usize, init: Box<ThreadInit>) -> io::Result<Thread> {
        let tid = abi::spawn_thread(_stack, init)?;
        Ok(Thread { tid })
    }

    pub fn join(self) {
        let tid = self.tid;
        core::mem::forget(self);
        abi::join_thread(tid);
    }
}

impl Drop for Thread {
    fn drop(&mut self) {
        abi::detach_thread(self.tid);
    }
}

pub fn available_parallelism() -> io::Result<NonZero<usize>> {
    abi::available_parallelism()
}

pub fn current_os_id() -> Option<u64> {
    abi::current_os_id()
}

pub fn yield_now() {
    abi::yield_now()
}

pub fn set_name(_name: &CStr) {
    abi::set_name(_name)
}

pub fn sleep(dur: Duration) {
    #[cfg(target_arch = "wasm32")]
    use core::arch::wasm32 as wasm;
    #[cfg(target_arch = "wasm64")]
    use core::arch::wasm64 as wasm;

    // SR_WASM_PATCH: browsers forbid Atomics.wait on the main thread (tid 0),
    // so the main thread spins on a wall-clock deadline instead. Workers keep
    // the real atomic-wait sleep.
    if abi::current_tid() == 0 {
        let target = crate::time::Instant::now() + dur;
        while crate::time::Instant::now() < target {
            core::hint::spin_loop();
        }
        return;
    }

    // Use an atomic wait to block the current thread artificially with a
    // timeout listed. Note that we should never be notified (return value
    // of 0) or our comparison should never fail (return value of 1) so we
    // should always only resume execution through a timeout (return value
    // 2).
    let mut nanos = dur.as_nanos();
    while nanos > 0 {
        let amt = crate::cmp::min(i64::MAX as u128, nanos);
        let mut x = 0;
        let val = unsafe { wasm::memory_atomic_wait32(&mut x, 0, amt as i64) };
        debug_assert_eq!(val, 2);
        nanos -= amt;
    }
}
