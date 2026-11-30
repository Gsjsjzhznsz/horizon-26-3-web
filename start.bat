@echo off
rem Horizon 中文网页版一键启动
rem 需要已安装 Python 3(https://www.python.org/,安装时勾选 Add to PATH)
cd /d "%~dp0"
where python >nul 2>nul
if errorlevel 1 (
  echo 未找到 Python 3。请先安装: https://www.python.org/downloads/
  echo 或者使用任何支持 COOP/COEP 响应头的静态服务器托管本目录。
  pause
  exit /b 1
)
rem 手机要玩(含 iOS):python server.py 8080 --tls,用 https:// 地址访问
python server.py %*
pause
