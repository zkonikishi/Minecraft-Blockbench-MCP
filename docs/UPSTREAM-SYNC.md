## 1.58.0 · 参考项目同步

原有一键转换流程不变。四个来源均按 Git 提交固定；没有自动下载或运行上游代码的更新服务。

| 参考项目 | 提交 | 集成范围 |
| --- | --- | --- |
| [Jason](https://github.com/jasonjgardner/blockbench-mcp-plugin/tree/97a8a80d3a37bf95c5e136d93d2c7da399fff753) | `97a8a80d` | 已锁定在 v1.10.1 之后 4 次提交。本轮补入 headless 的动画编译、4.x 升级、Molang 符号与类型定义，不启动其服务。 |
| [SwagRee](https://github.com/SwagRee/BlockBenchMCP/tree/b99e581d48f997d3763e827aef34eede0456574b) | `b99e581d` | 已同步，无源码改动。 |
| [sosadly](https://github.com/sosadly/blockbench-mcp/tree/f0d67e96074d46b703c884ce3544d1f39e48b6b9) | `f0d67e96` | 已同步，无源码改动。 |
| [OpenYSM](https://github.com/OpenYSM/YSMParser/tree/1b84f01c48f2ed9ae53cd64fb0f85a0f663ca4e9) | `1b84f01c` | v0.4.1 后 4 个提交，含 V3 字段修复、解析优化、CLI 及 YSMWriter。Web WASM 由本地构建，不是上游新发行版。 |

### 一键转换与可选命令

照常将文件拖到「一键转换.cmd」；不会自动重封装、不会改动原文件。下列示例在独立包目录运行。源码版先执行 `npm run build`，将 `runtime\node.exe` 换成 `node`，动画命令的 `scripts/` 换成 `dist/`。

```bat
runtime\node.exe scripts/bedrock-animation.mjs PLAY.bbmodel walk.animation.json walk
runtime\node.exe scripts/ysm-export.mjs --repack v2 input.ysm new.ysm
```

- **BBModel → 基岩动画**：支持 4.x 与 5.x 的位置、旋转、缩放，选填一个或多个动作名或 UUID，默认导出该文件内全部动作。保留子帧时间到小数点后四位，不按网格重采样。整卷遇到同名动作时追加 `__2`、`__3` 等未占用的后缀，摘要 `renamed` 列出对应 UUID；按重名筛选时须改用 UUID。时间碰撞、纯事件动作或不支持的插值会拒绝输出。仅导出骨骼变换；不包含粒子、声音、控制器、全局旋转标记等运行时语义。摘要中 `omittedKeys` 为跳过的关键帧数。大文件请使用分卷，单文件上限 256 MiB。
- **实验性 YSM → YSM**：`v1`、`v2`、`v3` 指目标容器。独立 worker 先解析原件，再重封装，最后重新解析结果。只有解出的路径和文件内容逐项一致才写新文件，已有文件不覆盖。V3 可能规范化目录或要求额外的手臂模型，因此部分转换会被拒绝。校验不涵盖解析器未导出的信息，也不是游戏验证。此命令不读取 BBModel 的编辑。需要原件用 `--restore OPEN.bbmodel NEW.ysm`，不要用重封装替代。

### 构建与检查

取 OpenYSM 上述完整 SHA 对应的源码，使用 Emscripten 7.0.5、CMake 3.31.6、Ninja 1.11.1.4（Python 包版本），在已激活的 Emscripten 环境、该源码的根目录执行：

```sh
cmake --preset wasm-web-release
cmake --build out/build/wasm-web-release --target YSMParser --parallel 6
```

取 `out/build/wasm-web-release/YSMParser/YSMParser.{js,wasm}`。只对 JS 规范化 CRLF → LF；WASM 保留原字节。工具链、源归档、Git 树与构建结果见 [provenance.json](../vendor/ysmparser/provenance.json)。不同平台构建结果可能不同。前三项的源码 SHA-256 见 [upstream-lock.json](../upstream-lock.json)。在 MCP 源码目录运行 `npm run check`、`npm run test:upstream` 和 `npm run test:jason`（需 Bun）。仅使用自制内容做公开测试，不提交私人模型或导出文件。
