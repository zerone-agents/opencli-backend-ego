# opencli-backend-ego

让 OpenCLI 的网站 Adapter 使用本机 Ego Lite。通用网页操作直接用 Ego CLI。
[统一 Skill](skills/ego-opencli/SKILL.md) 按任务选择入口，复用两边随版本提供的原生指南。

本项目由 ego-browser-mcp 迁移而来。旧 MCP 的源码和安装说明保留在
[v0.5.0](https://github.com/zerone-agents/opencli-backend-ego/tree/v0.5.0)。
新包不提供 MCP stdio 服务，不会自动修改客户端的 MCP 设置。

## 兼容范围

当前验证基线为 macOS、Node 24、Ego Lite 0.6.5.39，以及
[OpenCLI #3052](https://github.com/jackwener/OpenCLI/pull/3052) 的
[17a47b9](https://github.com/zerone-agent/OpenCLI/commit/17a47b99e53f8fddb535183b03fae81252b0695a)。
npm 官方版 2.1.0 缺少该入口。同一版本号不能保证兼容。
提供方默认导出一个声明 `static apiVersion = 1` 的工厂类。
宿主没有公开页面基类，`src/host.ts` 集中复用指定宿主的内部实现。
不要将其他版本的宿主或未知模块混入安装目录。

## 复制给 Agent 安装

```text
请按 https://github.com/zerone-agents/opencli-backend-ego 的 README 安装并验证 OpenCLI v1、Ego Lite 后端和 ego-opencli Skill。

1. 检查 Node.js、ego-browser 和已有 OpenCLI 安装，保留原版本和配置以便回退。
2. 按 README 指定的提交构建 OpenCLI 和独立后端，在新目录试装。
3. 运行 doctor 和真实只读冒烟测试，核对页面、查询结果和空间清理。通过后再切换默认命令并安装配套 Skill。
4. 告诉我版本、安装路径、验证结果和回退方法。不要更改其他 MCP 服务或读取私人内容。
```

## 构建与试用

把两个仓库放在同一父目录，宿主目录命名为 OpenCLI。已有相邻仓库时先核对提交。
安装 Ego Lite 并确保 `ego-browser` 在 PATH 中。

```sh
git clone https://github.com/zerone-agent/OpenCLI.git ../OpenCLI
git -C ../OpenCLI switch --detach 17a47b99e53f8fddb535183b03fae81252b0695a
(cd ../OpenCLI && npm ci --ignore-scripts && npm run build)
npm ci --ignore-scripts
npm run typecheck
npm test
cli=$(sh scripts/stage-local.sh)
"$cli" doctor --strict
node scripts/smoke.mjs "$cli"
```

安装脚本把两个独立 tar 包解到同一个用户版本目录。启动器只为本次进程设置
`OPENCLI_BACKEND_MODULE` 和 `OPENCLI_EGO_BROWSER`。doctor 只检查配置和文件，
真实测试会访问 example.org 和 B 站两个公开接口，并核对新增任务空间已回收。
请串行运行。确认通过后可将 `~/.local/bin/opencli` 链接到输出路径，
保留原链接以便回退。将 `skills/ego-opencli` 复制到 `~/.agents/skills/` 即可安装 Skill。

## 使用边界

- 默认 Profile 共享登录状态。不同任务空间隔离页面，不能隔离账号。只运行可信的 Adapter 和插件。
- 支持临时 Adapter 与命名页面会话，命名会话使用后主动关闭。用户接管时停止操作。
- 通用浏览、登录交接和恢复按 `ego-browser skill` 执行。外部后端不提供自动验证码识别。
- 不支持 Chrome 标签绑定、显式 Chrome Profile、持久化或池化 Adapter 会话。
- 每次 SDK 调用仍会启动 Ego 子进程。未知写入结果要先核验，禁止自动重试。
- 外部模块导入时以当前用户权限运行。不要把模块路径指向不受信任的位置。

## 发布 Bridge

运行 `npm run release:check` 可在本地完成类型检查、测试、打包、隔离试装和 npm 发布演练。产物位于 `release/bridge/`，包括 npm 包、独立的 `ego-opencli` Skill 和 `SHA256SUMS`。该命令不会发包。

正式标签使用 `bridge-v<版本号>`，旧 MCP 的 `v*` 标签保持不变。首次发布、自动发布及故障恢复见[发布指南](https://github.com/zerone-agents/opencli-backend-ego/blob/main/docs/release.md)。
