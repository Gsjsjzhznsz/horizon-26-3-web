//! Browser-side dynamic WASM mod bridge (`wasm32` only) — Horizon ABI v1 host protocol.
//!
//! Connects Sunrise's native `Hooks`, `Registrar`, `ServerHost`, `ClientHost`,
//! `DrawContext`, `ScreensClientHost`, and `Menus*` traits synchronously across
//! the browser JS shell (`sr-wasm-mods.js`) to dynamically linked `.hmod` / `.smod`
//! WASM guest modules.

use std::cell::RefCell;
use std::collections::HashSet;
use std::sync::{Arc, Mutex};

use mod_api::wire::{Reader, Writer};
use mod_api::{
    AttackEntityEvent, BlockClick, BlockEntityPart, BlockEntityTypeKey, BlockKey, BlockPart,
    ClientHost, ClientTickPostEvent, ClientTickPreEvent, ComputeFovEvent, Dist, DrawContext,
    ExperienceOrbMergeEvent, Flow, HookId, Host, HostSide, InteractionResult,
    ItemAttributeModifierEvent, ItemClick, ItemKey, ItemPart, ItemStack, LevelTickPostEvent,
    LifecycleContext, MenuClick, MenuClickedEvent, MenuPart, MenuRef, MenuRemovedEvent,
    ModContainer, ModEnergyBuffer, ModEntry, ModFluidTanks, MouseScrollingEvent, PickupXpEvent,
    PlayerBreakSpeedEvent, PlayerDestroyedBlockEvent, PlayerLoggedInEvent, PlayerLoggedOutEvent,
    PlayerRef, PlayerTickPostEvent, RegisterCommandsEvent, Registrar, RegistrationContext,
    RenderGuiPostEvent, RenderGuiPreEvent, RightClickBlockEvent, RightClickItemEvent,
    ScreenCharTypedPreEvent, ScreenKeyPressedPreEvent, ScreenMouseButtonPressedPreEvent,
    ScreenMouseButtonReleasedPreEvent, ScreenRenderPostEvent, ScreenRenderPreEvent, ScreenView,
    ServerHost, ServerTickEvent, SettingSpec, Text, TriState,
};

// ─── Horizon ABI v1 Hook IDs (verified against horizon-mod-api v1 dispatch) ──

mod hook_id {
    pub const REGISTER: i32 = 1;
    pub const SERVER_TICK: i32 = 10;
    pub const LEVEL_TICK_POST: i32 = 12;
    pub const REGISTER_COMMANDS: i32 = 20;
    pub const MENU_CLICKED: i32 = 22;
    pub const MENU_CLOSED: i32 = 23;
    pub const RIGHT_CLICK_BLOCK: i32 = 25;
    pub const ATTACK_ENTITY: i32 = 31;
    pub const PLAYER_TICK_POST: i32 = 41;
    pub const PLAYER_LOGGED_IN: i32 = 51;
    pub const PLAYER_LOGGED_OUT: i32 = 52;
    pub const SCREEN_RENDER_POST: i32 = 59;
    pub const SCREEN_MOUSE_BUTTON_PRESSED_PRE: i32 = 61;
    pub const SCREEN_MOUSE_BUTTON_RELEASED_PRE: i32 = 62;
    pub const SCREEN_KEY_PRESSED_PRE: i32 = 72;
    pub const SCREEN_CHAR_TYPED_PRE: i32 = 73;
    pub const COMPUTE_FOV: i32 = 77;
    pub const MOUSE_SCROLLING: i32 = 91;
    pub const CLIENT_TICK_POST: i32 = 333;
    pub const CLIENT_TICK_PRE: i32 = 334;
    pub const ITEM_ATTRIBUTE_MODIFIER: i32 = 462;
    pub const PLAYER_BREAK_SPEED: i32 = 497;
    pub const PLAYER_DESTROYED_BLOCK: i32 = 557;
    pub const RIGHT_CLICK_ITEM: i32 = 588;
    pub const SCREEN_RENDER_PRE: i32 = 595;
}

// ─── JS Host Bridge Imports (`sr` module) ────────────────────────────────────

#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "sr")]
unsafe extern "C" {
    fn sr_wasm_mods_count() -> u32;
    fn sr_wasm_mods_notify_hook(hook_ptr: *const u8, hook_len: u32, arg0: i32, arg1: i32) -> i32;
    fn sr_wasm_mods_compute_fov(partial: f32, current_degrees: f32) -> f32;
    fn sr_wasm_mods_has_hook(hook_id: i32) -> i32;
    fn sr_wasm_mods_call_hook(
        hook_id: i32,
        req_ptr: *const u8,
        req_len: u32,
        out_ptr: *mut u8,
        out_cap: u32,
    ) -> i32;
    fn sr_wasm_mods_hook_reply(out_ptr: *mut u8, out_cap: u32) -> i32;
}

#[cfg(not(target_arch = "wasm32"))]
unsafe fn sr_wasm_mods_count() -> u32 {
    0
}
#[cfg(not(target_arch = "wasm32"))]
unsafe fn sr_wasm_mods_notify_hook(_p: *const u8, _l: u32, _a0: i32, _a1: i32) -> i32 {
    0
}
#[cfg(not(target_arch = "wasm32"))]
unsafe fn sr_wasm_mods_compute_fov(_p: f32, deg: f32) -> f32 {
    deg
}
#[cfg(not(target_arch = "wasm32"))]
unsafe fn sr_wasm_mods_has_hook(_hook_id: i32) -> i32 {
    0
}
#[cfg(not(target_arch = "wasm32"))]
unsafe fn sr_wasm_mods_call_hook(
    _hook_id: i32,
    _req_ptr: *const u8,
    _req_len: u32,
    _out_ptr: *mut u8,
    _out_cap: u32,
) -> i32 {
    -1
}
#[cfg(not(target_arch = "wasm32"))]
unsafe fn sr_wasm_mods_hook_reply(_out_ptr: *mut u8, _out_cap: u32) -> i32 {
    0
}

#[inline]
fn notify_hook(name: &str, arg0: i32, arg1: i32) -> i32 {
    unsafe { sr_wasm_mods_notify_hook(name.as_ptr(), name.len() as u32, arg0, arg1) }
}

#[inline]
fn has_hook(hook_id: i32) -> bool {
    unsafe { sr_wasm_mods_has_hook(hook_id) != 0 }
}

fn call_hook_wire(hook_id: i32, req: &[u8]) -> Option<Vec<u8>> {
    let mut buf = vec![0u8; 4096];
    let n = unsafe {
        sr_wasm_mods_call_hook(
            hook_id,
            req.as_ptr(),
            req.len() as u32,
            buf.as_mut_ptr(),
            buf.len() as u32,
        )
    };
    if n < 0 {
        return None;
    }
    let len = n as usize;
    if len <= buf.len() {
        buf.truncate(len);
        return Some(buf);
    }
    let mut big = vec![0u8; len];
    let got = unsafe { sr_wasm_mods_hook_reply(big.as_mut_ptr(), big.len() as u32) };
    if got < 0 {
        return None;
    }
    big.truncate((got as usize).min(len));
    Some(big)
}

// ─── Opaque Key & Handle Tables (1-based u32 handles) ────────────────────────

struct HandleTable<T: Copy> {
    items: Mutex<Vec<T>>,
}

impl<T: Copy> HandleTable<T> {
    const fn new() -> Self {
        Self {
            items: Mutex::new(Vec::new()),
        }
    }

    fn insert(&self, value: T) -> u32 {
        let mut guard = self.items.lock().unwrap_or_else(|e| e.into_inner());
        guard.push(value);
        guard.len() as u32
    }

    fn get(&self, handle: u32) -> Option<T> {
        if handle == 0 {
            return None;
        }
        let guard = self.items.lock().unwrap_or_else(|e| e.into_inner());
        guard.get((handle - 1) as usize).copied()
    }
}

static BET_KEYS: HandleTable<BlockEntityTypeKey> = HandleTable::new();
static BLOCK_KEYS: HandleTable<BlockKey> = HandleTable::new();
static ITEM_KEYS: HandleTable<ItemKey> = HandleTable::new();
static MENU_REFS: HandleTable<MenuRef> = HandleTable::new();
static PLAYER_REFS: HandleTable<PlayerRef> = HandleTable::new();

// ─── Manual Wire Encoders for Non-Wire Context/View Structs ──────────────────

fn put_registration_context(w: &mut Writer, ctx: &RegistrationContext) {
    // data: Option<RegistrationData> -> None
    w.put(&0u8);
    // runtime: Option<RuntimeEnvironment> -> Some
    w.put(&1u8);
    let dist_tag: u32 = match ctx.dist() {
        Dist::Client => 0,
        _ => 1,
    };
    w.put(&dist_tag);
    w.put_str(ctx.game_version());
    w.put_str(ctx.sunrise_version());
    w.put(&ctx.game_tests_enabled());
    // startup: Option<Arc<dyn StartupScreen>> -> None
    w.put(&0u8);
}

