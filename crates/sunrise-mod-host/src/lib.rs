//! Installed mod code loading above the engine (docs/layers.md, #2534).
//! The platform prepares the engine, loads mods here, then makes one engine start call.
#![deny(unsafe_code)]

// wasm32: the browser has no dynamic loader, so the variant loads nothing and
// never names libloading/object. Native keeps the checked dynamic loader.
#[cfg_attr(target_arch = "wasm32", path = "native_libraries_wasm.rs")]
#[allow(unsafe_code)]
pub mod native_libraries;
pub use native_libraries::{GAME_BUILD_ID, RUSTC_VERSION, main};

mod builtins;
pub use builtins::BuiltInMod;

mod loading;
pub use loading::main_with;

mod mods_button;

#[cfg(target_arch = "wasm32")]
#[allow(unsafe_code)]
mod wasm_bridge;

#[cfg(test)]
#[allow(dead_code)]
#[path = "../build.rs"]
mod build_script;
