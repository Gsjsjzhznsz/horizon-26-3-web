//! Sunrise wasm host ABI (SR_WASM_PATCH).
//!
//! Imports come from the host `sr` module (JS shell). Exported functions are
//! called by the JS shell to seed env/args/cwd/VFS and to bootstrap worker
//! threads (one Worker per wasm thread; the worker sets `__stack_pointer`
//! and TLS before calling `sr_thread_entry`).

#![deny(unsafe_op_in_unsafe_fn)]

use crate::ffi::OsString;
use crate::io;
use crate::num::NonZero;
use crate::sync::Mutex;
use crate::sync::atomic::{AtomicU32, AtomicUsize, Ordering};

// ---------------------------------------------------------------------------
// Host imports (module `sr`)
// ---------------------------------------------------------------------------

#[link(wasm_import_module = "sr")]
unsafe extern "C" {
    fn sr_now() -> f64;
    fn sr_epoch() -> f64;
    fn sr_write(fd: i32, ptr: *const u8, len: u32) -> i32;
    fn sr_exit(code: i32) -> !;
    fn sr_thread_spawn(tid: u32) -> i32;
}

pub fn now_ms() -> f64 {
    unsafe { sr_now() }
}

pub fn epoch_ms() -> f64 {
    unsafe { sr_epoch() }
}

pub fn host_write(fd: i32, bytes: &[u8]) -> usize {
    let n = unsafe { sr_write(fd, bytes.as_ptr(), bytes.len() as u32) };
    if n < 0 { 0 } else { n as usize }
}

pub fn host_exit(code: i32) -> ! {
    unsafe { sr_exit(code) }
}

// ---------------------------------------------------------------------------
// PAL surface expected by the rest of std
// ---------------------------------------------------------------------------

// SAFETY: called once during runtime init; nothing to do on the web platform.
pub unsafe fn init(_argc: isize, _argv: *const *const u8, _sigpipe: u8) {}

// SAFETY: called once during runtime cleanup; may not run on abort.
pub unsafe fn cleanup() {}

pub fn abort_internal() -> ! {
    host_exit(134)
}

pub fn unsupported<T>() -> io::Result<T> {
    Err(io::Error::UNSUPPORTED_PLATFORM)
}

pub fn unsupported_err() -> io::Error {
    io::Error::UNSUPPORTED_PLATFORM
}

// ---------------------------------------------------------------------------
// Env / args / cwd (seeded by the JS shell, mutable at runtime)
// ---------------------------------------------------------------------------

static ENV: Mutex<Vec<(OsString, OsString)>> = Mutex::new(Vec::new());
static ARGS: Mutex<Vec<OsString>> = Mutex::new(Vec::new());
static CWD: Mutex<OsString> = Mutex::new(OsString::new());

pub(crate) fn os_from_raw(ptr: *const u8, len: usize) -> OsString {
    let bytes = unsafe { crate::slice::from_raw_parts(ptr, len) };
    OsString::from(String::from_utf8_lossy(bytes).into_owned())
}

pub(crate) fn bytes_from_raw<'a>(ptr: *const u8, len: usize) -> &'a [u8] {
    unsafe { crate::slice::from_raw_parts(ptr, len) }
}

pub fn getenv(k: &crate::ffi::OsStr) -> Option<OsString> {
    let env = ENV.lock().unwrap_or_else(|e| e.into_inner());
    env.iter().find(|(key, _)| key == k).map(|(_, v)| v.clone())
}

pub unsafe fn setenv(k: &crate::ffi::OsStr, v: &crate::ffi::OsStr) -> io::Result<()> {
    let mut env = ENV.lock().unwrap_or_else(|e| e.into_inner());
    for entry in env.iter_mut() {
        if entry.0 == k {
            entry.1 = v.to_os_string();
            return Ok(());
        }
    }
    env.push((k.to_os_string(), v.to_os_string()));
    Ok(())
}

pub unsafe fn unsetenv(k: &crate::ffi::OsStr) -> io::Result<()> {
    let mut env = ENV.lock().unwrap_or_else(|e| e.into_inner());
    env.retain(|(key, _)| key != k);
    Ok(())
}

