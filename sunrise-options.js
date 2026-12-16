// ============================================================================
// sunrise-options.js — Sunrise 引擎高级选项读写（与 Quartz Launcher sunrise.rs 同构）
// 非破坏性读写 VFS/IndexedDB 中的：
//   - /tmp/sunrise/options.txt
//   - /tmp/sunrise/sunrise-graphics.txt
//   - /tmp/sunrise/sunrise-extras.txt
// ============================================================================
'use strict';

export const DEFAULT_OPTIONS = {
  // options.txt
  renderDistance: 10,
  simulationDistance: 8,
  maxFps: 120,
  vsync: true,
  fov: 70,
  guiScale: 0,
  graphicsPreset: 'fancy',
  clouds: 'fast',
  particles: 0,
  smoothLighting: true,
  entityShadows: true,
  mipmapLevels: 4,
  gamma: 0.5,
  lang: 'zh_cn',

  // sunrise-graphics.txt
  preset: 'balanced',
  lodDistance: 0,
  farDetail: 'full',
  resolutionScale: 100,
  dynamicResolution: false,
  targetFps: 60,
  caveCulling: true,
  gpuCulling: 'auto',
  entityCulling: 'async',
  particleCulling: 'async',
  leafCulling: 'hidden',
  workers: 0,
  parallelTick: 'auto',
  wasmMemoryMode: 'auto',
  graphicsBackend: 'auto',
  fxaa: false,
  taa: false,
  upscaling: 'native',
  frameGeneration: 'off',
  hdr: 'auto',
  batteryMode: false,
  batchTranslucent: true,
  shadowCache: true,
  sky: true,
  fog: true,
  weather: true,
  animatedTextures: true,
  pickedShaderPack: '',

  // sunrise-extras.txt
  fullbright: false,
  dynamicLights: false,
  hideBlockParticles: false,
  sort: true,
  mouseTweaks: true,
  pregen: false,

  // derived
  availableShaderPacks: [],
};

const dec = new TextDecoder();
const enc = new TextEncoder();

function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

function parseKvText(text) {
  const map = new Map();
  if (!text) return map;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf(':');
    if (idx > 0) {
      map.set(line.slice(0, idx).trim(), line.slice(idx + 1).trim());
    }
  }
  return map;
}

function updateKvText(existingText, updates) {
  const updateMap = new Map(updates);
  const seen = new Set();
  const out = [];
  if (existingText) {
    for (const raw of existingText.split('\n')) {
      const line = raw.replace(/\r$/, '');
      const idx = line.indexOf(':');
      if (idx > 0) {
        const key = line.slice(0, idx).trim();
        if (updateMap.has(key)) {
          out.push(`${key}:${updateMap.get(key)}`);
          seen.add(key);
          continue;
        }
      }
      if (line.length > 0) out.push(line);
    }
  }
  for (const [k, v] of updates) {
    if (!seen.has(k)) out.push(`${k}:${v}`);
  }
  return out.join('\n') + '\n';
}

function parseIntDef(map, key, def, lo, hi) {
  const v = map.get(key);
  if (v == null) return def;
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? clamp(n, lo, hi) : def;
}

function parseBoolDef(map, key, def) {
  const v = map.get(key);
  if (v == null) return def;
  const low = v.toLowerCase();
  if (low === 'true' || low === '1' || low === 'on') return true;
  if (low === 'false' || low === '0' || low === 'off') return false;
  return def;
}

async function readFileText(path) {
  const F = globalThis.SRFiles;
  if (!F) return '';
  try {
    const bytes = await F.read(path);
    return bytes ? dec.decode(bytes) : '';
  } catch { return ''; }
}

async function writeKvFile(path, updates) {
  const F = globalThis.SRFiles;
  if (!F) return;
  const prev = await readFileText(path);
  const next = updateKvText(prev, updates);
  await F.install(path, enc.encode(next));
}

