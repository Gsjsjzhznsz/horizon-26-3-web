//! The wasm32 loader: the browser has no dynamic loader, so native code mods
//! cannot load. Every load yields an empty set and the fixed-executable entry
//! does nothing; content mods (`sunrise-mod-package`) are unaffected.
use std::path::Path;

use mod_api::__private::native::NativeMod;

/// Commit used for the pinned SDK ABI; `dev` for a build that names none.
pub const GAME_BUILD_ID: &str = env!("SUNRISE_GAME_BUILD_ID");
/// Compiler release used for the pinned Rust ABI.
pub const RUSTC_VERSION: &str = env!("SUNRISE_RUSTC_VERSION");

/// The browser cannot load native code, so no library ever passes the loader
/// and the checked set is always empty.
pub fn load(_folder: &Path) -> Result<Vec<&'static NativeMod>, String> {
    Ok(Vec::new())
}

/// Same shape as the native loader: nothing loads, whatever the record or the
/// installed built-in libraries name.
pub fn load_with_builtins(
    _folder: &Path,
    _builtins: &[crate::BuiltInMod],
) -> Result<Vec<&'static NativeMod>, String> {
    Ok(Vec::new())
}

/// No-op on wasm32: the browser build enters the game through
/// `sunrise_game::main_with` and [`crate::main_with`] directly, never through
/// this fixed-executable native path. It exists only to keep the re-export
/// shape of [`crate::main`] unchanged.
pub fn main(_builtins: &[crate::BuiltInMod]) {}
