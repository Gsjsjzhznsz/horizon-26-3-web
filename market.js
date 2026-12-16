// ============================================================================
// market.js — Quartz 风格下载中心（Sunrise Web 壳层）
// 聚合三大 Rust MC 模组源 + Modrinth 资源包 / 光影包：
//   - Sunrise (.smod): sunrise-aot-mods + 本地镜像 + sunrise-org v2
//   - Horizon (.hmod): horizon-rust.github.io/horizon-mods/index.json
//   - NCLR (.hmod WASM): nclauncher.top / NCLR-ModRegistry root.json -> catalog
//   - Modrinth: 资源包 (resourcepack) + 光影包 (shader)
// 支持嵌入 Home 下载中心页与游戏内浮层双模式、收藏、SHA 校验与镜像代理链。
// ============================================================================
'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const MRD = 'https://api.modrinth.com/v2';

  const SUN_UPSTREAM_URLS = [
    'https://sunrise-org.github.io/sunrise-mods/v2/index.json',
    'https://api.codetabs.com/v1/proxy/?quest=' + encodeURIComponent('https://sunrise-org.github.io/sunrise-mods/v2/index.json'),
  ];
  const SUN_AOT_URLS = [
    'https://cdn.jsdelivr.net/gh/Gsjsjzhznsz/sunrise-aot-mods@main/registry/index.json',
    'https://raw.githubusercontent.com/Gsjsjzhznsz/sunrise-aot-mods/main/registry/index.json',
    'market/registry/index.json',
  ];
  const HORIZON_REG_URLS = [
    'https://horizon-rust.github.io/horizon-mods/index.json',
    'https://cdn.jsdelivr.net/gh/horizon-rust/horizon-mods@main/index.json',
    'https://raw.githubusercontent.com/horizon-rust/horizon-mods/main/index.json',
  ];
  const NCLR_PRIMARY_ROOT = 'https://nclauncher.top/api/v1/registry/root.json';
  const NCLR_ROOT_URLS = [
    NCLR_PRIMARY_ROOT,
    'https://corsproxy.io/?url=' + encodeURIComponent(NCLR_PRIMARY_ROOT),
    'https://api.allorigins.win/raw?url=' + encodeURIComponent(NCLR_PRIMARY_ROOT),
    'https://api.codetabs.com/v1/proxy/?quest=' + encodeURIComponent(NCLR_PRIMARY_ROOT),
  ];
  const NCLR_LOCAL_MIRROR = new URL('./market/nclr-catalog.json', window.location.href).href;

  const VENDORED_SMODS = {
    mcwtrpdoors: {
      '1.1.6': 'market/smods/mcwtrpdoors-1.1.6.smod',
      '1.1.9': 'market/smods/mcwtrpdoors-1.1.9.smod',
      '1.2.0': 'market/smods/mcwtrpdoors-1.2.0.smod',
    },
    jrftl: { '0.1.1': 'market/smods/jrftl-0.1.1.smod' },
  };

  const GH_MIRRORS = [
    (u) => 'https://gh-proxy.com/' + u,
    (u) => 'https://ghfast.top/' + u,
    (u) => 'https://api.codetabs.com/v1/proxy/?quest=' + encodeURIComponent(u),
    (u) => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u),
  ];
  const PUBLIC_MIRRORS = [
    (u) => 'https://corsproxy.io/?url=' + encodeURIComponent(u),
    (u) => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u),
    (u) => 'https://api.codetabs.com/v1/proxy/?quest=' + encodeURIComponent(u),
  ];

  function mirrorsFor(u) {
    try {
      const parsed = new URL(u, location.href);
      if (parsed.origin === location.origin) return [];
      const h = parsed.hostname;
      const isGh = /(^|\.)github\.com$/.test(h) || /(^|\.)githubusercontent\.com$/.test(h) || /(^|\.)github\.io$/.test(h);
      return (isGh ? GH_MIRRORS : PUBLIC_MIRRORS).map((fn) => ({ u: fn(parsed.href), via: '镜像' }));
    } catch {
      return PUBLIC_MIRRORS.map((fn) => ({ u: fn(u), via: '镜像' }));
    }
  }

  const FAV_KEY = 'sr_market_favorites_v1';
  function loadFavs() {
    try { return JSON.parse(localStorage.getItem(FAV_KEY) || '[]'); } catch { return []; }
  }
  function saveFavs(list) {
    try { localStorage.setItem(FAV_KEY, JSON.stringify(list)); } catch {}
  }

  let favs = loadFavs();
  let activeTab = 'mods';         // mods | resourcepacks | shaderpacks | favorites
  let modPlatform = 'all';        // all | sunrise | horizon | nclr
  let modFilter = 'all';          // all | installable
  let searchQuery = '';
  let sortMode = 'downloads';
  let mcVerFilter = 'all';
  let detailItem = null;
  let rootEl = null;
  let overlayEl = null;
  let mounted = false;

  const cache = {
    sunrise: { loaded: false, loading: false, items: [] },
    horizon: { loaded: false, loading: false, items: [] },
    nclr: { loaded: false, loading: false, items: [] },
    resourcepacks: { loaded: false, items: [], queryKey: '' },
    shaderpacks: { loaded: false, items: [], queryKey: '' },
  };
  let installedModFiles = [];
  let installedModIds = {};
  let installedPacks = [];
  let installedShaders = [];

  // COEP: require-corp 下跨源 <img> 必须带 crossorigin="anonymous" 才能凭 CORS 放行；
  // 若目标站未返回 CORS 头（如部分第三方图床/nclauncher.top），自动切换代理重试一次，仍失败则平滑降级。
  window.__mkImgErr = (img) => {
    if (!img) return;
    const orig = img.dataset.origSrc || img.getAttribute('src') || '';
    const step = Number(img.dataset.errStep || 0);
    if (step === 0 && /^https?:\/\//.test(orig) && !orig.includes('corsproxy.io')) {
      img.dataset.errStep = '1';
      img.dataset.origSrc = orig;
      img.src = 'https://corsproxy.io/?url=' + encodeURIComponent(orig);
      return;
    }
    img.onerror = null;
    img.style.display = 'none';
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }
  function fmtNum(n) {
    n = Number(n) || 0;
    if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return (n / 1e3).toFixed(1) + 'k';
    return String(n);
  }
  function fmtBytes(n) {
    n = Number(n) || 0;
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    if (n >= 1024) return (n / 1024).toFixed(1) + ' KB';
    return n + ' B';
  }
  function toast(msg) {
    try { window.SRShell?.toast?.(String(msg)); } catch {}
  }
  function setStatus(msg) {
    const el = rootEl?.querySelector('#mk-status');
    if (el) el.textContent = msg;
  }
  function setProg(pct) {
    const bar = rootEl?.querySelector('#mk-prog');
    if (!bar) return;
    bar.style.display = pct == null ? 'none' : 'block';
    if (pct != null) bar.firstElementChild.style.width = Math.min(100, Math.max(0, pct)) + '%';
  }

  async function fetchJsonTry(urls, timeoutMs = 14000) {
    for (const u of urls) {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), timeoutMs);
      try {
        const res = await fetch(u, { signal: ctl.signal });
        clearTimeout(t);
        if (!res.ok) continue;
        const json = await res.json();
        return { url: u, json };
      } catch {
        clearTimeout(t);
      }
    }
    return null;
  }

  async function fetchBinProgress(url, onProg, timeoutMs = 120000) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctl.signal });
      if (!res.ok) { clearTimeout(t); return null; }
      const total = Number(res.headers.get('Content-Length')) || 0;
      const reader = res.body.getReader();
      const chunks = [];
      let got = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.length) {
          chunks.push(value);
          got += value.length;
          if (onProg) onProg(got, total);
        }
      }
      clearTimeout(t);
      const out = new Uint8Array(got);
      let pos = 0;
      for (const c of chunks) { out.set(c, pos); pos += c.length; }
      return out;
    } catch {
      clearTimeout(t);
      return null;
    }
  }

  async function fetchBinChain(urls, onProg) {
    const chain = [];
    for (const u of urls) {
      if (!u) continue;
      chain.push({ u, via: '' });
      for (const m of mirrorsFor(u)) chain.push(m);
    }
    for (const item of chain) {
      if (item.via) setStatus(`直连受限，改走${item.via}通道下载中…`);
      const buf = await fetchBinProgress(item.u, onProg, item.via ? 300000 : 120000);
      if (buf && buf.byteLength > 0) return buf;
    }
    return null;
  }

  async function shaHex(buf, algo) {
    const h = await crypto.subtle.digest(algo, buf);
    return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  function decodeBase64Url(str) {
    const pad = str.length % 4 ? '='.repeat(4 - (str.length % 4)) : '';
    const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  // ── 刷新已装状态 ──
  async function refreshInstalled() {
    const F = globalThis.SRFiles;
    if (!F) return;
    try {
      installedModFiles = (await F.list(F.dirs.mods)).sort();
      installedPacks = (await F.list(F.dirs.packs)).sort();
      installedShaders = (await F.list(F.dirs.shaders)).sort();
      installedModIds = {};
      const listBytes = await F.read(F.dirs.modsList);
      if (listBytes) {
        new TextDecoder().decode(listBytes).split('\n').forEach((l) => {
          const m = /^mod\.([A-Za-z0-9_\-.]+):(true|false)\s*$/.exec(l.trim());
          if (m) installedModIds[m[1].toLowerCase()] = m[2] === 'true';
        });
      }
    } catch {}
  }

  function isModInstalled(id) {
    const low = String(id || '').toLowerCase();
    if (installedModIds[low] === true) return true;
    return installedModFiles.some((f) => f.replace(/\.(smod|hmod)$/i, '').toLowerCase() === low);
  }

  // ── 解析 Sunrise v2 / v1 注册表 ──
  function parseSunriseRegistry(json, baseUrl, fromAot = false) {
    const list = Array.isArray(json?.projects) ? json.projects : (Array.isArray(json?.mods) ? json.mods : []);
    return list.map((p) => {
      const id = p.mod || p.id || p.slug || '';
      const slug = p.slug || id;
      const rels = Array.isArray(p.releases) ? p.releases : (Array.isArray(p.versions) ? p.versions : []);
      const versions = rels.map((r) => {
        const f = r.file || r;
        const ver = r.version || r.version_number || 'latest';
        const vendored = VENDORED_SMODS[id]?.[ver] || VENDORED_SMODS[slug]?.[ver];
        const urls = [];
        if (vendored) urls.push(vendored);
        if (f.url) urls.push(f.url);
        return {
          version: ver,
          filename: f.filename || f.name || `${id}-${ver}.smod`,
          urls,
          size: Number(f.size) || 0,
          sha256: f.sha256 || '',
          date: r.published_at || r.published || r.date || '',
          gameVersions: r.game_versions || ['26.3'],
        };
      }).filter((v) => v.urls.length > 0);
      const rawKind = p.kind || 'mod';
      const cats = Array.isArray(p.categories) ? p.categories : [];
      const isAot = Boolean(p.delivery === 'builtin' || p.aot_builtin || p.builtin || cats.includes('aot-ok'));
      const iconPath = p.icon || (p.page ? `pages/${p.page}/icon.png` : '');
      const icon = iconPath ? (iconPath.startsWith('http') ? iconPath : baseUrl + iconPath.replace(/^\.?\//, '')) : '';
      return {
        uid: `sunrise:${id}`,
        id,
        slug,
        source: 'sunrise',
        sourceLabel: fromAot && isAot ? 'Sunrise · AOT' : 'Sunrise',
        format: isAot ? 'AOT 内置' : (rawKind === 'native-mod' ? '.smod 原生' : '.smod 内容'),
        installable: isAot || versions.length > 0,
        isAot,
        rawKind,
        title: p.name || p.title || id,
        description: p.summary || p.description || '',
        author: Array.isArray(p.authors) ? p.authors.join(', ') : (p.author || ''),
        icon,
        downloads: Number(p.downloads) || 0,
        categories: cats,
        versions,
        kind: 'mod',
      };
    }).filter((x) => x.id);
  }

  function overlaySunriseRegistries(upstreamItems, aotItems) {
    const map = new Map();
    const keyOf = (x) => String(x.id || x.slug || '').toLowerCase();
    for (const item of upstreamItems) map.set(keyOf(item), item);
    for (const aot of aotItems) {
      const k = keyOf(aot);
      const prev = map.get(k);
      if (!prev) {
        map.set(k, aot);
        continue;
      }
      // 将 sunrise-aot-mods 叠加到官方 Sunrise 源之上：保留上游图标/下载量/版本，叠加 AOT 内置状态与镜像
      const verMap = new Map();
      for (const v of prev.versions || []) verMap.set(v.version, { ...v, urls: [...v.urls] });
      for (const v of aot.versions || []) {
        const ex = verMap.get(v.version);
        if (ex) {
          for (const u of v.urls) if (!ex.urls.includes(u)) ex.urls.unshift(u);
        } else {
          verMap.set(v.version, v);
        }
      }
      const mergedVersions = Array.from(verMap.values());
      const mergedCats = Array.from(new Set([...(aot.categories || []), ...(prev.categories || [])]));
      const isAot = prev.isAot || aot.isAot;
      map.set(k, {
        ...prev,
        id: aot.id || prev.id,
        isAot,
        sourceLabel: isAot ? 'Sunrise · AOT' : prev.sourceLabel,
        format: isAot ? 'AOT 内置' : (aot.format || prev.format),
        installable: isAot || mergedVersions.length > 0,
        description: prev.description || aot.description,
        icon: prev.icon || aot.icon,
        downloads: Math.max(prev.downloads || 0, aot.downloads || 0),
        categories: mergedCats,
        versions: mergedVersions,
      });
    }
    return Array.from(map.values()).sort((a, b) => {
      if (a.isAot !== b.isAot) return a.isAot ? -1 : 1;
      if (a.installable !== b.installable) return a.installable ? -1 : 1;
      return (b.downloads || 0) - (a.downloads || 0);
    });
  }

  // ── 解析 Horizon (.hmod) 注册表 ──
  function parseHorizonRegistry(json, baseUrl) {
    const list = Array.isArray(json?.mods) ? json.mods : (Array.isArray(json?.projects) ? json.projects : (Array.isArray(json) ? json : []));
    return list.map((p) => {
      const id = p.id || p.slug || '';
      const rawKind = (p.kind || p.type || 'mod').toLowerCase();
      if (rawKind !== 'mod' && rawKind !== 'native-mod' && rawKind !== 'wasm') return null;
      const rels = Array.isArray(p.versions) ? p.versions : (Array.isArray(p.releases) ? p.releases : []);
      const versions = rels.map((r) => {
        const f = r.file || r;
        const ver = r.version || r.version_number || 'latest';
        const url = f.url || r.download_url || r.url || '';
        return {
          version: ver,
          filename: f.filename || f.name || `${id}-${ver}.hmod`,
          urls: url ? [url] : [],
          size: Number(f.size) || 0,
          sha256: f.sha256 || '',
          date: r.published_at || r.date || '',
          gameVersions: r.game_versions || ['26.3'],
        };
      }).filter((v) => v.urls.length > 0);
      const icon = p.icon_url || (p.icon ? (p.icon.startsWith('http') ? p.icon : baseUrl + p.icon.replace(/^\.?\//, '')) : '');
      return {
        uid: `horizon:${id}`,
        id,
        source: 'horizon',
        sourceLabel: 'Horizon',
        format: rawKind === 'native-mod' ? '.hmod 原生' : '.hmod WASM',
        installable: versions.length > 0,
        isAot: false,
        rawKind,
        title: p.name || p.title || id,
        description: p.summary || p.description || '',
        author: Array.isArray(p.authors) ? p.authors.join(', ') : (p.author || ''),
        icon,
        downloads: Number(p.downloads) || 0,
        categories: Array.isArray(p.categories) ? p.categories : [],
        versions,
        kind: 'mod',
      };
    }).filter((x) => x && x.id);
  }

  // ── 解析 NCLR (.hmod WASM) 注册表（支持直连 + CORS 代理回退，兼容对象/数组 root.json）──
  function extractNclrPayload(rootJson) {
    if (!rootJson) return null;
    if (typeof rootJson.payload === 'string') return rootJson.payload;
    if (Array.isArray(rootJson)) {
      const hit = rootJson.find((pair) => Array.isArray(pair) && pair[0] === 'payload' && typeof pair[1] === 'string');
      if (hit) return hit[1];
    }
    return null;
  }

  function unwrapProxyUrl(u) {
    try {
      const parsed = new URL(u);
      const q = parsed.searchParams.get('quest') || parsed.searchParams.get('url');
      if (q && /^https?:\/\//.test(q)) return q;
    } catch {}
    return u;
  }

  async function loadNclrRegistry() {
    if (cache.nclr.loaded || cache.nclr.loading) return;
    cache.nclr.loading = true;
    try {
      const pickMods = (json) => {
        if (!json || !json.mods) return [];
        return Array.isArray(json.mods)
          ? json.mods
          : (typeof json.mods === 'object' ? Object.values(json.mods) : []);
      };

      let rawMods = [];
      try {
        const rootRes = await fetchJsonTry(NCLR_ROOT_URLS, 7000);
        const rawPayload = extractNclrPayload(rootRes?.json);
        if (rootRes && rawPayload) {
          const payload = JSON.parse(decodeBase64Url(rawPayload));
          const realRootUrl = unwrapProxyUrl(rootRes.url);
          const base = realRootUrl.replace(/root\.json.*$/, '');
          const catPath = payload?.catalogJson?.path || payload?.catalog_json?.path || 'catalog.json';
          const catUrl = catPath.startsWith('http') ? catPath : base + catPath.replace(/^\.?\//, '');
          const catRes = await fetchJsonTry([catUrl, ...PUBLIC_MIRRORS.map((fn) => fn(catUrl))], 9000);
          rawMods = pickMods(catRes?.json);
        }
      } catch {}

      if (!rawMods.length) {
        const localRes = await fetchJsonTry([NCLR_LOCAL_MIRROR], 8000);
        rawMods = pickMods(localRes?.json);
      }
      if (!rawMods.length) return;
      cache.nclr.items = rawMods
        .filter((p) => p && (!p.status || p.status === 'published'))
        .map((p) => {
          const modId = p.internalId || p.slug || p.id;
          const versions = (p.versions || [])
            .filter((v) => !v.revoked && v.file && v.file.url)
            .map((v) => ({
              version: v.version || 'latest',
              filename: v.file.name || `${modId}-${v.version}.hmod`,
              urls: [v.file.url, ...(Array.isArray(v.file.mirrors) ? v.file.mirrors : [])],
              size: Number(v.file.size) || 0,
              sha256: v.file.sha256 || '',
              date: v.publishedAt || v.published_at || '',
              gameVersions: v.gameVersions || v.game_versions || ['26.3'],
            }));
          return {
            uid: `nclr:${modId}`,
            id: modId,
            source: 'nclr',
            sourceLabel: 'NCLR',
            format: '.hmod WASM',
            installable: versions.length > 0,
            isAot: false,
            rawKind: p.modType || p.mod_type || 'mod',
            title: p.name || modId,
            description: p.summary || p.description || '',
            author: Array.isArray(p.authors) ? p.authors.join(', ') : (p.author || ''),
            icon: p.iconUrl || p.icon_url || '',
            downloads: Number(p.downloads) || 0,
            categories: Array.isArray(p.categories) ? p.categories : [],
            versions,
            kind: 'mod',
          };
        });
      cache.nclr.loaded = true;
    } catch (err) {
      console.warn('[market] NCLR 源加载失败:', err);
    } finally {
      cache.nclr.loading = false;
    }
  }

  async function loadAllModRegistries(force = false) {
    if (force) {
      cache.sunrise.loaded = false;
      cache.horizon.loaded = false;
      cache.nclr.loaded = false;
    }
    setStatus('正在同步 Sunrise / Horizon / NCLR 模组源…');
    await Promise.all([
      (async () => {
        if (cache.sunrise.loaded) return;
        const [upRes, aotRes] = await Promise.all([
          fetchJsonTry(SUN_UPSTREAM_URLS, 14000),
          fetchJsonTry(SUN_AOT_URLS, 14000),
        ]);
        const upItems = upRes ? parseSunriseRegistry(upRes.json, 'https://sunrise-org.github.io/sunrise-mods/', false) : [];
        const aotItems = aotRes ? parseSunriseRegistry(aotRes.json, aotRes.url.replace(/index\.json.*$/, ''), true) : [];
        if (upItems.length || aotItems.length) {
          cache.sunrise.items = overlaySunriseRegistries(upItems, aotItems);
          cache.sunrise.loaded = true;
        }
      })(),
      (async () => {
        if (cache.horizon.loaded) return;
        const r = await fetchJsonTry(HORIZON_REG_URLS, 14000);
        if (r) {
          const base = r.url.replace(/index\.json.*$/, '');
          cache.horizon.items = parseHorizonRegistry(r.json, base);
          cache.horizon.loaded = true;
        }
      })(),
      loadNclrRegistry(),
    ]);
    const total = cache.sunrise.items.length + cache.horizon.items.length + cache.nclr.items.length;
    setStatus(`已聚合 ${total} 个模组（Sunrise ${cache.sunrise.items.length} · Horizon ${cache.horizon.items.length} · NCLR ${cache.nclr.items.length}）`);
    renderBody();
  }

  // ── Modrinth 搜索（资源包 / 光影包） ──
  async function loadModrinth(kind, force = false) {
    const projectType = kind === 'shaderpacks' ? 'shader' : 'resourcepack';
    const key = `${kind}|${searchQuery}|${sortMode}|${mcVerFilter}`;
    const bucket = cache[kind];
    if (!force && bucket.loaded && bucket.queryKey === key) {
      renderBody();
      return;
    }
    setStatus(`正在从 Modrinth 检索${kind === 'shaderpacks' ? '光影包' : '资源包'}…`);
    const facets = [[`project_type:${projectType}`]];
    if (mcVerFilter !== 'all') facets.push([`versions:${mcVerFilter}`]);
    const params = new URLSearchParams({
      query: searchQuery.trim(),
      index: sortMode === 'updated' ? 'updated' : (sortMode === 'newest' ? 'newest' : (sortMode === 'relevance' ? 'relevance' : 'downloads')),
      limit: '24',
      facets: JSON.stringify(facets),
    });
    const res = await fetchJsonTry([`${MRD}/search?${params.toString()}`], 14000);
    if (!res || !Array.isArray(res.json?.hits)) {
      setStatus('Modrinth 暂时无法访问，请点击刷新重试');
      renderBody();
      return;
    }
    bucket.items = res.json.hits.map((h) => ({
      uid: `modrinth:${h.project_id}`,
      id: h.project_id,
      slug: h.slug,
      source: 'modrinth',
      sourceLabel: 'Modrinth',
      format: kind === 'shaderpacks' ? '光影 .zip' : '资源包 .zip',
      installable: true,
      title: h.title || h.slug,
      description: h.description || '',
      author: h.author || '',
      icon: h.icon_url || '',
      downloads: Number(h.downloads) || 0,
      categories: Array.isArray(h.display_categories) ? h.display_categories : [],
      gallery: Array.isArray(h.gallery) ? h.gallery : [],
      kind,
    }));
    bucket.loaded = true;
    bucket.queryKey = key;
    setStatus(`Modrinth 找到 ${res.json.total_hits ?? bucket.items.length} 个${kind === 'shaderpacks' ? '光影包' : '资源包'}`);
    renderBody();
  }

  // ── 安装逻辑 ──
  async function installModVersion(item, ver) {
    const F = globalThis.SRFiles;
    if (!F) { toast('文件系统尚未就绪'); return; }
    if (item.isAot && (!ver || !ver.urls?.length)) {
      await F.enable(item.id);
      await refreshInstalled();
      window.dispatchEvent(new CustomEvent('sr-files-changed'));
      toast(`已启用内置模组 ${item.title}（重启生效）`);
      renderBody();
      return;
    }
    if (!ver || !ver.urls?.length) { toast('该模组暂无可下载文件'); return; }
    setStatus(`正在下载 ${ver.filename}…`);
    setProg(5);
    const buf = await fetchBinChain(ver.urls, (got, total) => {
      if (total > 0) setProg((got / total) * 100);
      setStatus(`正在下载 ${ver.filename}（${fmtBytes(got)}${total ? ' / ' + fmtBytes(total) : ''}）`);
    });
    setProg(null);
    if (!buf) {
      setStatus(`下载失败：${ver.filename}`);
      toast('下载失败，请稍后重试或改用本地导入');
      return;
    }
    if (ver.sha256) {
      const gotSha = await shaHex(buf, 'SHA-256');
      if (gotSha.toLowerCase() !== ver.sha256.toLowerCase()) {
        setStatus('SHA-256 校验失败，已中止安装');
        toast('文件校验未通过');
        return;
      }
    }
    const lower = ver.filename.toLowerCase();
    if (lower.endsWith('.hmod')) {
      const stem = ver.filename.replace(/\.hmod$/i, '');
      await F.install(F.dirs.mods + stem + '.hmod', buf);
    } else {
      const fname = lower.endsWith('.smod') ? ver.filename : `${item.id}-${ver.version}.smod`;
      await F.install(F.dirs.mods + fname, buf);
    }
    await F.enable(item.id);
    await refreshInstalled();
    window.dispatchEvent(new CustomEvent('sr-files-changed'));
    setStatus(`已安装 ${item.title} ${ver.version}（重启游戏生效）`);
    toast(`已安装 ${item.title}`);
    renderBody();
  }

  async function installModrinthVersion(item, ver) {
    const F = globalThis.SRFiles;
    if (!F) { toast('文件系统尚未就绪'); return; }
    const file = (ver.files || []).find((f) => f.primary) || (ver.files || [])[0];
    if (!file || !file.url) { toast('该版本没有可下载文件'); return; }
    setStatus(`正在下载 ${file.filename}…`);
    setProg(5);
    const buf = await fetchBinChain([file.url], (got, total) => {
      if (total > 0) setProg((got / total) * 100);
      setStatus(`正在下载 ${file.filename}（${fmtBytes(got)}${total ? ' / ' + fmtBytes(total) : ''}）`);
    });
    setProg(null);
    if (!buf) {
      setStatus(`下载失败：${file.filename}`);
      toast('下载失败，请稍后重试');
      return;
    }
    if (file.hashes?.sha512) {
      const h = await shaHex(buf, 'SHA-512');
      if (h !== file.hashes.sha512.toLowerCase()) { toast('SHA-512 校验失败'); return; }
    } else if (file.hashes?.sha1) {
      const h = await shaHex(buf, 'SHA-1');
      if (h !== file.hashes.sha1.toLowerCase()) { toast('SHA-1 校验失败'); return; }
    }
    const dir = item.kind === 'shaderpacks' ? F.dirs.shaders : F.dirs.packs;
    await F.install(dir + file.filename, buf);
    await refreshInstalled();
    window.dispatchEvent(new CustomEvent('sr-files-changed'));
    setStatus(`已安装 ${file.filename}`);
    toast(`已安装 ${file.filename}`);
    renderBody();
  }

  async function openDetail(item) {
    detailItem = { ...item, loadingVersions: item.source === 'modrinth' };
    renderBody();
    if (item.source === 'modrinth') {
      const r = await fetchJsonTry([`${MRD}/project/${encodeURIComponent(item.id)}/version`], 14000);
      if (detailItem && detailItem.uid === item.uid) {
        detailItem.loadingVersions = false;
        detailItem.mrVersions = Array.isArray(r?.json) ? r.json.slice(0, 20) : [];
        renderBody();
      }
    }
  }

  function isFav(uid) { return favs.some((f) => f.uid === uid); }
  function toggleFav(item) {
    if (isFav(item.uid)) {
      favs = favs.filter((f) => f.uid !== item.uid);
      toast('已取消收藏');
    } else {
      favs = [{ ...item, versions: (item.versions || []).slice(0, 3) }, ...favs];
      toast('已加入收藏');
    }
    saveFavs(favs);
    renderBody();
  }

  // ── 渲染 ──
  function getFilteredItems() {
    if (activeTab === 'favorites') return favs;
    if (activeTab === 'resourcepacks') return cache.resourcepacks.items;
    if (activeTab === 'shaderpacks') return cache.shaderpacks.items;

    let all = [];
    if (modPlatform === 'all' || modPlatform === 'sunrise') all = all.concat(cache.sunrise.items);
    if (modPlatform === 'all' || modPlatform === 'horizon') all = all.concat(cache.horizon.items);
    if (modPlatform === 'all' || modPlatform === 'nclr') all = all.concat(cache.nclr.items);

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      all = all.filter((x) =>
        x.title.toLowerCase().includes(q) ||
        x.id.toLowerCase().includes(q) ||
        x.description.toLowerCase().includes(q) ||
        x.author.toLowerCase().includes(q));
    }
    if (modFilter === 'installable') {
      all = all.filter((x) => x.installable && x.rawKind !== 'native-mod');
    }
    if (sortMode === 'downloads') all.sort((a, b) => (b.downloads || 0) - (a.downloads || 0));
    else if (sortMode === 'name') all.sort((a, b) => a.title.localeCompare(b.title));
    return all;
  }

  function renderBody() {
    if (!rootEl) return;
    const body = rootEl.querySelector('#mk-body');
    const filterBar = rootEl.querySelector('#mk-filters');
    if (!body) return;

    // 同步顶部 Tab 高亮
    rootEl.querySelectorAll('[data-mk-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.mkTab === activeTab);
    });
    const favCount = rootEl.querySelector('#mk-fav-count');
    if (favCount) favCount.textContent = String(favs.length);

    if (detailItem) {
      if (filterBar) filterBar.style.display = 'none';
      renderDetail(body, detailItem);
      return;
    }

    if (filterBar) filterBar.style.display = 'flex';
    const platWrap = rootEl.querySelector('#mk-plat-wrap');
    const verWrap = rootEl.querySelector('#mk-ver-wrap');
    if (platWrap) platWrap.style.display = activeTab === 'mods' ? 'flex' : 'none';
    if (verWrap) verWrap.style.display = (activeTab === 'resourcepacks' || activeTab === 'shaderpacks') ? 'inline-flex' : 'none';

    const items = getFilteredItems();
    if (!items.length) {
      body.className = 'mk-detail';
      body.innerHTML = `<div class="qz-muted" style="padding:28px;text-align:center">${
        activeTab === 'favorites' ? '还没有收藏任何项目，点击卡片上的“收藏”即可加入。' : '暂无匹配项目，可尝试更换搜索词或点击“刷新”。'
      }</div>`;
      return;
    }

    body.className = 'mk-grid';
    body.innerHTML = items.slice(0, 80).map((it) => {
      const installed = it.kind === 'mod' && isModInstalled(it.id);
      const srcCls = it.source === 'nclr' ? 'purple' : (it.source === 'horizon' ? 'info' : (it.source === 'modrinth' ? 'ok' : 'warn'));
      const favActive = isFav(it.uid);
      return `
        <article class="mk-card" data-uid="${esc(it.uid)}">
          ${it.icon ? `<img class="mk-icon" src="${esc(it.icon)}" crossorigin="anonymous" referrerpolicy="no-referrer" loading="lazy" alt="" onerror="window.__mkImgErr(this)">` : `<div class="mk-icon"></div>`}
          <div class="mk-card-body">
            <div class="mk-card-title" title="${esc(it.title)}">${esc(it.title)}</div>
            <div class="mk-card-desc">${esc(it.description || '暂无简介')}</div>
            <div class="mk-card-meta">
              <span class="qz-badge ${srcCls}">${esc(it.sourceLabel)}</span>
              <span class="qz-badge dim">${esc(it.format)}</span>
              ${it.downloads ? `<span class="qz-muted">↓ ${fmtNum(it.downloads)}</span>` : ''}
              ${installed ? `<span class="qz-badge ok">已装</span>` : ''}
            </div>
            <div class="mk-card-actions">
              <button class="qz-btn sm primary" data-mk-open="${esc(it.uid)}" type="button">${it.source === 'modrinth' ? '选择版本' : (installed ? '管理/重装' : '查看与安装')}</button>
              <button class="qz-btn sm" data-mk-fav="${esc(it.uid)}" type="button">${favActive ? '★ 已收藏' : '☆ 收藏'}</button>
            </div>
          </div>
        </article>`;
    }).join('');

    const map = new Map(items.map((x) => [x.uid, x]));
    body.querySelectorAll('[data-mk-open]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const it = map.get(btn.dataset.mkOpen);
        if (it) openDetail(it);
      });
    });
    body.querySelectorAll('[data-mk-fav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const it = map.get(btn.dataset.mkFav);
        if (it) toggleFav(it);
      });
    });
  }

  function renderDetail(body, item) {
    body.className = 'mk-detail';
    let versHtml = '';
    if (item.source === 'modrinth') {
      if (item.loadingVersions) {
        versHtml = `<div class="qz-muted">正在加载 Modrinth 版本列表…</div>`;
      } else if (!item.mrVersions?.length) {
        versHtml = `<div class="qz-muted">未找到可用版本。</div>`;
      } else {
        versHtml = item.mrVersions.map((v, idx) => {
          const f = (v.files || []).find((x) => x.primary) || (v.files || [])[0];
          return `
            <div class="mk-ver-row">
              <div>
                <div style="font-weight:700">${esc(v.name || v.version_number)}</div>
                <div class="qz-muted">MC ${(v.game_versions || []).slice(0, 4).join(', ')} · ${f ? fmtBytes(f.size) : ''}</div>
              </div>
              <button class="qz-btn sm primary" data-mr-inst="${idx}" type="button">安装</button>
            </div>`;
        }).join('');
      }
    } else {
      const vers = item.versions || [];
      if (!vers.length && item.isAot) {
        versHtml = `
          <div class="mk-ver-row">
            <div><div style="font-weight:700">AOT 内置模组（已编入 WASM）</div><div class="qz-muted">点击启用后将在下次启动时加载</div></div>
            <button class="qz-btn sm primary" data-mod-inst="aot" type="button">一键启用</button>
          </div>`;
      } else if (!vers.length) {
        versHtml = `<div class="qz-muted">该模组暂无可直接下载的归档（可能为原生源码模组）。</div>`;
      } else {
        versHtml = vers.map((v, idx) => `
          <div class="mk-ver-row">
            <div>
              <div style="font-weight:700">${esc(v.version)} · <span class="qz-muted">${esc(v.filename)}</span></div>
              <div class="qz-muted">${v.size ? fmtBytes(v.size) : ''} ${v.date ? '· ' + esc(v.date.slice(0, 10)) : ''}</div>
            </div>
            <button class="qz-btn sm primary" data-mod-inst="${idx}" type="button">下载并安装</button>
          </div>`).join('');
      }
    }

    const galleryHtml = (item.gallery || []).length
      ? `<div class="mk-gallery">${item.gallery.slice(0, 6).map((u) => `<img src="${esc(typeof u === 'string' ? u : u.url)}" crossorigin="anonymous" referrerpolicy="no-referrer" loading="lazy" alt="" onerror="window.__mkImgErr(this)">`).join('')}</div>`
      : '';

    body.innerHTML = `
      <div><button class="qz-btn sm" id="mk-back" type="button">← 返回列表</button></div>
      <div class="mk-detail-head">
        ${item.icon ? `<img class="mk-icon" style="width:64px;height:64px" src="${esc(item.icon)}" crossorigin="anonymous" referrerpolicy="no-referrer" alt="" onerror="window.__mkImgErr(this)">` : ''}
        <div style="flex:1;min-width:200px">
          <div style="font-size:18px;font-weight:800">${esc(item.title)}</div>
          <div class="qz-muted">${esc(item.author ? '作者：' + item.author + ' · ' : '')}${esc(item.sourceLabel)} · ${esc(item.format)}</div>
          <p style="margin:6px 0 0;font-size:13px;color:var(--text-dim)">${esc(item.description || '')}</p>
        </div>
        <button class="qz-btn sm" id="mk-detail-fav" type="button">${isFav(item.uid) ? '★ 已收藏' : '☆ 收藏'}</button>
      </div>
      ${galleryHtml}
      <div style="font-weight:700;margin-top:4px">可用版本</div>
      <div class="mk-ver-list">${versHtml}</div>`;

    body.querySelector('#mk-back')?.addEventListener('click', () => { detailItem = null; renderBody(); });
    body.querySelector('#mk-detail-fav')?.addEventListener('click', () => toggleFav(item));
    body.querySelectorAll('[data-mod-inst]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = btn.dataset.modInst;
        installModVersion(item, idx === 'aot' ? null : item.versions[Number(idx)]);
      });
    });
    body.querySelectorAll('[data-mr-inst]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const v = item.mrVersions?.[Number(btn.dataset.mrInst)];
        if (v) installModrinthVersion(item, v);
      });
    });
  }

  function buildShell(container, isModal) {
    container.innerHTML = `
      <div class="mk-shell">
        <div class="mk-top">
          <div class="qz-seg">
            <button class="qz-seg-btn active" data-mk-tab="mods" type="button">Rust 模组 (.smod/.hmod)</button>
            <button class="qz-seg-btn" data-mk-tab="resourcepacks" type="button">资源包</button>
            <button class="qz-seg-btn" data-mk-tab="shaderpacks" type="button">光影包</button>
            <button class="qz-seg-btn" data-mk-tab="favorites" type="button">收藏 (<span id="mk-fav-count">0</span>)</button>
          </div>
          <div class="qz-bar-actions">
            <button class="qz-btn sm" id="mk-refresh" type="button">刷新源</button>
            ${isModal ? `<button class="qz-btn sm" id="mk-close" type="button">关闭</button>` : ''}
          </div>
        </div>

        <div class="mk-filters" id="mk-filters">
          <input class="mk-search" id="mk-search" type="search" placeholder="搜索模组 / 资源包 / 光影包…" value="${esc(searchQuery)}">
          <div class="qz-preset-row" id="mk-plat-wrap">
            <button class="qz-chip active" data-mk-plat="all" type="button">全部聚合</button>
            <button class="qz-chip" data-mk-plat="sunrise" type="button">Sunrise .smod</button>
            <button class="qz-chip" data-mk-plat="horizon" type="button">Horizon .hmod</button>
            <button class="qz-chip" data-mk-plat="nclr" type="button">NCLR WASM</button>
            <button class="qz-chip" id="mk-inst-only" type="button">仅看可直装</button>
          </div>
          <span id="mk-ver-wrap" style="display:none;gap:6px;align-items:center">
            <select class="mk-select" id="mk-ver">
              <option value="all">全部版本</option>
              <option value="1.21.4">1.21.4</option>
              <option value="1.21.1">1.21.1</option>
              <option value="1.20.4">1.20.4</option>
              <option value="1.20.1">1.20.1</option>
            </select>
          </span>
          <select class="mk-select" id="mk-sort">
            <option value="downloads">按下载量</option>
            <option value="relevance">按相关度</option>
            <option value="updated">按最近更新</option>
            <option value="newest">按最新发布</option>
            <option value="name">按名称</option>
          </select>
        </div>

        <div class="mk-status-bar">
          <span id="mk-status">准备就绪</span>
        </div>
        <div class="mk-prog" id="mk-prog"><i></i></div>
        <div id="mk-body" class="mk-grid"></div>
      </div>`;

    rootEl = container;

    container.querySelectorAll('[data-mk-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        activeTab = b.dataset.mkTab;
        detailItem = null;
        if (activeTab === 'mods') loadAllModRegistries(false);
        else if (activeTab === 'resourcepacks' || activeTab === 'shaderpacks') loadModrinth(activeTab, false);
        else renderBody();
      });
    });

    container.querySelectorAll('[data-mk-plat]').forEach((b) => {
      b.addEventListener('click', () => {
        modPlatform = b.dataset.mkPlat;
        container.querySelectorAll('[data-mk-plat]').forEach((x) => x.classList.toggle('active', x === b));
        renderBody();
      });
    });

    const instOnlyBtn = container.querySelector('#mk-inst-only');
    instOnlyBtn?.addEventListener('click', () => {
      modFilter = modFilter === 'all' ? 'installable' : 'all';
      instOnlyBtn.classList.toggle('active', modFilter === 'installable');
      renderBody();
    });

    let searchTimer = 0;
    container.querySelector('#mk-search')?.addEventListener('input', (e) => {
      searchQuery = e.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        if (activeTab === 'resourcepacks' || activeTab === 'shaderpacks') loadModrinth(activeTab, true);
        else renderBody();
      }, 240);
    });

    container.querySelector('#mk-sort')?.addEventListener('change', (e) => {
      sortMode = e.target.value;
      if (activeTab === 'resourcepacks' || activeTab === 'shaderpacks') loadModrinth(activeTab, true);
      else renderBody();
    });

    container.querySelector('#mk-ver')?.addEventListener('change', (e) => {
      mcVerFilter = e.target.value;
      if (activeTab === 'resourcepacks' || activeTab === 'shaderpacks') loadModrinth(activeTab, true);
    });

    container.querySelector('#mk-refresh')?.addEventListener('click', () => {
      refreshInstalled();
      if (activeTab === 'mods') loadAllModRegistries(true);
      else if (activeTab === 'resourcepacks' || activeTab === 'shaderpacks') loadModrinth(activeTab, true);
      else renderBody();
    });

    container.querySelector('#mk-close')?.addEventListener('click', closeModal);
  }

  function ensureOverlay() {
    if (overlayEl) return overlayEl;
    overlayEl = document.createElement('div');
    overlayEl.id = 'sr-market-overlay';
    overlayEl.addEventListener('click', (e) => { if (e.target === overlayEl) closeModal(); });
    document.body.appendChild(overlayEl);
    return overlayEl;
  }

  function mountEmbedded() {
    const host = $('qz-market-mount');
    if (!host) return;
    if (overlayEl) overlayEl.classList.remove('open');
    buildShell(host, false);
    mounted = true;
    refreshInstalled().then(() => {
      if (activeTab === 'mods') loadAllModRegistries(false);
      else if (activeTab === 'resourcepacks' || activeTab === 'shaderpacks') loadModrinth(activeTab, false);
      else renderBody();
    });
  }

  function openModal() {
    const ov = ensureOverlay();
    buildShell(ov, true);
    ov.classList.add('open');
    refreshInstalled().then(() => {
      if (activeTab === 'mods') loadAllModRegistries(false);
      else if (activeTab === 'resourcepacks' || activeTab === 'shaderpacks') loadModrinth(activeTab, false);
      else renderBody();
    });
  }

  function closeModal() {
    if (overlayEl) overlayEl.classList.remove('open');
    if ($('qz-market-mount')) mountEmbedded();
  }

  // 绑定游戏内顶栏下载中心按钮
  $('marketBtn')?.addEventListener('click', openModal);

  window.SRMarket = { mountEmbedded, openModal, closeModal, refreshInstalled };
})();