pub fn env_snapshot() -> Vec<(OsString, OsString)> {
    let env = ENV.lock().unwrap_or_else(|e| e.into_inner());
    env.clone()
}

pub fn args_snapshot() -> Vec<OsString> {
    let args = ARGS.lock().unwrap_or_else(|e| e.into_inner());
    if args.is_empty() {
        vec![OsString::from("sunrise-client")]
    } else {
        args.clone()
    }
}

pub fn getcwd() -> OsString {
    let cwd = CWD.lock().unwrap_or_else(|e| e.into_inner());
    if cwd.is_empty() { OsString::from("/") } else { cwd.clone() }
}

pub fn set_cwd_str(p: OsString) {
    let mut cwd = CWD.lock().unwrap_or_else(|e| e.into_inner());
    *cwd = p;
}

// JS seeding exports ---------------------------------------------------------

/// Seed argv from a NUL-separated byte array.
#[unsafe(export_name = "sr_args_seed")]
pub extern "C" fn sr_args_seed(ptr: *const u8, len: u32) -> i32 {
    let bytes = bytes_from_raw(ptr, len as usize);
    let mut argv = Vec::new();
    let mut start = 0usize;
    for (i, b) in bytes.iter().enumerate() {
        if *b == 0 {
            if i > start {
                argv.push(OsString::from(
                    String::from_utf8_lossy(&bytes[start..i]).into_owned(),
                ));
            }
            start = i + 1;
        }
    }
    if start < bytes.len() {
        argv.push(OsString::from(
            String::from_utf8_lossy(&bytes[start..]).into_owned(),
        ));
    }
    let mut args = ARGS.lock().unwrap_or_else(|e| e.into_inner());
    *args = argv;
    0
}

/// Seed one environment variable.
#[unsafe(export_name = "sr_env_seed")]
pub extern "C" fn sr_env_seed(kp: *const u8, klen: u32, vp: *const u8, vlen: u32) -> i32 {
    let key = os_from_raw(kp, klen as usize);
    let val = os_from_raw(vp, vlen as usize);
    let mut env = ENV.lock().unwrap_or_else(|e| e.into_inner());
    for entry in env.iter_mut() {
        if entry.0 == key {
            entry.1 = val;
            return 0;
        }
    }
    env.push((key, val));
    0
}

/// Seed the current working directory (raw string; not validated).
#[unsafe(export_name = "sr_env_cwd")]
pub extern "C" fn sr_env_cwd(p: *const u8, plen: u32) -> i32 {
    set_cwd_str(os_from_raw(p, plen as usize));
    0
}

// ---------------------------------------------------------------------------
// Scratch transfer buffer for JS -> Rust seeding (heap backed)
// ---------------------------------------------------------------------------

/// Allocate scratch space the JS side can write bytes into before calling a
/// seeding export. Backed by the global allocator (which grows linear memory).
#[unsafe(export_name = "sr_seed_alloc")]
pub extern "C" fn sr_seed_alloc(len: u32) -> *mut u8 {
    unsafe { crate::alloc::alloc(crate::alloc::Layout::from_size_align(len as usize, 16).unwrap()) }
}

/// Free a scratch/dump buffer previously returned by sr_seed_alloc/sr_vfs_dump.
/// `size` must match what was allocated (4-byte length prefix + payload for dump).
#[unsafe(export_name = "sr_seed_free")]
pub extern "C" fn sr_seed_free(ptr: *mut u8, size: u32) {
    unsafe {
        crate::alloc::dealloc(
            ptr,
            crate::alloc::Layout::from_size_align(size as usize, 16).unwrap(),
        )
    }
}

// ---------------------------------------------------------------------------
// Threads: slot table + pools + worker bootstrap exports
// ---------------------------------------------------------------------------

pub const MAX_THREADS: usize = 32;
pub const WORKER_STACK_SIZE: usize = 1 << 20; // 1 MiB per worker (cheap default)
pub const TLS_BLOCK_SIZE: usize = 1 << 16; // 64 KiB per worker

const SLOT_FREE: u32 = 0;
const SLOT_RUNNING: u32 = 1;
const SLOT_EXITED: u32 = 2;

