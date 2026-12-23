# opencli-backend-ego

让 OpenCLI 的网站 Adapter 使用本机 Ego Lite。通用网页操作直接用 Ego CLI。
[统一 Skill](skills/ego-opencli/SKILL.md) 按任务选择入口，复用两边随版本提供的原生指南。

本项目由 ego-browser-mcp 迁移而来。旧 MCP 的源码和安装说明保留在
[v0.5.0](https://github.com/zerone-agents/opencli-backend-ego/tree/v0.5.0)。
新包不提供 MCP stdio 服务，不会自动修改客户端的 MCP 设置。

## 一键安装或升级

适用于 macOS。准备好 Git、Node.js 22.14+（推荐 24）、npm、tar、realpath 和已启动的 Ego Lite。
确认 `ego-browser` 在 PATH 中。首次安装和升级都可在终端执行同一条命令。

> **从旧版升级前**，请检查是否依赖 `opencli plugin`。当前固定的 fork 已同步 OpenCLI 2.2.0，
> 上游[移除了旧插件系统](https://github.com/jackwener/OpenCLI/pull/3075)。安装器保留旧文件，但新宿主不会从
> `~/.opencli/plugins/` 加载命令。需要旧插件管理功能时请暂缓升级。
> 自定义 JS 命令请按下方[第三方 Adapter](#第三方-adapter) 迁移。升级宿主不会自动迁移或更新这些命令。

当前安装器使用 Backend 0.1.1 归档内的 Skill，未包含仓库后续新增的双向交接、原页接续和第三方 Adapter 管理说明。
若已独立安装新版 Skill，安装器检测到内容不同时会在切换入口前停止。请保留新版副本，避免降级。

```sh
(
  set -e
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  git clone --quiet --depth=1 https://github.com/zerone-agents/opencli-backend-ego.git "$work/backend"
  node "$work/backend/scripts/install.mjs"
)
```

已有最新仓库副本时，在仓库根目录执行 `node scripts/install.mjs` 即可。安装器使用
[versions.json](versions.json) 中经过验证的组合。它会在临时目录构建 OpenCLI，
从 npm 官方源下载 Backend 并校验 SHA-512。若相邻的 `../OpenCLI` 已有目标提交，
安装器会复用本地 Git 对象，不切分支，也不复制工作区改动。

安装会使用 Ego Lite 打开 example.org，查询 B 站热门与视频详情，检查会话复用及空间清理。
请串行运行。网络、站点风控或人工接管可能导致验证中止。验收通过后才切换
`~/.local/bin/opencli`，并将配套 Skill 安装到 `~/.agents/skills/ego-opencli`。
已有同内容的独立 Skill 目录会保留。若入口由其他程序管理或独立 Skill 内容不同，
请先自行备份并移开冲突项。安装器不修改 shell 配置、插件和其他 MCP 服务。

### 检查与回退

确保 `~/.local/bin` 位于 PATH 前面。如有需要，在 shell 启动文件加入
`export PATH="$HOME/.local/bin:$PATH"`。重新打开终端后执行以下检查。

```sh
realpath "$(command -v opencli)"
opencli doctor --strict
opencli bilibili hot --limit 2
```

首行应指向 `~/.local/share/opencli-ego/` 下的新版本。doctor 的 `external` 和
`file-only` 仅确认配置与文件，最后一条命令验证真实查询。重启 Agent 加载 Skill。

升级保留旧版目录。需要回退时，用安装输出中 `Previous launcher` 的完整路径替换下方示例。
仅当输出了 `Previous Skill` 且目标仍为符号链接时，才同样恢复 Skill。

```sh
ln -sfn "/旧版本目录/opencli" "$HOME/.local/bin/opencli"
# 如需同步恢复由安装器管理的 Skill
test -L "$HOME/.agents/skills/ego-opencli" && ln -sfn "/旧版本目录/node_modules/opencli-backend-ego/skills/ego-opencli" "$HOME/.agents/skills/ego-opencli"
```

## 复制给 Agent 安装

```text
请按 https://github.com/zerone-agents/opencli-backend-ego 最新 README 安装或升级 OpenCLI、Ego Lite Backend 和 ego-opencli Skill。

先确认环境和现有入口，使用仓库的一键安装命令，保留原版本和配置。遇到自定义文件冲突请停止并告诉我。
确认默认 opencli 指向新版本，核对 Backend 版本、Skill、doctor 和真实只读查询及空间清理结果。
告诉我版本、路径和回退方式。不修改其他 MCP 服务，不读取私人内容，不执行站点写操作。
```

## 第三方 Adapter

按 [OpenCLI 2.2 扩展指南](https://github.com/jackwener/OpenCLI/blob/v2.2.0/docs/zh/guide/extending-opencli.md)，
用 Git 管理源码，把需要的站点目录软链到 `~/.opencli/clis/<site>`。若设置了 `OPENCLI_CONFIG_DIR`，
使用该目录代替 `~/.opencli`。本地同名命令优先于内置命令，发现命令时就可能执行代码，请先审查来源。

观猹的安装与升级入口见 [opencli-adapters](https://github.com/zerone-agents/opencli-adapters)。
若仓库已有 `scripts/install.mjs`，在该仓库根目录运行 `node scripts/install.mjs watcha` 即可安装或升级。
手动管理时，在可信的 Adapter 仓库根目录执行以下命令。已有同名入口时先检查，避免覆盖。

```sh
dir="${OPENCLI_CONFIG_DIR:-$HOME/.opencli}/clis"
mkdir -p "$dir"
test ! -e "$dir/watcha" && test ! -L "$dir/watcha" && ln -s "$PWD/clis/watcha" "$dir/watcha"
```

手动更新时在该仓库核对来源和本地改动，执行 `git pull --ff-only`。同一仓库下的其他软链也会看到更新。
安装或更新后，分别检查命令注册、定义和实际只读查询。

```sh
opencli list --site watcha
opencli adapter check watcha
opencli watcha product openworldcraft
```

确认目标是指向该仓库的软链后，用 `opencli adapter reset watcha` 解除链接。
对普通目录执行 reset 会删除目录及其内容。

## 兼容与开发

当前验证环境为 macOS、Node 24、Ego Lite 0.6.5.39。宿主依赖
[OpenCLI #3052](https://github.com/jackwener/OpenCLI/pull/3052) 的实验性 v1 接口。
官方 npm 版 OpenCLI 2.2.0 支持上述软链，但缺少外部后端入口，同一版本号不能保证兼容。
后端默认导出声明 `static apiVersion = 1` 的工厂类，`src/host.ts` 复用宿主的内部实现。

[versions.json](versions.json) 是安装器和 CI 的共同版本来源。更新已验证组合时，
填写 OpenCLI 完整提交号、已发布的 Backend 版本及 npm 的 `dist.integrity`。
`package.json` 表示开发中的 Backend，可以先于安装版本升级。
CI 在 Node 22 和 24 上检查已发布组合的归档、接口与 doctor，并独立测试待发布代码。
CI 不连接个人浏览器。

开发时使用独立的相邻 OpenCLI 克隆。以下命令试装本仓库源码，不切换默认入口。

```sh
rev=$(node -p "require('./versions.json').opencli")
git clone https://github.com/zerone-agent/OpenCLI.git ../OpenCLI
git -C ../OpenCLI switch --detach "$rev"
(cd ../OpenCLI && npm ci --ignore-scripts)
npm ci --ignore-scripts
cli=$(sh scripts/stage-local.sh)
npm run release:check
node scripts/smoke.mjs "$cli"
```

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
