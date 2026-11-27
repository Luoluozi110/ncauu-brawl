#!/usr/bin/env bash
# 在目标服务器上执行：解包 -> 安装 systemd 单元 -> 启动 -> 自检
# 用法：bash remote-install.sh /home/ubuntu/ncauu-online.tar.gz
set -euo pipefail

TARBALL="${1:?usage: remote-install.sh <tarball>}"
APP_DIR="/home/ubuntu/ncauu-online"
UNIT_SRC="/home/ubuntu/ncauu-online.service"
PORT="${PORT:-8788}"

echo "[1/5] prepare ${APP_DIR}"
mkdir -p "${APP_DIR}"

echo "[2/5] extract release"
tar -xzf "${TARBALL}" -C "${APP_DIR}"
test -f "${APP_DIR}/server-dist/index.mjs" || { echo "missing server-dist/index.mjs"; exit 1; }
test -f "${APP_DIR}/dist/index.html" || { echo "missing dist/index.html"; exit 1; }

echo "[3/5] install systemd unit"
sudo install -m 0644 "${UNIT_SRC}" /etc/systemd/system/ncauu-online.service
sudo systemctl daemon-reload
sudo systemctl enable ncauu-online.service >/dev/null
sudo systemctl restart ncauu-online.service

echo "[4/5] wait for port ${PORT}"
for _ in $(seq 1 20); do
  if curl -fsS -m 2 "http://127.0.0.1:${PORT}/health" >/dev/null 2>&1; then break; fi
  sleep 0.5
done

echo "[5/5] self-check"
curl -fsS -m 5 "http://127.0.0.1:${PORT}/health"; echo
systemctl is-active ncauu-online.service
