//! Statically linked built-in mods for the wasm32 web client, passed to
//! [`sunrise_game::main_with`] from the `sunrise-client` binary.
//!
//! The browser has no dynamic loader: downloaded native code mods (`.so`/`.dll`)
//! can never load there, and `native_libraries_wasm` returns an empty set for
//! them. What CAN load is code compiled into the binary itself — the engine's
//! built-in mod channel. This crate is the web counterpart of
//! `sunrise-official`'s generated `BUILTINS` table (build.rs → `OUT_DIR`): every
//! entry here is a mod's typed-API source pre-compiled into the wasm blob
//! ("AOT"), subject to the same manifest rules (`builtin = true`, `side`,
//! `default_enabled`) and the same user switches (`sunrise-mods.txt`
//! `mod.<id>:true/false`, the title screen's Mods page) as desktop built-ins.
//!
//! Adding a mod to the web build means adding its crate here and re-running the
//! wasm CI: the binary is the distribution format, so "install" happens at
//! compile time, ahead of every play session.

use sunrise_mod_host::BuiltInMod;

/// Built-ins compiled into the wasm client: enabled/disabled like native mods,
/// listed on the Mods page, never downloaded.
pub static BUILTINS: &[BuiltInMod] = &[
    BuiltInMod {
        manifest_toml: ::sunrise_inventory::MANIFEST_TOML,
        hooks: ::sunrise_inventory::mod_hooks,
    },
    BuiltInMod {
        manifest_toml: ::jei::MANIFEST_TOML,
        hooks: ::jei::mod_hooks,
    },
    BuiltInMod {
        manifest_toml: ::sunrise_video_plus::MANIFEST_TOML,
        hooks: ::sunrise_video_plus::mod_hooks,
    },
];