pub struct Slot {
    pub state: AtomicU32,
    pub init: AtomicUsize,
    // SR_WASM_PATCH: engine threads ask for 8 MiB (GAME_THREAD_STACK_BYTES) —
    // the 1 MiB pool slot cannot hold them, and a wasm stack check never fires
    // for workers (sp would have to smash every static below it first). So a
    // thread whose requested stack exceeds the slot gets a heap-backed block,
    // freed by `join_thread`. Both fields are 0 for pool-backed threads.
    pub stack_base: AtomicUsize,
    pub stack_size: AtomicUsize,
}

static SLOTS: [Slot; MAX_THREADS] = {
    #[allow(clippy::declare_interior_mutable_const)]
    const SLOT: Slot = Slot {
        state: AtomicU32::new(SLOT_FREE),
        init: AtomicUsize::new(0),
        stack_base: AtomicUsize::new(0),
        stack_size: AtomicUsize::new(0),
    };
    [SLOT; MAX_THREADS]
};

#[repr(align(16))]
struct Aligned([u8; MAX_THREADS * WORKER_STACK_SIZE]);

#[repr(align(16))]
struct AlignedTls([u8; MAX_THREADS * TLS_BLOCK_SIZE]);

static STACK_POOL: Aligned = Aligned([0; MAX_THREADS * WORKER_STACK_SIZE]);
static TLS_POOL: AlignedTls = AlignedTls([0; MAX_THREADS * TLS_BLOCK_SIZE]);
static TLS_BUMP: AtomicUsize = AtomicUsize::new(0);

crate::thread_local! {
    static CURRENT_TID: crate::cell::Cell<u32> = crate::cell::Cell::new(0);
}

pub fn current_tid() -> u32 {
    CURRENT_TID.with(|c| c.get())
}

/// Spawn a thread: claim a slot, stash the boxed init, ask the host to start a
/// Worker that will call `sr_thread_entry(tid)`.
// SR_WASM_PATCH: raw stdout trace for spawn/fs liveness (std has no log facade).
pub(crate) fn spawn_trace(msg: &str) {
    host_write(1, msg.as_bytes());
}

pub fn spawn_thread(stack: usize, init: Box<crate::thread::ThreadInit>) -> io::Result<u32> {
    spawn_trace("[wasm-std] spawn_thread enter\n");
    // SR_WASM_PATCH: honor the caller's stack size. Threads asking for more
    // than a pool slot get a dedicated heap block (freed at join); the global
    // allocator is thread-safe (dlmalloc behind a global lock under atomics).
    let heap = if stack > WORKER_STACK_SIZE {
        unsafe {
            crate::alloc::alloc(crate::alloc::Layout::from_size_align(stack, 16).unwrap())
        }
    } else {
        crate::ptr::null_mut()
    };
    if stack > WORKER_STACK_SIZE {
        spawn_trace("[wasm-std] stack heap alloc ok\n");
    }
    if stack > WORKER_STACK_SIZE && heap.is_null() {
        // SR_WASM_PATCH: a specific reason beats the bare platform-unsupported
        // error: the crash report can tell a memory-starved device (stack
        // alloc refused) from a host refusal.
        return Err(io::Error::new(
            io::ErrorKind::OutOfMemory,
            format!("wasm: thread stack alloc failed ({} KiB)", stack / 1024),
        ));
    }
    for i in 0..MAX_THREADS {
        if SLOTS[i].state.compare_exchange(SLOT_FREE, SLOT_RUNNING, Ordering::AcqRel, Ordering::Acquire).is_ok() {
            SLOTS[i].init.store(Box::into_raw(init) as usize, Ordering::Release);
            SLOTS[i].stack_base.store(heap as usize, Ordering::Release);
            SLOTS[i].stack_size.store(if heap.is_null() { 0 } else { stack }, Ordering::Release);
            let tid = (i + 1) as u32;
            spawn_trace("[wasm-std] slot claimed, host handshake next\n");
            let r = unsafe { sr_thread_spawn(tid) };
            spawn_trace("[wasm-std] host handshake returned\n");
            if r == 0 {
                return Ok(tid);
            }
            if !heap.is_null() {
                unsafe {
                    crate::alloc::dealloc(
                        heap,
                        crate::alloc::Layout::from_size_align(stack, 16).unwrap(),
                    )
                }
            }
            SLOTS[i].init.store(0, Ordering::Release);
            SLOTS[i].stack_base.store(0, Ordering::Release);
            SLOTS[i].stack_size.store(0, Ordering::Release);
            SLOTS[i].state.store(SLOT_FREE, Ordering::Release);
            // SR_WASM_PATCH: carry the host's refusal reason (tid and return
            // code) so the crash report names the case.
            return Err(io::Error::new(
                io::ErrorKind::Unsupported,
                format!("wasm: host refused worker spawn (tid={tid}, r={r})"),
            ));
        }
    }
    if !heap.is_null() {
        unsafe {
            crate::alloc::dealloc(heap, crate::alloc::Layout::from_size_align(stack, 16).unwrap())
        }
    }
    // SR_WASM_PATCH: name the case (the slot table is 32 entries; reaching it
    // means leaked slots, not a memory-starved device).
    Err(io::Error::new(
        io::ErrorKind::OutOfMemory,
        "wasm: thread slot table exhausted",
    ))
}

