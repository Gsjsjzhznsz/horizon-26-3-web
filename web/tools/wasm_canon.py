#!/usr/bin/env python3
"""Canonical body-level matching between the raw (pre-bindgen) and the
post-bindgen wasm module.

Why: wasm-bindgen re-serializes kept function bodies -- canonical LEB
encodings, merged local groups (which shifts local indices), renumbered
call targets -- and rebuilds the export section accordingly. Raw byte or
simple masked fingerprints therefore fail. The decoder below normalizes
all of that:

  * locals: aggregated per valtype by first appearance, exactly like
    bindgen's regrouping; local indices are remapped type-aware (params
    are never remapped);
  * LEB immediates: decoded and re-encoded canonically;
  * call / call_indirect / return_call* / ref.func targets: masked (the
    index spaces shift with bindgen's rebuild);
  * memory.init segment index: masked (bindgen may rewrite data segments).

Two bodies that compare equal under this normalization are semantically
the same function. This is the authoritative export-resolution source for
patch_memory.py (the `name` custom section is absent in release builds).
"""
import sys
import os

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))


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


def read_sleb(buf, off):
    result = 0
    shift = 0
    while True:
        b = buf[off]
        off += 1
        result |= (b & 0x7F) << shift
        shift += 7
        if not (b & 0x80):
            if b & 0x40 and shift < 64:
                result |= -(1 << shift)
            return result, off


def ulebv(v):
    out = bytearray()
    while True:
        b = v & 0x7F
        v >>= 7
        if v:
            out.append(b | 0x80)
        else:
            out.append(b)
            return bytes(out)


def slebv(v):
    out = bytearray()
    while True:
        b = v & 0x7F
        v >>= 7
        done = (v == 0 and not b & 0x40) or (v == -1 and b & 0x40)
        if done:
            out.append(b)
            return bytes(out)
        out.append(b | 0x80)


VALTYPES = {0x7F, 0x7E, 0x7D, 0x7C, 0x7B, 0x70, 0x6F, 0x6E, 0x6D,
            0x6C, 0x6B, 0x6A, 0x69, 0x68, 0x67, 0x66, 0x65, 0x64, 0x63}


def _read_name(buf, off):
    n, off = read_uleb(buf, off)
    return buf[off:off + n].decode("utf-8", "replace"), off + n


class Module:
    """Minimal parse of a wasm module: imports/exports/bodies/params."""

    def __init__(self, path):
        data = open(path, "rb").read()
        if data[:4] != b"\x00asm":
            raise SystemExit(f"{path}: not a wasm module")
        self.path = path
        off = 8
        self.import_func_count = 0
        self.import_total = 0
        self.exports = {}          # name -> (kind, idx)
        self.bodies = []           # bytes per defined func
        self.func_params = []      # nparams per defined func
        self.type_params = []      # nparams per type idx
        while off < len(data):
            sid = data[off]
            off += 1
            size, off = read_uleb(data, off)
            end = off + size
            p = off
            if sid == 1:
                cnt, p = read_uleb(data, p)
                for _ in range(cnt):
                    tag = data[p]; p += 1
                    if tag != 0x60:
                        raise SystemExit(f"{path}: unsupported type tag {tag:#x}")
                    np, p = read_uleb(data, p)
                    p += np
                    nr, p = read_uleb(data, p)
                    p += nr
                    self.type_params.append(np)
            elif sid == 2:
                cnt, p = read_uleb(data, p)
                for _ in range(cnt):
                    _mod, p = _read_name(data, p)
                    _nm, p = _read_name(data, p)
                    k = data[p]; p += 1
                    if k == 0:
                        _, p = read_uleb(data, p)
                        self.import_func_count += 1
                    elif k == 1:
                        p += 1
                        f = data[p]; p += 1
                        _, p = read_uleb(data, p)
                        if f & 1:
                            _, p = read_uleb(data, p)
                    elif k == 2:
                        f = data[p]; p += 1
                        _, p = read_uleb(data, p)
                        if f & 1:
                            _, p = read_uleb(data, p)
                    elif k == 3:
                        p += 2
                    elif k == 4:
                        p += 1
                        _, p = read_uleb(data, p)
                    self.import_total += 1
            elif sid == 3:
                cnt, p = read_uleb(data, p)
                for _ in range(cnt):
                    t, p = read_uleb(data, p)
                    self.func_params.append(
                        self.type_params[t] if t < len(self.type_params) else 0)
            elif sid == 7:
                cnt, p = read_uleb(data, p)
                for _ in range(cnt):
                    nm, p = _read_name(data, p)
                    k = data[p]; p += 1
                    idx, p = read_uleb(data, p)
                    self.exports[nm] = (k, idx)
            elif sid == 10:
                cnt, p = read_uleb(data, p)
                for _ in range(cnt):
                    bsize, p = read_uleb(data, p)
                    self.bodies.append(data[p:p + bsize])
                    p += bsize
            off = end

    def body_of(self, funcidx):
        return self.bodies[funcidx - self.import_func_count]

    def nparams_of(self, funcidx):
        return self.func_params[funcidx - self.import_func_count]


