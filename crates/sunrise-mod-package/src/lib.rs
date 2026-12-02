//! Sunrise's mod files (`docs/modding/src/how-to/content-mods.md`): content mods (`.smod`: blocks, items, data and
//! assets, no code), modpacks and, with `index`, the mod registry's index. Code mods are
//! native (docs/modding/src/how-to/native-mods.md).
// wasm32: the std-backed shims in third_party answer these names for the whole
// crate; the registry crates are native-only (one dep key cannot span the two).
#[cfg(target_arch = "wasm32")]
extern crate cap_std_wasm as cap_std;
#[cfg(target_arch = "wasm32")]
extern crate cap_fs_ext_wasm as cap_fs_ext;

#[cfg(feature = "index")]
mod checkout;
pub mod content;
pub mod dependencies;
pub mod durable;
pub mod enabled;
pub mod extension_tags;
pub mod game_identity;
#[cfg(any(
    all(
        feature = "runtime-process",
        any(target_os = "linux", target_os = "macos", windows)
    ),
    feature = "runtime-web"
))]
pub mod holder;
pub mod icon;
#[cfg(feature = "index-read")]
pub mod index;
pub mod install_lock;
pub mod internals;
pub mod library_identity;
#[cfg(any(
    all(
        feature = "runtime-process",
        any(target_os = "linux", target_os = "macos", windows)
    ),
    feature = "runtime-web"
))]
pub mod local_control;
// runtime-web shares the no-follow lock-file opens: the module itself never
// locks (the wasm VFS has no second instance to exclude, and its patched std
// releases every file lock immediately), so it compiles unchanged there.
#[cfg(any(
    feature = "prebuilt",
    feature = "runtime-process",
    feature = "runtime-web"
))]
pub mod lock_file;
#[cfg(any(feature = "runtime-process", feature = "runtime-web"))]
pub mod locks;
pub mod manifest;
pub mod mixins_tool;
pub mod mod_list;
pub mod modpack;
pub mod native_route;
#[cfg(any(feature = "runtime-process", feature = "runtime-web"))]
pub mod output;
pub mod packages;
#[cfg(feature = "index")]
pub mod page;
pub mod runtime;
#[cfg(any(feature = "runtime-process", feature = "runtime-web"))]
pub mod runtime_leases;
#[cfg(feature = "sdk")]
pub mod sdk;
pub mod selection;

pub use content::Content;
pub use manifest::{Capability, Manifest, Package, find};
/// A build's surface (`surface.json`) and a mod's uses table: the SDK's records the fit test
/// compares.
#[cfg(feature = "prebuilt")]
pub use mod_surface;
/// The SDK's build-pinned data files and their common header.
pub use mod_surface::build_data;
