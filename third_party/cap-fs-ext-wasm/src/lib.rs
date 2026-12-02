//! The `cap-fs-ext` stand-in for the wasm32 browser build: the extension
//! traits the game's mod-package/world/gameplay-common code uses on
//! `cap-std-wasm` types. `no-follow` opens approximate `O_NOFOLLOW` with a
//! leaf symlink check (the VFS has no race to lose); metadata extensions
//! report constant device/link counts and the path-derived inode the shim's
//! identity model provides.
//!
//! Only compiled for `target_arch = "wasm32"`; native builds keep upstream
//! `cap-fs-ext` untouched.
#![forbid(unsafe_code)]

use cap_std_wasm::fs::{Dir, Metadata, OpenOptions};
use std::io;
use std::path::Path;

/// Whether an open follows a final symlink (`cap-fs-ext`'s enum).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FollowSymlinks {
    Yes,
    No,
}

/// Extension for `OpenOptions`: whether a final symlink leaf is followed.
/// std has no `O_NOFOLLOW` in its safe surface, so "No" is checked before the
/// open instead (the browser VFS cannot swap the leaf mid-open).
pub trait OpenOptionsFollowExt {
    fn follow(&mut self, follow: FollowSymlinks) -> &mut Self;
}

impl OpenOptionsFollowExt for OpenOptions {
    fn follow(&mut self, follow: FollowSymlinks) -> &mut Self {
        self.follow = matches!(follow, FollowSymlinks::Yes);
        self
    }
}

/// Extension for `Dir`: no-follow directory opens.
pub trait DirExt {
    /// Opens a subdirectory, refusing a symlink at the final component.
    fn open_dir_nofollow(&self, path: impl AsRef<Path>) -> io::Result<Dir>;
}

impl DirExt for Dir {
    fn open_dir_nofollow(&self, path: impl AsRef<Path>) -> io::Result<Dir> {
        let full = self.path().join(path.as_ref());
        match std::fs::symlink_metadata(&full) {
            Ok(meta) if meta.file_type().is_symlink() => Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "refusing to follow a symlink leaf (cap-fs-ext-wasm no-follow)",
            )),
            Ok(meta) if !meta.is_dir() => Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "entry is not a directory",
            )),
            Ok(_) => self.open_dir(path),
            Err(error) => Err(error),
        }
    }
}

/// Extension for `Metadata`: the identity fields `cap-std` re-exports from the
/// unix `MetadataExt`. The VFS reports none; `dev` is constant and `ino` comes
/// from the shim's path hash (0 for handle-derived metadata).
pub trait MetadataExt {
    fn dev(&self) -> u64;
    fn ino(&self) -> u64;
    fn nlink(&self) -> u64;
}

impl MetadataExt for Metadata {
    fn dev(&self) -> u64 {
        0
    }
    fn ino(&self) -> u64 {
        cap_std_wasm::fs::MetadataExt::ino(self)
    }
    fn nlink(&self) -> u64 {
        cap_std_wasm::fs::MetadataExt::nlink(self)
    }
}
