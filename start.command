#!/bin/bash
# Horizon 中文网页版一键启动(macOS 双击运行)
cd "$(dirname "$0")"
if ! command -v python3 >/dev/null 2>&1; then
  echo "未找到 python3,请先安装: https://www.python.org/downloads/"
  read -n 1 -s -r -p "按任意键关闭..."
  exit 1
fi
python3 server.py "$@"  # 手机要玩:加 8080 --tls
