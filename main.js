// 加载游戏,把准备好的资源与玩家的存档装进它的虚拟文件系统,然后启动,
// 并把玩家文件保存在浏览器的存储(OPFS)里。Service Worker(sw.js)为大文件做缓存。
// audio/touch 按内容哈希(build.json)带 ?v= 加载:浏览器或 Service Worker
// 缓存的旧版 JS 不会和新版页面配错对(触屏修复靠它真正到达玩家手里)。
{
    const files = await fetch("build.json", { cache: "no-store" }).then((r) => r.json()).catch(() => ({}));
    const at = (path) => (files[path] ? `./${path}?v=${files[path]}` : `./${path}`);
    await import(at("audio.js")); // 在游戏胶水之前,后者会保留找到的 AudioContext
    await import(at("touch.js")); // 触屏操控(触屏设备自动启用,桌面端无感)
}

const ROOT = ".local/horizon-client/26.3";
const status = document.getElementById("status");

// 显卡设备丢失的自救:手机上切后台/驱动重置都可能丢 WebGPU 设备。游戏会先
// 自行重建渲染器;若仍失败,它会退出事件循环,页面从此冻死且无提示。检测到
// 这个终态日志就自动重载(文件都已缓存,重载很快),限 2 次防死循环。
let deviceReloads = Number(sessionStorage.getItem("horizon-device-lost") || 0);
{
    const origError = console.error.bind(console);
    console.error = (...args) => {
        const text = args.map(String).join(" ");
        // wasm 内的 Rust panic 在陷阱前会把 "panicked at ..." 打到 console.error:
        // 截留下来,崩溃面板(/"复制错误")就有真正的出错位置可看。
        if (text.includes("panicked at")) {
            window.__hzLastPanic = text.slice(0, 500);
        }
        if (text.includes("the graphics device was lost") && deviceReloads < 2) {
            deviceReloads += 1;
            sessionStorage.setItem("horizon-device-lost", String(deviceReloads));
            console.warn(`Horizon: 图形设备丢失,自动重载(${deviceReloads}/2)…`);
            setTimeout(() => location.reload(), 800);
            return;
        }
        origError(...args);
    };
}

// Whether this browser can draw the game; says why not on the page.
async function webgpu() {
    if (!navigator.gpu) {
        // WebGPU 只在安全上下文暴露:http:// 局域网地址下 iOS/Safari(以及新版
        // Chrome)根本不提供 navigator.gpu,玩过的机器会误以为浏览器不支持。
        status.textContent = !window.isSecureContext
            ? `WebGPU 只在安全上下文(https:// 或 localhost)下提供。\n` +
              `当前是 http:// 地址,手机浏览器不会暴露 WebGPU,多线程也不可用。\n` +
              `请改用:电脑上 http://localhost:端口;手机上用自带的 server.py 加 --tls 参数\n` +
              `以 HTTPS 启动后访问(浏览器提示证书风险时选择继续访问)。`
            : `Horizon 需要 WebGPU,当前浏览器不提供。\n建议使用 Chrome / Edge 113+ 或 Firefox 141+ 或 Safari 26。`;
        return false;
    }
    if (!(await navigator.gpu.requestAdapter().catch(() => null))) {
        status.textContent = "Horizon 需要 WebGPU:浏览器提供它,但没有找到可用的 GPU\n" +
            "(它可能被关闭,或者显卡驱动不受支持)。\n" +
            (navigator.userAgent.includes("iPhone") || navigator.userAgent.includes("iPad")
                ? "iOS 上请检查 设置 → Apps → Safari → 高级 → 功能标志 里 WebGPU 是否开启。"
                : "");
        return false;
    }
    return true;
}

// Starts the service worker and, on a first visit, waits briefly for it to
// take over the page, so the large files it fetches are kept.
// A host that sends no isolation headers (a static host) gets them from the
// service worker: once it is active, a reload through it makes the page
// isolated. That also covers a first install slower than the wait and a hard
// reload, which skips the worker (it never takes over that page).
async function cacheWorker() {
    const workers = navigator.serviceWorker;
    if (!workers) return;
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    let active = false;
    try {
        await workers.register("sw.js");
        if (!workers.controller) {
            await Promise.race([
                new Promise((resolve) => workers.addEventListener("controllerchange", resolve, { once: true })),
                wait(3000),
            ]);
        }
        active = !!workers.controller ||
            (!window.crossOriginIsolated && !!(await Promise.race([workers.ready, wait(30000)]))?.active);
    } catch (e) {
        console.warn(`Horizon: no service worker, files won't be kept for later visits: ${e}`);
        return;
    }
    if (!window.crossOriginIsolated && active && !sessionStorage.getItem("horizon-isolating")) {
        sessionStorage.setItem("horizon-isolating", "1");
        location.reload();
        await new Promise(() => {});
    }
    sessionStorage.removeItem("horizon-isolating");
}

