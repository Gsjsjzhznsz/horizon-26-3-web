#!/bin/sh
# 本地构建（与 .github/workflows/wasm-port.yml 相同参数）。
# 需先执行 web/setup-toolchain.sh 安装工具链并应用 std 补丁。
set -e
export RUSTUP_HOME=/home/z/my-project/tools/rustup
export CARGO_HOME=/home/z/my-project/tools/cargo
export PATH=$CARGO_HOME/bin:$PATH
export RUSTC_BOOTSTRAP=1
export CARGO_INCREMENTAL=0
export CARGO_PROFILE_DEV_DEBUG=false
export CARGO_PROFILE_DEV_PANIC=abort
export CARGO_PROFILE_DEV_DEBUG_ASSERTIONS=false
export CARGO_PROFILE_DEV_OVERFLOW_CHECKS=false
export RUSTFLAGS='-Zthreads=2'
cd "$(dirname "$0")/.."

# 内存充足的环境（>=8GB）可直接跑；4GB 沙箱会在 sunrise-gameplay OOM。
cargo build -j 4 --target wasm32-unknown-unknown \
  -p sunrise-game --bin sunrise-client \
  --no-default-features --features "client,audio,sunrise-extras,friends" \
  -Z build-std=std,panic_abort

if [ -x /tmp/wasm-bindgen ] || command -v wasm-bindgen >/dev/null 2>&1; then
  WBG=$(command -v wasm-bindgen || echo /tmp/wasm-bindgen)
  mkdir -p web/shell/out
  "$WBG" --target web --out-dir web/shell/out \
    target/wasm32-unknown-unknown/debug/sunrise_client.wasm
  echo "BUILD-OK: web/shell/out/sunrise_client_bg.wasm"
  echo "运行: python3 web/shell/serve.py 8080"
else
  echo "BUILD-OK (未做 bindgen)：target/wasm32-unknown-unknown/debug/sunrise_client.wasm"
fi
