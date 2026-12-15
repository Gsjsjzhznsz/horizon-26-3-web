// ============================================================================
// market.js — 资源包 / 模组商店中心（Sunrise Web 壳层）
// 数据源与安装链与桌面启动器同款（自 main 分支 v19.2 市场移植）：
//   模组:Sunrise 注册表 v2(sunrise-org.github.io/sunrise-mods/v2/index.json,
//   社区官方注册表,CORS 全开,人工审核,每版带 sha256)。安装=下载(进度)→
//   sha256 校验→写 /tmp/sunrise/sunrise-mods/<id>.smod →写启用列表
//   /tmp/sunrise/sunrise-mods.txt(mod.<id>:true)→重启游戏生效。GitHub
//   release 资产无 CORS 头,内置镜像(market/smods/,与本页同源分发)兜底。
//   资源包:Modrinth 公开 API(api.modrinth.com/v2,ACAO:*)——搜索/排序/分类/
//   版本筛选/详情截图,下载走直连→公共镜像代理通道链,SHA-1/SHA-512 校验后
//   写 /tmp/sunrise/resourcepacks/<名字>.zip,重启后游戏内 设置 → 资源包 启用。
// 落地层:globalThis.SRFiles(main.js)——运行中直接种进引擎虚拟文件系统 +
// IndexedDB 持久 + SRVD 转储补写,重启不丢。本引擎读 sunrise-mod.toml 清单,
// .smod 原样安装;.hmod(旧 Horizon 清单)由 main.js 改名单重打包后装。
// ============================================================================
'use strict';

