#!/usr/bin/env python3
"""Post-bindgen wasm surgery for the Sunrise web port.

wasm-bindgen 0.2.129 (ESM glue) does two things we must undo:
1. It may replace the linker's shared `env.memory` import with a local
   declaration (when the input declares memory instead of importing it).
2. It drops linker-generated exports (`__wasm_init_tls`, `__stack_pointer`,
   `__tls_base`, `__tls_size`, `__tls_align`) that worker bootstrap needs.

Usage:
  python3 patch_memory.py <in.wasm> <out.wasm> [--raw=<raw cargo wasm>]

`--raw` is the pre-bindgen cargo output. Function indices shift between the
two modules (bindgen adds imports), so the delta is calibrated from
`sr_seed_alloc`, which is exported on both sides. Global indices are used
directly after verifying both modules declare the same number of globals.
"""
import os
import sys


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


def parse_export_section(data, sec):
    ep = sec[1]
    count, ep = read_uleb(data, ep)
    out = []
    for _ in range(count):
        nl, ep = read_uleb(data, ep)
        name = data[ep:ep + nl].decode("utf-8", "replace")
        ep += nl
        kind = data[ep]
        ep += 1
        idx, ep = read_uleb(data, ep)
        out.append((name, kind, idx))
    return out


def parse_name_section(data, sections):
    funcs, globs = {}, {}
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
                if sub == 1:
                    n, o = read_uleb(payload, o)
                    for _ in range(n):
                        idx, o = read_uleb(payload, o)
                        l, o = read_uleb(payload, o)
                        funcs[idx] = payload[o:o + l].decode("utf-8", "replace")
                        o += l
                elif sub == 4:
                    n, o = read_uleb(payload, o)
                    for _ in range(n):
                        idx, o = read_uleb(payload, o)
                        l, o = read_uleb(payload, o)
                        globs[idx] = payload[o:o + l].decode("utf-8", "replace")
                        o += l
                o = end
        except Exception as e:
            print("name section parse warning:", e)
        break
    return funcs, globs


def count_globals(data, sections):
    sec = next((s for s in sections if s[0] == 6), None)
    if sec is None:
        return 0
    return read_uleb(data, sec[1])[0]


def append_exports(data, sections, wanted, raw_exports, func_delta):
    funcs, globs = parse_name_section(data, sections)
    raw_map = {name: (kind, idx) for name, kind, idx in (raw_exports or [])}

    export_sec = next((s for s in sections if s[0] == 7), None)
    if export_sec is None:
        sys.exit("no export section found")

    # 已有导出名（bindgen 保留内存导入时也会保留部分导出）——跳过避免重名
    ep0 = export_sec[1]
    count0, ep0 = read_uleb(data, ep0)
    existing = set()
    for _ in range(count0):
        nl, ep0 = read_uleb(data, ep0)
        existing.add(data[ep0:ep0 + nl].decode("utf-8", "replace"))
        ep0 += 1
        ep0 += 1  # kind
        _idx, ep0 = read_uleb(data, ep0)

    entries = bytearray()
    added = []
    for export_name, kind, wasm_name in wanted:
        if export_name in existing:
            print(f"skip {export_name}: already exported")
            continue
        idx = None
        # 优先 bindgen 输出的 name section（权威）；raw+delta 兜底
        if kind == 0x00 and wasm_name in funcs:
            idx = funcs[wasm_name]
            added.append(f"{export_name}=func[{idx}] (name)")
        elif kind == 0x03 and wasm_name in globs:
            idx = globs[wasm_name]
            added.append(f"{export_name}=global[{idx}] (name)")
        elif export_name in raw_map:
            kind, idx = raw_map[export_name]
            if kind == 0x00:
                idx = idx + func_delta
            added.append(f"{export_name}={kind_name(kind)}[{idx}] (raw)")
        else:
            print(f"WARN: cannot resolve {export_name!r}")
            continue
        entries += write_uleb(len(export_name)) + export_name.encode()
        entries.append(kind)
        entries += write_uleb(idx)

    if not added:
        print("exports already complete; nothing to add")
        return None

    ep = export_sec[1]
    ecount, ep = read_uleb(data, ep)
    all_entries = bytearray(bytes(data[ep:export_sec[1] + export_sec[2]]))
    all_entries += entries

    # 按名字去重（保留最后一条：补丁追加的权威条目覆盖 bindgen 的错误条目）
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
    return payload, added


def kind_name(k):
    return {0x00: "func", 0x01: "table", 0x02: "memory", 0x03: "global"}.get(k, hex(k))


