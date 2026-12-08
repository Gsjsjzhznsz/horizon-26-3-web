//! std::sys::fs for wasm32-unknown-unknown (SR_WASM_PATCH).
//! Thin facade over the shared-memory VFS in sys::pal::vfs.

#![deny(unsafe_op_in_unsafe_fn)]

use crate::ffi::OsString;
use crate::fmt;
use crate::fs::TryLockError;
use crate::hash::{Hash, Hasher};
use crate::io::{self, BorrowedCursor, IoSlice, IoSliceMut, SeekFrom};
use crate::path::{Path, PathBuf};
pub use crate::sys::fs::common::{Dir, ExtraHomeDirs, ExtraMediaDirs};
use crate::sys::pal::wasm::vfs;
use crate::sys::time::SystemTime;

pub struct File {
    fd: u32,
}

pub struct FileAttr {
    size: u64,
    kind: FileType,
    perm: FilePermissions,
    mtime: SystemTime,
}

pub struct ReadDir {
    inner: crate::vec::IntoIter<crate::result::Result<(PathBuf, OsString, vfs::Meta), io::Error>>,
}

pub struct DirEntry {
    path: PathBuf,
    name: OsString,
    meta: vfs::Meta,
}

#[derive(Clone, Debug, Default)]
pub struct OpenOptions {
    read: bool,
    write: bool,
    append: bool,
    truncate: bool,
    create: bool,
    create_new: bool,
}

#[derive(Copy, Clone, Debug, Default)]
pub struct FileTimes {}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct FilePermissions {
    mode: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct FileType {
    kind: u8, // 0 file, 1 dir, 2 symlink
}

#[derive(Debug)]
pub struct DirBuilder {
    _priv: (),
}

impl FileAttr {
    pub fn size(&self) -> u64 {
        self.size
    }

    pub fn perm(&self) -> FilePermissions {
        self.perm
    }

    pub fn file_type(&self) -> FileType {
        self.kind
    }

    pub fn modified(&self) -> io::Result<SystemTime> {
        Ok(self.mtime)
    }

    pub fn accessed(&self) -> io::Result<SystemTime> {
        Ok(self.mtime)
    }

    pub fn created(&self) -> io::Result<SystemTime> {
        Ok(self.mtime)
    }
}

impl Clone for FileAttr {
    fn clone(&self) -> FileAttr {
        FileAttr { size: self.size, kind: self.kind, perm: self.perm, mtime: self.mtime }
    }
}

impl fmt::Debug for ReadDir {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ReadDir").finish_non_exhaustive()
    }
}

impl FilePermissions {
    pub fn readonly(&self) -> bool {
        self.mode & 0o222 == 0
    }

    pub fn set_readonly(&mut self, readonly: bool) {
        if readonly {
            self.mode &= !0o222;
        } else {
            self.mode |= 0o644;
        }
    }
}

impl FileTimes {
    pub fn set_accessed(&mut self, _t: SystemTime) {}
    pub fn set_modified(&mut self, _t: SystemTime) {}
}

impl FileType {
    pub fn is_dir(&self) -> bool {
        self.kind == 1
    }

    pub fn is_file(&self) -> bool {
        self.kind == 0
    }

    pub fn is_symlink(&self) -> bool {
        self.kind == 2
    }
}

impl Iterator for ReadDir {
    type Item = io::Result<DirEntry>;

    fn next(&mut self) -> Option<io::Result<DirEntry>> {
        self.inner.next().map(|r| {
            r.map(|(path, name, meta)| DirEntry { path, name, meta })
        })
    }
}

impl DirEntry {
    pub fn path(&self) -> PathBuf {
        self.path.clone()
    }

    pub fn file_name(&self) -> OsString {
        self.name.clone()
    }

    pub fn metadata(&self) -> io::Result<FileAttr> {
        Ok(attr_from_meta(&self.meta))
    }

    pub fn file_type(&self) -> io::Result<FileType> {
        Ok(FileType { kind: if self.meta.is_dir { 1 } else { 0 } })
    }
}

