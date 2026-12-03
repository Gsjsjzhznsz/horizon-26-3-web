#!/usr/bin/env python3
"""Rewrite a wasm module's declared memory into an `env.memory` import.

wasm-bindgen 0.2.129 (ESM glue) converts the linker's `--import-memory` shared
memory into a module-local declaration, which breaks worker threads (each
instantiation would get its own memory). This tool moves the declaration back
into the import section with identical limits, keeping index 0 stable.

Usage: python3 patch_memory.py <in.wasm> <out.wasm> [import-module] [import-name]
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


def parse_name_section(data, sections):
    """Return (func_names, global_names) maps from the custom 'name' section."""
    funcs, globals_ = {}, {}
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
                        globals_[idx] = payload[o:o + l].decode("utf-8", "replace")
                        o += l
                o = end
        except Exception as e:
            print("name section parse warning:", e)
        break
    return funcs, globals_


def append_exports(data, sections, wanted, raw_exports=None, raw_import_count=None, bindgen_import_count=None):
    """Append (name -> kind/index) entries to the export section.
    wanted: list of (export_name, kind, wasm_name) resolved via name section."""
    funcs, globals_ = parse_name_section(data, sections)
    raw_map = {name: (kind, idx) for name, kind, idx in (raw_exports or [])}
    # 校准：sr_seed_alloc 在两侧的函数索引差（bindgen 平移了定义函数索引）
    func_delta = 0
    if raw_map and "sr_seed_alloc" in raw_map and "sr_seed_alloc" in funcs:
        func_delta = funcs["sr_seed_alloc"] - raw_map["sr_seed_alloc"][1]
        print(f"func index delta (bindgen - raw) = {func_delta} (imports {raw_import_count} -> {bindgen_import_count})")
    export_sec = next((s for s in sections if s[0] == 7), None)
    if export_sec is None:
        sys.exit("no export section found")
    # 已有导出名（bindgen 在保留内存导入时会保留更多导出）——跳过，避免重名
    ep0 = export_sec[1]
    ecount0, ep0 = read_uleb(data, ep0)
    existing = set()
    for _ in range(ecount0):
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
        if export_name in raw_map:
            kind, idx = raw_map[export_name]
            if kind == 0x00:
                idx = idx + func_delta
            kind_name = "raw"
        elif kind == 0x00:
            idx = next((i for i, n in funcs.items() if n == wasm_name), None)
            kind_name = "func"
        else:
            idx = next((i for i, n in globals_.items() if n == wasm_name), None)
            kind_name = "global"
        if idx is None:
            print(f"WARN: cannot resolve {kind_name} {wasm_name!r}")
            continue
        entries += write_uleb(len(export_name)) + export_name.encode()
        entries.append(kind)
        entries += write_uleb(idx)
        added.append(f"{export_name}={kind_name}[{idx}]")
    if not added:
        print("exports already complete; nothing to add")
        return None
    ep = export_sec[1]
    ecount, ep = read_uleb(data, ep)
    all_entries = bytearray(bytes(data[ep:export_sec[1] + export_sec[2]]))
    all_entries += entries
    # 按名字去重（保留首个），无论前面解析是否漏看都保证输出无重名
    dedup = bytearray()
    seen = set()
    o = 0
    while o < len(all_entries):
        entry_start = o
        nl, o = read_uleb(all_entries, o)
        name = bytes(all_entries[o:o + nl])
        o += nl + 1  # kind
        _idx, o = read_uleb(all_entries, o)
        if name in seen:
            print(f"dedupe: dropping duplicate export {name!r}")
            continue
        seen.add(name)
        dedup += all_entries[entry_start:o]
    payload = bytearray(write_uleb(len(seen)))
    payload += dedup
    return payload, added


def parse_export_section(data, sec):
    """Return list of (name, kind, index) from an export section payload."""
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


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    raw_path = None
    for a in sys.argv[1:]:
        if a.startswith("--raw="):
            raw_path = a.split("=", 1)[1]
    src, dst = args[0], args[1]
    mod_name = args[2] if len(args) > 2 else "env"
    field = args[3] if len(args) > 3 else "memory"
    with open(src, "rb") as f:
        data = bytearray(f.read())

    if data[:4] != b"\x00asm":
        sys.exit("not a wasm module")

    off = 8
    sections = []  # (id, start, size)
    while off < len(data):
        sid = data[off]
        off += 1
        size, off = read_uleb(data, off)
        sections.append((sid, off, size))
        off += size

    import_sec = next((s for s in sections if s[0] == 2), None)
    memory_sec = next((s for s in sections if s[0] == 5), None)

    # bindgen 行为随输入而变：保留内存导入（无声明段）时跳过内存部分
    convert_memory = memory_sec is not None and read_uleb(data, memory_sec[1])[0] == 1
    import_payload = None
    if convert_memory:
        mp = memory_sec[1]
        count, mp = read_uleb(data, mp)
        old_flags = data[mp]
        print(f"declared memory flags: {old_flags:#04x} (bindgen replaced the linker import)")

        # 目标 limits：与 wasm-ld --import-memory/--shared-memory/--initial-memory 一致
        mn = int(os.environ.get("MEM_MIN_PAGES", "2048"))
        mx = int(os.environ.get("MEM_MAX_PAGES", "65536"))
        shared = os.environ.get("MEM_SHARED", "1") == "1"
        has_max = 1
        new_flags = 0x1 | (0x2 if shared else 0)
        print(f"target memory: min={mn} max={mx} shared={shared}")

        limits = bytes([new_flags]) + write_uleb(mn)
        if has_max:
            limits += write_uleb(mx)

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

    # 重新补齐 bindgen 丢弃的线程引导导出（函数+全局，按 name section 定位）
    wanted = [
        ("__wasm_init_tls", 0x00, "__wasm_init_tls"),
        ("__stack_pointer", 0x03, "__stack_pointer"),
        ("__tls_base", 0x03, "__tls_base"),
        ("__tls_size", 0x03, "__tls_size"),
        ("__tls_align", 0x03, "__tls_align"),
    ]
    # 从原始 wasm 的 export section 取索引；函数索引按导入数差校准
    #（bindgen 会增删导入，定义函数索引随之平移；全局段数量不变时索引直接可用）
    raw_exports = None
    raw_import_count = None
    if raw_path:
        with open(raw_path, "rb") as f:
            raw = bytearray(f.read())
        roff = 8
        while roff < len(raw):
            rsid = raw[roff]
            roff += 1
            rsize, roff = read_uleb(raw, roff)
            if rsid == 2:
                rp = roff
                raw_import_count, rp = read_uleb(raw, rp)
            elif rsid == 7:
                raw_exports = parse_export_section(raw, (7, roff, rsize))
                break
            roff += rsize
        if raw_exports is None:
            print("WARN: raw wasm has no export section")

    # bindgen 侧导入数
    import_sec2 = next((s for s in sections if s[0] == 2), None)
    bindgen_import_count = read_uleb(data, import_sec2[1])[0] if import_sec2 else 0

    export_fix = append_exports(data, sections, wanted, raw_exports, raw_import_count, bindgen_import_count)
    if export_fix:
        payload, added = export_fix
        print("re-added exports:", ", ".join(added))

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
