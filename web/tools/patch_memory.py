#!/usr/bin/env python3
"""Post-bindgen wasm surgery for the Sunrise web port.

wasm-bindgen 0.2.129 (ESM glue) leaves the module in a state we must fix:
1. It may replace the linker's shared `env.memory` import with a local
   declaration, or keep the import with wrong limits. The final module MUST
   import SHARED memory from "./sunrise_client_bg.js"::"memory" (the contract
   web/shell/main.js implements: imports['./sunrise_client_bg.js'].memory = ...).
2. It drops/mangles thread-essential linker exports
   (`__wasm_init_tls`, `__stack_pointer`, `__tls_base`, `__tls_size`,
   `__tls_align`). Worse, it copies raw export indices for entries it does
   not understand, so an existing-but-wrong entry must be overridden, not
   just skipped.

Resolution order for export indices (hard-learned rules):
  a. CANONICAL body matching against the raw (pre-bindgen) module via
     wasm_canon.py: bindgen re-serializes bodies (canonical LEBs, merged
     local groups, renumbered call targets) and rebuilds exports; the
     canonical decoder normalizes all of that, so `ok` means the claimed
     index is proven correct and `fixed` locates the true index of stale
     entries (the historic __wasm_init_tls=746 bug).
  b. The bindgen output's `name` custom section (present in debug builds;
     STRIPPED in release builds -- subsection 1 = function names,
     subsection 7 = global names; NOT 4, that is type names).
  c. Fallback: raw export index + delta calibrated from `sr_seed_alloc`.
  d. NEVER emit a function index that lands in the import-slot range
     (idx < imported function count) -- that is bindgen's generic-cast
     import shim, not the real function (the historic 746 bug).

Export dedupe keeps the LAST entry per name (later = ours = authoritative),
which also makes the patcher idempotent: re-running on an already-patched
module re-resolves and re-appends, and the stale entry is dropped.

Usage:
  python3 patch_memory.py <in.wasm> <out.wasm> [--raw=<raw cargo wasm>]
                           [--mem-module=<m>] [--mem-field=<f>]

Env: MEM_MIN_PAGES / MEM_MAX_PAGES / MEM_SHARED only affect the
declared-memory -> import conversion fallback.
"""
import os
import sys

MEM_MODULE_DEFAULT = "./sunrise_client_bg.js"
MEM_FIELD_DEFAULT = "memory"

WANTED = [
    # (export name, kind, name-section symbol)
    ("__wasm_init_tls", 0x00, "__wasm_init_tls"),
    ("__wasm_init_memory", 0x00, "__wasm_init_memory"),
    ("main", 0x00, "main"),
    ("sr_alloc_snapshot", 0x00, "sr_alloc_snapshot"),
    ("sr_args_seed", 0x00, "sr_args_seed"),
    ("sr_env_cwd", 0x00, "sr_env_cwd"),
    ("sr_env_seed", 0x00, "sr_env_seed"),
    ("sr_seed_alloc", 0x00, "sr_seed_alloc"),
    ("sr_seed_free", 0x00, "sr_seed_free"),
    ("sr_stack_base", 0x00, "sr_stack_base"),
    ("sr_stack_size", 0x00, "sr_stack_size"),
    ("sr_thread_entry", 0x00, "sr_thread_entry"),
    ("sr_tls_alloc", 0x00, "sr_tls_alloc"),
    ("sr_vfs_dump", 0x00, "sr_vfs_dump"),
    ("sr_vfs_seed_dir", 0x00, "sr_vfs_seed_dir"),
    ("sr_vfs_seed_file", 0x00, "sr_vfs_seed_file"),
    ("sr_vfs_seed_sealed", 0x00, "sr_vfs_seed_sealed"),
    ("__stack_pointer", 0x03, "__stack_pointer"),
    ("__tls_base", 0x03, "__tls_base"),
    ("__tls_size", 0x03, "__tls_size"),
    ("__tls_align", 0x03, "__tls_align"),
]

# The shell/worker contract additionally needs these to be present; bindgen
# normally preserves them, so we only verify (and fail if missing).
MUST_EXIST = [
    "main", "__wbindgen_start", "__wasm_init_memory", "memory",
    "sr_tls_alloc", "sr_stack_base", "sr_stack_size", "sr_thread_entry",
    "sr_seed_alloc", "sr_seed_free", "sr_vfs_seed_file", "sr_vfs_seed_dir",
    "sr_vfs_seed_sealed", "sr_vfs_dump", "sr_env_seed", "sr_args_seed",
    "sr_env_cwd", "sr_alloc_snapshot",
]


