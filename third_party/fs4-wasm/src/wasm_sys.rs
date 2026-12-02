//! wasm32 backend for fs4's volume-stats API: the browser VFS has no volume
//! metadata, so a constant, generous budget stands in for `statvfs` (the
//! sunrise call sites treat failures as "unknown", which a stub error also
//! satisfies; the constant keeps reports stable instead).
use crate::FsStats;
use std::io::Result;
use std::path::Path;

// 2^47 bytes (128 TiB) is far above any seeded VFS size and stays exact in f64.
const TOTAL: u64 = 140_737_488_355_328;
const FREE: u64 = TOTAL / 2;
const GRANULARITY: u64 = 4096;

pub fn statvfs(_path: impl AsRef<Path>) -> Result<FsStats> {
  Ok(FsStats {
    free_space: FREE,
    available_space: FREE,
    total_space: TOTAL,
    allocation_granularity: GRANULARITY,
  })
}