fn put_lifecycle_context(w: &mut Writer, ctx: &LifecycleContext) {
    // authority discriminant (0 = default/integrated)
    w.put(&0u32);
    w.put(&ctx.epoch);
    w.put(&ctx.tick);
}

fn put_screen_view(w: &mut Writer, screen: &ScreenView<'_>) {
    w.put_str(screen.id);
    w.put_opt(screen.mod_screen);
    w.put_opt(screen.menu);
    w.put_opt(screen.title);
    w.put(&screen.rect);
    w.put(&(screen.slots as u32));
    w.put(&screen.mouse);
    w.put(&screen.partial_tick);
    w.put(screen.regions);
}

fn put_block_click(w: &mut Writer, click: &BlockClick<'_>) {
    w.put(&click.side);
    w.put(&click.dimension);
    w.put(&click.pos);
    w.put(&click.hit);
    w.put(&click.hand);
    w.put_opt(click.stack);
    w.put(&click.player);
    w.put(&click.player_entity_id);
}

fn put_item_click(w: &mut Writer, click: &ItemClick<'_>) {
    w.put(&click.side);
    w.put(&click.dimension);
    w.put(&click.pos);
    w.put(&click.hand);
    w.put(click.stack);
    w.put(&click.player);
    w.put(&click.player_entity_id);
}

// ─── Thread-local Active Host Scope (RAII-guarded) ───────────────────────────

#[derive(Default, Clone, Copy)]
struct ActiveScope {
    registrar: Option<*mut dyn Registrar>,
    server_mut: Option<*mut dyn ServerHost>,
    server: Option<*const dyn ServerHost>,
    client_mut: Option<*mut dyn ClientHost>,
    client: Option<*const dyn ClientHost>,
    draw: Option<*mut dyn DrawContext>,
}

thread_local! {
    static ACTIVE_SCOPE: RefCell<ActiveScope> = RefCell::new(ActiveScope::default());
    static PENDING_HOST_REPLY: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static WARNED_OPS: RefCell<HashSet<i32>> = RefCell::new(HashSet::new());
}

struct ScopeGuard {
    prev: ActiveScope,
}

impl ScopeGuard {
    fn push(next: ActiveScope) -> Self {
        let prev = ACTIVE_SCOPE.with(|cell| {
            let prev = *cell.borrow();
            *cell.borrow_mut() = next;
            prev
        });
        Self { prev }
    }
}

impl Drop for ScopeGuard {
    fn drop(&mut self) {
        ACTIVE_SCOPE.with(|cell| {
            *cell.borrow_mut() = self.prev;
        });
    }
}

// ─── Proxy Part Implementations for Guest Registrations ──────────────────────

struct WasmProxyBlockPart;
impl BlockPart for WasmProxyBlockPart {
    fn block_subscribed(&self) -> &'static [Option<HookId>] {
        &[]
    }
}

struct WasmProxyBlockEntityPart;
impl BlockPart for WasmProxyBlockEntityPart {
    fn block_subscribed(&self) -> &'static [Option<HookId>] {
        &[]
    }
}
impl BlockEntityPart for WasmProxyBlockEntityPart {
    fn block_entity_subscribed(&self) -> &'static [Option<HookId>] {
        &[]
    }
}

struct WasmProxyItemPart;
impl ItemPart for WasmProxyItemPart {
    fn item_subscribed(&self) -> &'static [Option<HookId>] {
        &[]
    }
}

struct WasmProxyMenuPart;
impl MenuPart for WasmProxyMenuPart {
    fn menu_subscribed(&self) -> &'static [Option<HookId>] {
        &[]
    }
}

fn leak_kind_str(s: String) -> &'static str {
    Box::leak(s.into_boxed_str())
}

// ─── Exported Horizon ABI v1 Host Callback Entrypoints ───────────────────────

#[unsafe(export_name = "sr_wasm_horizon_host")]
pub extern "C" fn sr_wasm_horizon_host(
    op: i32,
    req_ptr: *const u8,
    req_len: u32,
    out_ptr: *mut u8,
    out_cap: u32,
) -> i32 {
    let req = if req_len == 0 || req_ptr.is_null() {
        &[][..]
    } else {
        unsafe { std::slice::from_raw_parts(req_ptr, req_len as usize) }
    };

    let reply = dispatch_horizon_host(op, req);
    let len = reply.len();
    if len == 0 {
        return 0;
    }
    if len <= out_cap as usize && !out_ptr.is_null() {
        unsafe {
            std::ptr::copy_nonoverlapping(reply.as_ptr(), out_ptr, len);
        }
        return len as i32;
    }
    PENDING_HOST_REPLY.with(|cell| {
        *cell.borrow_mut() = reply;
    });
    len as i32
}

#[unsafe(export_name = "sr_wasm_horizon_host_reply")]
pub extern "C" fn sr_wasm_horizon_host_reply(out_ptr: *mut u8, out_cap: u32) -> i32 {
    PENDING_HOST_REPLY.with(|cell| {
        let reply = std::mem::take(&mut *cell.borrow_mut());
        let n = reply.len().min(out_cap as usize);
        if n > 0 && !out_ptr.is_null() {
            unsafe {
                std::ptr::copy_nonoverlapping(reply.as_ptr(), out_ptr, n);
            }
        }
        n as i32
    })
}

// ─── Core Host Opcode Dispatcher ─────────────────────────────────────────────

fn with_scope<R>(f: impl FnOnce(ActiveScope) -> R) -> R {
    let scope = ACTIVE_SCOPE.with(|cell| *cell.borrow());
    f(scope)
}

fn ok_unit() -> Vec<u8> {
    vec![0u8]
}

