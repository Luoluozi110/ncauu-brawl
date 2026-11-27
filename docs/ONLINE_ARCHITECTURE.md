# NCAUU 大乱斗 · 线上联机架构文档

## 1. 架构总览

本项目的线上联机采用 **「确定性回滚帧同步（GGPO Rollback Netcode） + Node.js WebSocket 房间/低延迟中转服」** 架构，兼顾格斗游戏所需的 **本地零延迟搓招手感** 与 **跨平台（PC / 手机 / 微信 / 企业内网）免 NAT 穿透稳定直连**。

```mermaid
flowchart LR
  subgraph P1["客户端 P1 (Browser / Mobile)"]
    UI1["GameUI 联机大厅 & 网络HUD"]
    OC1["OnlineClient<br/>时钟同步 / RTT / 房间状态"]
    RB1["RollbackEngine<br/>快照回滚 / 预测 / 校验和"]
    SIM1["BattleSimulation<br/>60fps 确定性模拟层"]
    UI1 --> OC1 --> RB1 --> SIM1
  end

  subgraph SRV["Node.js Relay & Room Server (server/)"]
    WS["RFC 6455 WsServer<br/>TCP_NODELAY · 零外部依赖"]
    RM["RoomManager<br/>房间码 / 快速匹配 / 断线保护<br/>帧输入中转 / 双端校验和仲裁"]
    WS --> RM
  end

  subgraph P2["客户端 P2 (Browser / Mobile)"]
    UI2["GameUI 联机大厅 & 网络HUD"]
    OC2["OnlineClient<br/>时钟同步 / RTT / 房间状态"]
    RB2["RollbackEngine<br/>快照回滚 / 预测 / 校验和"]
    SIM2["BattleSimulation<br/>60fps 确定性模拟层"]
    UI2 --> OC2 --> RB2 --> SIM2
  end

  OC1 <-->|"WebSocket /ws<br/>uint32 冗余输入窗口"| WS
  WS <-->|"WebSocket /ws<br/>uint32 冗余输入窗口"| OC2
```

---

## 2. 目录与模块职责

| 目录 / 文件 | 职责说明 |
| :--- | :--- |
| `shared/inputCodec.ts` | 确定性输入量化与 32 位位图编解码（`qx`, `qy`, `heldMask`, `pulseMask`）及 GGPO 输入预测 |
| `shared/protocol.ts` | 前后端共享的强类型协议定义（`ClientMessage` / `ServerMessage`）、常量与输入清洗工具 |
| `src/core/InputManager.ts` | 硬件键盘/触屏采样（`sampleLocalPackedInput`）、确定性缓冲帧推进（`tickSlotFromPacked`）与快照恢复 |
| `src/core/EventBus.ts` | 支持 `muted` 静音门控，防止回滚重演期间重复触发特效、飘字与音效 |
| `src/combat/Fighter.ts` | 全量角色战斗状态快照与恢复（`saveState` / `loadState`） |
| `src/combat/Projectile.ts` | 支持确定性 ID 分配器（`allocId`）与深拷贝克隆（`cloneProjectile`） |
| `src/combat/BattleSimulation.ts` | 60fps 确定性核心：`simTick`、`tickWithInputs(p0, p1)`、`saveState/loadState` 与 FNV-1a 32 位状态校验和 `computeChecksum()` |
| `src/net/RollbackEngine.ts` | 传输无关的 GGPO 回滚核心：输入延迟、滑动冗余窗口、快照回滚重演、帧优势平滑调速、断网停顿保护与不同步检测 |
| `src/net/OnlineClient.ts` | WebSocket 会话管理、服务端时钟偏移估计、RTT 测算、房间/匹配状态机、重连令牌与倒计时同步 |
| `src/ui/GameUI.ts` | 联机大厅（匹配/建房/房间码入房/邀请链接）、房间实时选人准备、P2 本地轮盘适配、战中网络状态条与同步再战 |
| `server/ws.ts` | 零依赖 RFC 6455 WebSocket 服务端，默认开启 `TCP_NODELAY`、分片重组、心跳探活与载荷上限防护 |
| `server/roomManager.ts` | 房间生命周期管理、6 位防混淆房间码、FIFO 快速匹配、热路径输入中转、服务端双端校验和比对与 15 秒断线保留 |
| `server/index.ts` | HTTP + WebSocket 单端口入口，内置 `/health`、`/api/stats`、`/ws` 及生产环境 `dist/` 静态资源托管 |
| `tests/online.test.ts` | 自动化测试套件：编解码、模拟层确定性快照、高延迟丢包回滚收敛与真实 WebSocket 端到端集成测试 |

---

## 3. 核心同步机制设计

### 3.1 32-bit 紧凑输入编码（`shared/inputCodec.ts`）

为消除键盘与移动端浮点摇杆在跨浏览器序列化时的精度差异，每帧玩家输入量化为一个无符号 32 位整数：

- `bits 0..5`：`heldMask`（`attack`, `skill1`, `skill2`, `ultimate`, `substitute`, `scroll` 当前按住状态）
- `bits 6..11`：`pulseMask`（帧间隔内超快点按的瞬时脉冲，确保 16ms 内快点替身/起身绝不吞键）
- `bits 12..19`：`qx + 127`（X 轴量化值 `[-127, 127]`）
- `bits 20..27`：`qy + 127`（Y 轴量化值 `[-127, 127]`）

