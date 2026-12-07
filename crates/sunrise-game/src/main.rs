//! Sunrise: native Rust client for Minecraft Java Edition 26.3 gameplay.
#![forbid(unsafe_code)]

/// Identifies this executable as the game for launcher imports. `main` reads it so the
/// linker keeps it; it carries neither an API version nor a per-build id.
static GAME_IDENTITY: [u8; sunrise_mod_package::game_identity::MARK.len()] =
    sunrise_mod_package::game_identity::MARK;

fn main() {
    std::hint::black_box(&GAME_IDENTITY);
    // wasm32: the browser has no dynamic loader, so downloaded native code mods
    // can never load there (`native_libraries_wasm` yields an empty set). What
    // loads is code compiled into the binary: pass the web built-ins table —
    // AOT-compiled mods (web/wasm-builtins) — to the engine's built-in channel,
    // where the same manifest/enable rules as desktop built-ins apply.
    #[cfg(target_arch = "wasm32")]
    sunrise_game::main_with(sunrise_web_builtins::BUILTINS);
    #[cfg(not(target_arch = "wasm32"))]
    sunrise_game::main();
}
