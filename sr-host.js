// sr 导入模块实现（由 main.js 注入运行时上下文；glue 通过 import map 引用本模块）。
'use strict';

const ctx = {
  memory: null,
  write: () => 0,
  exit: () => { throw new Error('sr_exit 在引导前被调用'); },
  spawn: () => -1,
};

const hookDec = new TextDecoder('utf-8', { fatal: false });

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

export function sr_wasm_mods_notify_hook(hookPtr, hookLen, arg0, arg1) {
  const mgr = globalThis.SunriseWasmMods;
  if (!mgr || mgr.count() === 0 || (typeof mgr.hasActiveBridge === 'function' && !mgr.hasActiveBridge())) return 0;
  if (!ctx.memory || !(hookLen > 0) || hookLen > 128) return 0;
  try {
    const raw = new Uint8Array(ctx.memory.buffer, hookPtr >>> 0, hookLen >>> 0).slice();
    const hookName = hookDec.decode(raw);
    return mgr.notifyEngineHook(hookName, arg0 | 0, arg1 | 0) | 0;
  } catch {
    return 0;
  }
}

export function sr_wasm_mods_compute_fov(partial, currentDegrees) {
  const mgr = globalThis.SunriseWasmMods;
  if (!mgr || mgr.count() === 0 || (typeof mgr.hasActiveBridge === 'function' && !mgr.hasActiveBridge())) return currentDegrees;
  try {
    return mgr.computeEngineFov(partial, currentDegrees);
  } catch {
    return currentDegrees;
  }
}
