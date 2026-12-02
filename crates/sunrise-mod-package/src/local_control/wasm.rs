//! The wasm32 control-channel stand-in. The browser has no unix-domain sockets
//! and runs no separate holder process, so every endpoint fails at the transport
//! layer; the types keep `holder`'s call shapes (`connect`, `Endpoint::bind`,
//! `accept`, `Stream: Read + Write`) compiling unchanged. Nothing reaches here at
//! run time: the browser build never sets `SUNRISE_RUNTIME_HOLDER`/`_ENTRY` and
//! never spawns a holder.
use std::{
    io::{self, Read, Write},
    time::Instant,
};

use super::Marker;

fn unsupported() -> io::Error {
    io::Error::new(
        io::ErrorKind::Unsupported,
        "the browser build has no local control socket",
    )
}

/// A control stream that never carries bytes: every read fails `Unsupported` and
/// every write reports `Unsupported` after accepting nothing.
pub struct Stream {
    _private: (),
}

impl Stream {
    pub fn set_nonblocking(&self, _nonblocking: bool) -> io::Result<()> {
        Ok(())
    }
}

impl Read for Stream {
    fn read(&mut self, _buf: &mut [u8]) -> io::Result<usize> {
        Err(unsupported())
    }
}

impl Write for Stream {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        let _ = buf;
        Err(unsupported())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

/// A listening endpoint that never accepts: `accept` always fails `Unsupported`.
pub struct Endpoint {
    _private: (),
}

impl Endpoint {
    pub fn bind(_marker: &Marker) -> io::Result<Self> {
        Err(unsupported())
    }

    /// Accepts one authenticated-stream candidate within the deadline; unreachable
    /// on wasm (bind never succeeds).
    pub fn accept(&mut self, _deadline: Instant) -> io::Result<Stream> {
        Err(unsupported())
    }
}

/// Connects to the holder's control socket; the browser has none.
pub fn connect(_marker: &Marker, _deadline: Instant) -> io::Result<Stream> {
    Err(unsupported())
}