// The large files' and the page's scripts' addresses with their content hash
// (build.json), which the service worker keeps them by. Every file that must
// match the WebAssembly is asked for by its hash, so a browser or CDN cache
// that kept an older one (only the wasm's address changed) can't pair it with
// this build's module.
async function versioned() {
    const files = await fetch("build.json", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : {}))
        .catch(() => ({}));
    const at = (path) => (files[path] ? `${path}?v=${files[path]}` : path);
    // The workers load the same glue as the page (horizon-os's workers.rs).
    const glue = files["pkg/horizon-client.js"];
    globalThis.horizonWorkerScript = glue ? `worker.js?v=${files["worker.js"] ?? ""}&glue=${glue}` : "worker.js";
    return { wasm: at("pkg/horizon-client_bg.wasm"), boot: at("fs/boot.tar.gz"), glue: `./${at("pkg/horizon-client.js")}`,
        manifest: at("fs/manifest.txt") };
}

async function download(url, label) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status} ${response.statusText}`);
    const total = Number(response.headers.get("Content-Length")) || 0;
    let received = 0;
    const counted = response.body.pipeThrough(new TransformStream({
        transform(chunk, controller) {
            received += chunk.length;
            if (total) status.textContent = `${label} ${Math.round((received / total) * 100)}%`;
            controller.enqueue(chunk);
        },
    }));
    return counted;
}

// The player's files (options, saves) live under this folder of the
// origin's private file system, laid out as in the virtual filesystem. Where
// that is refused, in IndexedDB instead, one record per path.
async function savedRoot() {
    try {
        const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("horizon", { create: true });
        // 能力探测:旧 iOS Safari 的 OPFS 只有 worker 里的同步句柄,主线程
        // 没有 createWritable,写入会在半路失败。探测不过就整个会话退回
        // IndexedDB(读写枚举都支持),避免"装一半"。
        try {
            const probe = await dir.getFileHandle(".hz-cap-probe", { create: true });
            const w = await probe.createWritable();
            await w.close();
            await dir.removeEntry(".hz-cap-probe").catch(() => {});
        } catch (e) {
            console.warn(`Horizon: OPFS can't write from this page (${e}); using IndexedDB instead`);
            return await idbOpen();
        }
        return dir;
    } catch (e) {
        try {
            return await idbOpen();
        } catch (e2) {
            console.warn(`Horizon: no browser storage, nothing will be saved: ${e}; ${e2}`);
            return null;
        }
    }
}