/// Worker entry point. The JS worker must have set `__stack_pointer` and run
/// `__wasm_init_tls` for this worker's TLS block before calling this.
#[unsafe(export_name = "sr_thread_entry")]
pub extern "C" fn sr_thread_entry(tid: u32) {
    if tid == 0 || tid as usize > MAX_THREADS {
        return;
    }
    CURRENT_TID.with(|c| c.set(tid));
    let p = SLOTS[tid as usize - 1].init.swap(0, Ordering::AcqRel) as *mut crate::thread::ThreadInit;
    if p.is_null() {
        return;
    }
    let init = unsafe { Box::from_raw(p) };
    let f = init.init();
    f();
    SLOTS[tid as usize - 1].state.store(SLOT_EXITED, Ordering::Release);
}

/// Block until the given thread has exited, then recycle its slot.
pub fn join_thread(tid: u32) {
    if tid == 0 || tid as usize > MAX_THREADS {
        return;
    }
    let slot = &SLOTS[tid as usize - 1];
    loop {
        match slot.state.load(Ordering::Acquire) {
            SLOT_EXITED => {
                // SR_WASM_PATCH: release a heap-backed stack (see spawn_thread).
                let base = slot.stack_base.swap(0, Ordering::AcqRel) as *mut u8;
                let size = slot.stack_size.swap(0, Ordering::AcqRel);
                if !base.is_null() && size != 0 {
                    unsafe {
                        crate::alloc::dealloc(
                            base,
                            crate::alloc::Layout::from_size_align(size, 16).unwrap(),
                        )
                    }
                }
                slot.state.store(SLOT_FREE, Ordering::Release);
                return;
            }
            SLOT_RUNNING => {
                // SR_WASM_PATCH: browsers forbid Atomics.wait on the main
                // thread (tid 0) -- spin-poll instead. Workers keep the real
                // atomic wait (20ms poll).
                if current_tid() == 0 {
                    #[cfg(target_arch = "wasm32")]
                    core::hint::spin_loop();
                    continue;
                }
                #[cfg(target_arch = "wasm32")]
                unsafe {
                    core::arch::wasm32::memory_atomic_wait32(
                        slot.state.as_ptr().cast::<i32>(),
                        SLOT_RUNNING as i32,
                        20_000_000, // 20ms poll
                    );
                }
            }
            _ => return,
        }
    }
}

/// Per-thread stack pool base (slot i uses [base + i*size, base + (i+1)*size)).
#[unsafe(export_name = "sr_stack_base")]
pub extern "C" fn sr_stack_base() -> *mut u8 {
    core::ptr::addr_of!(STACK_POOL.0) as *mut u8
}

#[unsafe(export_name = "sr_stack_size")]
pub extern "C" fn sr_stack_size() -> u32 {
    WORKER_STACK_SIZE as u32
}

