//! System bindings for wasm32-unknown-unknown on the Sunrise JS host.
//!
//! SR_WASM_PATCH: this replaces the upstream "everything unsupported" wasm pal
//! with a real platform layer. The host (JS shell) provides a small `sr`
//! import module and drives threads (one Worker per wasm thread) plus the
//! shared-memory VFS seeding exports defined in `abi`/`vfs`.

#![deny(unsafe_op_in_unsafe_fn)]

pub(crate) mod abi;
pub use abi::*;
pub(crate) mod vfs;