(function () {
    const $ = (id) => document.getElementById(id);
    const MRD = "https://api.modrinth.com/v2";
    // Sunrise 注册表：sunrise-aot-mods（本仓库 AOT 构建的内置模组 + 内容模组镜像）优先，
    // 同源镜像零 CORS；raw / jsdelivr 直连备用；上游 sunrise-org 兜底。
    const SUN_REG_URLS = [
        "https://cdn.jsdelivr.net/gh/Gsjsjzhznsz/sunrise-aot-mods@main/registry/index.json",
        "https://raw.githubusercontent.com/Gsjsjzhznsz/sunrise-aot-mods/main/registry/index.json",
        "market/registry/index.json",
        "https://sunrise-org.github.io/sunrise-mods/v2/index.json",
    ];
    const MK_REG_URLS = [
        "https://horizon-rust.github.io/horizon-mods/index.json",
        "https://cdn.jsdelivr.net/gh/horizon-rust/horizon-mods@main/index.json",
        "https://raw.githubusercontent.com/horizon-rust/horizon-mods/main/index.json",
    ];
    // 内容模组内置镜像(modid → 版本 → 本页同源路径)与发布时核对过的 sha256。
    const VENDORED_SMODS = {
        "mcwtrpdoors": {
            "1.1.6": "market/smods/mcwtrpdoors-1.1.6.smod",
            "1.1.9": "market/smods/mcwtrpdoors-1.1.9.smod",
            "1.2.0": "market/smods/mcwtrpdoors-1.2.0.smod",
        },
        "jrftl": { "0.1.1": "market/smods/jrftl-0.1.1.smod" },
    };
    const VENDORED_SHA = {
        "mcwtrpdoors-1.1.6.smod": "125f38e85588f7c6e22a3883b56dee2c09633a1d14809dcdf3feeafdc0254d42",
        "mcwtrpdoors-1.1.9.smod": "c753b0cf2688c9990aa0f2c156a8ce748c71916675d074d662a3084dde4b981a",
        "mcwtrpdoors-1.2.0.smod": "ebeb2d556d9306cc0d81f76ee231bbc1173859e83c25265335464bcb2dbdc831",
        "jrftl-0.1.1.smod": "ad10de68d2e39099fa670d4dec93c17c8d51bdd85c05e9d43e6bea940f2aca31",
    };
    // 下载通道链（按 URL 选镜像，字节由 SHA 校验把关）：
    //   - GitHub 资产（注册表模组文件全是 release 资产）无 CORS 头，浏览器直连必败；
    //     gh-proxy.com / ghfast.top 实测字节与原站逐字节一致且大陆可达，codetabs /
    //     allorigins 公共镜像兜底（偶发限流/5xx，实测字节一致）。
    //   - Modrinth CDN / API 自带 ACAO 直连可用；同源内置镜像直连即可。
    const GH_MIRRORS = [
        (u) => "https://gh-proxy.com/" + u,
        (u) => "https://ghfast.top/" + u,
        (u) => "https://api.codetabs.com/v1/proxy/?quest=" + encodeURIComponent(u),
        (u) => "https://api.allorigins.win/raw?url=" + encodeURIComponent(u),
    ];
    const PUBLIC_MIRRORS = [
        (u) => "https://api.codetabs.com/v1/proxy/?quest=" + encodeURIComponent(u),
        (u) => "https://api.allorigins.win/raw?url=" + encodeURIComponent(u),
    ];
    function mirrorsFor(u) {
        let parsed;
        try { parsed = new URL(u, location.href); } catch (e) { parsed = null; }
        if (parsed) {
            // 同源（内置镜像 market/smods 等）：不需要代理
            if (parsed.origin === location.origin) return [];
            // 判断主机名（不能拿整条 URL 做锚定匹配，路径会干扰）
            const h = parsed.hostname;
            const isGitHub = /(^|\.)github\.com$/.test(h)
                || /(^|\.)githubusercontent\.com$/.test(h)
                || /(^|\.)github\.io$/.test(h);
            const m = isGitHub ? GH_MIRRORS : PUBLIC_MIRRORS;
            return m.map((p) => ({ u: p(parsed.href), via: "镜像" }));
        }
        return PUBLIC_MIRRORS.map((p) => ({ u: p(u), via: "镜像" }));
    }

    let built = false;
    let mode = "browse";        // browse / detail / installed
    let src = "mods";           // mods / packs
    let reg = { entries: [], categories: [], v2: false, loaded: false };
    let packs = { hits: [], loaded: false };
    let mrTags = null, mrVers = null;
    let cat = "all", sort = "downloads", ver = "all";
    let installedPacks = [], installedMods = [], installedModIds = {};

    function esc(s) {
        return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
        }[c]));
    }
    function fmtNum(n) {
        n = Number(n) || 0;
        if (n >= 1000000) return (Math.floor(n / 100000) / 10) + "M";
        if (n >= 1000) return (Math.floor(n / 100) / 10) + "k";
        return String(n);
    }
    function fmtBytes(n) {
        n = Number(n) || 0;
        if (n >= 1048576) return (Math.round(n / 104857.6) / 10) + " MB";
        if (n >= 1024) return (Math.round(n / 102.4) / 10) + " KB";
        return n + " B";
    }
    function toast(msg) {
        try { window.SRShell?.toast?.(String(msg)); return; } catch (e) { /* 落到 console */ }
        console.log("[商店] " + msg);
    }
    function status(s) { const el = $("sr-mk-status"); if (el) el.textContent = s; }
    function prog(pct) {
        const bar = $("sr-mk-bar");
        if (!bar) return;
        bar.style.display = pct == null ? "none" : "block";
        if (pct != null) bar.firstChild.style.width = Math.min(100, Math.max(0, pct)) + "%";
    }

    // ---------------- 网络 ----------------
    function fetchJson(url, cb) {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 20000);
        fetch(url, { signal: ctl.signal })
            .then((r) => (r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status))))
            .then((j) => { clearTimeout(timer); cb(true, j); })
            .catch((e) => { clearTimeout(timer); cb(false, e); });
    }
    function fetchBinProgress(url, prog2, timeoutMs) {
        return new Promise((resolve) => {
            const ctl = new AbortController();
            const timer = setTimeout(() => ctl.abort(), timeoutMs || 120000);
            fetch(url, { signal: ctl.signal }).then((res) => {
                if (!res.ok) throw new Error("HTTP " + res.status);
                // total 只用于进度显示（镜像与压缩响应会少报/多报），完整性由哈希把关。
                const total = Number(res.headers.get("Content-Length")) || 0;
                let got = 0;
                const reader = res.body.getReader();
                const chunks = [];
                const pull = () => reader.read().then(({ done, value }) => {
                    if (done) return chunks;
                    if (value && value.length) {
                        chunks.push(value);
                        got += value.length;
                        if (prog2) prog2(got, total);
                    }
                    return pull();
                });
                return pull();
            }).then((chunks) => {
                clearTimeout(timer);
                const out = new Uint8Array(chunks.reduce((s, c) => s + c.length, 0));
                let at = 0;
                for (const c of chunks) { out.set(c, at); at += c.length; }
                resolve({ buf: out });
            }).catch(() => { clearTimeout(timer); resolve(null); });
        });
    }
    function fetchBinChain(urls, prog2, stat) {
        const list = [];
        urls.forEach((u) => {
            // 每个直连 URL 后跟它专属的镜像通道（GitHub 资产走 gh-proxy/ghfast，
            // 其余走公共镜像；同源 URL 不加镜像）。
            list.push({ u, via: "" });
            mirrorsFor(u).forEach((m) => list.push(m));
        });
        let i = 0;
        const tryOne = () => {
            if (i >= list.length) return Promise.resolve(null);
            const it = list[i++];
            if (stat && it.via) stat("直连不通,改走" + it.via + "通道(慢,大文件要等)…");
            return fetchBinProgress(it.u, prog2, it.via ? 420000 : 120000).then((res) => res || tryOne());
        };
        return tryOne();
    }
    function shaHex(buf, algo) {
        return crypto.subtle.digest(algo, buf).then((h) => {
            const a = new Uint8Array(h); let s = "";
            for (let i = 0; i < a.length; i++) s += (a[i] < 16 ? "0" : "") + a[i].toString(16);
            return s;
        });
    }

    // ---------------- 已装列表 ----------------
    function groupPacks(names) {
        // 文件夹包聚合到顶层目录:root/a.png、root/b → root/
        const out = [], seen = {};
        names.forEach((n) => {
            const i = n.indexOf("/");
            const top = i >= 0 ? n.slice(0, i) + "/" : n;
            if (!seen[top]) { seen[top] = 1; out.push(top); }
        });
        return out.sort();
    }
    async function refreshInstalled() {
        const F = globalThis.SRFiles;
        if (!F) return;
        try {
            installedPacks = groupPacks(await F.list(F.dirs.packs));
            installedMods = (await F.list(F.dirs.mods)).sort();
            installedModIds = {};
            const listBytes = await F.read(F.dirs.modsList);
            if (listBytes) {
                new TextDecoder().decode(listBytes).split("\n").forEach((l) => {
                    const m = /^mod\.([A-Za-z0-9_\-\.]+):(true|false)\s*$/.exec(l.trim());
                    if (m) installedModIds[m[1]] = m[2] === "true";
                });
            }
            const btn = $("sr-mk-instbtn");
            const smodIds = new Set(installedMods.map((nm) => nm.replace(/\.smod$/i, "").toLowerCase()));
            const builtinOn = Object.keys(installedModIds).filter((id) => installedModIds[id] === true && !smodIds.has(id.toLowerCase())).length;
            if (btn) btn.textContent = "已装(" + (installedPacks.length + installedMods.length + builtinOn) + ")";
        } catch (e) { console.warn("[商店] 已装列表读取失败", e); }
    }

    // ---------------- 注册表 ----------------
    function loadRegistry(force) {
        reg.loaded = true;
        status("正在读取 Sunrise 注册表…");
        let urls = [];
        try {
            const mirror = (localStorage.getItem("srMkMirror") || "").trim();
            if (mirror) urls.push(mirror);
        } catch (e) { /* 无痕模式等 */ }
        urls = urls.concat(SUN_REG_URLS, MK_REG_URLS);
        (function tryNext(i) {
            if (i >= urls.length) {
                reg.entries = [];
                status("注册表不可达:可点“刷新”重试,或“装本地”从设备安装");
                render();
                return;
            }
            fetchJson(urls[i], (ok, json) => {
                if (!ok) { tryNext(i + 1); return; }
                const base = urls[i].replace(/index\.json.*$/, "");
                const parsed = parseV2(json, base);
                if (parsed && parsed.entries.length) {
                    reg = { ...parsed, v2: true, loaded: true };
                    status("Sunrise 注册表已连接:" + parsed.entries.length + " 个项目(" + parsed.contentCount + " 个内容模组可装)");
                    fillCats(); render();
                    return;
                }
                const legacy = parseLegacy(json);
                if (legacy.length) {
                    reg = { entries: legacy, categories: [], v2: false, loaded: true };
                    status("注册表已连接(旧格式):" + legacy.length + " 个模组");
                    fillCats(); render();
                    return;
                }
                tryNext(i + 1);
            });
        })(0);
    }
    function parseV2(json, base) {
        if (!json || json.schema !== 2 || !Array.isArray(json.projects)) return null;
        const catName = {};
        (json.categories || []).forEach((c) => { catName[c.id] = c.name || c.id; });
        let contentCount = 0;
        const entries = json.projects.map((p) => {
            const kind = String(p.kind || "mod");
            if (kind === "mod") contentCount++;
            const rels = (p.releases || []).map((r) => {
                const f = r.file || {};
                return {
                    n: String(r.version || ""),
                    sum: String(f.sha256 || ""),
                    url: String(f.url || ""),
                    size: Number(f.size || 0),
                    published: String(r.published || ""),
                };
            });
            return {
                slug: String(p.slug || p.id || ""),
                modid: String(p.mod || p.slug || ""),
                kind,
                delivery: String(p.delivery || ""),
                state: String(p.state || ""),
                name: String(p.name || p.slug || ""),
                author: (p.authors || []).join(", "),
                desc: String(p.summary || ""),
                fulldesc: String(p.description || p.summary || ""),
                page: p.homepage ? String(p.homepage) : (p.slug ? "https://playsunrise.net/mods/" + encodeURIComponent(p.slug) : ""),
                icon: p.icon ? (/^https?:\/\//i.test(p.icon) ? p.icon : base + p.icon) : "",  // r19: 支持绝对 URL 图标
                shots: (p.screenshots || []).map((s) => base + s.path),
                cats: (p.categories || []).map((c) => catName[c] || c),
                catsRaw: (p.categories || []).slice(),
                downloads: Number(p.downloads || 0),
                vers: rels,
            };
        });
        return { categories: json.categories || [], entries, contentCount };
    }
    function parseLegacy(json) {
        let arr = null;
        if (Array.isArray(json)) arr = json;
        else if (json && typeof json === "object") {
            const keys = ["mods", "projects", "packages", "entries", "items", "mod", "data"];
            for (const k of keys) if (Array.isArray(json[k])) { arr = json[k]; break; }
            if (!arr && (json.slug || json.id || json.name)) arr = [json];
        }
        if (!arr) return [];
        return arr.map((e) => {
            if (typeof e === "string") e = { slug: e };
            if (!e || typeof e !== "object") return null;
            const slug = e.slug || e.id || e.mod || e.name || "";
            if (!slug) return null;
            const author = e.author || (Array.isArray(e.authors) ? e.authors.join(", ") : e.authors) || e.by || "";
            const vers = e.versions || e.files || e.releases || (Array.isArray(e.downloads) ? e.downloads : null);
            const list = [];
            if (Array.isArray(vers)) {
                vers.forEach((v) => {
                    if (typeof v === "string") v = { number: v };
                    if (!v || typeof v !== "object") return;
                    const nn = v.number || v.version || v.name || v.tag || "";
                    if (!nn) return;
                    list.push({ n: String(nn), sum: v.checksum || v.sha256 || v.hash || "", url: String(v.url || v.file || v.download || v.href || v.path || "") });
                });
            } else if (e.number || e.version) {
                list.push({ n: String(e.number || e.version), sum: e.checksum || e.sha256 || e.hash || "", url: String(e.url || e.file || e.download || "") });
            }
            return {
                slug: String(slug), modid: String(e.mod || slug), kind: "mod",
                name: String(e.name || e.title || e.display_name || slug),
                author: String(author), desc: String(e.description || e.summary || ""),
                fulldesc: String(e.description || e.summary || ""),
                page: String(e.page || e.url || e.link || e.website || ""),
                icon: "", shots: [], cats: [], downloads: 0, vers: list,
            };
        }).filter(Boolean);
    }

    // ---------------- Modrinth 资源包 ----------------
    function ensureTags(cb) {
        let left = 2;
        const done = () => { if (--left <= 0 && cb) cb(); };
        if (!mrTags) {
            fetchJson(MRD + "/tag/category", (ok, list) => {
                if (ok && Array.isArray(list)) {
                    mrTags = list.filter((c) => c.project_type === "resourcepack").map((c) => [c.name, c.name]);
                }
                done();
            });
        } else done();
        if (!mrVers) {
            fetchJson(MRD + "/tag/game_version", (ok, list) => {
                if (ok && Array.isArray(list)) {
                    const majors = list.filter((v) => v.version_type === "release").map((v) => v.version);
                    const seen = {};
                    mrVers = majors.filter((v) => {
                        const m = v.split(".");
                        if (m.length < 2) return false;
                        const key = m[0] + "." + m[1];
                        if (seen[key]) return false;
                        seen[key] = 1;
                        return true;
                    }).slice(0, 12);
                }
                done();
            });
        } else done();
    }
    function packSearch(retryLeft) {
        packs.loaded = true;
        const q = ($("sr-mk-search").value || "").trim();
        status(q ? "正在搜索 Modrinth:" + q + " …" : "正在拉取 Modrinth 热门资源包…");
        const facets = [["project_type:resourcepack"]];
        if (cat !== "all") facets.push(["categories:" + cat]);
        if (ver !== "all") facets.push(["versions:" + ver]);
        const url = MRD + "/search?limit=40&index=" + encodeURIComponent(sort) + "&query=" + encodeURIComponent(q) +
            "&facets=" + encodeURIComponent(JSON.stringify(facets));
        fetchJson(url, (ok, json) => {
            packs.hits = ok && json && Array.isArray(json.hits) ? json.hits : [];
            if (!ok && !retryLeft) {
                setTimeout(() => { if (src === "packs" && mode !== "installed") packSearch(1); }, 2000);
                return;
            }
            if (!ok) status("Modrinth 不可达(网络原因?):稍后点“刷新”重试");
            else status("Modrinth:" + packs.hits.length + " 个资源包" + (json.total_count ? "(共 " + fmtNum(json.total_count) + ")" : ""));
            if (mode !== "installed") render();
        });
    }

    // ---------------- 安装 ----------------
    function resolveModUrls(en, v) {
        const out = [];
        const vend = VENDORED_SMODS[en.modid] || VENDORED_SMODS[en.slug];
        let pick = null, note = "";
        if (vend && vend[v.n]) {
            const fn0 = vend[v.n].split("/").pop();
            pick = { url: vend[v.n], sum: VENDORED_SHA[fn0] };
        } else if (vend) {
            const ks = Object.keys(vend).sort();
            if (ks.length) {
                const fn = vend[ks[ks.length - 1]].split("/").pop();
                pick = { url: vend[ks[ks.length - 1]], sum: VENDORED_SHA[fn] };
                note = v.n + "→" + ks[ks.length - 1];
            }
        }
        if (pick) out.push(pick);
        if (v.url) out.push({ url: v.url, sum: v.sum });
        return { urls: out, note };
    }
    function installEntry(en, v) {
        const F = globalThis.SRFiles;
        if (!F) { toast("游戏文件系统未就绪"); return; }
        if (en.delivery === "builtin") {
            // AOT 内置通道：代码已编进引擎 wasm（随 wasm 构建分发），安装=写启用列表。
            const id = en.modid || en.slug || "";
            status("启用内置模组 " + en.name + "（AOT 已编译进引擎，无需下载）…");
            F.enable(id).then(() => {
                status("已启用 " + en.name + "（内置通道）—— 点「重启游戏」生效");
                toast("内置模组已启用:重启游戏生效");
                refreshInstalled(); render();
            }).catch((e) => { prog(null); status("启用失败:" + e); });
            return;
        }
        if (en.kind !== "mod" && en.kind !== "content") {
            status("源码已收录，但该模组的 wasm AOT 编译还没通过，网页版暂不能装:" + en.name);
            toast("待引擎适配(AOT 未过)，暂不能装");
            return;
        }
        const rm = resolveModUrls(en, v);
        const urls = rm.urls;
        if (!urls.length) { status("该版本没有可下载的文件"); return; }
        if (rm.note) status("所选版本无内置镜像,改装镜像里的 " + rm.note + "(同一模组的新版)…");
        prog(0);
        status("正在下载 " + en.name + " " + v.n + (v.size ? "(" + fmtBytes(v.size) + ")" : "") + " …");
        const prog2 = (got, total) => {
            if (total) { prog(Math.round(got / total * 100)); status("正在下载 " + en.name + " " + v.n + " " + fmtBytes(got) + " / " + fmtBytes(total)); }
            else status("正在下载 " + en.name + " " + v.n + " " + fmtBytes(got) + " …");
        };
        (function tryNext(i) {
            if (i >= urls.length) {
                prog(null);
                status("下载失败:" + en.name + " " + v.n + "(直连与镜像通道都不通——GitHub release 无 CORS 头且镜像不可达)");
                return;
            }
            fetchBinChain([urls[i].url], prog2, status).then((res) => {
                if (!res) { tryNext(i + 1); return; }
                const buf = res.buf;
                const put = (bytes, note2) => {
                    const fname = (en.modid || en.slug || "mod") + ".smod";
                    const path = F.dirs.mods + fname;
                    F.install(path, bytes).then(() => F.enable(en.modid || en.slug || ""))
                        .then(() => {
                            prog(null);
                            status("已安装 " + en.name + " " + v.n + "(" + fmtBytes(bytes.length) + note2 + ") —— 点“重启游戏”生效");
                            toast("模组已装好(" + fmtBytes(bytes.length) + "):重启游戏生效");
                            refreshInstalled(); render();
                        })
                        .catch((e) => { prog(null); status("安装失败:" + e); });
                };
                const wsum = urls[i].sum;
                if (wsum && window.crypto && crypto.subtle) {
                    shaHex(buf, "SHA-256").then((hex) => {
                        if (hex.toLowerCase() === String(wsum).toLowerCase()) put(buf, "");
                        else {
                            prog(null);
                            status("校验失败,已放弃安装:期望 " + String(wsum).slice(0, 12) + "… 实得 " + hex.slice(0, 12) + "…");
                        }
                    }).catch(() => put(buf, ""));
                } else put(buf, "");
            });
        })(0);
    }
    function installPack(hit, verItem) {
        const F = globalThis.SRFiles;
        if (!F) { toast("游戏文件系统未就绪"); return; }
        const f = (verItem.files || [])[0] || {};
        if (!f.url) { status("该版本没有可下载的文件"); return; }
        let name = String(f.filename || (hit.slug || "pack") + ".zip").split("/").pop();
        if (!/\.zip$/i.test(name)) name += ".zip";
        prog(0);
        status("正在下载 " + (hit.title || hit.slug) + " " + (verItem.version_number || "") + " …");
        fetchBinChain([f.url], (got, total) => {
            if (total) { prog(Math.round(got / total * 100)); status("正在下载 " + name + " " + fmtBytes(got) + " / " + fmtBytes(total)); }
            else status("正在下载 " + name + " " + fmtBytes(got) + " …");
        }, status).then((res) => {
            prog(null);
            if (!res) {
                status("下载失败:" + name + "(直连与镜像通道都不通——当前网络可能访问不了 cdn.modrinth.com;可换网络重试,或用“装本地.zip”安装)");
                return;
            }
            const buf = res.buf;
            const algo = f.hashes && f.hashes.sha512 ? "SHA-512" : (f.hashes && f.hashes.sha1 ? "SHA-1" : null);
            const want = f.hashes && (f.hashes.sha512 || f.hashes.sha1);
            const put = () => {
                F.install(F.dirs.packs + name, buf).then(() => {
                    status("已安装 " + name + "(" + fmtBytes(buf.length) + ",校验通过) —— 重启游戏后在 设置 → 资源包 里启用");
                    toast("资源包已装好(" + fmtBytes(buf.length) + "):重启游戏,到 设置 → 资源包 启用");
                    refreshInstalled();
                }).catch((e) => status("安装失败:" + e));
            };
            if (algo && want && window.crypto && crypto.subtle) {
                shaHex(buf, algo).then((hex) => {
                    if (hex.toLowerCase() === String(want).toLowerCase()) put();
                    else status("校验失败,已放弃安装:期望 " + String(want).slice(0, 12) + "… 实得 " + hex.slice(0, 12) + "…");
                }).catch(put);
            } else put();
        });
    }

    // ---------------- 详情 ----------------
    function openModDetail(en) {
        mode = "detail";
        const d = $("sr-mk-list");
        d.innerHTML = "";
        const back = mkBtn("‹ 返回列表", () => { mode = "browse"; render(); });
        d.appendChild(back);
        const h = document.createElement("div");
        h.className = "sr-mk-name"; h.style.fontSize = "16px"; h.style.margin = "8px 0 2px";
        h.textContent = en.name;
        d.appendChild(h);
        const sub = document.createElement("div");
        sub.className = "sr-mk-sub";
        sub.textContent = (en.kind === "mod" || en.kind === "content" ? "内容模组 · " : "类型:" + en.kind + " · ") +
            (en.author ? "作者:" + en.author + " · " : "") + "id:" + (en.modid || en.slug);
        d.appendChild(sub);
        if (en.cats.length) {
            const cats = document.createElement("div");
            cats.className = "sr-mk-sub";
            cats.textContent = "标签:" + en.cats.join(" / ");
            d.appendChild(cats);
        }
        const desc = document.createElement("div");
        desc.className = "sr-mk-desc";
        desc.textContent = en.fulldesc || en.desc || "(无描述)";
        d.appendChild(desc);
        const vt = document.createElement("div");
        vt.className = "sr-mk-name"; vt.style.margin = "6px 0";
        vt.textContent = "版本(" + en.vers.length + ")";
        d.appendChild(vt);
        if (!en.vers.length) {
            const nv = document.createElement("div");
            nv.className = "sr-mk-note";
            nv.textContent = "注册表没有列出该项目的版本文件。";
            d.appendChild(nv);
        }
        en.vers.slice().reverse().slice(0, 12).forEach((v) => {
            const row = document.createElement("div");
            row.className = "sr-mk-item";
            const body = document.createElement("div");
            body.style.flex = "1";
            body.innerHTML = '<div class="sr-mk-name">' + esc(v.n) + '</div><div class="sr-mk-sub">' +
                (v.size ? fmtBytes(v.size) + " · " : "") + (v.sum ? "带校验和" : "无校验和") + (v.published ? " · " + v.published.slice(0, 10) : "") + '</div>';
            const b = mkBtn(en.delivery === "builtin" ? "启用" :
                (en.kind === "native-mod" ? "不可装" : "安装"), () => installEntry(en, v));
            row.appendChild(body); row.appendChild(b);
            d.appendChild(row);
        });
    }
    function openPackDetail(hit) {
        mode = "detail";
        const d = $("sr-mk-list");
        d.innerHTML = "";
        d.appendChild(mkBtn("‹ 返回列表", () => { mode = "browse"; render(); }));
        const h = document.createElement("div");
        h.className = "sr-mk-name"; h.style.fontSize = "16px"; h.style.margin = "8px 0 2px";
        h.textContent = hit.title || hit.slug;
        d.appendChild(h);
        const sub = document.createElement("div");
        sub.className = "sr-mk-sub";
        sub.textContent = (hit.author ? "作者:" + hit.author + " · " : "") + "↓" + fmtNum(hit.downloads);
        d.appendChild(sub);
        if (Array.isArray(hit.display_categories) && hit.display_categories.length) {
            const cats = document.createElement("div");
            cats.className = "sr-mk-sub";
            cats.textContent = "标签:" + hit.display_categories.join(" / ");
            d.appendChild(cats);
        }
        const desc = document.createElement("div");
        desc.className = "sr-mk-desc";
        desc.textContent = hit.description || "(无描述)";
        d.appendChild(desc);
        const gwrap = document.createElement("div");
        gwrap.className = "sr-mk-gallery";
        d.appendChild(gwrap);
        const pid = encodeURIComponent(hit.project_id || hit.slug);
        fetchJson(MRD + "/project/" + pid, (ok, proj) => {
            const gal = ok && proj && Array.isArray(proj.gallery) ? proj.gallery : [];
            gal.slice(0, 6).forEach((g) => {
                const img = document.createElement("img");
                img.className = "sr-mk-shot";
                img.alt = g.title || "";
                img.crossOrigin = "anonymous";
                img.src = g.thumbnail_url || g.url;
                gwrap.appendChild(img);
            });
        });
        const vt = document.createElement("div");
        vt.className = "sr-mk-name"; vt.style.margin = "6px 0";
        vt.textContent = "版本(加载中…)";
        d.appendChild(vt);
        fetchJson(MRD + "/project/" + pid + "/version", (ok, vers) => {
            const got = (ok2, vers2) => {
                let list = ok2 && Array.isArray(vers2) ? vers2 : [];
                if (ver !== "all") {
                    list = list.filter((v) => Array.isArray(v.game_versions) && v.game_versions.indexOf(ver) >= 0);
                }
                vt.textContent = "版本(" + list.length + (ver !== "all" ? ",适配 " + ver : "") + ")";
                if (!list.length) {
                    const nv = document.createElement("div");
                    nv.className = "sr-mk-note";
                    nv.textContent = ver !== "all" ? "该资源包没有适配 " + ver + " 的版本:切回“全部版本”试试。" : "Modrinth 未返回该资源包的版本/文件信息。";
                    d.appendChild(nv);
                    return;
                }
                list.slice(0, 12).forEach((verItem) => {
                    const f = (verItem.files || [])[0] || {};
                    const gv = Array.isArray(verItem.game_versions) ? verItem.game_versions : [];
                    const row = document.createElement("div");
                    row.className = "sr-mk-item";
                    const body = document.createElement("div");
                    body.style.flex = "1";
                    body.innerHTML = '<div class="sr-mk-name">' + esc(verItem.version_number || verItem.name || "") +
                        '</div><div class="sr-mk-sub">' + (gv.length ? "适配 " + esc(gv[0]) + (gv.length > 1 ? "~" + esc(gv[gv.length - 1]) : "") + " · " : "") +
                        (f.size ? fmtBytes(f.size) + " · " : "") + (f.hashes ? "带校验和" : "无校验和") + '</div>';
                    const b = mkBtn("安装", () => installPack(hit, verItem));
                    row.appendChild(body); row.appendChild(b);
                    d.appendChild(row);
                });
            };
            if (ok) got(true, vers);
            else fetchJson(MRD + "/project/" + pid + "/versions", got);
        });
    }

    // ---------------- 渲染 ----------------
    function mkBtn(label, fn) {
        const b = document.createElement("div");
        b.className = "sr-mk-btn";
        b.textContent = label;
        b.addEventListener("click", (ev) => { ev.stopPropagation(); fn(); });
        return b;
    }
    function fillCats() {
        const sel = $("sr-mk-cat");
        if (!sel) return;
        sel.innerHTML = "";
        const all = document.createElement("option");
        all.value = "all"; all.textContent = "全部分类";
        sel.appendChild(all);
        if (src === "packs") {
            const cats = mrTags || [
                ["8x-", "8x-"], ["16x", "16x"], ["32x", "32x"], ["64x", "64x"], ["128x", "128x"],
                ["vanilla-like", "原版风"], ["simplistic", "简洁"], ["realistic", "写实"], ["themed", "主题"],
                ["gui", "界面"], ["fonts", "字体"], ["audio", "音频"], ["environment", "环境"],
                ["blocks", "方块"], ["items", "物品"], ["entities", "生物"], ["decoration", "装饰"], ["utility", "实用"],
            ];
            cats.forEach((c) => {
                const o = document.createElement("option");
                o.value = c[0]; o.textContent = c[1];
                sel.appendChild(o);
            });
        } else if (reg.v2) {
            // r19: 零计数分类自动隐藏（当前 content=0——列出空分类只会让人以为商店内容缺失）
            const cnt = {};
            (reg.entries || []).forEach((e) => (e.catsRaw || []).forEach((id) => { cnt[id] = (cnt[id] || 0) + 1; }));
            reg.categories.forEach((c) => {
                if (!cnt[c.id]) return;
                const o = document.createElement("option");
                o.value = c.id; o.textContent = (c.name || c.id) + " (" + cnt[c.id] + ")";
                sel.appendChild(o);
            });
        }
        cat = "all";
        sel.value = "all";
    }
    function fillVers() {
        const sel = $("sr-mk-ver");
        if (!sel) return;
        sel.innerHTML = "";
        const all = document.createElement("option");
        all.value = "all"; all.textContent = "全部版本";
        sel.appendChild(all);
        (mrVers || []).forEach((v) => {
            const o = document.createElement("option");
            o.value = v; o.textContent = v;
            sel.appendChild(o);
        });
        sel.value = mrVers && mrVers.indexOf(ver) >= 0 ? ver : "all";
        if (sel.value === "all") ver = "all";
    }
    function renderInstalled() {
        const list = $("sr-mk-list");
        list.innerHTML = "";
        const F = globalThis.SRFiles;
        if (src === "packs") {
            if (!installedPacks.length) {
                list.innerHTML = '<div class="sr-mk-note">还没有资源包:在浏览页点“安装”,或用“装本地.zip”。装完重启游戏,在游戏内 设置 → 资源包 启用。</div>';
            }
            installedPacks.forEach((nm) => {
                const row = document.createElement("div");
                row.className = "sr-mk-item";
                const body = document.createElement("div");
                body.style.flex = "1";
                body.innerHTML = '<div class="sr-mk-name">' + esc(nm) + '</div><div class="sr-mk-sub">' + esc(F.dirs.packs + nm) + '</div>';
                const del = mkBtn("删除", () => {
                    const p = F.dirs.packs + nm;
                    const done = () => { toast("已删除 " + nm + ":重启游戏后彻底移除"); refreshInstalled().then(renderInstalled); };
                    if (nm.endsWith("/")) F.removePrefix(p).then(done).catch((e) => toast("删除失败:" + e));
                    else F.remove(p).then(done).catch((e) => toast("删除失败:" + e));
                });
                row.appendChild(body); row.appendChild(del);
                list.appendChild(row);
            });
            return;
        }
        const smodIds = new Set(installedMods.map((nm) => nm.replace(/\.smod$/i, "").toLowerCase()));
        const builtinIds = Object.keys(installedModIds)
            .filter((id) => installedModIds[id] === true && !smodIds.has(id.toLowerCase()))
            .sort();
        if (!installedMods.length && !builtinIds.length) {
            list.innerHTML = '<div class="sr-mk-note">还没有已安装的模组:在浏览页点“安装/启用”,或用“装本地.smod/.hmod”。装完点“重启游戏”生效。</div>';
        }
        builtinIds.forEach((id) => {
            const row = document.createElement("div");
            row.className = "sr-mk-item";
            const body = document.createElement("div");
            body.style.flex = "1";
            body.innerHTML = '<div class="sr-mk-name">' + esc(id) + '<span class="sr-mk-badge">内置已启用</span></div>' +
                '<div class="sr-mk-sub">AOT 内置模组（' + esc(F.dirs.modsList) + '）</div>';
            const off = mkBtn("停用", () => {
                F.disable(id).then(() => {
                    toast("已停用内置模组 " + id + ":重启游戏生效");
                    refreshInstalled().then(renderInstalled);
                }).catch((e) => toast("停用失败:" + e));
            });
            row.appendChild(body); row.appendChild(off);
            list.appendChild(row);
        });
        installedMods.forEach((nm) => {
            const row = document.createElement("div");
            row.className = "sr-mk-item";
            const body = document.createElement("div");
            body.style.flex = "1";
            const id = nm.replace(/\.smod$/i, "");
            const on = installedModIds[id] !== false;
            body.innerHTML = '<div class="sr-mk-name">' + esc(nm) + (on ? '<span class="sr-mk-badge">启用</span>' : '<span class="sr-mk-badge off">停用</span>') +
                '</div><div class="sr-mk-sub">' + esc(F.dirs.mods + nm) + '</div>';
            const del = mkBtn("删除", () => {
                Promise.all([F.remove(F.dirs.mods + nm), F.disable(id)]).then(() => {
                    toast("已删除 " + nm + ":重启游戏后彻底移除");
                    refreshInstalled().then(renderInstalled);
                }).catch((e) => toast("删除失败:" + e));
            });
            row.appendChild(body); row.appendChild(del);
            list.appendChild(row);
        });
    }
    function render() {
        const list = $("sr-mk-list");
        if (!list) return;
        $("sr-mk-filters").style.display = mode === "installed" ? "none" : "flex";
        $("sr-mk-sort").style.display = src === "packs" ? "" : "none";
        $("sr-mk-ver").style.display = src === "packs" ? "" : "none";
        if (mode === "installed") { renderInstalled(); return; }
        if (mode === "detail") return;
        list.innerHTML = "";
        if (src === "packs") {
            const qp = ($("sr-mk-search").value || "").trim().toLowerCase();
            let shown = 0;
            packs.hits.forEach((h) => {
                const hay = ((h.title || "") + " " + (h.slug || "") + " " + (h.author || "") + " " + (h.description || "")).toLowerCase();
                if (qp && hay.indexOf(qp) < 0) return;
                shown++;
                const row = document.createElement("div");
                row.className = "sr-mk-item";
                if (h.icon_url) {
                    const img = document.createElement("img");
                    img.alt = "";
                    img.crossOrigin = "anonymous";
                    img.onerror = () => { if (img.parentNode) img.remove(); };
                    img.src = h.icon_url;
                    row.appendChild(img);
                }
                const body = document.createElement("div");
                body.style.flex = "1";
                body.style.minWidth = "0";
                const sl = String(h.slug || "").toLowerCase();
                const inst = sl && installedPacks.some((nm) => nm.toLowerCase().indexOf(sl) === 0);
                body.innerHTML = '<div class="sr-mk-name">' + esc(h.title || h.slug) + (inst ? '<span class="sr-mk-badge">已装</span>' : "") +
                    '</div><div class="sr-mk-sub">' + esc(h.author || "") + (h.author ? " · " : "") + "↓" + fmtNum(h.downloads) +
                    (h.description ? " · " + esc(h.description) : "") + '</div>';
                row.appendChild(body);
                row.addEventListener("click", () => openPackDetail(h));
                list.appendChild(row);
            });
            if (!shown) {
                list.innerHTML = '<div class="sr-mk-note">' + (packs.hits.length ? "没有匹配的资源包" : "Modrinth 没有返回结果:点“刷新”重试,或换个关键词。") + '</div>';
            }
            return;
        }
        // 模组(Sunrise 注册表)
        const q = ($("sr-mk-search").value || "").trim().toLowerCase();
        let rows = reg.entries.slice();
        if (cat !== "all" && reg.v2) rows = rows.filter((e) => (e.catsRaw || []).indexOf(cat) >= 0 || e.cats.some((c) => c.toLowerCase() === cat.toLowerCase()));
        if (q) rows = rows.filter((e) => ((e.name + " " + e.slug + " " + e.modid + " " + e.author + " " + e.desc).toLowerCase().indexOf(q) >= 0));
        if (sort === "downloads") rows.sort((a, b) => b.downloads - a.downloads);
        if (!rows.length && reg.loaded && !reg.entries.length) {
            list.innerHTML = '<div class="sr-mk-note">注册表还没连上:点“刷新”重试。</div>';
            return;
        }
        if (!rows.length) {
            list.innerHTML = '<div class="sr-mk-note">没有匹配的模组。</div>';
            return;
        }
        rows.forEach((e) => {
            const row = document.createElement("div");
            row.className = "sr-mk-item";
            if (e.icon) {
                const img = document.createElement("img");
                img.alt = "";
                img.crossOrigin = "anonymous";
                img.onerror = () => { if (img.parentNode) img.remove(); };
                img.src = e.icon;
                row.appendChild(img);
            } else {
                const ico = document.createElement("span");
                ico.className = "sr-mk-ico";
                ico.textContent = (String(e.name).charAt(0) || "M").toUpperCase();
                row.appendChild(ico);
            }
            const body = document.createElement("div");
            body.style.flex = "1";
            body.style.minWidth = "0";
            const idKey = String(e.modid || e.slug || "");
            const inst = installedMods.some((nm) => nm.toLowerCase().indexOf(idKey.toLowerCase()) === 0);
            const builtinOn = e.delivery === "builtin" && (installedModIds[idKey] === true || installedModIds[String(e.slug || "")] === true);
            const badge = inst ? '<span class="sr-mk-badge">已装</span>' : (builtinOn ? '<span class="sr-mk-badge">已启用</span>' : "");
            body.innerHTML = '<div class="sr-mk-name">' + esc(e.name) + badge +
                '</div><div class="sr-mk-sub">' + esc(e.author || "") + (e.author ? " · " : "") + esc(e.desc || "") + '</div>';
            row.appendChild(body);
            row.addEventListener("click", () => openModDetail(e));
            list.appendChild(row);
        });
    }

    // ---------------- 面板 ----------------
    function setSrc(next) {
        if (src === next) return;
        src = next;
        document.querySelectorAll("#sr-market .sr-mk-tab").forEach((t) => {
            t.classList[t.getAttribute("data-src") === src ? "add" : "remove"]("sr-on");
        });
        $("sr-mk-search").value = "";
        $("sr-mk-local").textContent = src === "packs" ? "装本地.zip" : "装本地.smod/.hmod";
        $("sr-mk-search").placeholder = src === "packs" ? "搜索 Modrinth 资源包…" : "搜索 Sunrise 模组…";
        mode = "browse";
        fillCats();
        if (src === "packs") {
            ensureTags(() => { fillCats(); fillVers(); });
            fillVers();
            if (!packs.loaded) packSearch();
            else { render(); status("Modrinth 资源包:" + packs.hits.length + " 条"); }
        } else {
            fillCats();
            render();
            if (reg.loaded) status("Sunrise 注册表:" + reg.entries.length + " 个项目");
        }
        refreshInstalled();
    }
    function open() {
        build();
        $("sr-market").style.display = "flex";
        refreshInstalled().then(() => {
            if (mode === "installed") renderInstalled();
            else render();
        });
        if (src === "packs" && !packs.loaded) packSearch();
        else if (src === "mods" && !reg.loaded) loadRegistry();
        else render();
    }
    function close() { const m = $("sr-market"); if (m) m.style.display = "none"; }

    function build() {
        if (built) return;
        built = true;
        const m = document.createElement("div");
        m.id = "sr-market";
        m.innerHTML =
            '<div class="sr-mk-card">' +
            '  <div class="sr-mk-head"><span class="sr-mk-title">资源包 · 模组中心</span>' +
            '    <span class="sr-mk-status" id="sr-mk-status">正在打开…</span>' +
            '    <div class="sr-mk-x" id="sr-mk-close">×</div></div>' +
            '  <div class="sr-mk-tools">' +
            '    <div class="sr-mk-tab sr-on" data-src="mods">模组</div>' +
            '    <div class="sr-mk-tab" data-src="packs">资源包</div>' +
            '    <div class="sr-mk-tab" data-src="__installed">已装</div>' +
            '    <input class="sr-mk-search" id="sr-mk-search" type="text" placeholder="搜索…" enterkeyhint="search" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">' +
            '    <div class="sr-mk-btn" id="sr-mk-reload">刷新</div>' +
            '    <div class="sr-mk-btn" id="sr-mk-local">装本地</div>' +
            '    <input type="file" id="sr-mk-file" multiple style="display:none">' +
            '  </div>' +
            '  <div class="sr-mk-filters" id="sr-mk-filters">' +
            '    <select class="sr-mk-sel" id="sr-mk-sort">' +
            '      <option value="downloads">最多下载</option><option value="follows">最多关注</option>' +
            '      <option value="relevance">最相关</option><option value="newest">最新发布</option>' +
            '      <option value="updated">最近更新</option></select>' +
            '    <select class="sr-mk-sel" id="sr-mk-ver"><option value="all">全部版本</option></select>' +
            '    <select class="sr-mk-sel" id="sr-mk-cat"><option value="all">全部分类</option></select>' +
            '  </div>' +
            '  <div class="sr-mk-barwrap" id="sr-mk-bar"><i></i></div>' +
            '  <div class="sr-mk-list" id="sr-mk-list"></div>' +
            '  <div class="sr-mk-foot">' +
            '    <div class="sr-mk-btn" id="sr-mk-instbtn">已装(0)</div>' +
            '    <div class="sr-mk-btn" id="sr-mk-restart">重启游戏</div>' +
            '    <input class="sr-mk-mirror" id="sr-mk-mirror" type="text" placeholder="镜像注册表地址(…/index.json)">' +
            '    <div class="sr-mk-btn" id="sr-mk-mirrorgo">载入</div>' +
            '  </div>' +
            '</div>';
        document.body.appendChild(m);

        $("sr-mk-close").addEventListener("click", close);
        m.addEventListener("click", (e) => { if (e.target === m) close(); });
        document.querySelectorAll("#sr-market .sr-mk-tab").forEach((t) => {
            t.addEventListener("click", () => {
                const v = t.getAttribute("data-src");
                if (v === "__installed") {
                    mode = "installed";
                    document.querySelectorAll("#sr-market .sr-mk-tab").forEach((x) => x.classList.remove("sr-on"));
                    t.classList.add("sr-on");
                    refreshInstalled().then(renderInstalled);
                } else { mode = "browse"; setSrc(v); }
            });
        });
        $("sr-mk-search").addEventListener("input", () => { if (src === "packs") packSearch(); else if (mode !== "installed") render(); });
        $("sr-mk-search").addEventListener("keydown", (ev) => {
            if (ev.key === "Enter") {
                ev.preventDefault();
                if (src === "packs") packSearch();
                try { ev.target.blur(); } catch (e) { /* 收起软键盘 */ }
            }
        });
        $("sr-mk-reload").addEventListener("click", () => {
            mode = "browse";
            if (src === "packs") packSearch();
            else loadRegistry(true);
        });
        $("sr-mk-sort").addEventListener("change", function () { sort = this.value; if (src === "packs") packSearch(); else render(); });
        $("sr-mk-ver").addEventListener("change", function () { ver = this.value; if (src === "packs") { packSearch(); } });
        $("sr-mk-cat").addEventListener("change", function () { cat = this.value; if (src === "packs") packSearch(); else render(); });
        $("sr-mk-local").addEventListener("click", () => $("sr-mk-file").click());
        $("sr-mk-file").addEventListener("change", (ev) => {
            const files = ev.target && ev.target.files;
            if (!files || !files.length) return;
            const F = globalThis.SRFiles;
            if (!F || !F.importFile) { status("文件系统未就绪:游戏启动完成后再试"); ev.target.value = ""; return; }
            Array.prototype.forEach.call(files, (file) => {
                status("正在安装本地文件:" + file.name + " " + fmtBytes(file.size) + " …");
                F.importFile(file).then((label) => {
                    status("已安装 " + label);
                    return refreshInstalled();
                }).catch((e) => status("安装失败:" + (e && e.message || e)))
                    .finally(() => { render(); });
            });
            ev.target.value = "";
        });
        $("sr-mk-instbtn").addEventListener("click", () => {
            mode = "installed";
            document.querySelectorAll("#sr-market .sr-mk-tab").forEach((x) => x.classList.remove("sr-on"));
            refreshInstalled().then(renderInstalled);
        });
        $("sr-mk-restart").addEventListener("click", () => {
            status("正在保存后重启…");
            const g = window.SRWasm;
            const go = () => location.reload();
            if (g) { try { Promise.resolve(window.__srPersistSave ? window.__srPersistSave(g) : null).then(go, go); return; } catch (e) { /* 直接重启 */ } }
            go();
        });
        $("sr-mk-mirrorgo").addEventListener("click", () => {
            const v = ($("sr-mk-mirror").value || "").trim();
            try { if (v) localStorage.setItem("srMkMirror", v); else localStorage.removeItem("srMkMirror"); } catch (e) { /* 无痕模式 */ }
            mode = "browse";
            if (src === "mods") loadRegistry(true);
        });
        try {
            const savedMirror = localStorage.getItem("srMkMirror");
            if (savedMirror) $("sr-mk-mirror").value = savedMirror;
        } catch (e) { /* 无痕模式 */ }
    }

    // 入口:主菜单按钮 + HUD 顶栏按钮(index.html 挂了 #btn-market / #marketBtn)。
    function wire() {
        const wireBtn = (id) => {
            const b = $(id);
            if (b) b.addEventListener("click", (e) => { e.preventDefault(); open(); });
        };
        wireBtn("btn-market");
        wireBtn("marketBtn");
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire);
    else wire();
})();