def read_uleb(buf, off):
    result = 0
    shift = 0
    while True:
        b = buf[off]
        off += 1
        result |= (b & 0x7F) << shift
        if not (b & 0x80):
            return result, off
        shift += 7


def write_uleb(value):
    if value < 0:
        raise ValueError(f"cannot uleb-encode negative value {value}")
    out = bytearray()
    while True:
        b = value & 0x7F
        value >>= 7
        if value:
            out.append(b | 0x80)
        else:
            out.append(b)
            return bytes(out)


def parse_sections(data):
    off = 8
    sections = []
    while off < len(data):
        sid = data[off]
        off += 1
        size, off = read_uleb(data, off)
        sections.append((sid, off, size))
        off += size
    return sections


def parse_limits(buf, p):
    flags = buf[p]
    p += 1
    mn, p = read_uleb(buf, p)
    mx = None
    if flags & 0x1:
        mx, p = read_uleb(buf, p)
    return flags, mn, mx, p


def parse_import_entries(buf, off):
    """Parse import entries starting at the count uleb.

    Returns (count, [entries]). Non-memory entries keep their raw bytes in
    '_tail' (everything after the kind byte up to the entry end) so the
    section can be re-serialized verbatim. Entry dicts:
      {mod, name, kind, limits?|_tail}
    """
    count, off = read_uleb(buf, off)
    out = []
    for _ in range(count):
        nl, off = read_uleb(buf, off)
        mod = buf[off:off + nl].decode("utf-8", "replace")
        off += nl
        nl, off = read_uleb(buf, off)
        name = buf[off:off + nl].decode("utf-8", "replace")
        off += nl
        kind = buf[off]
        off += 1
        body = off
        entry = {"mod": mod, "name": name, "kind": kind}
        if kind == 0x02:
            flags, mn, mx, off = parse_limits(buf, off)
            entry["limits"] = (flags, mn, mx)
        elif kind == 0x00:
            _idx, off = read_uleb(buf, off)
        elif kind == 0x01:
            off += 1  # elemtype
            flags, mn, mx, off = parse_limits(buf, off)
        elif kind == 0x03:
            off += 2  # valtype + mutability
        elif kind == 0x04:
            off += 1  # tag attribute
            _idx, off = read_uleb(buf, off)
        else:
            raise SystemExit(f"unsupported import kind {kind:#x} ({mod}::{name})")
        if kind != 0x02:
            entry["_tail"] = bytes(buf[body:off])
        out.append(entry)
    return count, out


def serialize_import_entries(entries):
    payload = bytearray(write_uleb(len(entries)))
    for e in entries:
        payload += write_uleb(len(e["mod"])) + e["mod"].encode()
        payload += write_uleb(len(e["name"])) + e["name"].encode()
        payload.append(e["kind"])
        k = e["kind"]
        if k == 0x02:
            flags, mn, mx = e["limits"]
            payload.append(flags)
            payload += write_uleb(mn)
            if flags & 0x1:
                payload += write_uleb(mx)
        elif k == 0x00:
            payload += e["_tail"]
        elif k == 0x01:
            payload += e["_tail"]
        elif k == 0x03:
            payload += e["_tail"]
        elif k == 0x04:
            payload += e["_tail"]
    return bytes(payload)


def parse_export_section(data, sec):
    _count, exports = parse_export_entries(data, sec[1])
    return exports


def parse_export_entries(buf, off):
    count, off = read_uleb(buf, off)
    out = []
    for _ in range(count):
        nl, off = read_uleb(buf, off)
        name = buf[off:off + nl].decode("utf-8", "replace")
        off += nl
        kind = buf[off]
        off += 1
        idx, off = read_uleb(buf, off)
        out.append((name, kind, idx))
    return count, out


def parse_name_section(data, sections):
    """Parse custom 'name' sections into NAME -> INDEX maps.

    Subsection 1 = function names, subsection 7 = global names
    (wasm naming convention; subsection 4 is type names, NOT globals).
    """
    func_by_name, glob_by_name = {}, {}
    for sid, start, size in sections:
        if sid != 0:
            continue
        payload = data[start:start + size]
        nl, o = read_uleb(payload, 0)
        if payload[o:o + nl] != b"name":
            continue
        o += nl
        try:
            while o < len(payload):
                sub, o = read_uleb(payload, o)
                ssize, o = read_uleb(payload, o)
                end = o + ssize
                if sub in (1, 7):
                    n, o = read_uleb(payload, o)
                    target = func_by_name if sub == 1 else glob_by_name
                    for _ in range(n):
                        idx, o = read_uleb(payload, o)
                        l, o = read_uleb(payload, o)
                        nm = payload[o:o + l].decode("utf-8", "replace")
                        o += l
                        if nm not in target:
                            target[nm] = idx
                o = end
        except Exception as e:
            print("name section parse warning:", e)
    return func_by_name, glob_by_name


