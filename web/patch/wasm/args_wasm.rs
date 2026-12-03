//! Command line arguments for wasm32-unknown-unknown (SR_WASM_PATCH).
//! Seeded by the JS shell via `sr_args_seed`.

use crate::ffi::OsString;
use crate::fmt;
use crate::sys::pal::wasm::abi;

pub struct Args {
    inner: crate::vec::IntoIter<OsString>,
}

pub fn args() -> Args {
    Args { inner: abi::args_snapshot().into_iter() }
}

impl fmt::Debug for Args {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_list().entries(self.inner.as_slice()).finish()
    }
}

impl Iterator for Args {
    type Item = OsString;

    #[inline]
    fn next(&mut self) -> Option<OsString> {
        self.inner.next()
    }

    #[inline]
    fn size_hint(&self) -> (usize, Option<usize>) {
        self.inner.size_hint()
    }
}

impl DoubleEndedIterator for Args {
    #[inline]
    fn next_back(&mut self) -> Option<OsString> {
        self.inner.next_back()
    }
}

impl ExactSizeIterator for Args {
    #[inline]
    fn len(&self) -> usize {
        self.inner.len()
    }
}
