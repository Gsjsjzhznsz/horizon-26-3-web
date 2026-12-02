//! The `cap-std::fs` surface the wasm build uses, on `std::fs`.
use super::{AmbientAuthority, vfs_ino};
use std::ffi::OsString;
use std::fs;
use std::io;
use std::io::{Read, Seek, Write};
use std::path::{Path, PathBuf};

/// A directory handle: `cap-std`'s descriptor-bound `Dir` as its path.
#[derive(Clone, Debug)]
pub struct Dir {
    path: PathBuf,
}

/// A file handle wrapping a `std::fs::File`.
#[derive(Debug)]
pub struct File {
    file: fs::File,
}

/// An open-options builder mirroring `cap-std::fs::OpenOptions`. `follow` is
/// a public field so `cap-fs-ext-wasm`'s `OpenOptionsFollowExt` (a trait from
/// another crate) can set it; `new` and `Default` start at "follow".
#[derive(Clone, Debug)]
pub struct OpenOptions {
    options: fs::OpenOptions,
    pub follow: bool,
}

impl Default for OpenOptions {
    fn default() -> Self {
        Self::new()
    }
}

/// A directory-entry builder mirroring `cap-std::fs::DirBuilder`.
// The patched wasm std's `DirBuilder` is a stateless unit struct without `Clone`/`Default`,
// so both are implemented by rebuilding it: cloning loses nothing.
#[derive(Debug)]
pub struct DirBuilder {
    builder: fs::DirBuilder,
}

impl Clone for DirBuilder {
    fn clone(&self) -> Self {
        Self { builder: fs::DirBuilder::new() }
    }
}

impl Default for DirBuilder {
    fn default() -> Self {
        Self { builder: fs::DirBuilder::new() }
    }
}

/// Metadata with a stable in-process identity for paths (`File`-derived
/// metadata reports 0: no volume identity exists to recover from a handle).
#[derive(Clone, Debug)]
pub struct Metadata {
    meta: fs::Metadata,
    ino: u64,
}

/// A directory entry with its parent's path for identity and opens.
#[derive(Debug)]
pub struct DirEntry {
    parent: PathBuf,
    entry: fs::DirEntry,
}

/// The iterator `Dir::entries` returns.
#[derive(Debug)]
pub struct Entries {
    parent: PathBuf,
    inner: fs::ReadDir,
}

/// Platform-specific open-option extensions (`mode`, `custom_flags`,
/// `access_mode`, `share_mode`). The VFS keeps none of them; accepted as no-ops
/// so the shared call sites stay un-gated.
pub trait OpenOptionsExt {
    fn mode(&mut self, mode: u32) -> &mut Self;
    fn custom_flags(&mut self, flags: i32) -> &mut Self;
    fn access_mode(&mut self, access_mode: u32) -> &mut Self;
    fn share_mode(&mut self, share_mode: u32) -> &mut Self;
}

impl OpenOptionsExt for OpenOptions {
    fn mode(&mut self, _mode: u32) -> &mut Self {
        self
    }
    fn custom_flags(&mut self, _flags: i32) -> &mut Self {
        self
    }
    fn access_mode(&mut self, _access_mode: u32) -> &mut Self {
        self
    }
    fn share_mode(&mut self, _share_mode: u32) -> &mut Self {
        self
    }
}

/// Platform-specific directory-builder extensions. Accepted as a no-op.
pub trait DirBuilderExt {
    fn mode(&mut self, mode: u32) -> &mut Self;
}

impl DirBuilderExt for DirBuilder {
    fn mode(&mut self, _mode: u32) -> &mut Self {
        self
    }
}

/// The metadata extensions the game's code reads (`cap-std` re-exports the
/// unix ones there; the VFS reports none, so identity comes from the path).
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
        self.ino
    }
    fn nlink(&self) -> u64 {
        1
    }
}

fn io_unsupported() -> io::Error {
    io::Error::from(io::ErrorKind::Unsupported)
}

fn ensure_no_symlink_leaf(path: &Path) -> io::Result<()> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.file_type().is_symlink() => Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "refusing to follow a symlink leaf (cap-std-wasm no-follow)",
        )),
        Ok(_) => Ok(()),
        Err(error) => Err(error),
    }
}