def count_globals(data, sections):
    sec = next((s for s in sections if s[0] == 6), None)
    if sec is None:
        return 0
    return read_uleb(data, sec[1])[0]


def kind_name(k):
    return {0x00: "func", 0x01: "table", 0x02: "memory", 0x03: "global"}.get(k, hex(k))


def parse_global_entries(data, sec):
    """Parse a global section -> list of {vt, mut, bytes}.

    `bytes` covers the whole entry (valtype + mutability + init expr + end).
    """
    count, off = read_uleb(data, sec[1])
    out = []
    for _ in range(count):
        start = off
        vt = data[off]
        mut = data[off + 1]
        off += 2
        while True:
            op = data[off]
            off += 1
            if op in (0x41, 0x42):          # i32/i64.const (sleb)
                while data[off] & 0x80:
                    off += 1
                off += 1
            elif op == 0x43:
                off += 4
            elif op == 0x44:
                off += 8
            elif op in (0x23, 0x24, 0xD2):  # global.get/set?/ref.func
                _, off = read_uleb(data, off)
            elif op == 0xD0:                # ref.null
                off += 1
            elif op == 0x0B:
                break
            else:
                raise SystemExit(f"unsupported global init opcode {op:#x}")
        out.append({"vt": vt, "mut": mut, "bytes": bytes(data[start:off])})
    return out


def resolve_global_plan(bg_data, bg_sections, raw_path, wanted_globals):
    """Decide how to restore WANTED globals in the bindgen module.

    bindgen deletes the linker-synthesized TLS globals (__tls_size,
    __tls_align) and lets its own globals take their slots, while copying
    the raw export entries VERBATIM -- so `__tls_size -> g2` silently points
    at an unrelated global (an abort-handler address, the historic
    "49 MB TLS" misread). Global indices are therefore NEVER trusted;
    identity is established by comparing the raw and bindgen INIT BYTES.

    Returns (plan, rebuild_payload, notes):
      plan: {name: (final_idx, mode)}  mode in ok|relocated|created
      rebuild_payload: bytes for the rebuilt global section (or None)
    """
    gsec = next((s for s in bg_sections if s[0] == 6), None)
    if gsec is None:
        raise SystemExit("bindgen module has no global section")
    bg_globals = parse_global_entries(bg_data, gsec)

    raw_data = open(raw_path, "rb").read()
    raw_exports = None
    raw_gsec = None
    for sid, start, size in parse_sections(raw_data):
        if sid == 7:
            raw_exports = {n: (k, i) for n, k, i in parse_export_section(raw_data, (7, start, size))}
        elif sid == 6:
            raw_gsec = (6, start, size)
    if raw_exports is None or raw_gsec is None:
        raise SystemExit("raw module lacks exports/globals")
    raw_globals = parse_global_entries(raw_data, raw_gsec)

    plan = {}
    created = []  # raw entry bytes to append
    used = set()
    for name in wanted_globals:
        r = raw_exports.get(name)
        if r is None or r[0] != 0x03:
            print(f"global {name}: not exported by raw module; skipping")
            continue
        raw_entry = raw_globals[r[1]]
        # 1) trust bindgen's own claim iff init bytes match raw
        claim = None
        for sid2, start2, size2 in bg_sections:
            if sid2 == 7:
                for n, k, i in parse_export_section(bg_data, (7, start2, size2)):
                    if n == name and k == 0x03:
                        claim = i
        if claim is not None and claim < len(bg_globals) \
                and bg_globals[claim]["bytes"] == raw_entry["bytes"]:
            plan[name] = (claim, "ok")
            print(f"global {name}: claimed g{claim} init-matches raw -> ok")
            continue
        # 2) find any bindgen global with identical init bytes
        match = next((i for i, gg in enumerate(bg_globals)
                      if gg["bytes"] == raw_entry["bytes"] and i not in used), None)
        if match is not None:
            plan[name] = (match, "relocated")
            used.add(match)
            print(f"global {name}: raw g{r[1]} relocated to bindgen g{match}")
            continue
        # 3) append a verbatim copy of the raw entry
        new_idx = len(bg_globals) + len(created)
        created.append(raw_entry["bytes"])
        plan[name] = (new_idx, "created")
        print(f"global {name}: raw g{r[1]} missing in bindgen -> created g{new_idx}")

    rebuild = None
    if created:
        _c, after = read_uleb(bg_data, gsec[1])
        cnt_len = after - gsec[1]
        orig = bytes(bg_data[gsec[1] + cnt_len:gsec[1] + gsec[2]])
        rebuild = write_uleb(len(bg_globals) + len(created)) + orig + b"".join(created)
    return plan, rebuild


