# 性能与延迟基准报告 / Performance benchmark report

版本：`2.0.0-dev` · 测量时间：2026-12-16（Asia/Shanghai）
机器可读结果：[performance-benchmark.json](performance-benchmark.json)
复现命令：`node scripts/benchmark-performance.mjs`

> 这是 **E 盘离线纯函数 + loopback Relay/mock editor** 的基准，不进入 Minecraft；没有把离线耗时、mock 延迟或 JSON 读取等同于编辑器/游戏实测。独立真实 Blockbench 5.2.4 Desktop v2 冒烟见 [EDITOR-SMOKE.md](EDITOR-SMOKE.md)；另有 2026-12-17 真实编辑器断线重连与 PNG 解码补测（[editor-live-performance-evidence.json](editor-live-performance-evidence.json)），见下方“真实编辑器补测”。`runtimeVerified=false`。

## 1. 规模用例（每个用例独立子进程，Node 24.24.0 on Windows）

`qualityPassMs` 为对合成模型执行 `qualityPass` 只读分析；`diagnoseMs`/`simplifyMs` 为对单个 100 秒动画的关键帧分析/压缩预览。`peakRss` 来自 `process.resourceUsage().maxRSS`（含 Node 运行时）。

| 用例 | 规模 | 序列化 / 解析 | 主要耗时 | 压缩前→后 | 峰值 RSS |
|---|---:|---:|---:|---:|---:|
| `cubes:100` | 100 cube | 0.25 / 0.63 ms | 9.09 ms qualityPass | — | 100.2 MiB |
| `cubes:1000` | 1,000 cube | 2.58 / 4.39 ms | 62.83 ms qualityPass | — | 99.9 MiB |
| `cubes:5000` | 5,000 cube | 8.66 / 14.91 ms | 72.30 ms qualityPass | — | 116.3 MiB |
| `cubes:10000` | 10,000 cube | 20.31 / 36.17 ms | 180.30 ms qualityPass | — | 154.6 MiB |
| `bones:100` | 100 bones + 100 cubes | — | 6.27 ms qualityPass | — | 99.7 MiB |
| `bones:500` | 500 bones + 500 cubes | — | 38.39 ms qualityPass | — | 99.7 MiB |
| `keyframes:10000` | 10,000 keys | — | 52.87 ms diagnose / 273.06 ms simplify | 10,000 → 1,854 | 116.3 MiB |
| `keyframes:100000` | 100,000 keys | — | 599.63 ms diagnose / 11,316.25 ms simplify | 100,000 → 18,747 | 273.1 MiB |

观察与限制：

- 10,000 cube 的只读 qualityPass 在离线约 180 ms；100,000 keyframes 的数值诊断约 0.6 s，但带容差的关键帧压缩预览约 11.3 s，说明超大关键帧压缩仍不应阻塞 Blockbench 主线程；2.0.0-dev 尚无分块异步/进度回传的编辑器实现，不能宣称已经达到非阻塞目标。
- 这些结果没有 v1.58.0 的“优化前”同机对照数据，因此**不报告性能提升百分比**；只记录当前可复现基线。
- **离线原基准未运行：** 2048×2048、4096×4096 纹理真实解码/加载（离线环境没有 canvas/PNG 解码器，`performance-benchmark.json` 原字段以 `notRun` 保留）；**随后已用真实 Blockbench 桌面渲染器补测**，见下方“真实编辑器补测”。没有做真实编辑器的大模型加载、Undo、资源缓存或长时间浸泡数据。

## 2. Relay / 会话延迟（真实 loopback HTTP + MCP SDK + mock editor）