/// SR_WASM_PATCH: the stack TOP for worker `tid` -- its heap-backed block when
/// the spawn asked for more than a pool slot, else the TOP of pool slot
/// (tid-1): `pool_base + tid * WORKER_STACK_SIZE`. The stack grows DOWN, so a
/// slot's top is its thread's starting sp. (The historical JS formula
/// `base + (tid-1)*size` started tid 1 AT the pool's first byte, so its frames
/// grew straight into the rodata/statics below the pool -- corrupted panic
/// locations, "fatal runtime error" strings in dumps, phantom crashes.)
#[unsafe(export_name = "sr_thread_stack")]
pub extern "C" fn sr_thread_stack(tid: u32) -> *mut u8 {
    if tid == 0 || tid as usize > MAX_THREADS {
        return core::ptr::null_mut();
    }
    let slot = &SLOTS[tid as usize - 1];
    let base = slot.stack_base.load(Ordering::Acquire) as usize;
    let size = slot.stack_size.load(Ordering::Acquire);
    if base != 0 && size != 0 {
        (base + size) as *mut u8
    } else {
        unsafe { (core::ptr::addr_of!(STACK_POOL.0) as *mut u8).add(tid as usize * WORKER_STACK_SIZE) }
    }
}

/// Allocate a TLS block for a worker (JS then runs `__wasm_init_tls(ptr)`).
#[unsafe(export_name = "sr_tls_alloc")]
pub extern "C" fn sr_tls_alloc(size: u32) -> *mut u8 {
    if size as usize > TLS_BLOCK_SIZE {
        return crate::ptr::null_mut();
    }
    let off = TLS_BUMP.fetch_add(size as usize, Ordering::AcqRel);
    if off + size as usize > TLS_POOL.0.len() {
        return crate::ptr::null_mut();
    }
    unsafe { (core::ptr::addr_of!(TLS_POOL.0) as *mut u8).add(off) }
}

/// SR_WASM_PATCH: per-slot TLS. The legacy bump above never recycled, so the
/// 2 MiB pool capped the process at 2 MiB / __tls_size spawns for its whole
/// lifetime: on the web the pool ran dry mid-session, the next worker died
/// before `sr_thread_entry`, its slot stayed RUNNING forever and every joiner
/// hung silently. A slot's region is free again once its thread has exited —
/// slots only recycle through `join_thread`, which requires SLOT_EXITED — so
/// worker `tid` can own `TLS_POOL[(tid-1) * TLS_BLOCK_SIZE]` outright.
#[unsafe(export_name = "sr_tls_alloc_for")]
pub extern "C" fn sr_tls_alloc_for(tid: u32, size: u32) -> *mut u8 {
    if tid == 0 || tid as usize > MAX_THREADS || size as usize > TLS_BLOCK_SIZE {
        return crate::ptr::null_mut();
    }
    unsafe {
        (core::ptr::addr_of!(TLS_POOL.0) as *mut u8).add((tid as usize - 1) * TLS_BLOCK_SIZE)
    }
}

pub fn yield_now() {
    // SR_WASM_PATCH: browsers forbid Atomics.wait on the main thread (even
    // with a zero timeout). Main thread: a pure spin hint. Workers: the
    // zero-timeout wait (a no-op that still reaches the scheduler).
    if current_tid() == 0 {
        #[cfg(target_arch = "wasm32")]
        core::hint::spin_loop();
        return;
    }
    #[cfg(target_arch = "wasm32")]
    unsafe {
        let mut x: u32 = 0;
        core::arch::wasm32::memory_atomic_wait32(&mut x as *mut u32 as *mut i32, 1, 0);
    }
    #[cfg(not(target_arch = "wasm32"))]
    {}
}

pub fn available_parallelism() -> io::Result<NonZero<usize>> {
    if let Some(v) = getenv(crate::ffi::OsStr::new("SR_PARALLELISM")) {
        if let Ok(n) = v.to_string_lossy().trim().parse::<usize>() {
            if let Some(nz) = NonZero::new(n.max(1)) {
                return Ok(nz);
            }
        }
    }
    NonZero::new(4).ok_or_else(|| io::Error::UNKNOWN_THREAD_COUNT)
}

pub fn current_os_id() -> Option<u64> {
    Some(current_tid() as u64)
}

pub fn set_name(_name: &crate::ffi::CStr) {}