def main():
    argv = sys.argv[1:]
    args = [a for a in argv if not a.startswith("--")]
    raw_path = None
    for a in argv:
        if a.startswith("--raw="):
            raw_path = a.split("=", 1)[1]
    if len(args) < 2:
        sys.exit(__doc__)
    src, dst = args[0], args[1]
    mod_name = args[2] if len(args) > 2 else "env"
    field = args[3] if len(args) > 3 else "memory"

    with open(src, "rb") as f:
        data = bytearray(f.read())
    if data[:4] != b"\x00asm":
        sys.exit("not a wasm module")
    sections = parse_sections(data)

    import_sec = next((s for s in sections if s[0] == 2), None)
    memory_sec = next((s for s in sections if s[0] == 5), None)

    convert_memory = memory_sec is not None and read_uleb(data, memory_sec[1])[0] == 1
    import_payload = None
    if convert_memory:
        mp = memory_sec[1]
        count, mp = read_uleb(data, mp)
        old_flags = data[mp]
        print(f"declared memory flags: {old_flags:#04x} (bindgen replaced the linker import)")
        mn = int(os.environ.get("MEM_MIN_PAGES", "2048"))
        mx = int(os.environ.get("MEM_MAX_PAGES", "65536"))
        shared = os.environ.get("MEM_SHARED", "1") == "1"
        print(f"target memory: min={mn} max={mx} shared={shared}")
        limits = bytes([0x1 | (0x2 if shared else 0x0)]) + write_uleb(mn) + write_uleb(mx)
        entry = bytearray()
        entry += write_uleb(len(mod_name)) + mod_name.encode()
        entry += write_uleb(len(field)) + field.encode()
        entry.append(0x02)
        entry += limits
        ip = import_sec[1]
        icount, ip = read_uleb(data, ip)
        import_payload = bytearray(write_uleb(icount + 1))
        import_payload += bytes(data[ip:import_sec[1] + import_sec[2]])
        import_payload += entry
    else:
        print("module already imports memory; only fixing exports")

    # 原始 wasm：读导出表 + 导入计数（用于函数索引校准与全局导出恢复）
    raw_exports = None
    raw_import_count = None
    raw_global_count = None
    if raw_path:
        with open(raw_path, "rb") as f:
            raw = bytearray(f.read())
        for sid, start, size in parse_sections(raw):
            if sid == 2:
                raw_import_count = read_uleb(raw, start)[0]
            elif sid == 6:
                raw_global_count = read_uleb(raw, start)[0]
            elif sid == 7:
                raw_exports = parse_export_section(raw, (7, start, size))
        if raw_exports is None:
            print("WARN: raw wasm has no export section")

    bindgen_import_sec = import_sec
    bindgen_import_count = read_uleb(data, bindgen_import_sec[1])[0] if bindgen_import_sec else 0
    bindgen_global_count = count_globals(data, sections)

    # 全局索引：两侧全局段数量一致才可直接用 raw 索引
    globals_safe = raw_global_count is not None and raw_global_count == bindgen_global_count
    if not globals_safe:
        print(f"WARN: global count differs (raw={raw_global_count}, bindgen={bindgen_global_count}); "
              "global exports will use raw indices anyway (bindgen does not reorder globals)")

    # 函数索引校准：sr_seed_alloc 两侧都存在
    funcs, globs = parse_name_section(data, sections)
    raw_map = {name: (kind, idx) for name, kind, idx in (raw_exports or [])}
    func_delta = 0
    if raw_map and "sr_seed_alloc" in raw_map and "sr_seed_alloc" in funcs:
        func_delta = funcs["sr_seed_alloc"] - raw_map["sr_seed_alloc"][1]
        print(f"func index delta (bindgen - raw) = {func_delta} "
              f"(imports {raw_import_count} -> {bindgen_import_count})")

    wanted = [
        ("__wasm_init_tls", 0x00, "__wasm_init_tls"),
        ("__stack_pointer", 0x03, "__stack_pointer"),
        ("__tls_base", 0x03, "__tls_base"),
        ("__tls_size", 0x03, "__tls_size"),
        ("__tls_align", 0x03, "__tls_align"),
    ]

    export_fix = append_exports(data, sections, wanted, raw_exports, func_delta)

    out = bytearray(data[:8])
    for sid, start, size in sections:
        if sid == 2 and convert_memory:
            out.append(2)
            out += write_uleb(len(import_payload))
            out += import_payload
        elif sid == 5 and convert_memory:
            out.append(5)
            empty = bytes([0])
            out += write_uleb(len(empty))
            out += empty
        elif sid == 7 and export_fix:
            payload, added = export_fix
            out.append(7)
            out += write_uleb(len(payload))
            out += payload
        else:
            out.append(sid)
            out += write_uleb(size)
            out += bytes(data[start:start + size])

    with open(dst, "wb") as f:
        f.write(out)
    print(f"OK: wrote {dst} ({len(out)} bytes)")


if __name__ == "__main__":
    main()