fn dispatch_horizon_host(op: i32, req: &[u8]) -> Vec<u8> {
    // Special Horizon ABI v1 panic / diagnostic channel.
    if op == -253 {
        let mut r = Reader::new(req);
        if let Ok(msg) = r.take::<String>() {
            log::error!("[hmod-panic] {msg}");
        }
        return Vec::new();
    }

    let mut r = Reader::new(req);
    let mut w = Writer::new();

    match op {
        // ── Registrars (1163..1225) ──────────────────────────────────────────
        1165 => {
            // BlockEntitiesRegistrar::declare_block_entity_type(path: String, blocks: Vec<String>) -> BlockEntityTypeKey
            if let (Ok(path), Ok(blocks)) = (r.take::<String>(), r.take::<Vec<String>>()) {
                if let Some(key) = with_scope(|s| {
                    s.registrar
                        .map(|p| unsafe { (&mut *p).declare_block_entity_type(&path, blocks) })
                }) {
                    w.put(&BET_KEYS.insert(key));
                    return w.into_bytes();
                }
            }
            w.put(&0u32);
            w.into_bytes()
        }
        1166 => {
            // BlockEntitiesRegistrar::attach_block_entity_part(key, kind, ...) -> Result<(), BlockEntityPartError>
            if let (Ok(h), Ok(kind)) = (r.take::<u32>(), r.take::<String>()) {
                if let Some(key) = BET_KEYS.get(h) {
                    let res = with_scope(|s| {
                        s.registrar.map(|p| unsafe {
                            (&mut *p).attach_block_entity_part(
                                &key,
                                leak_kind_str(kind),
                                Arc::new(WasmProxyBlockEntityPart),
                            )
                        })
                    });
                    if let Some(Err(err)) = res {
                        log::warn!("wasm-bridge: attach_block_entity_part refused: {err:?}");
                    }
                }
            }
            ok_unit()
        }
        1169 => {
            // BlocksRegistrar::block_key(id: String) -> BlockKey
            if let Ok(id) = r.take::<String>() {
                if let Some(key) =
                    with_scope(|s| s.registrar.map(|p| unsafe { (&mut *p).block_key(&id) }))
                {
                    w.put(&BLOCK_KEYS.insert(key));
                    return w.into_bytes();
                }
            }
            w.put(&0u32);
            w.into_bytes()
        }
        1170 => {
            // BlocksRegistrar::attach_block_part(block: BlockKey, kind: String, ...)
            if let (Ok(h), Ok(kind)) = (r.take::<u32>(), r.take::<String>()) {
                if let Some(block) = BLOCK_KEYS.get(h) {
                    with_scope(|s| {
                        if let Some(p) = s.registrar {
                            unsafe {
                                (&mut *p).attach_block_part(
                                    block,
                                    leak_kind_str(kind),
                                    Arc::new(WasmProxyBlockPart),
                                );
                            }
                        }
                    });
                }
            }
            ok_unit()
        }
        1171 => {
            // BlocksRegistrar::attach_block_part_tag(tag: String, kind: String, ...)
            if let (Ok(tag), Ok(kind)) = (r.take::<String>(), r.take::<String>()) {
                with_scope(|s| {
                    if let Some(p) = s.registrar {
                        unsafe {
                            (&mut *p).attach_block_part_tag(
                                &tag,
                                leak_kind_str(kind),
                                Arc::new(WasmProxyBlockPart),
                            );
                        }
                    }
                });
            }
            ok_unit()
        }
        1181 => {
            // RecipeSerializersRegistrar::add_recipe_serializer(name, recipe_type, ...)
            ok_unit()
        }
        1182 => {
            // RecipeSerializersRegistrar::register_recipe_type(id: String)
            if let Ok(id) = r.take::<String>() {
                with_scope(|s| {
                    if let Some(p) = s.registrar {
                        unsafe { (&mut *p).register_recipe_type(&id) };
                    }
                });
            }
            ok_unit()
        }
        1185 => {
            // CustomStatsRegistrar::register_custom_stat(id: String)
            if let Ok(id) = r.take::<String>() {
                with_scope(|s| {
                    if let Some(p) = s.registrar {
                        unsafe { (&mut *p).register_custom_stat(&id) };
                    }
                });
            }
            ok_unit()
        }
        1187 => {
            // DefaultCapabilitiesRegistrar::block_container(block: BlockKey, container: ModContainer)
            if let (Ok(h), Ok(container)) = (r.take::<u32>(), r.take::<ModContainer>()) {
                if let Some(block) = BLOCK_KEYS.get(h) {
                    with_scope(|s| {
                        if let Some(p) = s.registrar {
                            unsafe { (&mut *p).block_container(&block, container) };
                        }
                    });
                }
            }
            ok_unit()
        }
        1188 => {
            // DefaultCapabilitiesRegistrar::block_fluids(block: BlockKey, fluids: ModFluidTanks)
            if let (Ok(h), Ok(fluids)) = (r.take::<u32>(), r.take::<ModFluidTanks>()) {
                if let Some(block) = BLOCK_KEYS.get(h) {
                    with_scope(|s| {
                        if let Some(p) = s.registrar {
                            unsafe { (&mut *p).block_fluids(&block, fluids) };
                        }
                    });
                }
            }
            ok_unit()
        }
        1189 => {
            // DefaultCapabilitiesRegistrar::block_energy(block: BlockKey, energy: ModEnergyBuffer)
            if let (Ok(h), Ok(energy)) = (r.take::<u32>(), r.take::<ModEnergyBuffer>()) {
                if let Some(block) = BLOCK_KEYS.get(h) {
                    with_scope(|s| {
                        if let Some(p) = s.registrar {
                            unsafe { (&mut *p).block_energy(&block, energy) };
                        }
                    });
                }
            }
            ok_unit()
        }
        1205 => {
            // ItemsRegistrar::item_key(id: String) -> ItemKey
            if let Ok(id) = r.take::<String>() {
                if let Some(key) =
                    with_scope(|s| s.registrar.map(|p| unsafe { (&mut *p).item_key(&id) }))
                {
                    w.put(&ITEM_KEYS.insert(key));
                    return w.into_bytes();
                }
            }
            w.put(&0u32);
            w.into_bytes()
        }
        1206 => {
            // ItemsRegistrar::attach_item_part(item: ItemKey, kind: String, ...)
            if let (Ok(h), Ok(kind)) = (r.take::<u32>(), r.take::<String>()) {
                if let Some(item) = ITEM_KEYS.get(h) {
                    with_scope(|s| {
                        if let Some(p) = s.registrar {
                            unsafe {
                                (&mut *p).attach_item_part(
                                    item,
                                    leak_kind_str(kind),
                                    Arc::new(WasmProxyItemPart),
                                );
                            }
                        }
                    });
                }
            }
            ok_unit()
        }
        1207 => {
            // ItemsRegistrar::attach_item_part_tag(tag: String, kind: String, ...)
            if let (Ok(tag), Ok(kind)) = (r.take::<String>(), r.take::<String>()) {
                with_scope(|s| {
                    if let Some(p) = s.registrar {
                        unsafe {
                            (&mut *p).attach_item_part_tag(
                                &tag,
                                leak_kind_str(kind),
                                Arc::new(WasmProxyItemPart),
                            );
                        }
                    }
                });
            }
            ok_unit()
        }
        1213 => {
            // MenusRegistrar::attach_menu_part(menu: String, kind: String, ...)
            if let (Ok(menu), Ok(kind)) = (r.take::<String>(), r.take::<String>()) {
                with_scope(|s| {
                    if let Some(p) = s.registrar {
                        unsafe {
                            (&mut *p).attach_menu_part(
                                &menu,
                                leak_kind_str(kind),
                                Arc::new(WasmProxyMenuPart),
                            );
                        }
                    }
                });
            }
            ok_unit()
        }
        1222 => {
            // SettingsRegistrar::register_setting(spec: SettingSpec) -> Result<SettingKey, SettingError>
            if let Ok(spec) = r.take::<SettingSpec>() {
                let res = with_scope(|s| {
                    s.registrar
                        .map(|p| unsafe { (&mut *p).register_setting(spec) })
                });
                match res {
                    Some(Ok(_key)) => {
                        w.put(&0u8);
                        w.put(&1u32);
                        return w.into_bytes();
                    }
                    Some(Err(err)) => {
                        w.put(&1u8);
                        w.put(&err);
                        return w.into_bytes();
                    }
                    None => {}
                }
            }
            ok_unit()
        }

        // ── DrawContext (1032..1054) ─────────────────────────────────────────
        1032 => {
            // DrawContext::size() -> [f32; 2]
            let sz = with_scope(|s| {
                s.draw
                    .map(|p| unsafe { (&*p).size() })
                    .unwrap_or([0.0, 0.0])
            });
            w.put(&sz);
            w.into_bytes()
        }
        1033 => {
            // DrawContext::item_model(item, model, at, size) -> bool
            let ok = if let (Ok(h), Ok(model), Ok(at), Ok(size)) = (
                r.take::<u32>(),
                r.take::<String>(),
                r.take::<[f32; 2]>(),
                r.take::<f32>(),
            ) {
                ITEM_KEYS
                    .get(h)
                    .and_then(|item| {
                        with_scope(|s| {
                            s.draw
                                .map(|p| unsafe { (&mut *p).item_model(item, &model, at, size) })
                        })
                    })
                    .unwrap_or(false)
            } else {
                false
            };
            w.put(&ok);
            w.into_bytes()
        }
        1034 => {
            // DrawContext::quad(points, argb)
            if let (Ok(points), Ok(argb)) = (r.take::<[[f32; 2]; 4]>(), r.take::<u32>()) {
                with_scope(|s| {
                    if let Some(p) = s.draw {
                        unsafe { (&mut *p).quad(points, argb) };
                    }
                });
            }
            Vec::new()
        }
        1035 => {
            // DrawContext::fill(rect, argb)
            if let (Ok(rect), Ok(argb)) = (r.take::<[f32; 4]>(), r.take::<u32>()) {
                with_scope(|s| {
                    if let Some(p) = s.draw {
                        unsafe { (&mut *p).fill(rect, argb) };
                    }
                });
            }
            Vec::new()
        }
        1036 => {
            // DrawContext::fill_gradient(rect, top, bottom)
            if let (Ok(rect), Ok(top), Ok(bottom)) =
                (r.take::<[f32; 4]>(), r.take::<u32>(), r.take::<u32>())
            {
                with_scope(|s| {
                    if let Some(p) = s.draw {
                        unsafe { (&mut *p).fill_gradient(rect, top, bottom) };
                    }
                });
            }
            Vec::new()
        }
        1037 => {
            // DrawContext::sprite(name, src, dst, tint) -> bool
            let ok = if let (Ok(name), Ok(src), Ok(dst), Ok(tint)) = (
                r.take::<String>(),
                r.take::<[f32; 4]>(),
                r.take::<[f32; 4]>(),
                r.take::<Option<u32>>(),
            ) {
                with_scope(|s| {
                    s.draw
                        .map(|p| unsafe { (&mut *p).sprite(&name, src, dst, tint) })
                        .unwrap_or(false)
                })
            } else {
                false
            };
            w.put(&ok);
            w.into_bytes()
        }
        1038 => {
            // DrawContext::item(item, at, size) -> bool
            let ok = if let (Ok(h), Ok(at), Ok(size)) =
                (r.take::<u32>(), r.take::<[f32; 2]>(), r.take::<f32>())
            {
                ITEM_KEYS
                    .get(h)
                    .and_then(|item| {
                        with_scope(|s| {
                            s.draw.map(|p| unsafe { (&mut *p).item(item, at, size) })
                        })
                    })
                    .unwrap_or(false)
            } else {
                false
            };
            w.put(&ok);
            w.into_bytes()
        }
        1039 => {
            // DrawContext::text(text, at, argb, shadow)
            if let (Ok(text), Ok(at), Ok(argb), Ok(shadow)) = (
                r.take::<String>(),
                r.take::<[f32; 2]>(),
                r.take::<u32>(),
                r.take::<bool>(),
            ) {
                with_scope(|s| {
                    if let Some(p) = s.draw {
                        unsafe { (&mut *p).text(&text, at, argb, shadow) };
                    }
                });
            }
            Vec::new()
        }
        1040 => {
            // DrawContext::item_stack(stack, at, size) -> bool
            let ok = if let (Ok(stack), Ok(at), Ok(size)) = (
                r.take::<ItemStack>(),
                r.take::<[f32; 2]>(),
                r.take::<f32>(),
            ) {
                with_scope(|s| {
                    s.draw
                        .map(|p| unsafe { (&mut *p).item_stack(&stack, at, size) })
                        .unwrap_or(false)
                })
            } else {
                false
            };
            w.put(&ok);
            w.into_bytes()
        }
        1042 => {
            // DrawContext::gui_nine_slice(sprite, rect, color)
            if let (Ok(sprite), Ok(rect), Ok(color)) =
                (r.take::<String>(), r.take::<[f32; 4]>(), r.take::<u32>())
            {
                with_scope(|s| {
                    if let Some(p) = s.draw {
                        unsafe { (&mut *p).gui_nine_slice(&sprite, rect, color) };
                    }
                });
            }
            Vec::new()
        }
        1043 => {
            // DrawContext::gui_tooltip(lines: Vec<Text>, at: [f32; 2]) -> Result<(), TextFormError>
            if let (Ok(lines), Ok(at)) = (r.take::<Vec<Text>>(), r.take::<[f32; 2]>()) {
                if let Some(res) = with_scope(|s| {
                    s.draw
                        .map(|p| unsafe { (&mut *p).gui_tooltip(&lines, at) })
                }) {
                    w.put(&res);
                    return w.into_bytes();
                }
            }
            ok_unit()
        }
        1044 => {
            // DrawContext::text_width(text) -> f32
            let width = if let Ok(text) = r.take::<String>() {
                with_scope(|s| {
                    s.draw
                        .map(|p| unsafe { (&*p).text_width(&text) })
                        .unwrap_or(0.0)
                })
            } else {
                0.0
            };
            w.put(&width);
            w.into_bytes()
        }
        1045 => {
            // DrawContext::fluid(fluid, at, size)
            if let (Ok(fluid), Ok(at), Ok(size)) =
                (r.take::<String>(), r.take::<[f32; 2]>(), r.take::<f32>())
            {
                with_scope(|s| {
                    if let Some(p) = s.draw {
                        unsafe { (&mut *p).fluid(&fluid, at, size) };
                    }
                });
            }
            Vec::new()
        }
        1050 => {
            // DrawContext::draw_menu_background(rect, in_world)
            if let (Ok(rect), Ok(in_world)) = (r.take::<[f32; 4]>(), r.take::<bool>()) {
                with_scope(|s| {
                    if let Some(p) = s.draw {
                        unsafe { (&mut *p).draw_menu_background(rect, in_world) };
                    }
                });
            }
            Vec::new()
        }
        1051 => {
            // DrawContext::tiled_sprite(sprite, rect, size, argb) -> bool
            let ok = if let (Ok(sprite), Ok(rect), Ok(size), Ok(argb)) = (
                r.take::<String>(),
                r.take::<[f32; 4]>(),
                r.take::<f32>(),
                r.take::<u32>(),
            ) {
                with_scope(|s| {
                    s.draw
                        .map(|p| unsafe { (&mut *p).tiled_sprite(&sprite, rect, size, argb) })
                        .unwrap_or(false)
                })
            } else {
                false
            };
            w.put(&ok);
            w.into_bytes()
        }
        1052 => {
            // DrawContext::gui_draw_item_with(stack, at, text)
            if let (Ok(stack), Ok(at), Ok(text)) = (
                r.take::<ItemStack>(),
                r.take::<[f32; 2]>(),
                r.take::<Option<String>>(),
            ) {
                with_scope(|s| {
                    if let Some(p) = s.draw {
                        unsafe { (&mut *p).gui_draw_item_with(&stack, at, text.as_deref()) };
                    }
                });
            }
            Vec::new()
        }

        // ── Screens (239..254) ───────────────────────────────────────────────
        239 => {
            let v = with_scope(|s| {
                s.client_mut
                    .map(|p| unsafe { (&*p).screen_pos() })
                    .or_else(|| s.client.map(|p| unsafe { (&*p).screen_pos() }))
                    .flatten()
            });
            w.put(&v);
            w.into_bytes()
        }
        241 => {
            let v = with_scope(|s| {
                s.client_mut
                    .map(|p| unsafe { (&*p).screen_exclusion() })
                    .or_else(|| s.client.map(|p| unsafe { (&*p).screen_exclusion() }))
                    .unwrap_or_default()
            });
            w.put(&v);
            w.into_bytes()
        }
        242 => {
            let v = with_scope(|s| {
                s.client_mut
                    .map(|p| unsafe { (&*p).screen_hovered_stack() })
                    .or_else(|| s.client.map(|p| unsafe { (&*p).screen_hovered_stack() }))
                    .flatten()
            });
            w.put(&v);
            w.into_bytes()
        }
        243 => {
            let v = with_scope(|s| {
                s.client_mut
                    .map(|p| unsafe { (&*p).apply_screen_blur() })
                    .or_else(|| s.client.map(|p| unsafe { (&*p).apply_screen_blur() }))
                    .unwrap_or(false)
            });
            w.put(&v);
            w.into_bytes()
        }
        244 => {
            let v = with_scope(|s| {
                s.client_mut
                    .map(|p| unsafe { (&*p).menu_blur_radius() })
                    .or_else(|| s.client.map(|p| unsafe { (&*p).menu_blur_radius() }))
                    .unwrap_or(0.0)
            });
            w.put(&v);
            w.into_bytes()
        }
        245 => {
            let ok = if let Ok(id) = r.take::<String>() {
                with_scope(|s| {
                    s.client_mut
                        .map(|p| unsafe { (&mut *p).mod_screen_open(&id) })
                        .unwrap_or(false)
                })
            } else {
                false
            };
            w.put(&ok);
            w.into_bytes()
        }
        246 => {
            if let Ok(id) = r.take::<String>() {
                with_scope(|s| {
                    if let Some(p) = s.client_mut {
                        unsafe { (&mut *p).mod_screen_close(&id) };
                    }
                });
            }
            Vec::new()
        }
        247 => {
            let ok = with_scope(|s| {
                s.client_mut
                    .map(|p| unsafe { (&mut *p).close_screen() })
                    .unwrap_or(false)
            });
            w.put(&ok);
            w.into_bytes()
        }
        248 => {
            let ok = with_scope(|s| {
                s.client_mut
                    .map(|p| unsafe { (&mut *p).open_inventory() })
                    .unwrap_or(false)
            });
            w.put(&ok);
            w.into_bytes()
        }
        250 => {
            let v = with_scope(|s| {
                s.client_mut
                    .map(|p| unsafe { (&*p).mod_screen().map(str::to_owned) })
                    .or_else(|| {
                        s.client
                            .map(|p| unsafe { (&*p).mod_screen().map(str::to_owned) })
                    })
                    .flatten()
            });
            w.put(&v);
            w.into_bytes()
        }
        251 => {
            let v = with_scope(|s| {
                s.client_mut
                    .map(|p| unsafe { (&*p).screen_title() })
                    .or_else(|| s.client.map(|p| unsafe { (&*p).screen_title() }))
                    .flatten()
            });
            w.put(&v);
            w.into_bytes()
        }
        252 => {
            let v = with_scope(|s| {
                s.client_mut
                    .map(|p| unsafe { (&*p).window_focused() })
                    .or_else(|| s.client.map(|p| unsafe { (&*p).window_focused() }))
                    .unwrap_or(true)
            });
            w.put(&v);
            w.into_bytes()
        }

        // ── Client Input & View (141..152, 180) ──────────────────────────────
        141 => {
            let v = with_scope(|s| {
                s.client_mut
                    .map(|p| unsafe { (&*p).cursor() })
                    .or_else(|| s.client.map(|p| unsafe { (&*p).cursor() }))
                    .unwrap_or([0.0, 0.0])
            });
            w.put(&v);
            w.into_bytes()
        }
        143 => {
            let v = if let Ok(key) = r.take::<String>() {
                with_scope(|s| {
                    s.client_mut
                        .map(|p| unsafe { (&*p).is_down(&key) })
                        .or_else(|| s.client.map(|p| unsafe { (&*p).is_down(&key) }))
                        .unwrap_or(false)
                })
            } else {
                false
            };
            w.put(&v);
            w.into_bytes()
        }
        144 => {
            let v = if let Ok(name) = r.take::<String>() {
                with_scope(|s| {
                    s.client_mut
                        .map(|p| unsafe { (&mut *p).consume_click(&name) })
                        .unwrap_or(false)
                })
            } else {
                false
            };
            w.put(&v);
            w.into_bytes()
        }
        145 => {
            let v = with_scope(|s| {
                s.client_mut
                    .map(|p| unsafe { (&*p).playing() })
                    .or_else(|| s.client.map(|p| unsafe { (&*p).playing() }))
                    .unwrap_or(false)
            });
            w.put(&v);
            w.into_bytes()
        }
        149 => {
            let v = with_scope(|s| {
                s.client_mut
                    .map(|p| unsafe { (&*p).millis() })
                    .or_else(|| s.client.map(|p| unsafe { (&*p).millis() }))
                    .unwrap_or(0)
            });
            w.put(&v);
            w.into_bytes()
        }
        150 => {
            let v = with_scope(|s| {
                s.client_mut
                    .map(|p| unsafe { (&*p).modifiers() })
                    .or_else(|| s.client.map(|p| unsafe { (&*p).modifiers() }))
                    .unwrap_or(0)
            });
            w.put(&v);
            w.into_bytes()
        }
        151 => {
            let v = with_scope(|s| {
                s.client_mut
                    .map(|p| unsafe { (&*p).clipboard_text() })
                    .or_else(|| s.client.map(|p| unsafe { (&*p).clipboard_text() }))
                    .unwrap_or_default()
            });
            w.put(&v);
            w.into_bytes()
        }
        152 => {
            let ok = if let Ok(text) = r.take::<String>() {
                with_scope(|s| {
                    s.client_mut
                        .map(|p| unsafe { (&mut *p).set_clipboard_text(&text) })
                        .unwrap_or(false)
                })
            } else {
                false
            };
            w.put(&ok);
            w.into_bytes()
        }
        180 => {
            let v = with_scope(|s| {
                s.client_mut
                    .map(|p| unsafe { (&*p).is_paused() })
                    .or_else(|| s.client.map(|p| unsafe { (&*p).is_paused() }))
                    .unwrap_or(false)
            });
            w.put(&v);
            w.into_bytes()
        }

        // ── Menus & Players via Backend (217, 564..573, 916, 1028..1030) ─────
        217 => {
            let h = with_scope(|s| {
                s.client_mut
                    .map(|p| unsafe { (&*p).local_player() })
                    .or_else(|| s.client.map(|p| unsafe { (&*p).local_player() }))
                    .flatten()
            })
            .map(|pr| PLAYER_REFS.insert(pr));
            w.put(&h);
            w.into_bytes()
        }
        564 => {
            let v = r
                .take::<u32>()
                .ok()
                .and_then(|h| MENU_REFS.get(h))
                .and_then(|menu| {
                    with_scope(|s| {
                        s.server_mut
                            .and_then(|p| unsafe { (&*p).backend()?.menu_container_id(menu) })
                            .or_else(|| {
                                s.server
                                    .and_then(|p| unsafe { (&*p).backend()?.menu_container_id(menu) })
                            })
                            .or_else(|| {
                                s.client_mut
                                    .and_then(|p| unsafe { (&*p).backend()?.menu_container_id(menu) })
                            })
                            .or_else(|| {
                                s.client
                                    .and_then(|p| unsafe { (&*p).backend()?.menu_container_id(menu) })
                            })
                    })
                });
            w.put(&v);
            w.into_bytes()
        }
        565 => {
            let v = r
                .take::<u32>()
                .ok()
                .and_then(|h| MENU_REFS.get(h))
                .and_then(|menu| {
                    with_scope(|s| {
                        s.server_mut
                            .and_then(|p| unsafe { (&*p).backend()?.menu_kind(menu) })
                            .or_else(|| {
                                s.server
                                    .and_then(|p| unsafe { (&*p).backend()?.menu_kind(menu) })
                            })
                            .or_else(|| {
                                s.client_mut
                                    .and_then(|p| unsafe { (&*p).backend()?.menu_kind(menu) })
                            })
                            .or_else(|| {
                                s.client
                                    .and_then(|p| unsafe { (&*p).backend()?.menu_kind(menu) })
                            })
                    })
                });
            w.put(&v);
            w.into_bytes()
        }
        566 => {
            let v = r
                .take::<u32>()
                .ok()
                .and_then(|h| MENU_REFS.get(h))
                .and_then(|menu| {
                    with_scope(|s| {
                        s.server_mut
                            .and_then(|p| unsafe { (&*p).backend()?.menu_slot_count(menu) })
                            .or_else(|| {
                                s.server
                                    .and_then(|p| unsafe { (&*p).backend()?.menu_slot_count(menu) })
                            })
                            .or_else(|| {
                                s.client_mut
                                    .and_then(|p| unsafe { (&*p).backend()?.menu_slot_count(menu) })
                            })
                            .or_else(|| {
                                s.client
                                    .and_then(|p| unsafe { (&*p).backend()?.menu_slot_count(menu) })
                            })
                    })
                })
                .map(|n| n as u32);
            w.put(&v);
            w.into_bytes()
        }
        567 => {
            let v = match (r.take::<u32>(), r.take::<u32>()) {
                (Ok(h), Ok(slot)) => MENU_REFS.get(h).and_then(|menu| {
                    let slot = slot as usize;
                    with_scope(|s| {
                        s.server_mut
                            .and_then(|p| unsafe { (&*p).backend()?.menu_slot(menu, slot) })
                            .or_else(|| {
                                s.server
                                    .and_then(|p| unsafe { (&*p).backend()?.menu_slot(menu, slot) })
                            })
                            .or_else(|| {
                                s.client_mut
                                    .and_then(|p| unsafe { (&*p).backend()?.menu_slot(menu, slot) })
                            })
                            .or_else(|| {
                                s.client
                                    .and_then(|p| unsafe { (&*p).backend()?.menu_slot(menu, slot) })
                            })
                    })
                }),
                _ => None,
            };
            w.put(&v);
            w.into_bytes()
        }
        568 => {
            let v = r
                .take::<u32>()
                .ok()
                .and_then(|h| MENU_REFS.get(h))
                .and_then(|menu| {
                    with_scope(|s| {
                        s.server_mut
                            .and_then(|p| unsafe { (&*p).backend()?.menu_carried(menu) })
                            .or_else(|| {
                                s.server
                                    .and_then(|p| unsafe { (&*p).backend()?.menu_carried(menu) })
                            })
                            .or_else(|| {
                                s.client_mut
                                    .and_then(|p| unsafe { (&*p).backend()?.menu_carried(menu) })
                            })
                            .or_else(|| {
                                s.client
                                    .and_then(|p| unsafe { (&*p).backend()?.menu_carried(menu) })
                            })
                    })
                });
            w.put(&v);
            w.into_bytes()
        }
        916 => {
            let ok = r
                .take::<u32>()
                .ok()
                .and_then(|h| MENU_REFS.get(h))
                .and_then(|menu| {
                    with_scope(|s| {
                        s.server_mut.and_then(|p| unsafe {
                            Some((&mut *p).backend_mut()?.menu_close_container(menu))
                        })
                    })
                })
                .unwrap_or(false);
            w.put(&ok);
            w.into_bytes()
        }
        1028 => {
            let ok = match (r.take::<u32>(), r.take::<Vec<MenuClick>>()) {
                (Ok(h), Ok(clicks)) => MENU_REFS
                    .get(h)
                    .and_then(|menu| {
                        with_scope(|s| {
                            s.client_mut.and_then(|p| unsafe {
                                Some((&mut *p).client_backend_mut()?.menu_click(menu, &clicks))
                            })
                        })
                    })
                    .unwrap_or(false),
                _ => false,
            };
            w.put(&ok);
            w.into_bytes()
        }
        1029 => {
            let ok = r
                .take::<u32>()
                .ok()
                .and_then(|h| MENU_REFS.get(h))
                .and_then(|menu| {
                    with_scope(|s| {
                        s.client_mut.and_then(|p| unsafe {
                            Some((&mut *p).client_backend_mut()?.menu_close(menu))
                        })
                    })
                })
                .unwrap_or(false);
            w.put(&ok);
            w.into_bytes()
        }
        1030 => {
            let ok = match (r.take::<u32>(), r.take::<i32>()) {
                (Ok(h), Ok(button)) => MENU_REFS
                    .get(h)
                    .and_then(|menu| {
                        with_scope(|s| {
                            s.client_mut.and_then(|p| unsafe {
                                Some((&mut *p).client_backend_mut()?.menu_click_button(menu, button))
                            })
                        })
                    })
                    .unwrap_or(false),
                _ => false,
            };
            w.put(&ok);
            w.into_bytes()
        }

        // ── Common Items & Players (29, 31, 60, 213, 638, 642, 643) ──────────
        29 => {
            let v = r.take::<String>().ok().and_then(|item| {
                with_scope(|s| {
                    s.server_mut
                        .map(|p| unsafe { Host::max_stack_size(&*p, &item) })
                        .or_else(|| s.server.map(|p| unsafe { Host::max_stack_size(&*p, &item) }))
                        .or_else(|| {
                            s.client_mut
                                .map(|p| unsafe { Host::max_stack_size(&*p, &item) })
                        })
                        .or_else(|| s.client.map(|p| unsafe { Host::max_stack_size(&*p, &item) }))
                        .flatten()
                })
            });
            w.put(&v);
            w.into_bytes()
        }
        31 => {
            let v = r
                .take::<String>()
                .ok()
                .and_then(|id| {
                    with_scope(|s| {
                        s.server_mut
                            .map(|p| unsafe { Host::item_key(&*p, &id) })
                            .or_else(|| s.server.map(|p| unsafe { Host::item_key(&*p, &id) }))
                            .or_else(|| s.client_mut.map(|p| unsafe { Host::item_key(&*p, &id) }))
                            .or_else(|| s.client.map(|p| unsafe { Host::item_key(&*p, &id) }))
                            .flatten()
                    })
                })
                .map(|k| ITEM_KEYS.insert(k));
            w.put(&v);
            w.into_bytes()
        }
        60 => {
            let v = r
                .take::<u128>()
                .ok()
                .and_then(|uuid| {
                    with_scope(|s| {
                        s.server_mut
                            .map(|p| unsafe { Host::player(&*p, uuid) })
                            .or_else(|| s.server.map(|p| unsafe { Host::player(&*p, uuid) }))
                            .or_else(|| s.client_mut.map(|p| unsafe { Host::player(&*p, uuid) }))
                            .or_else(|| s.client.map(|p| unsafe { Host::player(&*p, uuid) }))
                            .flatten()
                    })
                })
                .map(|pr| PLAYER_REFS.insert(pr));
            w.put(&v);
            w.into_bytes()
        }
        213 => {
            let v = r.take::<ItemStack>().ok().and_then(|stack| {
                with_scope(|s| {
                    s.client_mut
                        .map(|p| unsafe { (&*p).hover_name(&stack) })
                        .or_else(|| s.client.map(|p| unsafe { (&*p).hover_name(&stack) }))
                        .flatten()
                })
            });
            w.put(&v);
            w.into_bytes()
        }
        638 => {
            let v = r
                .take::<u32>()
                .ok()
                .and_then(|h| PLAYER_REFS.get(h))
                .and_then(|player| {
                    with_scope(|s| {
                        s.server_mut
                            .and_then(|p| unsafe {
                                (&*p).backend()?.player_name(player).map(str::to_owned)
                            })
                            .or_else(|| {
                                s.server.and_then(|p| unsafe {
                                    (&*p).backend()?.player_name(player).map(str::to_owned)
                                })
                            })
                            .or_else(|| {
                                s.client_mut.and_then(|p| unsafe {
                                    (&*p).backend()?.player_name(player).map(str::to_owned)
                                })
                            })
                            .or_else(|| {
                                s.client.and_then(|p| unsafe {
                                    (&*p).backend()?.player_name(player).map(str::to_owned)
                                })
                            })
                    })
                });
            w.put(&v);
            w.into_bytes()
        }
        642 => {
            let v = r
                .take::<u32>()
                .ok()
                .and_then(|h| PLAYER_REFS.get(h))
                .and_then(|player| {
                    with_scope(|s| {
                        s.server_mut
                            .and_then(|p| unsafe { (&*p).backend()?.player_selected_slot(player) })
                            .or_else(|| {
                                s.server.and_then(|p| unsafe {
                                    (&*p).backend()?.player_selected_slot(player)
                                })
                            })
                            .or_else(|| {
                                s.client_mut.and_then(|p| unsafe {
                                    (&*p).backend()?.player_selected_slot(player)
                                })
                            })
                            .or_else(|| {
                                s.client.and_then(|p| unsafe {
                                    (&*p).backend()?.player_selected_slot(player)
                                })
                            })
                    })
                })
                .map(|n| n as u32);
            w.put(&v);
            w.into_bytes()
        }
        643 => {
            let v = r
                .take::<u32>()
                .ok()
                .and_then(|h| PLAYER_REFS.get(h))
                .and_then(|player| {
                    with_scope(|s| {
                        s.server_mut
                            .and_then(|p| unsafe { (&*p).backend()?.player_container_menu(player) })
                            .or_else(|| {
                                s.server.and_then(|p| unsafe {
                                    (&*p).backend()?.player_container_menu(player)
                                })
                            })
                            .or_else(|| {
                                s.client_mut.and_then(|p| unsafe {
                                    (&*p).backend()?.player_container_menu(player)
                                })
                            })
                            .or_else(|| {
                                s.client.and_then(|p| unsafe {
                                    (&*p).backend()?.player_container_menu(player)
                                })
                            })
                    })
                })
                .map(|m| MENU_REFS.insert(m));
            w.put(&v);
            w.into_bytes()
        }

        _ => {
            WARNED_OPS.with(|set| {
                if set.borrow_mut().insert(op) {
                    log::debug!(
                        "wasm-bridge: unhandled horizon host op={op} (req_len={})",
                        req.len()
                    );
                }
            });
            Vec::new()
        }
    }
}

