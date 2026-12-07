#!/usr/bin/env python3
# 生成 legacy unicode_page_XX.png 字形页（复刻 horizon 旧壳 v8 方案，81db4741）：
#   官方 unifont.zip 的 .hex 逐像素生成 256x256 RGBA 页（16x16 格，每格 16x16，
#   字形占满 16 行，与 unihex 逐像素同构），供引擎 bitmap provider 兜底：
#   unihex 通道可用走 unihex，真机不可用（中文=方框）由字形页兜底，观感一致。
# 页面放 assets/minecraft/textures/font_unicode/（避开引擎 atlas 的 textures/font
# 扫描清单，防止 131 页把图集撑爆；bitmap provider 对不在图集的 sheet 走
# source.read 按需解码，显示度量 height=8/ascent=7 与 unihex 完全一致）。
# 用法: gen-unicode-pages.py <boot_root> <out_dir>  （boot_root 含 assets/minecraft/font/unifont.zip）
import io
import struct
import sys
import zipfile
import zlib

PAGES = [f"{v:02X}" for v in range(0x20, 0xA0)] + ["F9", "FA", "FF"]  # 与旧方案一致的 131 页


def parse_hex(text: bytes):
    out = {}
    for line in text.split(b"\n"):
        line = line.rstrip(b"\r")
        colon = line.find(b":")
        if colon < 0:
            continue
        code, data = line[:colon], line[colon + 1:]
        if not (4 <= len(code) <= 6):
            continue
        try:
            cp = int(code, 16)
        except ValueError:
            continue
        if len(data) not in (32, 64, 96, 128):
            continue
        digits = len(data) // 16  # 每行 16 行
        bits = digits * 4
        rows = []
        for r in range(16):
            chunk = data[r * digits:(r + 1) * digits]
            try:
                v = int(chunk, 16)
            except ValueError:
                rows = None
                break
            rows.append(v << (32 - bits) if bits < 32 else v)
        if rows:
            # 与引擎 parse_hex 相同的左右边界（LineData.calculateWidth）
            mask = 0
            for row in rows:
                mask |= row & 0xFFFFFFFF
            if mask == 0:
                left, right = 0, bits - 1
            else:
                left = 32 - mask.bit_length()
                low = (mask & -mask)
                right = 31 - (low.bit_length() - 1)
            out[cp] = (rows, left, right)
    return out


def png_chunk(typ: bytes, payload: bytes) -> bytes:
    c = struct.pack(">I", len(payload)) + typ + payload
    c += struct.pack(">I", zlib.crc32(typ + payload) & 0xFFFFFFFF)
    return c


def write_png(path, w, h, rgba: bytes):
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)  # 8bit RGBA
    raw = b"".join(b"\x00" + rgba[y * w * 4:(y + 1) * w * 4] for y in range(h))
    png = (b"\x89PNG\r\n\x1a\n"
           + png_chunk(b"IHDR", ihdr)
           + png_chunk(b"IDAT", zlib.compress(raw, 9))
           + png_chunk(b"IEND", b""))
    with open(path, "wb") as f:
        f.write(png)


def main():
    boot_root, out_dir = sys.argv[1], sys.argv[2]
    zip_path = f"{boot_root}/assets/minecraft/font/unifont.zip"
    raw = open(zip_path, "rb").read()
    z = zipfile.ZipFile(io.BytesIO(raw))
    hexes = [n for n in z.namelist() if n.endswith(".hex")]
    glyphs = {}
    for n in hexes:
        glyphs.update(parse_hex(z.read(n)))
    print(f"hex 码点总数: {len(glyphs)}（来源 {len(hexes)} 个 .hex）")

    import os
    out_base = os.path.join(out_dir, "assets", "minecraft", "textures", "font_unicode")
    os.makedirs(out_base, exist_ok=True)
    made = 0
    for page in PAGES:
        base = int(page, 16) << 8
        W = H = 256
        buf = bytearray(W * H * 4)
        count = 0
        for cell in range(256):
            cp = base + cell
            g = glyphs.get(cp)
            if not g:
                continue
            rows, left, right = g
            r, c = cell >> 4, cell & 0xF
            width = right - left + 1
            for y, row in enumerate(rows):
                for x in range(width):
                    bit = left + x
                    if bit < 32 and (row >> (31 - bit)) & 1:
                        at = (((r * 16) + y) * W + (c * 16) + x) * 4
                        buf[at:at + 4] = b"\xff\xff\xff\xff"
            count += 1
        write_png(os.path.join(out_base, f"unicode_page_{page}.png"), W, H, bytes(buf))
        made += 1
        if count == 0:
            print(f"  警告: 页 {page} 空")
    print(f"生成 {made} 页 -> {out_base}")


if __name__ == "__main__":
    main()