fn attr_from_meta(m: &vfs::Meta) -> FileAttr {
    FileAttr {
        size: m.size,
        kind: FileType { kind: if m.is_dir { 1 } else { 0 } },
        perm: FilePermissions { mode: if m.writable { 0o644 } else { 0o444 } },
        mtime: unix_ms_to_system_time(m.mtime_ms),
    }
}

fn unix_ms_to_system_time(ms: u64) -> SystemTime {
    crate::sys::time::UNIX_EPOCH
        .checked_add_duration(&crate::time::Duration::from_millis(ms))
        .unwrap_or(crate::sys::time::UNIX_EPOCH)
}

impl OpenOptions {
    pub fn new() -> OpenOptions {
        OpenOptions::default()
    }

    pub fn read(&mut self, read: bool) {
        self.read = read;
    }
    pub fn write(&mut self, write: bool) {
        self.write = write;
    }
    pub fn append(&mut self, append: bool) {
        self.append = append;
    }
    pub fn truncate(&mut self, truncate: bool) {
        self.truncate = truncate;
    }
    pub fn create(&mut self, create: bool) {
        self.create = create;
    }
    pub fn create_new(&mut self, create_new: bool) {
        self.create_new = create_new;
    }
}

impl File {
    // SR_WASM_PATCH: round-15 stall diagnostics -- trace the first two opens
    // per thread so a hang inside the very first FS op names itself.
    crate::thread_local! {
        static OPEN_N: crate::cell::Cell<u32> = crate::cell::Cell::new(0);
    }
    pub fn open(p: &Path, opts: &OpenOptions) -> io::Result<File> {
        let n = Self::OPEN_N.with(|c| {
            let v = c.get() + 1;
            c.set(v);
            v
        });
        if n <= 2 {
            crate::sys::pal::wasm::abi::spawn_trace(&format!(
                "[wasm-fs] open enter n={n} {}\n",
                p.display()
            ));
        }
        let r = Self::open_inner(p, opts);
        if n <= 2 {
            match &r {
                Ok(_) => crate::sys::pal::wasm::abi::spawn_trace("[wasm-fs] open ok\n"),
                Err(e) => crate::sys::pal::wasm::abi::spawn_trace(&format!(
                    "[wasm-fs] open err {e}\n"
                )),
            }
        }
        r
    }
    fn open_inner(p: &Path, opts: &OpenOptions) -> io::Result<File> {
        let spec = vfs::OpenSpec {
            read: opts.read || (!opts.write && !opts.append),
            write: opts.write,
            append: opts.append,
            truncate: opts.truncate,
            create: opts.create,
            create_new: opts.create_new,
        };
        let fd = vfs::open(p, &spec)?;
        Ok(File { fd })
    }

    pub fn file_attr(&self) -> io::Result<FileAttr> {
        let m = vfs::fd_meta(self.fd)?;
        Ok(attr_from_meta(&m))
    }

    pub fn fsync(&self) -> io::Result<()> {
        Ok(())
    }

    pub fn datasync(&self) -> io::Result<()> {
        Ok(())
    }

    pub fn lock(&self) -> io::Result<()> {
        Ok(())
    }

    pub fn lock_shared(&self) -> io::Result<()> {
        Ok(())
    }

    pub fn try_lock(&self) -> Result<(), TryLockError> {
        Ok(())
    }

    pub fn try_lock_shared(&self) -> Result<(), TryLockError> {
        Ok(())
    }

    pub fn unlock(&self) -> io::Result<()> {
        Ok(())
    }

    pub fn truncate(&self, size: u64) -> io::Result<()> {
        vfs::truncate_len(self.fd, size)
    }

    pub fn read(&self, buf: &mut [u8]) -> io::Result<usize> {
        vfs::read(self.fd, buf)
    }