| 指标 | 样本 | 目标 | 本次实测 | 结果 |
|---|---:|---:|---:|---|
| Relay 本地状态查询（v2 `mc_status` builtin）P95 | 120 | ≤100 ms | **6.69 ms**（P50 2.95 ms，max 29.41 ms） | 达到 |
| 正常编辑器状态/读取查询（mock editor）P95 | 100 | ≤500 ms | **5.28 ms**（P50 3.08 ms，max 44.89 ms） | 达到 |
| 编辑器断开后的故障返回 max | 12 | ≤3 s | **4.12 ms** | 达到 |
| 默认心跳下失联识别 | 1 | ≤10 s | **6.89 s**（默认每 2 s ping，5 s pong 超时） | 达到 |
| 迟到 pong 后的本地状态恢复 | 1 | ≤10 s | **15.65 ms** | 达到（仅状态恢复） |
| 真实 Blockbench 插件断线后自动重连 | **314 ms** | ≤10 s | **通过（补测）** | 真实 Blockbench 5.2.4 Desktop；关闭 Relay 1.2 s 后同端口恢复，从 Relay 重新监听至插件注册完成 314 ms；见 `editor-live-performance-evidence.json` |
| 真实编辑器的 `mc_status` / 写操作 P95 | — | 500 ms / — | **未测** | mock 不等于真实渲染/同步执行 |

- 协议层目标只在这些 loopback 条件下通过，不能外推到远程网络、真实 Blockbench 主线程卡顿或游戏服务器。
- 重连退避上限 4 s 已写入插件代码并有生命周期测试；“恢复可用后的真实自动重连 ≤10 s”已用 `scripts/benchmark-editor-live.mjs` 在隔离真实 Blockbench 5.2.4 Desktop 覆盖：Relay 关闭 1.2 s → 同端口重启 Relay → 约 314 ms 后插件重新注册成功（`editorReconnectPass=true`）。这不是长断网/网络抖动浸泡测试。

## 3. 已实现的相关稳定性措施

- 心跳：应用层 `ping/pong` 由编辑器事件循环响应，主线程阻塞时无法回 pong；超时后标记 `unresponsive`，默认约 7 s 内识别，故障调用快速返回且不自动重试。
- 请求分级超时（read/edit/export/heavy）、队列上限、每编辑器熔断与半开探测、过期连接清理、写操作结果未知时保留锁直到迟到结果/断线/租约到期。
- 读操作读写锁：带 `readOnlyHint` 或安全只读名字的调用可并发；写操作独占，排队读不会越过先到的写。
- 工程级编辑锁与多编辑器路由：有多个编辑器时必须显式指定；不会猜目标。
- 多客户端独立 MCP 会话、按客户端 token 的权限过滤、失败时带明确 `code`。

## 4. 复现与验证边界

```powershell
# Node 22+；E 盘已保留 node_modules
node scripts/benchmark-performance.mjs
node scripts/benchmark-v2.mjs
```

`benchmark-performance.mjs` 需要约 20–30 s（100k 关键帧压缩占大头），测量文件写入 `docs/reports/`。本基准验证层级：`staticVerified=true`、`runtimeVerified=false`；真实编辑器仅做了有限的 v2 冒烟（[EDITOR-SMOKE.md](EDITOR-SMOKE.md)），完整性能/服务端/游戏验证仍待单独进行。

## 真实编辑器补测（2026-12-17）

脚本：`scripts/benchmark-editor-live.mjs`；隔离 profile 的 **Blockbench 5.2.4 Desktop**（隐藏后台），通过本机 CDP 测量，测试后进程与端口已关闭。原始结果：[editor-live-performance-evidence.json](editor-live-performance-evidence.json)。

| 项目 | 实测 | 说明 |
|---|---:|---|
| Relay 关闭 1.2 s 后同端口恢复 → 插件重新注册 | **314 ms** | `editorReconnectAfterOutageMs=314`、目标 ≤10 s、`editorReconnectPass=true`；只测一次，不是长时间断网/抖动浸泡 |
| PNG 2048×2048 解码 | **64.7 ms** | Electron/Chromium `createImageBitmap(blob)`（OffscreenCanvas 生成 88,759-byte PNG），返回 2048×2048；不是 GPU 上传/渲染/游戏帧耗时 |
| PNG 4096×4096 解码 | **69.1 ms** | 同上，332,320-byte PNG，返回 4096×4096；只测一次，无 VRAM 统计 |

该补测只覆盖重连与浏览器 PNG 解码；仍没有真实大模型加载/Undo/资源缓存/长时间浸泡或游戏内帧率数据。
