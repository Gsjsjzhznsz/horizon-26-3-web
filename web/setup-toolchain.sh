#!/bin/sh
# Sunrise wasm 移植工具链安装脚本（可重复执行；工具链丢失后重跑即可恢复）。
# 安装到项目内持久目录，不依赖 $HOME。
set -e
ROOT=/home/z/my-project
export RUSTUP_HOME="$ROOT/tools/rustup"
export CARGO_HOME="$ROOT/tools/cargo"
mkdir -p "$ROOT/tools"
if [ ! -x /tmp/rustup-init ]; then
  curl -sSfL -o /tmp/rustup-init https://static.rust-lang.org/rustup/dist/x86_64-unknown-linux-gnu/rustup-init
  chmod +x /tmp/rustup-init
fi
/tmp/rustup-init -y --default-toolchain nightly-2026-10-14 --profile minimal \
  --component rust-src --target wasm32-unknown-unknown
# 应用 std wasm 补丁（web/patch/*.rs 由 patch-std.py 复制+接线）
cd "$ROOT/tmp/sunrise-src"
python3 web/patch-std.py "$RUSTUP_HOME/toolchains/nightly-2026-10-14/lib/rustlib/src/rust/library/std/src"
echo "TOOLCHAIN-READY: $RUSTUP_HOME/toolchains/nightly-2026-10-14"
