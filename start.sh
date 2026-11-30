#!/bin/bash
# Horizon 中文网页版一键启动(Linux)
# 手机要玩:./start.sh 8080 --tls(用打印出的 https:// 地址访问)
cd "$(dirname "$0")"
python3 server.py "$@"