impl Dir {
    /// Opens a directory by ambient path.
    pub fn open_ambient_dir(path: impl AsRef<Path>, _authority: AmbientAuthority) -> io::Result<Self> {
        let path = path.as_ref();
        let meta = fs::metadata(path)?;
        if !meta.is_dir() {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "not a directory"));
        }
        Ok(Self {
            path: path.to_path_buf(),
        })
    }

    /// The directory's own path (an extension; the wasm identity model needs it).
    pub fn path(&self) -> &Path {
        &self.path
    }

    /// `Dir::from_std_file` cannot recover a path from a descriptor: the VFS
    /// has none to report. The wasm code paths route around this (the
    /// `retained` chains pass `Dir` through directly); a stray call fails here.
    pub fn from_std_file(_file: fs::File) -> io::Result<Self> {
        Err(io_unsupported())
    }

    /// Turns this directory into a `std::fs::File` (opened for reading).
    pub fn into_std_file(self) -> io::Result<fs::File> {
        fs::File::open(&self.path)
    }

    pub fn open(&self, path: impl AsRef<Path>) -> io::Result<File> {
        let mut options = OpenOptions::new();
        options.read(true);
        self.open_with(path, &options)
    }

    pub fn open_with(&self, path: impl AsRef<Path>, options: &OpenOptions) -> io::Result<File> {
        let path = self.path.join(path.as_ref());
        if !options.follow {
            ensure_no_symlink_leaf(&path)?;
        }
        options.options.open(&path).map(|file| File { file })
    }

    pub fn create(&self, path: impl AsRef<Path>) -> io::Result<File> {
        let mut options = OpenOptions::new();
        options.write(true).create(true).truncate(true);
        self.open_with(path, &options)
    }

    pub fn open_dir(&self, path: impl AsRef<Path>) -> io::Result<Dir> {
        Dir::open_ambient_dir(self.path.join(path.as_ref()), super::ambient_authority())
    }

    pub fn create_dir(&self, path: impl AsRef<Path>) -> io::Result<()> {
        fs::create_dir(self.path.join(path.as_ref()))
    }

    pub fn create_dir_all(&self, path: impl AsRef<Path>) -> io::Result<()> {
        fs::create_dir_all(self.path.join(path.as_ref()))
    }

    pub fn create_dir_with(
        &self,
        path: impl AsRef<Path>,
        builder: &DirBuilder,
    ) -> io::Result<()> {
        builder.builder.create(self.path.join(path.as_ref()))
    }

    pub fn exists(&self, path: impl AsRef<Path>) -> bool {
        self.path.join(path.as_ref()).exists()
    }

    pub fn remove_file(&self, path: impl AsRef<Path>) -> io::Result<()> {
        fs::remove_file(self.path.join(path.as_ref()))
    }

    pub fn remove_dir(&self, path: impl AsRef<Path>) -> io::Result<()> {
        fs::remove_dir(self.path.join(path.as_ref()))
    }

    pub fn remove_dir_all(&self, path: impl AsRef<Path>) -> io::Result<()> {
        fs::remove_dir_all(self.path.join(path.as_ref()))
    }

    /// The three-argument cross-directory rename (`cap-std`'s form; std's
    /// two-path rename under the hood).
    pub fn rename(
        &self,
        from_path: impl AsRef<Path>,
        to_dir: &Dir,
        to_path: impl AsRef<Path>,
    ) -> io::Result<()> {
        fs::rename(self.path.join(from_path.as_ref()), to_dir.path.join(to_path.as_ref()))
    }

    pub fn metadata(&self, path: impl AsRef<Path>) -> io::Result<Metadata> {
        let path = self.path.join(path.as_ref());
        fs::metadata(&path).map(|meta| Metadata {
            meta,
            ino: vfs_ino(&path),
        })
    }

    pub fn symlink_metadata(&self, path: impl AsRef<Path>) -> io::Result<Metadata> {
        let path = self.path.join(path.as_ref());
        fs::symlink_metadata(&path).map(|meta| Metadata {
            meta,
            ino: vfs_ino(&path),
        })
    }

    pub fn dir_metadata(&self) -> io::Result<Metadata> {
        fs::metadata(&self.path).map(|meta| Metadata {
            meta,
            ino: vfs_ino(&self.path),
        })
    }

    pub fn entries(&self) -> io::Result<Entries> {
        Ok(Entries {
            parent: self.path.clone(),
            inner: fs::read_dir(&self.path)?,
        })
    }

    pub fn read(&self, path: impl AsRef<Path>) -> io::Result<Vec<u8>> {
        fs::read(self.path.join(path.as_ref()))
    }

    pub fn write(&self, path: impl AsRef<Path>, contents: &[u8]) -> io::Result<()> {
        fs::write(self.path.join(path.as_ref()), contents)
    }

    pub fn try_clone(&self) -> io::Result<Self> {
        Ok(self.clone())
    }

    pub fn canonicalize(&self, path: impl AsRef<Path>) -> io::Result<PathBuf> {
        self.path.join(path.as_ref()).canonicalize()
    }
}