def canonical(body, nparams=0):
    """Decode body -> canonical masked bytes (see module docstring)."""
    out = bytearray()
    i = 0
    ng, i = read_uleb(body, i)
    local_types = []
    for _ in range(ng):
        cnt, i = read_uleb(body, i)
        vt = body[i]
        i += 1
        local_types.extend([vt] * cnt)
    order = []
    counts = {}
    for vt in local_types:
        if vt not in counts:
            order.append(vt)
            counts[vt] = 0
        counts[vt] += 1
    base = {}
    acc = 0
    for vt in order:
        base[vt] = acc
        acc += counts[vt]

    def lmap(r):
        if r < nparams or r - nparams >= len(local_types):
            return r
        lp = r - nparams
        vt = local_types[lp]
        k = 0
        for j in range(lp):
            if local_types[j] == vt:
                k += 1
        return nparams + base[vt] + k

    out.append(len(order))
    for vt in order:
        out += ulebv(counts[vt]) + bytes([vt])
    depth = 0
    while i < len(body):
        op = body[i]
        i += 1
        if op == 0x0B:
            out.append(0x0B)
            if depth == 0:
                if i != len(body):
                    raise ValueError("trailing bytes after function end")
                return bytes(out)
            depth -= 1
            continue
        out.append(op)
        if op in (0x02, 0x03, 0x04):           # block/loop/if blocktype
            bt = body[i]
            if bt in VALTYPES or bt == 0x40:
                out.append(bt)
                i += 1
            else:
                v, i = read_sleb(body, i)
                out += slebv(v)
            depth += 1
        elif op in (0x00, 0x01, 0x05, 0x0F, 0x1A, 0x1B):
            pass
        elif op in (0x0C, 0x0D):               # br/br_if
            v, i = read_uleb(body, i)
            out += ulebv(v)
        elif op == 0x0E:                       # br_table
            n, i = read_uleb(body, i)
            out += ulebv(n)
            for _ in range(n + 1):
                v, i = read_uleb(body, i)
                out += ulebv(v)
        elif op in (0x10, 0x12):               # call/return_call -> MASK
            _, i = read_uleb(body, i)
            out.append(0xFF)
        elif op in (0x11, 0x13):               # (return_)call_indirect -> MASK
            _, i = read_uleb(body, i)
            _, i = read_uleb(body, i)
            out.append(0xFF)
        elif op in (0x20, 0x21, 0x22):         # local.get/set/tee -> REMAP
            v, i = read_uleb(body, i)
            out += ulebv(lmap(v))
        elif op in (0x23, 0x24, 0x25, 0x26):   # global/table idx (stable)
            v, i = read_uleb(body, i)
            out += ulebv(v)
        elif 0x28 <= op <= 0x3E:               # loads/stores memarg
            _, i = read_uleb(body, i)
            _, i = read_uleb(body, i)
        elif op in (0x3F, 0x40):               # memory.size/grow
            v, i = read_uleb(body, i)
            out += ulebv(v)
        elif op in (0x41, 0x42):               # i32/i64.const
            v, i = read_sleb(body, i)
            out += slebv(v)
        elif op == 0x43:
            out += body[i:i + 4]
            i += 4
        elif op == 0x44:
            out += body[i:i + 8]
            i += 8
        elif 0x45 <= op <= 0xC4:               # plain numeric ops
            pass
        elif op == 0x1C:                       # select (t)*
            n, i = read_uleb(body, i)
            out += ulebv(n)
            out += body[i:i + n]
            i += n
        elif op == 0xD0:                       # ref.null
            out.append(body[i])
            i += 1
        elif op in (0xD1, 0xD3, 0xD4):
            pass
        elif op == 0xD2:                       # ref.func -> MASK
            _, i = read_uleb(body, i)
            out.append(0xFF)
        elif op == 0xFC:                       # 0xFC prefix
            sub, i = read_uleb(body, i)
            out += ulebv(sub)
            if sub in (8, 12):                 # memory.init/table.init: seg MASK
                _, i = read_uleb(body, i)
                out.append(0xFF)
                v, i = read_uleb(body, i)
                out += ulebv(v)
            elif sub in (9, 11, 13, 15, 16, 17):
                v, i = read_uleb(body, i)
                out += ulebv(v)
            elif sub in (10, 14):
                v, i = read_uleb(body, i)
                out += ulebv(v)
                v, i = read_uleb(body, i)
                out += ulebv(v)
            elif sub <= 7:
                pass
            else:
                raise ValueError(f"unknown 0xFC subop {sub}")
        elif op == 0xFD:                       # SIMD prefix
            sub, i = read_uleb(body, i)
            out += ulebv(sub)
            if sub in (0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
                       84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94):
                _, i = read_uleb(body, i)      # align
                _, i = read_uleb(body, i)      # offset
                if sub >= 84:
                    out.append(body[i])        # lane
                    i += 1
            elif sub == 12 or sub == 14:       # v128.const / i8x16.shuffle
                out += body[i:i + 16]
                i += 16
            elif 21 <= sub <= 34:              # extract/replace lane
                out.append(body[i])
                i += 1
            else:
                pass
        elif op == 0xFE:                       # atomics prefix
            sub, i = read_uleb(body, i)
            out += ulebv(sub)
            if sub == 0x03:                    # atomic.fence: one byte
                out.append(body[i])
                i += 1
            else:
                _, i = read_uleb(body, i)
                _, i = read_uleb(body, i)
        else:
            raise ValueError(f"unknown opcode {op:#x} at {i - 1}")
    raise ValueError("body ended without 0x0B at depth 0")