// ─── Synthetic `Hooks` Implementation Forwarding to Browser WASM Guests ──────

struct WasmBridgeMod;

#[mod_api::__subscriptions]
impl mod_api::Hooks for WasmBridgeMod {
    fn register(&self, registrar: &mut dyn Registrar, ctx: &RegistrationContext) {
        let _ = notify_hook("register", 0, 0);
        if !has_hook(hook_id::REGISTER) {
            return;
        }
        let mut w = Writer::new();
        put_registration_context(&mut w, ctx);
        let _guard = ScopeGuard::push(ActiveScope {
            registrar: Some(registrar as *mut dyn Registrar),
            ..ActiveScope::default()
        });
        let _ = call_hook_wire(hook_id::REGISTER, &w.into_bytes());
    }

    fn register_commands(
        &self,
        host: &mut dyn ServerHost,
        _event: &mut RegisterCommandsEvent<'_>,
    ) {
        if !has_hook(hook_id::REGISTER_COMMANDS) {
            return;
        }
        let _guard = ScopeGuard::push(ActiveScope {
            server_mut: Some(host as *mut dyn ServerHost),
            ..ActiveScope::default()
        });
        let _ = call_hook_wire(hook_id::REGISTER_COMMANDS, &[]);
    }

    fn server_tick(&self, host: &mut dyn ServerHost, event: &mut ServerTickEvent<'_>) {
        if !has_hook(hook_id::SERVER_TICK) {
            return;
        }
        let mut w = Writer::new();
        put_lifecycle_context(&mut w, event.context);
        w.put(&event.phase);
        let _guard = ScopeGuard::push(ActiveScope {
            server_mut: Some(host as *mut dyn ServerHost),
            ..ActiveScope::default()
        });
        let _ = call_hook_wire(hook_id::SERVER_TICK, &w.into_bytes());
    }

