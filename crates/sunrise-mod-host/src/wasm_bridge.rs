//! Browser-side dynamic WASM mod bridge (`wasm32` only).
//!
//! When the JS shell has linked one or more dynamic `.hmod` / `.smod` `mod.wasm`
//! modules via `sr-wasm-mods.js`, this bridge registers a lightweight synthetic
//! `ModEntry` after dependency/manifest resolution so real Sunrise lifecycle,
//! tick, viewport, input, and gameplay hooks are forwarded into the browser
//! WASM mod host (`sr` import module).

use mod_api::{
    ClientHost, ClientTickPostEvent, ComputeFovEvent, ExperienceOrbMergeEvent, Flow, HostSide,
    LevelTickPostEvent, ModEntry, MouseScrollingEvent, PickupXpEvent, PlayerLoggedInEvent,
    Registrar, RegistrationContext, ServerHost,
};

#[link(wasm_import_module = "sr")]
unsafe extern "C" {
    fn sr_wasm_mods_count() -> u32;
    fn sr_wasm_mods_notify_hook(hook_ptr: *const u8, hook_len: u32, arg0: i32, arg1: i32) -> i32;
    fn sr_wasm_mods_compute_fov(partial: f32, current_degrees: f32) -> f32;
}

#[inline]
fn notify_hook(name: &str, arg0: i32, arg1: i32) -> i32 {
    unsafe { sr_wasm_mods_notify_hook(name.as_ptr(), name.len() as u32, arg0, arg1) }
}

/// Synthetic `Hooks` implementation forwarding engine hooks to browser-linked
/// dynamic `.hmod` / `.smod` WASM guests.
struct WasmBridgeMod;

#[mod_api::__subscriptions]
impl mod_api::Hooks for WasmBridgeMod {
    fn register(&self, _registrar: &mut dyn Registrar, _ctx: &RegistrationContext) {
        let _ = notify_hook("register", 0, 0);
    }

    fn client_tick_post(&self, _host: &mut dyn ClientHost, _event: &mut ClientTickPostEvent) {
        let _ = notify_hook("client_tick_post", 0, 0);
    }

    fn level_tick_post(&self, host: HostSide<'_>, _event: &mut LevelTickPostEvent) {
        let is_server = i32::from(matches!(host, HostSide::Server(_)));
        let _ = notify_hook("level_tick_post", is_server, 0);
    }

    fn compute_fov(&self, _host: &dyn ClientHost, event: &mut ComputeFovEvent) {
        let next = unsafe { sr_wasm_mods_compute_fov(event.partial, event.degrees) };
        if next.is_finite() && (1.0..=179.0).contains(&next) {
            event.degrees = next;
        }
    }

    fn mouse_scrolling(
        &self,
        _host: &mut dyn ClientHost,
        event: &mut MouseScrollingEvent,
    ) -> Flow {
        let delta_y = (event.scroll[1] * 1000.0).clamp(i32::MIN as f64, i32::MAX as f64) as i32;
        let acc_y = event.accumulated[1];
        if notify_hook("mouse_scrolling", delta_y, acc_y) == 1 {
            Flow::Cancel
        } else {
            Flow::Continue
        }
    }

    fn pickup_xp(&self, _host: &mut dyn ServerHost, _event: &mut PickupXpEvent<'_>) -> Flow {
        if notify_hook("pickup_xp", 0, 0) == 1 {
            Flow::Cancel
        } else {
            Flow::Continue
        }
    }

    fn experience_orb_merge(
        &self,
        _host: &mut dyn ServerHost,
        event: &mut ExperienceOrbMergeEvent<'_>,
    ) -> Flow {
        if notify_hook("experience_orb_merge", event.into_value, event.from_value) == 1 {
            Flow::Cancel
        } else {
            Flow::Continue
        }
    }

    fn player_logged_in(
        &self,
        _host: &mut dyn ServerHost,
        _event: &mut PlayerLoggedInEvent<'_>,
    ) {
        let _ = notify_hook("player_logged_in", 0, 0);
    }
}

/// Returns a synthetic `ModEntry` if the browser shell has dynamically linked
/// at least one `.hmod` / `.smod` `mod.wasm` guest. Zero overhead otherwise.
pub(crate) fn try_create() -> Option<ModEntry> {
    let count = unsafe { sr_wasm_mods_count() };
    if count == 0 {
        return None;
    }
    log::info!(
        "Sunrise wasm-bridge: installing browser dynamic WASM mod bridge ({count} linked mod(s))"
    );
    Some(ModEntry::new("__browser_wasm_mods", Box::new(WasmBridgeMod)))
}