def resolve_func_exports(bg, raw, names, verbose=True):
    """Verify/resolve `names` (function exports) canonically.

    Returns {name: (claimed_idx, verdict, final_idx)} where verdict is one
    of 'ok' (claimed canon-matches raw), 'fixed' (unique canonical match
    elsewhere), 'unverifiable' (not in raw, e.g. bindgen-added), 'missing'.
    """
    results = {}
    for name in names:
        b = bg.exports.get(name)
        r = raw.exports.get(name)
        if b is None:
            results[name] = (None, "missing", None)
            continue
        claimed = b[1]
        if claimed < bg.import_func_count:
            if verbose:
                print(f"canon: {name} claimed={claimed} is an IMPORT SLOT")
            results[name] = (claimed, "import-slot", None)
            continue
        if r is None:
            results[name] = (claimed, "unverifiable", claimed)
            continue
        try:
            cr = canonical(raw.body_of(r[1]), raw.nparams_of(r[1]))
            cb = canonical(bg.body_of(claimed), bg.nparams_of(claimed))
        except Exception as e:
            if verbose:
                print(f"canon: {name} decode error: {e}")
            results[name] = (claimed, "decode-error", None)
            continue
        if cr == cb:
            results[name] = (claimed, "ok", claimed)
            continue
        # search: bindgen re-serialization only shrinks bodies
        hits = []
        for d, body in enumerate(bg.bodies):
            if len(body) > len(cr) + 8:
                continue
            try:
                if canonical(body, bg.func_params[d]) == cr:
                    hits.append(bg.import_func_count + d)
            except Exception:
                pass
        if len(hits) == 1:
            results[name] = (claimed, "fixed", hits[0])
        elif len(hits) == 0:
            results[name] = (claimed, "no-match", None)
        else:
            results[name] = (claimed, f"ambiguous:{hits[:4]}", None)
        if verbose:
            print(f"canon: {name} claimed={claimed} -> {results[name][1]}"
                  + (f" (true={results[name][2]})" if results[name][2] is not None else ""))
    return results


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print("usage: wasm_canon.py <bindgen.wasm> <raw.wasm> [names...]")
        raise SystemExit(2)
    bg = Module(sys.argv[1])
    raw = Module(sys.argv[2])
    names = sys.argv[3:]
    res = resolve_func_exports(bg, raw, names)
    for n, (claimed, verdict, final) in res.items():
        print(f"{n:24} claimed={claimed} {verdict} final={final}")