    fn client_tick_pre(&self, host: &mut dyn ClientHost, _event: &mut ClientTickPreEvent) {
        if !has_hook(hook_id::CLIENT_TICK_PRE) {
            return;
        }
        let _guard = ScopeGuard::push(ActiveScope {
            client_mut: Some(host as *mut dyn ClientHost),
            ..ActiveScope::default()
        });
        let _ = call_hook_wire(hook_id::CLIENT_TICK_PRE, &[]);
    }

    fn client_tick_post(&self, host: &mut dyn ClientHost, _event: &mut ClientTickPostEvent) {
        let _ = notify_hook("client_tick_post", 0, 0);
        if !has_hook(hook_id::CLIENT_TICK_POST) {
            return;
        }
        let _guard = ScopeGuard::push(ActiveScope {
            client_mut: Some(host as *mut dyn ClientHost),
            ..ActiveScope::default()
        });
        let _ = call_hook_wire(hook_id::CLIENT_TICK_POST, &[]);
    }

    fn level_tick_post(&self, host: HostSide<'_>, _event: &mut LevelTickPostEvent) {
        let is_server = i32::from(matches!(host, HostSide::Server(_)));
        let _ = notify_hook("level_tick_post", is_server, 0);
        if !has_hook(hook_id::LEVEL_TICK_POST) {
            return;
        }
        let scope = match host {
            HostSide::Server(s) => ActiveScope {
                server_mut: Some(s as *mut dyn ServerHost),
                ..ActiveScope::default()
            },
            HostSide::Client(c) => ActiveScope {
                client_mut: Some(c as *mut dyn ClientHost),
                ..ActiveScope::default()
            },
        };
        let _guard = ScopeGuard::push(scope);
        let _ = call_hook_wire(hook_id::LEVEL_TICK_POST, &[]);
    }

