//! Environment variables for wasm32-unknown-unknown (SR_WASM_PATCH).
//! Seeded by the JS shell via `sr_env_seed`; mutable at runtime.

use crate::ffi::{OsStr, OsString};
use crate::{fmt, io};
use crate::sys::pal::wasm::abi;

pub struct Env {
    inner: crate::vec::IntoIter<(OsString, OsString)>,
}

impl fmt::Debug for Env {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_list().entries(self.inner.as_slice()).finish()
    }
}

impl Iterator for Env {
    type Item = (OsString, OsString);
    fn next(&mut self) -> Option<(OsString, OsString)> {
        self.inner.next()
    }
}

pub fn env() -> Env {
    Env { inner: abi::env_snapshot().into_iter() }
}

pub fn getenv(k: &OsStr) -> Option<OsString> {
    abi::getenv(k)
}

pub unsafe fn setenv(k: &OsStr, v: &OsStr) -> io::Result<()> {
    abi::setenv(k, v)
}

pub unsafe fn unsetenv(k: &OsStr) -> io::Result<()> {
    abi::unsetenv(k)
}
