> 2.2.0-dev · 開発版の修復操作：mc_model_optimize.repair。以下は正式版の記録です。

# Minecraft Blockbench MCP · 2.1.0

正式版は 2.1.0 です。 [English](README.md) · [中文](README.zh-CN.md)

Node.js 22 以上が必要です。ソースから利用する場合は先に `npm ci --ignore-scripts` と `npm run build` を実行します。

- Windows: `Blockbench-Manager.cmd info --lang ja`
- macOS: `sh ./Blockbench-Manager.command info --lang ja`
- Linux: `sh ./Blockbench-Manager.sh info --lang ja`
- 保存済みのファイルを検査: `node scripts/platform.mjs inspect model.bbmodel --lang ja`。エディターは不要です。ゲーム内の動作確認ではありません。
- オフラインパッケージを展開した場合のみ: `node scripts/platform.mjs install --home ../mcp-home --offline --lang ja`。更新は upgrade、確認は status、以前のバージョンに戻すには rollback を使います。
- リレーの環境変数 `MINECRAFT_BLOCKBENCH_LANG=ja` を設定し、Blockbench の言語を日本語にすると主要メニューとツール名の説明が日本語になります。診断や上流の説明には英語も含まれます。

`mc_tool_catalog` に `{"action":"actions","args":{"query":"キューブを作成","brief":true}}` を送信すると、`mc_model_create.cube` が見つかります。旧エンドポイントと46個の別名は削除されました。/mcp を使用してください。ライセンスは AGPL-3.0-only です。