    fn menu_clicked(&self, host: &mut dyn ServerHost, event: &mut MenuClickedEvent<'_>) -> Flow {
        if !has_hook(hook_id::MENU_CLICKED) {
            return Flow::Continue;
        }
        let mut w = Writer::new();
        w.put_str(event.menu);
        w.put(&event.uuid);
        w.put(&event.window);
        w.put(&event.slot);
        w.put(&event.button);
        w.put(&event.mode);
        let _guard = ScopeGuard::push(ActiveScope {
            server_mut: Some(host as *mut dyn ServerHost),
            ..ActiveScope::default()
        });
        if let Some(reply) = call_hook_wire(hook_id::MENU_CLICKED, &w.into_bytes()) {
            let mut r = Reader::new(&reply);
            if matches!(r.take::<bool>(), Ok(true)) {
                return Flow::Cancel;
            }
        }
        Flow::Continue
    }

    fn menu_removed(&self, host: &mut dyn ServerHost, event: &mut MenuRemovedEvent<'_>) {
        if !has_hook(hook_id::MENU_CLOSED) {
            return;
        }
        let mut w = Writer::new();
        w.put_str(event.menu);
        w.put(&event.uuid);
        w.put(&event.window);
        let _guard = ScopeGuard::push(ActiveScope {
            server_mut: Some(host as *mut dyn ServerHost),
            ..ActiveScope::default()
        });
        let _ = call_hook_wire(hook_id::MENU_CLOSED, &w.into_bytes());
    }