export async function loadSunriseOptions() {
  const F = globalThis.SRFiles;
  const o = { ...DEFAULT_OPTIONS, availableShaderPacks: [] };
  if (!F) return o;

  const [optText, gfxText, extText, shaderFiles] = await Promise.all([
    readFileText(F.dirs.options),
    readFileText(F.dirs.graphics),
    readFileText(F.dirs.extras),
    F.list(F.dirs.shaders).catch(() => []),
  ]);

  const opt = parseKvText(optText);
  const gfx = parseKvText(gfxText);
  const ext = parseKvText(extText);

  // options.txt
  o.renderDistance = parseIntDef(opt, 'renderDistance', o.renderDistance, 2, 64);
  o.simulationDistance = parseIntDef(opt, 'simulationDistance', o.simulationDistance, 5, 32);
  o.maxFps = parseIntDef(opt, 'maxFps', o.maxFps, 10, 260);
  o.vsync = parseBoolDef(opt, 'enableVsync', o.vsync);
  if (opt.has('fov')) {
    const raw = Number.parseFloat(opt.get('fov'));
    if (Number.isFinite(raw)) o.fov = clamp(Math.round(raw * 40 + 70), 30, 110);
  }
  o.guiScale = parseIntDef(opt, 'guiScale', o.guiScale, 0, 6);
  if (['fast', 'fancy', 'fabulous', 'custom'].includes(opt.get('graphicsPreset'))) {
    o.graphicsPreset = opt.get('graphicsPreset');
  }
  if (['false', 'fast', 'true'].includes(opt.get('renderClouds'))) {
    o.clouds = opt.get('renderClouds');
  }
  o.particles = parseIntDef(opt, 'particles', o.particles, 0, 2);
  o.smoothLighting = parseBoolDef(opt, 'ao', o.smoothLighting);
  o.entityShadows = parseBoolDef(opt, 'entityShadows', o.entityShadows);
  o.mipmapLevels = parseIntDef(opt, 'mipmapLevels', o.mipmapLevels, 0, 4);
  if (opt.has('gamma')) {
    const g = Number.parseFloat(opt.get('gamma'));
    if (Number.isFinite(g)) o.gamma = clamp(g, 0, 1);
  }
  if (opt.get('lang')) o.lang = opt.get('lang');

  // sunrise-graphics.txt
  if (['full_performance', 'performance', 'balanced', 'quality', 'ultra', 'custom'].includes(gfx.get('preset'))) {
    o.preset = gfx.get('preset');
  }
  o.lodDistance = parseIntDef(gfx, 'lodDistance', o.lodDistance, 0, 512);
  if (['full', 'reduced'].includes(gfx.get('farDetail'))) o.farDetail = gfx.get('farDetail');
  o.resolutionScale = parseIntDef(gfx, 'resolutionScale', o.resolutionScale, 50, 200);
  o.dynamicResolution = parseBoolDef(gfx, 'dynamicResolution', o.dynamicResolution);
  o.targetFps = parseIntDef(gfx, 'targetFps', o.targetFps, 30, 240);
  o.caveCulling = parseBoolDef(gfx, 'caveCulling', o.caveCulling);
  const gc = gfx.get('gpuCulling');
  if (gc === 'true' || gc === 'on') o.gpuCulling = 'on';
  else if (gc === 'auto') o.gpuCulling = 'auto';
  else if (gc === 'false' || gc === 'off') o.gpuCulling = 'off';

  const ec = gfx.get('entityCulling');
  if (ec === 'sync' || ec === 'synchronous' || ec === 'true') o.entityCulling = 'sync';
  else if (ec === 'async' || ec === 'asynchronous') o.entityCulling = 'async';
  else if (ec === 'off' || ec === 'false') o.entityCulling = 'off';

  const pc = gfx.get('particleCulling');
  if (pc === 'sync' || pc === 'synchronous') o.particleCulling = 'sync';
  else if (pc === 'async' || pc === 'asynchronous') o.particleCulling = 'async';
  else if (pc === 'off') o.particleCulling = 'off';

  if (['off', 'hidden', 'solid', 'solid_aggressive', 'hollow'].includes(gfx.get('leafCulling'))) {
    o.leafCulling = gfx.get('leafCulling');
  }
  o.workers = parseIntDef(gfx, 'workers', o.workers, 0, 32);
  if (['off', 'auto', 'on'].includes(gfx.get('parallelTick'))) o.parallelTick = gfx.get('parallelTick');
  o.fxaa = parseBoolDef(gfx, 'fxaa', o.fxaa);
  o.taa = parseBoolDef(gfx, 'taa', o.taa);
  if (['native', 'quality', 'balanced', 'performance', 'ultraPerformance'].includes(gfx.get('upscaling'))) {
    o.upscaling = gfx.get('upscaling');
  }
  if (['off', 'fsr3.1'].includes(gfx.get('frameGeneration'))) o.frameGeneration = gfx.get('frameGeneration');
  const hdr = gfx.get('hdr');
  if (hdr === 'true' || hdr === 'on') o.hdr = 'on';
  else if (hdr === 'auto') o.hdr = 'auto';
  else if (hdr === 'false' || hdr === 'off') o.hdr = 'off';

  o.batteryMode = parseBoolDef(gfx, 'batteryMode', o.batteryMode);
  o.batchTranslucent = parseBoolDef(gfx, 'batchTranslucent', o.batchTranslucent);
  o.shadowCache = parseBoolDef(gfx, 'shadowCache', o.shadowCache);
  o.sky = parseBoolDef(gfx, 'sky', o.sky);
  o.fog = parseBoolDef(gfx, 'fog', o.fog);
  o.weather = parseBoolDef(gfx, 'weather', o.weather);
  o.animatedTextures = parseBoolDef(gfx, 'animatedTextures', o.animatedTextures);
  if (gfx.has('pickedShaderPack')) o.pickedShaderPack = gfx.get('pickedShaderPack') || '';

  // sunrise-extras.txt
  o.fullbright = parseBoolDef(ext, 'fullbright', o.fullbright);
  o.dynamicLights = parseBoolDef(ext, 'dynamicLights', o.dynamicLights);
  o.hideBlockParticles = parseBoolDef(ext, 'hideBlockParticles', o.hideBlockParticles);
  o.sort = parseBoolDef(ext, 'sort', o.sort);
  o.mouseTweaks = parseBoolDef(ext, 'mouseTweaks', o.mouseTweaks);
  o.pregen = parseBoolDef(ext, 'pregen', o.pregen);

  // available shader packs
  const seen = new Set();
  for (const name of shaderFiles) {
    const top = name.includes('/') ? name.slice(0, name.indexOf('/')) : name;
    if (top && !seen.has(top)) { seen.add(top); o.availableShaderPacks.push(top); }
  }
  o.availableShaderPacks.sort();
  try {
    const memPref = localStorage.getItem('sr_wasm_mem_mode');
    if (memPref) o.wasmMemoryMode = memPref;
    const gfxPref = localStorage.getItem('sr_gfx_backend');
    if (gfxPref) o.graphicsBackend = gfxPref;
  } catch {}
  return o;
}