function idbRequest(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

function idbOpen() {
    const request = indexedDB.open("horizon", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("files");
    return idbRequest(request);
}

// A path's record: { data, modified } for a file, { data: null } for a folder.
async function idbLoad(glue, db) {
    const files = db.transaction("files").objectStore("files");
    const [paths, records] = await Promise.all([idbRequest(files.getAllKeys()), idbRequest(files.getAll())]);
    // In key order: a folder before what it holds.
    paths.forEach((path, i) => {
        const { data, modified } = records[i];
        if (data) glue.horizon_install_saved_file(path, data, modified);
        else glue.horizon_install_saved_dir(path);
    });
    return records.filter((r) => r.data).length;
}

async function idbApply(db, path, kind, data) {
    const transaction = db.transaction("files", "readwrite");
    const files = transaction.objectStore("files");
    if (kind !== "dir") files.delete(IDBKeyRange.bound(`${path}/`, `${path}/\uffff`));
    if (kind === "gone") files.delete(path);
    else files.put(kind === "file" ? { data, modified: Date.now() } : { data: null }, path);
    await new Promise((resolve, reject) => {
        transaction.oncomplete = resolve;
        transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
}

async function loadSaved(glue, dir, path) {
    if (dir instanceof IDBDatabase) return idbLoad(glue, dir);
    let files = 0;
    for await (const [name, handle] of dir.entries()) {
        const at = `${path}/${name}`;
        if (handle.kind === "directory") {
            glue.horizon_install_saved_dir(at);
            files += await loadSaved(glue, handle, at);
        } else {
            const file = await handle.getFile();
            glue.horizon_install_saved_file(at, new Uint8Array(await file.arrayBuffer()), file.lastModified);
            files += 1;
        }
    }
    return files;
}

// The folder holding `parts`, made when `create`; null when it's missing.
async function folder(root, parts, create) {
    let dir = root;
    for (const part of parts) {
        try {
            dir = await dir.getDirectoryHandle(part, { create });
        } catch (e) {
            if (create && e.name === "TypeMismatchError") {
                // A file where a folder goes now.
                await dir.removeEntry(part);
                dir = await dir.getDirectoryHandle(part, { create });
            } else if (e.name === "NotFoundError") {
                return null;
            } else {
                throw e;
            }
        }
    }
    return dir;
}

async function apply(root, path, kind, data) {
    if (root instanceof IDBDatabase) return idbApply(root, path, kind, data);
    const parts = path.split("/").filter(Boolean);
    if (kind === "gone") {
        const dir = await folder(root, parts.slice(0, -1), false);
        await dir?.removeEntry(parts.at(-1), { recursive: true }).catch((e) => {
            if (e.name !== "NotFoundError") throw e;
        });
    } else if (kind === "file") {
        const dir = await folder(root, parts.slice(0, -1), true);
        const name = parts.at(-1);
        let handle;
        try {
            handle = await dir.getFileHandle(name, { create: true });
        } catch (e) {
            if (e.name !== "TypeMismatchError") throw e;
            // A folder where a file goes now.
            await dir.removeEntry(name, { recursive: true });
            handle = await dir.getFileHandle(name, { create: true });
        }
        // Written to a scratch file and swapped in on close: never half a file.
        const writable = await handle.createWritable();
        await writable.write(data);
        await writable.close();
    } else {
        if (kind === "cleardir") {
            const dir = await folder(root, parts.slice(0, -1), false);
            await dir?.removeEntry(parts.at(-1), { recursive: true }).catch(() => {});
        }
        await folder(root, parts, true);
    }
}

// Saves what the game changed since the last time, one batch at a time.
let saving = null;
function saveChanges(glue, root) {
    saving ??= (async () => {
        for (const [path, kind, data] of glue.horizon_take_changes()) {
            try {
                await apply(root, path, kind, data);
            } catch (e) {
                console.error(`Horizon: could not save ${path}: ${e}`);
            }
        }
    })().finally(() => {
        saving = null;
    });
    return saving;
}

// The game's glue, its module and the resources, from the server.
async function served() {
    await cacheWorker();
    // The game's threads share memory, which browsers allow only on a
    // cross-origin isolated page.
    if (!window.crossOriginIsolated) throw new Error("the page can't share memory with the game's threads");
    const files = await versioned();
    status.textContent = "正在加载游戏…";
    const glue = await import(files.glue);
    // Runs the game's main, which only registers the game to start.
    await glue.default({ module_or_path: files.wasm });
    const gz = await download(files.boot, "正在下载资源");
    const tar = new Uint8Array(
        await new Response(gz.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
    const manifest = await (await fetch(files.manifest)).text();
    return { glue, tar, manifest, base: "fs/res/" };
}

async function readSaved(root, path) {
    if (root instanceof IDBDatabase) {
        return await new Promise((resolve) => {
            const req = root.transaction("files").objectStore("files").get(path);
            req.onsuccess = () => resolve(req.result && req.result.data ? req.result.data : null);
            req.onerror = () => resolve(null);
        });
    }
    const parts = path.split("/").filter(Boolean);
    try {
        const dir = await folder(root, parts.slice(0, -1), false);
        if (!dir) return null;
        const handle = await dir.getFileHandle(parts.at(-1));
        return new Uint8Array(await (await handle.getFile()).arrayBuffer());
    } catch (e) {
        return null;
    }
}

// 默认中文:首次运行写入 zh_cn;老存档里还停在 en_us 的也升级为 zh_cn。
// 一旦玩家自己在 设置 → 语言 换成别的语言(zh_tw、de_de…),就不再覆盖。
// 游戏目录(web 构建)是虚拟文件系统根"/":它读 /options.txt,
// 而 .local/horizon-client/26.3 只是资源根(资产、语言包)。写成根下才生效。
const OPTIONS_PATH = "/options.txt";
// 兼容旧版写过的位置:老存档里那一份停就停在,游戏不读它,也清不掉
// (不在 take_changes 的持久范围)。这里只管根下的这一份。
async function savedExists(root, path) {
    if (root instanceof IDBDatabase) {
        return await new Promise((resolve) => {
            const req = root.transaction("files").objectStore("files").get(path);
            req.onsuccess = () => resolve(req.result != null);
            req.onerror = () => resolve(false);
        });
    }
    const parts = path.split("/").filter(Boolean);
    try {
        const dir = await folder(root, parts.slice(0, -1), false);
        if (!dir) return false;
        await dir.getFileHandle(parts.at(-1));
        return true;
    } catch (e) {
        return false;
    }
}
async function writeOptions(glue, root, text) {
    const bytes = new TextEncoder().encode(text);
    glue.horizon_install_saved_file(OPTIONS_PATH, bytes, Date.now());
    await apply(root, OPTIONS_PATH, "file", bytes);
}
async function defaultChinese(glue, root) {
    if (!root) return;
    if (!(await savedExists(root, OPTIONS_PATH))) {
        await writeOptions(glue, root, "lang:zh_cn\n");
        console.log("Horizon: default language zh_cn");
        return;
    }
    const bytes = await readSaved(root, OPTIONS_PATH);
    const text = bytes ? new TextDecoder().decode(bytes) : "";
    const lang = (/^lang:(.*)$/m.exec(text) || ["", ""])[1].trim().toLowerCase();
    if (lang === "" || lang === "en_us") {
        const next = lang === ""
            ? (text ? text + "\nlang:zh_cn\n" : "lang:zh_cn\n")
            : text.replace(/^lang:.*$/m, "lang:zh_cn");
        await writeOptions(glue, root, next);
        console.log(`Horizon: language upgraded to zh_cn (was ${lang || "unset"})`);
    }
}

// 官方字体配置 + 中文字形页(原版 legacy_unicode 格式)。游戏读
// `资源根/assets/minecraft/font/default.json`,boot.tar.gz 自带官方版,且
// 其中的 unifont.zip 已还原为官方原件。实测本 wasm 构建的 unihex 通道在
// 部分设备上不出字形(中文=方框),而 bitmap 字形页通道(v6 时代实测可用,
// ascii.png 同路)稳定 —— 这里在官方提供器(space/include/default/unifont)
// 之后追加 131 页 unicode_page_XX.png(官方 unifont.zip 的 .hex 逐像素生成,
// height=8, ascent=7,度量与 unihex 完全一致):unihex 可用则原样走它,不可用
// 则字形页兜底,中文必定出字。页面经 fs/font-unicode.tar.gz 一次拉齐
// (manifest 给每页标 pack,与官方 worldgen 包同机制)。
// 旧版曾把带 bitmap 字形页的覆盖配置当"玩家文件"存进浏览器存储:loadSaved
// 会把它在 tar 之后装回盖掉官方配置 → 中文变方框。这里必须在 loadSaved
// 之后装官方配置,并把浏览器存储里的残留一并中和(幂等,老用户自动痊愈)。
const FONT_PATH = `${ROOT}/assets/minecraft/font/default.json`;

async function healFont(glue, root) {
    const font = await fetch("default-font.json").then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
    if (!font) return;
    const bytes = new Uint8Array(font);
    glue.horizon_install_saved_file(FONT_PATH, bytes, Date.now());
    if (root) {
        try {
            await apply(root, FONT_PATH, "file", bytes);
        } catch (e) {
            console.warn(`Horizon: could not heal ${FONT_PATH}: ${e}`);
        }
        // 兜底:存储里任何位置残留的字体覆盖(引用已删字形页的旧补丁)一并修掉。
        await walkHealFont(glue, root, "", bytes);
    }
    console.log("Horizon: official default font in place (unifont Chinese)");
}

async function walkHealFont(glue, root, dir, prefix, bytes) {
    try {
        for await (const [name, handle] of dir.entries()) {
            const at = `${prefix}/${name}`;
            if (handle.kind === "directory") {
                await walkHealFont(glue, root, handle, at, bytes);
            } else if (at.endsWith(".json") && at.includes("font/") && !at.endsWith("font/default.json")) {
                try {
                    const file = await handle.getFile();
                    const text = new TextDecoder().decode(await file.arrayBuffer());
                    if (text.includes("unicode_page_") || text.includes("unicode_zh")) {
                        // 中和成"无提供器":不再引用已删除的旧字形页。
                        const empty = new TextEncoder().encode('{"providers":[]}');
                        glue.horizon_install_saved_file(at, empty, Date.now());
                        await apply(root, at, "file", empty);
                        console.log(`Horizon: healed stale font override ${at}`);
                    }
                } catch (e) {}
            }
        }
    } catch (e) {}
}

async function main() {
    if (!(await webgpu())) return;
    const { glue, tar, manifest, base } = await served();
    status.textContent = "正在安装资源…";
    const t0 = performance.now();
    const installed = glue.horizon_install_tar(ROOT, tar);
    glue.horizon_install_manifest(ROOT, base, manifest);
    // 中文字形走游戏内置的 unifont(unihex provider,按需栅格化,图集不膨胀)。
    // 官方 default.json 在 loadSaved 之后由 healFont 强制恢复——顺序很关键:
    // loadSaved 会把浏览器存储里的旧覆盖装回来,先装官方会被它盖掉。
    console.log(`Horizon: ${installed} files installed in ${Math.round(performance.now() - t0)} ms`);

    const root = await savedRoot();
    // v17 模组市场(touch.js 顶栏"箱子"按钮):把 .hmod 文件装进游戏的
    // 虚拟文件系统并持久化到浏览器存储(OPFS/IndexedDB)。路径与游戏内
    // 一致(/horizon-mods/…):游戏自己的"设置 → 模组"页能看到并启用
    // 它们,重启后依然在。root 为 null(浏览器拒绝存储)时仍可装进本次
    // 会话的虚拟文件系统,只是重启会丢。
    globalThis.__hzFiles = {
        ready: () => !!(glue && root),
        install: (path, bytes) => {
            // 游戏的 saved 安装器要求父目录先注册(boot.tar 里没有
            // horizon-mods/、resourcepacks/ 这些目录):先把每一层祖先
            // 目录 horizon_install_saved_dir 进去,再放文件。目录注册幂
            // 等,重复调用无副作用;不补这一步,文件会被静默丢弃——
            // 页面侧"已装"列表读浏览器存储看不见这个问题,游戏侧却
            // 从来没收到过文件(v18 之前资源包"下了却没装上"的根源)。
            const parts = String(path).split("/").filter(Boolean);
            for (let i = 1; i < parts.length; i++) {
                try {
                    glue.horizon_install_saved_dir("/" + parts.slice(0, i).join("/"));
                } catch (e) {}
            }
            glue.horizon_install_saved_file(path, bytes, Date.now());
            if (root) return apply(root, path, "file", bytes);
            console.warn("Horizon: no browser storage, the mod won't survive a reload");
            return Promise.resolve();
        },
        remove: (path) => {
            if (root) return apply(root, path, "gone");
            return Promise.resolve();
        },
        // 读回一个文件(装完校验用):Uint8Array 或 null。
        read: async (path) => {
            if (root) return readSaved(root, path);
            return null;
        },
        // 列出浏览器存储里某目录下的文件名("已装"列表用)。
        list: async (dir) => {
            const names = [];
            if (root instanceof IDBDatabase) {
                const pre = String(dir).replace(/^\/+|\/+$/g, "");
                const store = root.transaction("files").objectStore("files");
                const keys = await idbRequest(store.getAllKeys());
                keys.forEach((k) => {
                    const s = String(k).replace(/^\/+/, "");
                    if (s.startsWith(`${pre}/`) && !s.slice(pre.length + 1).includes("/")) names.push(s.slice(pre.length + 1));
                });
            } else if (root) {
                const d = await folder(root, dir.split("/").filter(Boolean), false);
                if (d) for await (const [name, handle] of d.entries()) if (handle.kind === "file") names.push(name);
            }
            return names;
        },
    };
    if (root) {
        const t1 = performance.now();
        const saved = await loadSaved(glue, root, "");
        console.log(`Horizon: ${saved} saved files loaded in ${Math.round(performance.now() - t1)} ms`);
        await healFont(glue, root);
        await defaultChinese(glue, root);
        setInterval(() => saveChanges(glue, root), 2000);
        document.addEventListener("visibilitychange", () => {
            if (document.hidden) saveChanges(glue, root);
        });
        addEventListener("pagehide", () => saveChanges(glue, root));
    }

    status.textContent = "正在加载资源…";
    // Let the status paint before the game blocks the page while it loads.
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    status.textContent = "";
    // The game's command-line arguments, from the address: ?args=--world%20T
    const args = (new URLSearchParams(location.search).get("args") ?? "").split(" ").filter(Boolean);
    try {
        glue.horizon_start(args);
    } catch (e) {
        // winit leaves Rust's stack by throwing once its event loop is set up.
        if (!String(e).includes("Using exceptions for control flow")) throw e;
    }
    // 游戏跑稳 20 秒后清零设备丢失计数:下次丢设备仍享有完整的两次自救。
    setTimeout(() => sessionStorage.removeItem("horizon-device-lost"), 20000);
}

main().catch((e) => {
    console.error(e);
    // 游戏的线程共享内存,浏览器只在跨源隔离的页面允许这样做。
    const isolation = window.crossOriginIsolated ? "" :
        "\n\n页面没有跨源隔离:服务器需要发送 " +
        "Cross-Origin-Opener-Policy: same-origin 与 Cross-Origin-Embedder-Policy: require-corp。";
    status.textContent = `Horizon 无法启动:\n${e}${isolation}`;
});
