//! Path types. `cap-std` ships its own no-`unsafe` `Path`; this stand-in
//! re-exports the std ones, which the VFS-backed `std::fs` round-trips through
//! everything here.
pub use std::path::{Path, PathBuf, Components, Component};
pub use std::ffi::{OsStr, OsString};