export async function saveSunriseOptions(o) {
  try {
    localStorage.setItem('sr_wasm_mem_mode', String(o.wasmMemoryMode || 'auto'));
    localStorage.setItem('sr_gfx_backend', String(o.graphicsBackend || 'auto'));
  } catch {}
  const F = globalThis.SRFiles;
  if (!F) return o;
  const b = (v) => (v ? 'true' : 'false');
  const fovEncoded = ((clamp(o.fov, 30, 110) - 70) / 40).toFixed(4);
  const gammaStr = clamp(Number(o.gamma) || 0.5, 0, 1).toFixed(2);
  const gpuCull = o.gpuCulling === 'on' ? 'true' : (o.gpuCulling === 'auto' ? 'auto' : 'false');
  const hdrVal = o.hdr === 'on' ? 'true' : (o.hdr === 'auto' ? 'auto' : 'false');

  await writeKvFile(F.dirs.options, [
    ['renderDistance', String(clamp(o.renderDistance, 2, 64))],
    ['simulationDistance', String(clamp(o.simulationDistance, 5, 32))],
    ['maxFps', String(clamp(o.maxFps, 10, 260))],
    ['enableVsync', b(o.vsync)],
    ['fov', fovEncoded],
    ['guiScale', String(clamp(o.guiScale, 0, 6))],
    ['graphicsPreset', o.graphicsPreset],
    ['renderClouds', o.clouds],
    ['particles', String(clamp(o.particles, 0, 2))],
    ['ao', b(o.smoothLighting)],
    ['entityShadows', b(o.entityShadows)],
    ['mipmapLevels', String(clamp(o.mipmapLevels, 0, 4))],
    ['gamma', gammaStr],
    ['lang', o.lang || 'zh_cn'],
  ]);

  await writeKvFile(F.dirs.graphics, [
    ['preset', o.preset],
    ['lodDistance', String(clamp(o.lodDistance, 0, 512))],
    ['farDetail', o.farDetail],
    ['resolutionScale', String(clamp(o.resolutionScale, 50, 200))],
    ['dynamicResolution', b(o.dynamicResolution)],
    ['targetFps', String(clamp(o.targetFps, 30, 240))],
    ['caveCulling', b(o.caveCulling)],
    ['gpuCulling', gpuCull],
    ['entityCulling', o.entityCulling],
    ['particleCulling', o.particleCulling],
    ['leafCulling', o.leafCulling],
    ['workers', String(clamp(o.workers, 0, 32))],
    ['parallelTick', o.parallelTick],
    ['fxaa', b(o.fxaa)],
    ['taa', b(o.taa)],
    ['upscaling', o.upscaling],
    ['frameGeneration', o.frameGeneration],
    ['hdr', hdrVal],
    ['batteryMode', b(o.batteryMode)],
    ['batchTranslucent', b(o.batchTranslucent)],
    ['shadowCache', b(o.shadowCache)],
    ['sky', b(o.sky)],
    ['fog', b(o.fog)],
    ['weather', b(o.weather)],
    ['animatedTextures', b(o.animatedTextures)],
    ['pickedShaderPack', o.pickedShaderPack || ''],
  ]);

  await writeKvFile(F.dirs.extras, [
    ['fullbright', b(o.fullbright)],
    ['dynamicLights', b(o.dynamicLights)],
    ['hideBlockParticles', b(o.hideBlockParticles)],
    ['sort', b(o.sort)],
    ['mouseTweaks', b(o.mouseTweaks)],
    ['pregen', b(o.pregen)],
  ]);

  return loadSunriseOptions();
}