def plan_memory(data, sections, mod_name, field_name):
    """Decide the memory fix. Returns a dict:
      {mode: 'ok'|'rewrite-import'|'convert', entries: [...],
       mem: {mod,name,limits}|None, note: str}
    """
    import_sec = next((s for s in sections if s[0] == 2), None)
    memory_sec = next((s for s in sections if s[0] == 5), None)
    if import_sec is None:
        raise SystemExit("module has no import section")
    _count, entries = parse_import_entries(data, import_sec[1])
    mem = next((e for e in entries if e["kind"] == 0x02), None)

    if mem is not None:
        flags, mn, mx = mem["limits"]
        shared = bool(flags & 0x2)
        note = (f"memory import {mem['mod']}::{mem['name']} flags={flags:#x} "
                f"min={mn} max={mx} shared={shared}")
        if mem["mod"] == mod_name and mem["name"] == field_name and shared and mx is not None:
            return {"mode": "ok", "entries": entries, "mem": mem,
                    "note": note + " -> OK"}
        new_mx = mx if mx is not None else 65536
        new_mem = {"mod": mod_name, "name": field_name, "kind": 0x02,
                   "limits": (0x3, mn, new_mx)}
        payload = serialize_import_entries(
            [new_mem] + [e for e in entries if e is not mem])
        return {"mode": "rewrite-import", "payload": payload, "mem": new_mem,
                "note": note + f" -> rewritten to {mod_name}::{field_name} shared min={mn} max={new_mx}"}

    if memory_sec is not None:
        mcount, mp = read_uleb(data, memory_sec[1])
        if mcount != 1:
            raise SystemExit(f"unexpected memory section count {mcount}")
        flags, mn, mx, _ = parse_limits(data, mp)
        mn = int(os.environ.get("MEM_MIN_PAGES", str(mn)))
        mx = int(os.environ.get("MEM_MAX_PAGES", str(mx if mx is not None else 65536)))
        shared = os.environ.get("MEM_SHARED", "1") == "1"
        new_flags = 0x1 | (0x2 if shared else 0x0)
        new_mem = {"mod": mod_name, "name": field_name, "kind": 0x02,
                   "limits": (new_flags, mn, mx)}
        payload = serialize_import_entries(entries + [new_mem])
        return {"mode": "convert", "payload": payload, "mem": new_mem,
                "note": (f"declared memory min={mn} max={mx} -> converted to import "
                         f"{mod_name}::{field_name} shared={shared} min={mn} max={mx}")}

    return {"mode": "none", "entries": entries, "mem": None,
            "note": "no memory import and no memory declaration found"}


