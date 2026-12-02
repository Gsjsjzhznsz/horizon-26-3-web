//! A `cap-std` stand-in for the wasm32 browser build (`sunrise`'s mod-package,
//! world and gameplay-common paths). The real `cap-std` is capability-based:
//! every handle is an open descriptor. The browser's patched std exposes a VFS
//! rooted in shared memory with no descriptor semantics to carry, so this
//! crate re-implements the slice of `cap-std`'s API the game uses on top of
//! `std::fs` paths (`Dir` holds a `PathBuf`; "no-follow" opens are approximated
//! by a symlink check, which the VFS has no race for).
//!
//! Only compiled for `target_arch = "wasm32"`; every consumer aliases it per
//! target (`use cap_std_wasm as cap_std`) and native builds keep upstream
//! `cap-std` untouched.
#![forbid(unsafe_code)]
#![allow(clippy::needless_pass_by_value)]

use std::ffi::OsString;
use std::io;
use std::path::{Path, PathBuf};

pub mod fs;
pub mod path;

pub use path::{Path as StdPath, PathBuf as StdPathBuf};

/// Proof that ambient access was granted. `cap-std` requires one for
/// `open_ambient_dir`; the browser build grants it implicitly.
#[derive(Clone, Copy, Debug)]
pub struct AmbientAuthority {
    _private: (),
}

/// The authority token every ambient open must pass.
pub fn ambient_authority() -> AmbientAuthority {
    AmbientAuthority { _private: () }
}

/// A stable in-process inode stand-in for the VFS, which reports none: hashed
/// from the path, so one path keeps one identity for a process's lifetime.
pub(crate) fn vfs_ino(path: &Path) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    path.hash(&mut hasher);
    hasher.finish()
}
