#!/usr/bin/env python3
# 组装带 131 页字形兜底的新 default.json：原 providers（space/include/default/
# include/unifont）之后追加 131 个 bitmap provider（unicode_page_XX.png，
# height=8, ascent=7），字符网格 = 该页 unifont 已有码点（缺码点填 \u0000）。
# 用法: build-default-font.py <boot_root> <out_default_json>
import importlib.util
import io
import json
import os
import sys
import zipfile

_spec = importlib.util.spec_from_file_location(
    "gen_unicode_pages", os.path.join(os.path.dirname(os.path.abspath(__file__)), "gen-unicode-pages.py"))
_g = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_g)
PAGES, parse_hex = _g.PAGES, _g.parse_hex


def main():
    boot_root, out_path = sys.argv[1], sys.argv[2]
    z = zipfile.ZipFile(io.BytesIO(open(f"{boot_root}/assets/minecraft/font/unifont.zip", "rb").read()))
    glyphs = set()
    for n in z.namelist():
        if n.endswith(".hex"):
            glyphs.update(parse_hex(z.read(n)).keys())

    original = json.load(open(f"{boot_root}/assets/minecraft/font/default.json"))
    providers = original["providers"]
    for page in PAGES:
        base = int(page, 16) << 8
        rows = []
        for r in range(16):
            row = ""
            for c in range(16):
                cp = base + (r << 4) + c
                row += chr(cp) if cp in glyphs else "\x00"
            rows.append(row)
        providers.append({
            "type": "bitmap",
            "file": f"minecraft:font_unicode/unicode_page_{page}.png",
            "ascent": 7,
            "height": 8,
            "chars": rows,
        })
    json.dump({"providers": providers}, open(out_path, "w"), ensure_ascii=False, indent=1)
    print(f"default.json providers: {len(providers)}（原 {len(original['providers'])} + 字形页 {len(PAGES)}）")


if __name__ == "__main__":
    main()