def append_exports(data, sections, func_by_name, glob_by_name, raw_exports,
                   func_delta, import_func_count, globals_safe, canon_res=None,
                   global_plan=None):
    """Resolve WANTED exports and append them; dedupe keep-last.

    Always appends (never skips an existing name): a stale/incorrect entry
    from a previous patch or from bindgen's blind index copy is replaced.
    """
    export_sec = next((s for s in sections if s[0] == 7), None)
    if export_sec is None:
        raise SystemExit("no export section found")
    existing = {(n, k, i) for n, k, i in parse_export_section(data, export_sec)}

    entries = bytearray()
    unresolved = []
    for export_name, kind, wasm_name in WANTED:
        idx = None
        source = None
        if kind == 0x00:
            if canon_res and wasm_name in canon_res:
                _claimed, verdict, final = canon_res[wasm_name]
                if verdict == "ok" and _claimed >= import_func_count:
                    idx, source = _claimed, "canon-ok"
                elif verdict == "fixed" and final is not None:
                    idx, source = final, "canon-fix"
            if idx is None and wasm_name in func_by_name:
                cand = func_by_name[wasm_name]
                if cand >= import_func_count:
                    idx, source = cand, "name"
            if idx is None and raw_exports is not None and wasm_name in raw_exports:
                cand = raw_exports[wasm_name][1] + func_delta
                if cand >= import_func_count:
                    idx, source = cand, "raw+delta"
            if idx is None and raw_exports is not None and wasm_name in raw_exports \
                    and func_delta == 0:
                idx, source = raw_exports[wasm_name][1], "raw(delta=0)"
        else:
            if global_plan and wasm_name in global_plan:
                idx, mode = global_plan[wasm_name]
                source = f"global-{mode}"
            elif wasm_name in glob_by_name:
                idx, source = glob_by_name[wasm_name], "name"
            elif raw_exports is not None and wasm_name in raw_exports:
                if globals_safe:
                    idx, source = raw_exports[wasm_name][1], "raw"
                else:
                    print(f"WARN: {wasm_name}: global counts differ between raw "
                          "and bindgen; refusing to guess global index")
        if idx is None:
            unresolved.append(export_name)
            print(f"FAIL: cannot resolve {export_name!r}")
            continue
        if kind == 0x00 and idx < import_func_count:
            unresolved.append(export_name)
            print(f"FAIL: {export_name!r} resolved to import slot {idx} (< {import_func_count})")
            continue
        prev = next(((k, i) for (n, k, i) in existing if n == export_name), None)
        if prev is None:
            tag = "new"
        elif prev == (kind, idx):
            tag = "same (replace)"
        else:
            tag = f"FIX (was {kind_name(prev[0])} {prev[1]})"
        print(f"export {export_name} = {kind_name(kind)}[{idx}] via {source} ({tag})")
        entries += write_uleb(len(export_name)) + export_name.encode()
        entries.append(kind)
        entries += write_uleb(idx)

    if unresolved:
        raise SystemExit("export surgery incomplete; refusing to write output")

    ep = export_sec[1]
    _ecount, ep = read_uleb(data, ep)
    all_entries = bytearray(bytes(data[ep:export_sec[1] + export_sec[2]]))
    all_entries += entries

    dedup = bytearray()
    last = {}
    order = []
    o = 0
    while o < len(all_entries):
        start = o
        nl, o = read_uleb(all_entries, o)
        name = bytes(all_entries[o:o + nl])
        o += nl + 1
        _idx, o = read_uleb(all_entries, o)
        entry = bytes(all_entries[start:o])
        if name in last:
            order[last[name]] = None
            print(f"dedupe: replacing earlier export {name.decode()!r}")
        last[name] = len(order)
        order.append(entry)
    for e in order:
        if e is not None:
            dedup += e
    kept = sum(1 for e in order if e is not None)
    payload = bytearray(write_uleb(kept))
    payload += dedup
    return payload


