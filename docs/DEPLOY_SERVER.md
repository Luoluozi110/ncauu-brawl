# 线上联机服务部署（腾讯云 110.40.229.16）

## 现状

| 项目 | 值 |
|---|---|
| 主机 | Ubuntu 24.04.4 LTS / x86_64 / 1.9G 内存 / 40G 磁盘 |
| 出口入口 | Caddy `:80`（与旧项目 wenxin 共用同一站点块，靠路径隔离） |
| 联机地址 | `http://110.40.229.16/ncauu/` （带 `?room=CODE` 可直接入房） |
| WebSocket | `ws://110.40.229.16/ncauu/ws` |
| 健康检查 | `http://110.40.229.16/ncauu/health` |
| 应用目录 | `/home/ubuntu/ncauu-online`（`dist/` + `server-dist/`） |
| systemd | `ncauu-online.service`（User=ubuntu，PORT=8788，HOST=127.0.0.1，Restart=always） |
| 监听 | `127.0.0.1:8788`，仅经 Caddy 反代对外 |

## 与旧项目（wenxin）的隔离

- wenxin：`/var/www/wenxin` 静态站 + `wenxin-room.service` 占 `127.0.0.1:8787`，Caddy 规则 `/ws*`、`/health` 指向 8787。
- NCAUU：仅新增下面三条，位置在 `root * /var/www/wenxin` 之后，不触碰任何 wenxin 规则：

```caddyfile
redir /ncauu /ncauu/ 308
handle_path /ncauu/* {
    reverse_proxy 127.0.0.1:8788
}
```

- 因此 `8787` 未被抢占，wenxin 联机不受影响；`handle_path` 会剥离 `/ncauu` 前缀，后端收到的仍是 `/ws`、`/health`。
- Caddyfile 备份：`/etc/caddy/Caddyfile.bak-20261127-191912`。

## 前端地址推导

`src/net/OnlineClient.ts::resolveDefaultWsUrl` 按页面所在目录推导同源 WS 地址：

- 页面 `/ncauu/` → `ws(s)://<host>/ncauu/ws`
- 页面 `/`（GitHub Pages、本地 vite）→ `ws(s)://<host>/ws`
- 显式优先：URL 参数 `?server=wss://...` > localStorage（但**本地 loopback 缓存不会劫持线上页面**）> 同源推导

## 重新部署（发新版本）

```bash
# 本地
npm run build            # 产出 dist/
npm run build:server     # 产出 server-dist/index.mjs（esbuild 单文件，依赖仅 Node 内置模块）
tar -czf .deploy/ncauu-online.tar.gz -C .deploy dist server-dist
# 上传并安装
python scripts/remote.py --upload ".deploy/ncauu-online.tar.gz:/home/ubuntu/ncauu-online.tar.gz" \
  "bash /home/ubuntu/remote-install.sh /home/ubuntu/ncauu-online.tar.gz"
```

> 若本地 `vite build` 因清理旧 `dist/` 被沙箱拦截，可用 `npx vite build --outDir .deploy/dist` 改到独立目录构建，`build-server.mjs` 支持传入输出目录参数（`node scripts/build-server.mjs .deploy/server-dist`）。

## 回滚

```bash
sudo cp /etc/caddy/Caddyfile.bak-20261127-191912 /etc/caddy/Caddyfile && sudo systemctl reload caddy
sudo systemctl disable --now ncauu-online
```

## 可选升级

- 域名 + HTTPS：把 Caddy 站点块地址由 `:80` 改为域名，Caddy 自动签发证书；前端会自动切到 `wss://`。大陆地域需先完成 ICP 备案。
- 若不想动共享 Caddyfile：给安全组放行 `8788/TCP`，把 unit 的 `HOST` 改为 `0.0.0.0` 即可独立对外。
