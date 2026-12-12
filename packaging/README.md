# Windows x64 便携包

此目录只用于构建。用户使用带 `Windows-x64-Portable` 的 ZIP，解压后双击 `YSM-Export.cmd`。另两个包分别为需要本机 Node 的离线依赖包，和需要本机 Node、npm 的精简包。

1. 使用已验证的源码在 E 盘独立目录运行 `npm ci`、`npm run check`，再执行 `node scripts/stage-release.mjs E:\build\stage`。目录必须在源码树外且不存在。
2. 在 stage 内运行 `npm ci --omit=dev --ignore-scripts --no-audit --no-fund`，回源码目录执行下方命令。仅使用刚从锁文件部署的干净依赖。
3. 准备和运行时锁定值匹配的 [Node.js 24.24.0 Windows x64 官方发行包](https://nodejs.org/dist/v24.24.0/)。对照发行版的 SHASUMS256.txt 检查 ZIP，核实 node.exe 的 Authenticode 签名是有效的 OpenJS Foundation 签名，保留原始 node.exe 和 LICENSE。不分发 Codex 自用运行时或系统配置。
4. 构建脚本只读取本地输入，校验锁定的二进制及许可证，不下载，不改 PATH，不写注册表。将第 2 步之后的离线包与运行时目录作为输入；压缩**输出目录内的文件**，解压到新目录后再次校验。替换运行时需重新确认数字签名、两个散列值以及兼容性。

```powershell
node --input-type=module -e "import {packOffline} from './scripts/manage.mjs';await packOffline('E:/build/stage','E:/build/offline')"
node packaging/windows-portable.mjs E:\build\offline E:\build\node-v24.24.0-win-x64 E:\build\portable
& 'E:\build\portable\runtime\node.exe' E:\build\portable\scripts\verify-release.mjs E:\build\portable
```

便携包不修改模型转换器、插件、MCP 协议和中继。四个 Windows 启动器使用相对路径指定运行时。安装和回滚使用独立目录，运行时也包含在清单内。不要在随包目录中运行 npm ci，以免破坏清单。