### 3.2 回滚与重演流程（`src/net/RollbackEngine.ts`）

1. **可配置输入延迟（默认 `2f ≈ 33ms`，支持 `0f~6f`）**：本地采样输入写入 `currentFrame + inputDelay`，给远端预留传输时间，在 30~70ms 网络下消除约 90% 的可见回滚。
2. **输入预测**：若 `currentFrame` 尚未收到远端输入，则沿用最近确认帧的方向与长按状态，但剥离 `pulseMask` 瞬时脉冲位（避免预测期重复触发点按技能）。
3. **冗余滑动窗口**：每次 `input_bundle` 附带最近最多 8 帧（或自对方 `ackFrame + 1` 起）的输入，即使出现瞬时丢包也能单包补齐。
4. **快照回滚与表现层静音**：当迟到远端输入与预测值不一致时：
   - 恢复 `snapshots.get(earliestMispredict)`；
   - 开启 `sim.suppressPresentation = true`（自动静音 `SoundSynth` 与 `EventBus`，避免重复播音和粒子爆炸）；
   - 逐帧确定性重演至 `currentFrame` 并刷新中间快照；
   - 若重演过程中确认了新的真实 K.O.，补发一次 `ko` 事件；反之若预测 K.O. 被对手替身撤销，650ms 结算延迟内的 `if (!sim.roundOver) return` 守卫会自动取消误弹。
5. **GGPO 帧优势调速（Time-Sync Pacing）**：持续跟踪本地帧与远端最新到达帧的差值；当本地持续领先超过 `1.75` 帧时，每 8 帧平滑跳过 1 帧步进，避免单边不断拉大回滚深度。
6. **硬停顿保护**：当未确认差距达到 `MAX_PREDICTION_FRAMES = 8` 时暂停推进并重发输入包，待对手包到达后立即恢复。
7. **定期状态校验和防不同步**：每 `30` 帧（0.5 秒）在帧确认后计算 32 位 FNV-1a 状态校验和随输入包上报，客户端与服务端双端比对，一旦分叉立即告警。

---

## 4. 协议状态机（`shared/protocol.ts`）

房间阶段流转：`waiting`（1人建房等待） -> `select`（双方选人/秘卷/准备） -> `countdown`（基于服务端时钟偏移同步倒计时 2.4s） -> `playing`（60fps 回滚对战） -> `finished`（结算 / 互点再战或返回选人）。

主要消息类型：
- **C -> S**：`hello`, `ping`, `create_room`, `join_room`, `quick_match`, `cancel_match`, `leave_room`, `update_loadout`, `set_ready`, `input_bundle`, `match_over`, `request_rematch`, `return_to_select`, `desync_report`
- **S -> C**：`welcome`, `pong`, `queue_status`, `room_state`, `match_start`, `peer_input`, `peer_disconnected`, `peer_reconnected`, `room_closed`, `desync_detected`, `error`

---

## 5. 本地开发、联机测试与上线部署

### 5.1 本地开发（双终端）

```bash
# 终端 1：启动 WebSocket 联机服务器（默认监听 :8787）
npm run server

# 终端 2：启动 Vite 前端（已配置 /ws 自动代理到 127.0.0.1:8787）
npm run dev
```

打开两个浏览器标签页访问 `http://localhost:5173`，切换到 **「线上联机」** 标签页，即可：
- 点击 **「一键快速匹配」** 立即配对；或
- 一端 **「创建房间」**，另一端输入 6 位房间码或直接打开 **邀请链接**（`?room=XXXXXX`）自动入房。

### 5.2 单端口生产部署（PC + 手机同连）

```bash
# 1. 类型检查并打包前端到 dist/
npm run build

# 2. 单进程同时托管 dist/ 静态页面与 /ws 联机服务
PORT=8787 npm run server
```

访问 `http://<你的服务器IP或域名>:8787` 即可游玩与联机，健康检查接口位于 `/health`。

### 5.3 HTTPS / WSS 反向代理参考（Nginx）

```nginx
location /ws {
    proxy_pass http://127.0.0.1:8787;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_read_timeout 120s;
    tcp_nodelay on;
}

location / {
    proxy_pass http://127.0.0.1:8787;
    proxy_set_header Host $host;
}
```

### 5.4 运行自动化校验与联机测试

```bash
npm run typecheck
npm run test:online
```

### 5.5 后续演进方向

当前代码已将 `RollbackEngine` 与传输层解耦，后续需要扩展时可平滑演进：
1. **WebRTC DataChannel 直连加速**：复用现有 WebSocket 房间服作为 SDP/ICE 信令通道，对战期优先走 P2P 无序不可靠 DataChannel，NAT 受限时自动回退当前 WS 中转。
2. **多节点水平扩展**：将房间索引与匹配队列迁至 Redis，房间按 `roomCode` 粘性路由到对应 Relay 实例。
3. **观战与录像回放**：由于每局输入流仅 ~240 bytes/sec（60fps × 4B），服务端可极低成本落盘录像文件或将确认帧输入流广播给观战者实时渲染。
