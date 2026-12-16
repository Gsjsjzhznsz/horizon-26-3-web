// sr 导入模块实现（由 main.js 注入运行时上下文；glue 通过 import map 引用本模块）。
'use strict';

const ctx = {
  memory: null,
  write: () => 0,
  exit: () => { throw new Error('sr_exit 在引导前被调用'); },
  spawn: () => -1,
};

export function setSrContext(next) {
  Object.assign(ctx, next);
}

export function sr_now() {
  return performance.now();
}

export function sr_epoch() {
  return Date.now();
}

export function sr_write(fd, ptr, len) {
  return ctx.write(fd, ptr, len);
}

export function sr_exit(code) {
  ctx.exit(code);
}

export function sr_thread_spawn(tid) {
  return ctx.spawn(tid);
}

// ─── 动态 WASM 模组（.hmod / .smod mod.wasm）宿主桥接导出 ──────────────────
export function sr_wasm_mods_count() {
  return globalThis.SunriseWasmMods ? globalThis.SunriseWasmMods.count() : 0;
}

export function sr_wasm_mods_notify_hook(hookId, arg0, arg1) {
  return globalThis.SunriseWasmMods
    ? globalThis.SunriseWasmMods.notifyEngineHook(hookId | 0, arg0 | 0, arg1 | 0)
    : 0;
}