export function applyPresetToOptions(opts, mode) {
  const o = { ...opts };
  if (mode === 'mobile_smooth') {
    Object.assign(o, {
      preset: 'performance',
      renderDistance: 8,
      simulationDistance: 6,
      resolutionScale: 75,
      dynamicResolution: true,
      targetFps: 60,
      maxFps: 60,
      graphicsPreset: 'fast',
      clouds: 'false',
      particles: 1,
      entityShadows: false,
      caveCulling: true,
      gpuCulling: 'auto',
      entityCulling: 'async',
      particleCulling: 'async',
      leafCulling: 'solid',
      batteryMode: true,
    });
  } else if (mode === 'balanced') {
    Object.assign(o, {
      preset: 'balanced',
      renderDistance: 12,
      simulationDistance: 8,
      resolutionScale: 100,
      dynamicResolution: false,
      targetFps: 60,
      maxFps: 120,
      graphicsPreset: 'fancy',
      clouds: 'fast',
      particles: 0,
      entityShadows: true,
      caveCulling: true,
      gpuCulling: 'auto',
      entityCulling: 'async',
      particleCulling: 'async',
      leafCulling: 'hidden',
      batteryMode: false,
    });
  } else if (mode === 'quality') {
    Object.assign(o, {
      preset: 'quality',
      renderDistance: 16,
      simulationDistance: 12,
      resolutionScale: 100,
      dynamicResolution: false,
      targetFps: 60,
      maxFps: 260,
      graphicsPreset: 'fabulous',
      clouds: 'true',
      particles: 0,
      smoothLighting: true,
      entityShadows: true,
      fxaa: true,
      batteryMode: false,
    });
  }
  return o;
}
