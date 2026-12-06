#!/usr/bin/env bash
# 从钉住的 Minecraft 26.3 客户端 jar 导出真实的 mob-animations.json（生物关键帧动画表）。
# 第八轮遗留项的正解：此前"需 MC 客户端 jar + Java 导出器，无法在沙箱内完成"的前提已失效
# ——任何有网、有磁盘的 Linux 环境（含 CI/沙箱）都能跑：MC jar 由 Mojang 官方通道公开下载，
# 导出器就在 mods/sunrise/src/test/java/（本仓自带），只需再装一个 JDK 25。
#
# 产物：
#   mob-animations.json   放入 boot 的 .local/sunrise-client/26.3/ 后重打 boot.tar.gz
#                         （打包与缓存戳见 web/reprepare-boot.sh 的 SR_BOOT_SKIP_PREPARE=1 路径）
#   实测（2026-12-06）：74 条定义 / 848 通道 / 5070 关键帧，335KB，两次运行逐字节一致；
#   线上部署后 "no mob-animations.json" 警告消失，启动链无退化。
#
# 用法：bash tools/web/export-mob-animations.sh [输出文件] [工作目录]
set -euo pipefail

OUT="${1:-mob-animations.json}"
WORK="${2:-/tmp/mc-export}"
REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"

VERSION=$(python3 -c "import json;print(json.load(open('$REPO_ROOT/research-lock.json'))['minecraft']['version'])")
CLIENT_SHA1=$(python3 -c "import json;print(json.load(open('$REPO_ROOT/research-lock.json'))['minecraft']['client_sha1'])")
MANIFEST_SHA1=$(python3 -c "import json;print(json.load(open('$REPO_ROOT/research-lock.json'))['minecraft']['manifest_sha1'])")

mkdir -p "$WORK/libs"

# 1) JDK 25（客户端类文件 major 69；javac/java 都要 25，JRE 不行）
JAVA_BIN=""
if command -v javac >/dev/null 2>&1 && javac -version 2>&1 | grep -q 25; then
  echo "==> 使用系统 javac: $(javac -version 2>&1)"
else
  JAVAC="$WORK/jdk25/bin/javac"
  if [ ! -x "$JAVAC" ]; then
    echo "==> 下载 Adoptium JDK 25"
    mkdir -p "$WORK/jdk25-dl"
    curl -sfL --retry 3 -o "$WORK/jdk25-dl/jdk.tar.gz" \
      "https://api.adoptium.net/v3/binary/latest/25/ga/linux/x64/jdk/hotspot/normal/eclipse"
    tar xzf "$WORK/jdk25-dl/jdk.tar.gz" -C "$WORK/jdk25-dl"
    mv "$WORK"/jdk25-dl/jdk-*/ "$WORK/jdk25"
  fi
  JAVA_BIN="$WORK/jdk25/bin"
  echo "==> javac: $($JAVA_BIN/javac -version 2>&1)"
fi

# 2) 版本 JSON + 客户端 jar（哈希对 research-lock 钉住值负责）
echo "==> 下载版本清单"
curl -sfL --retry 3 -o "$WORK/manifest.json" https://piston-meta.mojang.com/mc/game/version_manifest_v2.json
ENTRY_URL=$(python3 - "$WORK/manifest.json" "$VERSION" <<'PY'
import json, sys
m = json.load(open(sys.argv[1]))
print(next(v for v in m["versions"] if v["id"] == sys.argv[2])["url"])
PY
)
curl -sfL --retry 3 -o "$WORK/version.json" "$ENTRY_URL"
GOT=$(sha1sum "$WORK/version.json" | cut -d' ' -f1)
if [ "$GOT" != "$MANIFEST_SHA1" ]; then
  echo "注意：版本 JSON sha1=$GOT ≠ 钉住值 $MANIFEST_SHA1（Mojang 重发属正常，真实性由下方 client/libraries 哈希把关）"
fi
CLIENT_URL=$(python3 -c "import json;print(json.load(open('$WORK/version.json'))['downloads']['client']['url'])")
echo "==> 下载客户端 jar"
curl -sfL --retry 3 -o "$WORK/client.jar" "$CLIENT_URL"
GOT=$(sha1sum "$WORK/client.jar" | cut -d' ' -f1)
[ "$GOT" = "$CLIENT_SHA1" ] || { echo "错误：client.jar sha1=$GOT ≠ $CLIENT_SHA1"; exit 1; }

# 3) 全部依赖库（逐件 sha1 校验；列表末行补换行防 read 丢行）
echo "==> 下载依赖库"
python3 - "$WORK/version.json" "$WORK" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
out = []
for lib in d.get("libraries", []):
    art = (lib.get("downloads") or {}).get("artifact")
    if art and art.get("url"):
        out.append((art["path"], art["url"], art.get("sha1", "")))
open(f"{sys.argv[2]}/libs.list", "w").write("\n".join(f"{p}\t{u}\t{s}" for p, u, s in out) + "\n")
print(f"{len(out)} 件")
PY
FAILED=0
while IFS=$'\t' read -r path url sha1; do
  [ -z "$path" ] && continue
  dest="$WORK/libs/$path"
  [ -s "$dest" ] && continue
  mkdir -p "$(dirname "$dest")"
  curl -sfL --retry 2 -o "$dest" "$url" || { echo "下载失败: $path"; FAILED=1; continue; }
  if [ -n "$sha1" ] && [ "$(sha1sum "$dest" | cut -d' ' -f1)" != "$sha1" ]; then
    echo "sha1 不符: $path"; FAILED=1; rm -f "$dest"
  fi
done < "$WORK/libs.list"
[ "$FAILED" = "0" ] || { echo "错误：依赖库下载/校验失败"; exit 1; }

# 4) 编译并运行官方导出器（本仓 mods/ 自带；TreeMap/TreeSet 保证确定性输出）
echo "==> 编译 VanillaMobAnimationExporter"
SRC="$REPO_ROOT/mods/sunrise/src/test/java/dev/sunriselab/parity/VanillaMobAnimationExporter.java"
CP="$WORK/client.jar:$(find "$WORK/libs" -name '*.jar' | sort | tr '\n' ':')"
"$JAVA_BIN/javac" -proc:none -encoding UTF-8 -cp "$CP" -d "$WORK/classes" "$SRC"
echo "==> 运行导出器"
"$JAVA_BIN/java" -Xmx1G -cp "$WORK/classes:$CP" dev.sunriselab.parity.VanillaMobAnimationExporter "$OUT" "$WORK/client.jar"

# 5) schema 校验（与 crates/sunrise-sim/src/mobs/keyframes.rs 解析器逐项对齐）
python3 - "$OUT" <<'PY'
import json, sys, collections
d = json.load(open(sys.argv[1], encoding='utf-8'), object_pairs_hook=collections.OrderedDict)
n = 0
for k, v in d.items():
    assert isinstance(v.get("length"), (int, float)), k
    assert isinstance(v.get("looping"), bool), k
    for b, chs in v["bones"].items():
        for c in chs:
            assert c["target"] in ("position", "rotation", "scale"), (k, b)
            for kf in c["keyframes"]:
                assert isinstance(kf[0], (int, float)) and len(kf[1]) == 3 and len(kf[2]) == 3, (k, b)
                assert kf[3] in ("linear", "catmullrom"), (k, b)
                n += 1
print(f"OK: {len(d)} 条定义, {n} 关键帧 -> {sys.argv[1]}")
PY
echo "EXPORT-OK"