    fn right_click_block(
        &self,
        host: HostSide<'_>,
        event: &mut RightClickBlockEvent<'_>,
    ) -> Flow {
        if !has_hook(hook_id::RIGHT_CLICK_BLOCK) {
            return Flow::Continue;
        }
        let mut w = Writer::new();
        put_block_click(&mut w, event.click);
        w.put(&*event.use_block);
        w.put(&*event.use_item);
        w.put(&*event.cancellation_result);
        w.put(&event.cancelled);
        let scope = match host {
            HostSide::Server(s) => ActiveScope {
                server_mut: Some(s as *mut dyn ServerHost),
                ..ActiveScope::default()
            },
            HostSide::Client(c) => ActiveScope {
                client_mut: Some(c as *mut dyn ClientHost),
                ..ActiveScope::default()
            },
        };
        let _guard = ScopeGuard::push(scope);
        if let Some(reply) = call_hook_wire(hook_id::RIGHT_CLICK_BLOCK, &w.into_bytes()) {
            let mut r = Reader::new(&reply);
            if let Ok(ub) = r.take::<TriState>() {
                *event.use_block = ub;
            }
            if let Ok(ui) = r.take::<TriState>() {
                *event.use_item = ui;
            }
            if let Ok(cr) = r.take::<InteractionResult>() {
                *event.cancellation_result = cr;
            }
            if matches!(r.take::<bool>(), Ok(true)) {
                event.cancelled = true;
                return Flow::Cancel;
            }
        }
        Flow::Continue
    }

    fn right_click_item(
        &self,
        host: HostSide<'_>,
        event: &mut RightClickItemEvent<'_>,
    ) -> Flow {
        if !has_hook(hook_id::RIGHT_CLICK_ITEM) {
            return Flow::Continue;
        }
        let mut w = Writer::new();
        put_item_click(&mut w, event.click);
        w.put(&*event.cancellation_result);
        w.put(&event.cancelled);
        let scope = match host {
            HostSide::Server(s) => ActiveScope {
                server_mut: Some(s as *mut dyn ServerHost),
                ..ActiveScope::default()
            },
            HostSide::Client(c) => ActiveScope {
                client_mut: Some(c as *mut dyn ClientHost),
                ..ActiveScope::default()
            },
        };
        let _guard = ScopeGuard::push(scope);
        if let Some(reply) = call_hook_wire(hook_id::RIGHT_CLICK_ITEM, &w.into_bytes()) {
            let mut r = Reader::new(&reply);
            if let Ok(cr) = r.take::<InteractionResult>() {
                *event.cancellation_result = cr;
            }
            if matches!(r.take::<bool>(), Ok(true)) {
                event.cancelled = true;
                return Flow::Cancel;
            }
        }
        Flow::Continue
    }

    fn screen_render_pre(
        &self,
        host: &dyn ClientHost,
        event: &mut ScreenRenderPreEvent<'_>,
    ) -> Flow {
        if !has_hook(hook_id::SCREEN_RENDER_PRE) {
            return Flow::Continue;
        }
        let mut w = Writer::new();
        put_screen_view(&mut w, event.screen);
        w.put(&event.cancelled);
        let _guard = ScopeGuard::push(ActiveScope {
            client: Some(host as *const dyn ClientHost),
            draw: Some(event.draw as *mut dyn DrawContext),
            ..ActiveScope::default()
        });
        if let Some(reply) = call_hook_wire(hook_id::SCREEN_RENDER_PRE, &w.into_bytes()) {
            let mut r = Reader::new(&reply);
            if matches!(r.take::<bool>(), Ok(true)) {
                event.cancelled = true;
                return Flow::Cancel;
            }
        }
        Flow::Continue
    }

    fn screen_render_post(&self, host: &dyn ClientHost, event: &mut ScreenRenderPostEvent<'_>) {
        if !has_hook(hook_id::SCREEN_RENDER_POST) {
            return;
        }
        let mut w = Writer::new();
        put_screen_view(&mut w, event.screen);
        let _guard = ScopeGuard::push(ActiveScope {
            client: Some(host as *const dyn ClientHost),
            draw: Some(event.draw as *mut dyn DrawContext),
            ..ActiveScope::default()
        });
        let _ = call_hook_wire(hook_id::SCREEN_RENDER_POST, &w.into_bytes());
    }

    fn screen_mouse_button_pressed_pre(
        &self,
        host: &mut dyn ClientHost,
        event: &mut ScreenMouseButtonPressedPreEvent<'_>,
    ) -> Flow {
        if !has_hook(hook_id::SCREEN_MOUSE_BUTTON_PRESSED_PRE) {
            return Flow::Continue;
        }
        let mut w = Writer::new();
        put_screen_view(&mut w, event.screen);
        w.put(&event.button);
        w.put(&event.modifiers);
        w.put(&event.double_click);
        w.put(&event.cancelled);
        let _guard = ScopeGuard::push(ActiveScope {
            client_mut: Some(host as *mut dyn ClientHost),
            ..ActiveScope::default()
        });
        if let Some(reply) =
            call_hook_wire(hook_id::SCREEN_MOUSE_BUTTON_PRESSED_PRE, &w.into_bytes())
        {
            let mut r = Reader::new(&reply);
            if matches!(r.take::<bool>(), Ok(true)) {
                event.cancelled = true;
                return Flow::Cancel;
            }
        }
        Flow::Continue
    }

    fn screen_mouse_button_released_pre(
        &self,
        host: &mut dyn ClientHost,
        event: &mut ScreenMouseButtonReleasedPreEvent<'_>,
    ) -> Flow {
        if !has_hook(hook_id::SCREEN_MOUSE_BUTTON_RELEASED_PRE) {
            return Flow::Continue;
        }
        let mut w = Writer::new();
        put_screen_view(&mut w, event.screen);
        w.put(&event.button);
        w.put(&event.modifiers);
        w.put(&event.cancelled);
        let _guard = ScopeGuard::push(ActiveScope {
            client_mut: Some(host as *mut dyn ClientHost),
            ..ActiveScope::default()
        });
        if let Some(reply) =
            call_hook_wire(hook_id::SCREEN_MOUSE_BUTTON_RELEASED_PRE, &w.into_bytes())
        {
            let mut r = Reader::new(&reply);
            if matches!(r.take::<bool>(), Ok(true)) {
                event.cancelled = true;
                return Flow::Cancel;
            }
        }
        Flow::Continue
    }