impl File {
    /// Wraps a `std::fs::File` (infallible, like `cap-std`'s).
    pub fn from_std(file: fs::File) -> Self {
        Self { file }
    }

    pub fn into_std(self) -> fs::File {
        self.file
    }

    pub fn try_clone(&self) -> io::Result<Self> {
        self.file.try_clone().map(|file| File { file })
    }

    pub fn metadata(&self) -> io::Result<Metadata> {
        self.file.metadata().map(|meta| Metadata { meta, ino: 0 })
    }

    pub fn set_len(&self, size: u64) -> io::Result<()> {
        self.file.set_len(size)
    }

    pub fn sync_all(&self) -> io::Result<()> {
        self.file.sync_all()
    }

    pub fn sync_data(&self) -> io::Result<()> {
        self.file.sync_data()
    }
}

impl Read for File {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        self.file.read(buf)
    }
}

impl Write for File {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.file.write(buf)
    }
    fn flush(&mut self) -> io::Result<()> {
        self.file.flush()
    }
}

impl Seek for File {
    fn seek(&mut self, pos: io::SeekFrom) -> io::Result<u64> {
        self.file.seek(pos)
    }
}

impl Read for &File {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        (&self.file).read(buf)
    }
}

impl Write for &File {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        (&self.file).write(buf)
    }
    fn flush(&mut self) -> io::Result<()> {
        (&self.file).flush()
    }
}

impl Seek for &File {
    fn seek(&mut self, pos: io::SeekFrom) -> io::Result<u64> {
        (&self.file).seek(pos)
    }
}

impl OpenOptions {
    pub fn new() -> Self {
        Self {
            options: fs::OpenOptions::new(),
            follow: true,
        }
    }

    pub fn read(&mut self, value: bool) -> &mut Self {
        self.options.read(value);
        self
    }

    pub fn write(&mut self, value: bool) -> &mut Self {
        self.options.write(value);
        self
    }

    pub fn append(&mut self, value: bool) -> &mut Self {
        self.options.append(value);
        self
    }

    pub fn truncate(&mut self, value: bool) -> &mut Self {
        self.options.truncate(value);
        self
    }

    pub fn create(&mut self, value: bool) -> &mut Self {
        self.options.create(value);
        self
    }

    pub fn create_new(&mut self, value: bool) -> &mut Self {
        self.options.create_new(value);
        self
    }

    /// `cap-std`'s `OpenOptions::open(&Dir, path)`.
    pub fn open(&self, dir: &Dir, path: impl AsRef<Path>) -> io::Result<File> {
        dir.open_with(path, self)
    }
}

impl DirBuilder {
    pub fn new() -> Self {
        Self {
            builder: fs::DirBuilder::new(),
        }
    }

    pub fn recursive(&mut self, value: bool) -> &mut Self {
        self.builder.recursive(value);
        self
    }
}

impl Metadata {
    pub fn len(&self) -> u64 {
        self.meta.len()
    }

    pub fn is_dir(&self) -> bool {
        self.meta.is_dir()
    }

    pub fn is_file(&self) -> bool {
        self.meta.is_file()
    }

    pub fn is_symlink(&self) -> bool {
        self.meta.is_symlink()
    }

    pub fn file_type(&self) -> fs::FileType {
        self.meta.file_type()
    }

    pub fn permissions(&self) -> fs::Permissions {
        self.meta.permissions()
    }

    pub fn modified(&self) -> io::Result<std::time::SystemTime> {
        self.meta.modified()
    }

    pub fn created(&self) -> io::Result<std::time::SystemTime> {
        self.meta.created()
    }

    pub fn accessed(&self) -> io::Result<std::time::SystemTime> {
        self.meta.accessed()
    }
}

impl Iterator for Entries {
    type Item = io::Result<DirEntry>;

    fn next(&mut self) -> Option<Self::Item> {
        self.inner.next().map(|entry| {
            entry.map(|entry| DirEntry {
                parent: self.parent.clone(),
                entry,
            })
        })
    }
}

impl DirEntry {
    pub fn file_name(&self) -> OsString {
        self.entry.file_name()
    }

    pub fn path(&self) -> PathBuf {
        self.parent.join(self.entry.file_name())
    }

    pub fn metadata(&self) -> io::Result<Metadata> {
        self.entry.metadata().map(|meta| Metadata {
            meta,
            ino: vfs_ino(&self.path()),
        })
    }

    pub fn file_type(&self) -> io::Result<fs::FileType> {
        self.entry.file_type()
    }
}
