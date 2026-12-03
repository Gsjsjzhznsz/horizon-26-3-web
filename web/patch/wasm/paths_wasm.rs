//! Paths/cwd for wasm32-unknown-unknown (SR_WASM_PATCH).
//! cwd lives in the host-seeded env table; chdir validates through the VFS.

use crate::ffi::{OsStr, OsString};
use crate::path::{self, Path, PathBuf};
use crate::sys::pal::wasm::{abi, vfs};
use crate::{fmt, io};

pub fn getcwd() -> io::Result<PathBuf> {
    Ok(PathBuf::from(abi::getcwd()))
}

pub fn chdir(p: &path::Path) -> io::Result<()> {
    vfs::validate_dir(p)?;
    abi::set_cwd_str(p.as_os_str().to_os_string());
    Ok(())
}

pub struct SplitPaths<'a> {
    inner: crate::vec::IntoIter<PathBuf>,
    _marker: crate::marker::PhantomData<&'a OsStr>,
}

pub struct SplitPathsRef<'a> {
    inner: crate::vec::IntoIter<&'a Path>,
}

pub fn split_paths(unparsed: &OsStr) -> SplitPaths<'_> {
    let items: Vec<PathBuf> = unparsed
        .to_string_lossy()
        .split(':')
        .map(PathBuf::from)
        .collect();
    SplitPaths { inner: items.into_iter(), _marker: crate::marker::PhantomData }
}

pub fn split_paths_ref(_unparsed: &OsStr) -> Option<SplitPathsRef<'_>> {
    None
}

impl<'a> Iterator for SplitPaths<'a> {
    type Item = PathBuf;
    fn next(&mut self) -> Option<PathBuf> {
        self.inner.next()
    }
    fn size_hint(&self) -> (usize, Option<usize>) {
        self.inner.size_hint()
    }
}

impl<'a> Iterator for SplitPathsRef<'a> {
    type Item = &'a Path;
    fn next(&mut self) -> Option<&'a Path> {
        self.inner.next()
    }
    fn size_hint(&self) -> (usize, Option<usize>) {
        self.inner.size_hint()
    }
}

#[derive(Debug)]
pub struct JoinPathsError {
    kind: JoinPathsErrorKind,
}

#[derive(Debug)]
enum JoinPathsErrorKind {
    PathMustBeAbsolute,
    Replace,
}

pub fn join_paths<I, T>(paths: I) -> Result<OsString, JoinPathsError>
where
    I: Iterator<Item = T>,
    T: AsRef<OsStr>,
{
    let mut joined = String::new();
    for p in paths {
        let s = p.as_ref().to_string_lossy();
        if s.contains(':') {
            return Err(JoinPathsError { kind: JoinPathsErrorKind::Replace });
        }
        if !joined.is_empty() {
            joined.push(':');
        }
        joined.push_str(&s);
    }
    Ok(OsString::from(joined))
}

impl fmt::Display for JoinPathsError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self.kind {
            JoinPathsErrorKind::PathMustBeAbsolute => "a path must be absolute".fmt(f),
            JoinPathsErrorKind::Replace => "path segment contains separator (':')".fmt(f),
        }
    }
}

impl crate::error::Error for JoinPathsError {}

pub fn current_exe() -> io::Result<PathBuf> {
    Ok(PathBuf::from("/sunrise-client"))
}

pub fn temp_dir() -> PathBuf {
    PathBuf::from("/tmp")
}

pub fn home_dir() -> Option<PathBuf> {
    match abi::getenv(OsStr::new("HOME")) {
        Some(h) if !h.is_empty() => Some(PathBuf::from(h)),
        _ => Some(PathBuf::from("/home/player")),
    }
}