    fn screen_key_pressed_pre(
        &self,
        host: &mut dyn ClientHost,
        event: &mut ScreenKeyPressedPreEvent<'_>,
    ) -> Flow {
        if !has_hook(hook_id::SCREEN_KEY_PRESSED_PRE) {
            return Flow::Continue;
        }
        let mut w = Writer::new();
        put_screen_view(&mut w, event.screen);
        w.put_str(event.key);
        w.put(&event.repeat);
        w.put(&event.modifiers);
        w.put(&event.cancelled);
        let _guard = ScopeGuard::push(ActiveScope {
            client_mut: Some(host as *mut dyn ClientHost),
            ..ActiveScope::default()
        });
        if let Some(reply) = call_hook_wire(hook_id::SCREEN_KEY_PRESSED_PRE, &w.into_bytes()) {
            let mut r = Reader::new(&reply);
            if matches!(r.take::<bool>(), Ok(true)) {
                event.cancelled = true;
                return Flow::Cancel;
            }
        }
        Flow::Continue
    }

    fn screen_char_typed_pre(
        &self,
        host: &mut dyn ClientHost,
        event: &mut ScreenCharTypedPreEvent<'_>,
    ) -> Flow {
        if !has_hook(hook_id::SCREEN_CHAR_TYPED_PRE) {
            return Flow::Continue;
        }
        let mut w = Writer::new();
        put_screen_view(&mut w, event.screen);
        w.put(&(event.c as u32));
        w.put(&event.modifiers);
        w.put(&event.cancelled);
        let _guard = ScopeGuard::push(ActiveScope {
            client_mut: Some(host as *mut dyn ClientHost),
            ..ActiveScope::default()
        });
        if let Some(reply) = call_hook_wire(hook_id::SCREEN_CHAR_TYPED_PRE, &w.into_bytes()) {
            let mut r = Reader::new(&reply);
            if matches!(r.take::<bool>(), Ok(true)) {
                event.cancelled = true;
                return Flow::Cancel;
            }
        }
        Flow::Continue
    }

    fn render_gui_pre(&self, _host: &dyn ClientHost, _event: &mut RenderGuiPreEvent) -> Flow {
        Flow::Continue
    }

    fn render_gui_post(&self, host: &dyn ClientHost, event: &mut RenderGuiPostEvent<'_>) {
        let _guard = ScopeGuard::push(ActiveScope {
            client: Some(host as *const dyn ClientHost),
            draw: Some(event.draw as *mut dyn DrawContext),
            ..ActiveScope::default()
        });
        let _ = notify_hook("render_gui_post", 0, 0);
    }

    fn player_tick_post(&self, host: HostSide<'_>, _event: &mut PlayerTickPostEvent) {
        if !has_hook(hook_id::PLAYER_TICK_POST) {
            return;
        }
        let scope = match host {
            HostSide::Server(s) => ActiveScope {
                server_mut: Some(s as *mut dyn ServerHost),
                ..ActiveScope::default()
            },
            HostSide::Client(c) => ActiveScope {
                client_mut: Some(c as *mut dyn ClientHost),
                ..ActiveScope::default()
            },
        };
        let _guard = ScopeGuard::push(scope);
        let _ = call_hook_wire(hook_id::PLAYER_TICK_POST, &[]);
    }

    fn player_logged_in(&self, host: &mut dyn ServerHost, event: &mut PlayerLoggedInEvent<'_>) {
        let _ = notify_hook("player_logged_in", 0, 0);
        if !has_hook(hook_id::PLAYER_LOGGED_IN) {
            return;
        }
        let mut w = Writer::new();
        w.put(&event.player);
        w.put_str(event.name);
        let _guard = ScopeGuard::push(ActiveScope {
            server_mut: Some(host as *mut dyn ServerHost),
            ..ActiveScope::default()
        });
        let _ = call_hook_wire(hook_id::PLAYER_LOGGED_IN, &w.into_bytes());
    }

    fn player_logged_out(&self, host: &mut dyn ServerHost, event: &mut PlayerLoggedOutEvent<'_>) {
        if !has_hook(hook_id::PLAYER_LOGGED_OUT) {
            return;
        }
        let mut w = Writer::new();
        w.put(&event.player);
        w.put_str(event.name);
        let _guard = ScopeGuard::push(ActiveScope {
            server_mut: Some(host as *mut dyn ServerHost),
            ..ActiveScope::default()
        });
        let _ = call_hook_wire(hook_id::PLAYER_LOGGED_OUT, &w.into_bytes());
    }

    fn player_break_speed(
        &self,
        host: HostSide<'_>,
        event: &mut PlayerBreakSpeedEvent,
    ) -> Flow {
        if !has_hook(hook_id::PLAYER_BREAK_SPEED) {
            return Flow::Continue;
        }
        let scope = match host {
            HostSide::Server(s) => ActiveScope {
                server_mut: Some(s as *mut dyn ServerHost),
                ..ActiveScope::default()
            },
            HostSide::Client(c) => ActiveScope {
                client_mut: Some(c as *mut dyn ClientHost),
                ..ActiveScope::default()
            },
        };
        let _guard = ScopeGuard::push(scope);
        let _ = event;
        Flow::Continue
    }

    fn player_destroyed_block(
        &self,
        host: &mut dyn ServerHost,
        event: &mut PlayerDestroyedBlockEvent,
    ) {
        if !has_hook(hook_id::PLAYER_DESTROYED_BLOCK) {
            return;
        }
        let mut w = Writer::new();
        w.put(&event.pos);
        w.put(&event.state);
        w.put(&event.block_entity);
        let _guard = ScopeGuard::push(ActiveScope {
            server_mut: Some(host as *mut dyn ServerHost),
            ..ActiveScope::default()
        });
        let _ = call_hook_wire(hook_id::PLAYER_DESTROYED_BLOCK, &w.into_bytes());
    }

    fn attack_entity(&self, host: &mut dyn ServerHost, event: &mut AttackEntityEvent<'_>) -> Flow {
        if !has_hook(hook_id::ATTACK_ENTITY) {
            return Flow::Continue;
        }
        let mut w = Writer::new();
        w.put(&event.entity);
        w.put_str(event.kind);
        w.put(&event.pos);
        w.put(&event.cancelled);
        let _guard = ScopeGuard::push(ActiveScope {
            server_mut: Some(host as *mut dyn ServerHost),
            ..ActiveScope::default()
        });
        if let Some(reply) = call_hook_wire(hook_id::ATTACK_ENTITY, &w.into_bytes()) {
            let mut r = Reader::new(&reply);
            if matches!(r.take::<bool>(), Ok(true)) {
                event.cancelled = true;
                return Flow::Cancel;
            }
        }
        Flow::Continue
    }

    fn item_attribute_modifier(&self, _event: &mut ItemAttributeModifierEvent<'_>) {
        if !has_hook(hook_id::ITEM_ATTRIBUTE_MODIFIER) {
            return;
        }
    }

    fn compute_fov(&self, host: &dyn ClientHost, event: &mut ComputeFovEvent) {
        if has_hook(hook_id::COMPUTE_FOV) {
            let mut w = Writer::new();
            w.put(&event.partial);
            w.put(&event.degrees);
            let _guard = ScopeGuard::push(ActiveScope {
                client: Some(host as *const dyn ClientHost),
                ..ActiveScope::default()
            });
            if let Some(reply) = call_hook_wire(hook_id::COMPUTE_FOV, &w.into_bytes()) {
                let mut r = Reader::new(&reply);
                if let Ok(deg) = r.take::<f32>() {
                    if deg.is_finite() && (1.0..=179.0).contains(&deg) {
                        event.degrees = deg;
                        return;
                    }
                }
            }
        }
        let next = unsafe { sr_wasm_mods_compute_fov(event.partial, event.degrees) };
        if next.is_finite() && (1.0..=179.0).contains(&next) {
            event.degrees = next;
        }
    }

    fn mouse_scrolling(
        &self,
        host: &mut dyn ClientHost,
        event: &mut MouseScrollingEvent,
    ) -> Flow {
        if has_hook(hook_id::MOUSE_SCROLLING) {
            let mut w = Writer::new();
            w.put(&event.scroll);
            w.put(&event.accumulated);
            let _guard = ScopeGuard::push(ActiveScope {
                client_mut: Some(host as *mut dyn ClientHost),
                ..ActiveScope::default()
            });
            if let Some(reply) = call_hook_wire(hook_id::MOUSE_SCROLLING, &w.into_bytes()) {
                let mut r = Reader::new(&reply);
                if matches!(r.take::<bool>(), Ok(true)) {
                    return Flow::Cancel;
                }
            }
        }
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
}

/// Returns a synthetic `ModEntry` if the browser shell has dynamically linked
/// at least one `.hmod` / `.smod` `mod.wasm` guest. Zero overhead otherwise.
pub(crate) fn try_create() -> Option<ModEntry> {
    let count = unsafe { sr_wasm_mods_count() };
    if count == 0 {
        return None;
    }
    log::info!(
        "Sunrise wasm-bridge: installing browser dynamic WASM mod bridge ({count} linked mod(s), Horizon ABI v1)"
    );
    Some(ModEntry::new("__browser_wasm_mods", Box::new(WasmBridgeMod)))
}