def main():
    argv = sys.argv[1:]
    args = [a for a in argv if not a.startswith("--")]
    opts = {}
    for a in argv:
        if a.startswith("--"):
            k, _, v = a[2:].partition("=")
            opts[k] = v
    if len(args) < 2:
        print(__doc__)
        sys.exit(2)
    src, dst = args[0], args[1]
    mod_name = opts.get("mem-module", MEM_MODULE_DEFAULT)
    field_name = opts.get("mem-field", MEM_FIELD_DEFAULT)
    raw_path = opts.get("raw")

    with open(src, "rb") as f:
        data = bytearray(f.read())
    if data[:4] != b"\x00asm":
        raise SystemExit("not a wasm module")
    sections = parse_sections(data)

    mem_plan = plan_memory(data, sections, mod_name, field_name)
    print("memory:", mem_plan["note"])

    # bindgen-side facts, on the post-fix import layout
    if mem_plan["mode"] in ("rewrite-import", "convert"):
        import_entries = parse_import_entries(mem_plan["payload"], 0)[1]
    else:
        import_sec = next(s for s in sections if s[0] == 2)
        _c, import_entries = parse_import_entries(data, import_sec[1])
    import_func_count = sum(1 for e in import_entries if e["kind"] == 0x00)
    import_total = len(import_entries)

    raw_exports = None
    raw_global_count = None
    raw_func_count = None
    if raw_path:
        with open(raw_path, "rb") as f:
            raw = bytearray(f.read())
        for sid, start, size in parse_sections(raw):
            if sid == 2:
                raw_func_count = read_uleb(raw, start)[0]
            elif sid == 6:
                raw_global_count = read_uleb(raw, start)[0]
            elif sid == 7:
                raw_exports = {n: (k, i) for n, k, i in parse_export_section(raw, (7, start, size))}
        if raw_exports is None:
            print("WARN: raw wasm has no export section")
    else:
        print("WARN: no --raw given; raw+delta fallback unavailable")

    bindgen_global_count = count_globals(data, sections)
    globals_safe = raw_global_count is not None and raw_global_count == bindgen_global_count
    if not globals_safe:
        print(f"WARN: global count differs (raw={raw_global_count}, bindgen={bindgen_global_count})")

    # canonical resolution (authoritative when --raw is given)
    canon_res = None
    global_plan = None
    global_rebuild = None
    if raw_path:
        try:
            import wasm_canon
            bg_mod = wasm_canon.Module(src)
            raw_mod = wasm_canon.Module(raw_path)
            canon_res = wasm_canon.resolve_func_exports(
                bg_mod, raw_mod, [n for n, k, _ in WANTED if k == 0x00])
        except Exception as e:
            print(f"WARN: canonical resolution unavailable ({e})")
        try:
            global_plan, global_rebuild = resolve_global_plan(
                data, sections, raw_path,
                [n for n, k, _ in WANTED if k == 0x03])
        except Exception as e:
            print(f"WARN: global plan unavailable ({e})")

    func_by_name, glob_by_name = parse_name_section(data, sections)
    print(f"name section: {len(func_by_name)} func names, {len(glob_by_name)} global names")

    func_delta = 0
    if raw_exports and "sr_seed_alloc" in raw_exports and "sr_seed_alloc" in func_by_name:
        func_delta = func_by_name["sr_seed_alloc"] - raw_exports["sr_seed_alloc"][1]
        print(f"func index delta (bindgen - raw) = {func_delta} "
              f"(imports {raw_func_count if raw_func_count is not None else '?'} -> {import_total}, "
              f"funcs {raw_func_count if raw_func_count is not None else '?'} -> {import_func_count})")

    export_payload = append_exports(data, sections, func_by_name, glob_by_name,
                                    raw_exports, func_delta, import_func_count,
                                    globals_safe, canon_res, global_plan)

    out = bytearray(data[:8])
    for sid, start, size in sections:
        if sid == 2 and mem_plan["mode"] in ("rewrite-import", "convert"):
            out.append(2)
            out += write_uleb(len(mem_plan["payload"]))
            out += mem_plan["payload"]
        elif sid == 5 and mem_plan["mode"] == "convert":
            out.append(5)
            empty = bytes([0])
            out += write_uleb(len(empty))
            out += empty
        elif sid == 6 and global_rebuild is not None:
            out.append(6)
            out += write_uleb(len(global_rebuild))
            out += global_rebuild
        elif sid == 7:
            out.append(7)
            out += write_uleb(len(export_payload))
            out += export_payload
        else:
            out.append(sid)
            out += write_uleb(size)
            out += bytes(data[start:start + size])

    with open(dst, "wb") as f:
        f.write(out)

    # ---------------- verification summary ----------------
    out_secs = parse_sections(out)
    out_exports = {n: (k, i) for n, k, i in parse_export_section(out, next(s for s in out_secs if s[0] == 7))}
    out_imports = []
    for sid, start, size in out_secs:
        if sid == 2:
            _c, out_imports = parse_import_entries(out, start)
            break
    ok = True
    mem = next((e for e in out_imports if e["kind"] == 0x02), None)
    if mem is None:
        ok = False
        print("VERIFY FAIL: module does not import memory")
    else:
        flags, mn, mx = mem["limits"]
        if not (flags & 0x2):
            ok = False
            print("VERIFY FAIL: memory import is not shared")
        print(f"verify: memory import = {mem['mod']}::{mem['name']} "
              f"min={mn} max={mx} shared={bool(flags & 0x2)}")
    missing = [n for n in MUST_EXIST if n not in out_exports]
    if missing:
        ok = False
        print("VERIFY FAIL: missing exports:", ", ".join(missing))
    for export_name, kind, _w in WANTED:
        ent = out_exports.get(export_name)
        if ent is None or ent[0] != kind:
            ok = False
            print(f"VERIFY FAIL: {export_name} missing or wrong kind")
        elif kind == 0x00 and ent[1] < import_func_count:
            ok = False
            print(f"VERIFY FAIL: {export_name} points into import slots")
    print("SURGERY " + ("OK" if ok else "FAILED"))
    if not ok:
        sys.exit(1)
    print(f"OK: wrote {dst} ({len(out)} bytes)")


if __name__ == "__main__":
    main()