    pub fn read_vectored(&self, bufs: &mut [IoSliceMut<'_>]) -> io::Result<usize> {
        vfs::read_vectored(self.fd, bufs)
    }

    pub fn is_read_vectored(&self) -> bool {
        true
    }

    pub fn read_buf(&self, mut cursor: BorrowedCursor<'_, u8>) -> io::Result<()> {
        let mut tmp = vec![0u8; cursor.capacity()];
        let n = self.read(&mut tmp)?;
        cursor.append(&tmp[..n]);
        Ok(())
    }

    pub fn write(&self, buf: &[u8]) -> io::Result<usize> {
        vfs::write(self.fd, buf)
    }

    pub fn write_vectored(&self, bufs: &[IoSlice<'_>]) -> io::Result<usize> {
        vfs::write_vectored(self.fd, bufs)
    }

    pub fn is_write_vectored(&self) -> bool {
        true
    }

    pub fn flush(&self) -> io::Result<()> {
        Ok(())
    }

    pub fn seek(&self, pos: SeekFrom) -> io::Result<u64> {
        vfs::seek(self.fd, pos)
    }

    pub fn size(&self) -> Option<io::Result<u64>> {
        Some(self.file_attr().map(|a| a.size()))
    }

    pub fn tell(&self) -> io::Result<u64> {
        self.seek(SeekFrom::Current(0))
    }

    pub fn duplicate(&self) -> io::Result<File> {
        let fd = vfs::dup(self.fd)?;
        Ok(File { fd })
    }

    pub fn set_permissions(&self, _perm: FilePermissions) -> io::Result<()> {
        Ok(())
    }

    pub fn set_times(&self, _times: FileTimes) -> io::Result<()> {
        Ok(())
    }
}

impl Drop for File {
    fn drop(&mut self) {
        vfs::close(self.fd);
    }
}

impl fmt::Debug for File {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("File").field("fd", &self.fd).finish()
    }
}

impl DirBuilder {
    pub fn new() -> DirBuilder {
        DirBuilder { _priv: () }
    }

    pub fn mkdir(&self, p: &Path) -> io::Result<()> {
        vfs::mkdir(p)
    }
}

pub fn readdir(p: &Path) -> io::Result<ReadDir> {
    let items = vfs::list_dir(p)?;
    let base = vfs::canonicalize(p)?;
    let v: Vec<crate::result::Result<(PathBuf, OsString, vfs::Meta), io::Error>> = items
        .into_iter()
        .map(|(name, meta)| Ok((base.join(&name), name, meta)))
        .collect();
    Ok(ReadDir { inner: v.into_iter() })
}

pub fn unlink(p: &Path) -> io::Result<()> {
    vfs::unlink(p)
}

pub fn rename(old: &Path, new: &Path) -> io::Result<()> {
    vfs::rename(old, new, false)
}

pub fn rename_noreplace(old: &Path, new: &Path) -> io::Result<()> {
    vfs::rename(old, new, true)
}

pub fn set_perm(_p: &Path, _perm: FilePermissions) -> io::Result<()> {
    Ok(())
}

pub fn set_perm_nofollow(_p: &Path, _perm: FilePermissions) -> io::Result<()> {
    Ok(())
}

pub fn set_times(_p: &Path, _times: FileTimes) -> io::Result<()> {
    Ok(())
}

pub fn set_times_nofollow(_p: &Path, _times: FileTimes) -> io::Result<()> {
    Ok(())
}

pub fn rmdir(p: &Path) -> io::Result<()> {
    vfs::rmdir(p)
}

pub fn remove_dir_all(path: &Path) -> io::Result<()> {
    crate::sys::fs::common::remove_dir_all(path)
}

pub fn exists(path: &Path) -> io::Result<bool> {
    vfs::exists(path)
}

pub fn readlink(p: &Path) -> io::Result<PathBuf> {
    vfs::readlink(p)
}

pub fn symlink(original: &Path, link: &Path) -> io::Result<()> {
    vfs::symlink(original, link)
}

pub fn link(src: &Path, dst: &Path) -> io::Result<()> {
    vfs::hard_link(src, dst)
}

pub fn stat(p: &Path) -> io::Result<FileAttr> {
    let m = vfs::lookup_meta(p)?;
    Ok(attr_from_meta(&m))
}

pub fn lstat(p: &Path) -> io::Result<FileAttr> {
    stat(p)
}

pub fn canonicalize(p: &Path) -> io::Result<PathBuf> {
    vfs::canonicalize(p)
}

pub fn copy(from: &Path, to: &Path) -> io::Result<u64> {
    vfs::copy(from, to)
}
