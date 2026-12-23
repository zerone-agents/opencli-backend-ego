# opencli-backend-ego

让 Agent 在你使用的 Ego Lite 里浏览网页、查询网站数据，并在需要登录或验证时把页面交还给你。只需一个浏览器。Agent 可以在自己的 Space 工作，也可以接手你指定的 Space。

## 复制给 Agent

```text
请阅读 https://github.com/zerone-agents/opencli-backend-ego 的 README，
根据你实际运行的环境接入 Ego Lite、OpenCLI、opencli-backend-ego 和 ego-opencli Skill。

请复用已有能力，自行决定如何配置。用当前会话实际操作一个公开页面、完成一次只读网站查询，
确认测试页面已清理，并告诉我以后能否直接使用。需要我登录、授权或做决定时再联系我。
```

## 能力分工

| 用户想做什么 | Agent 使用什么 |
| --- | --- |
| 打开网页、截图、填表、继续编辑用户的草稿 | Ego Lite 自带的 `ego-browser`（Ego CLI） |
| 搜索、取榜单、按 ID 查详情 | OpenCLI 发现并调用网站 Adapter。需要浏览器的命令通过本项目的 Backend 使用 Ego Lite |
| 查询后继续操作同一页 | 查询前决定是否保留页面。符合条件时由 Ego CLI 接续，已有页面直接用 Ego CLI |
| 判断走哪条路径、何时暂停、如何归还页面 | [ego-opencli Skill](skills/ego-opencli/SKILL.md) |

Agent 需要能在 Ego Lite 所在的用户环境里执行命令并读取操作指南。远程 Agent 可以通过已有的本机执行工具调用。只有 MCP 客户端且无法执行本地命令时，给它仓库地址还不足以接入。本包不提供 MCP 服务，旧版见 [v0.5.0](https://github.com/zerone-agents/opencli-backend-ego/tree/v0.5.0)。

## 兼容范围

以 [versions.json](versions.json) 为准。它记录验证过的 OpenCLI 提交、已发布的 Backend 版本和 npm 归档 SHA-512。已有环境满足下面的条件即可复用。目录、依赖管理、进程环境和 Skill 加载方式由 Agent 按所在框架选择。

- **Ego Lite** 在本机运行，Agent 能调用配套的 `ego-browser`。验证环境为 macOS、Ego Lite 0.6.5.39 和 Node.js 24。Backend 需要 Node.js 22.14 或更高版本。
- **OpenCLI** 需要外部浏览器后端 v1 接口。已验证 [fork](https://github.com/zerone-agent/OpenCLI) 中版本清单指定的提交，接口见 [上游 PR #3052](https://github.com/jackwener/OpenCLI/pull/3052)。官方 npm 版 2.2.0 缺少该入口，单看 `opencli --version` 无法区分。若从源码构建，宿主入口是构建产物 `dist/src/main.js`。
- **[opencli-backend-ego](https://www.npmjs.com/package/opencli-backend-ego)** 的入口 `dist/ego.js` 默认导出 v1 工厂类。从该模块解析 `@jackwener/opencli/errors` 必须指向当前运行的宿主，因为[后端](src/host.ts) 复用宿主内部页面实现及命令上下文。

注意，Backend 0.1.2 的可选 peer 依赖仍声明 OpenCLI 2.1.0。若包管理器报告冲突，先核对版本清单和模块解析结果。额外安装另一份 OpenCLI 可能导致命令上下文不一致。

## 接入 Agent 框架

### 命令执行环境

在 Agent 实际启动的进程中核对命令来源和生效配置。下文用 `opencli`、`ego-browser` 代表相应入口，可以是绝对路径、框架提供的命令或已验证的启动器。非交互进程可能不加载终端配置。

| OpenCLI 进程配置 | 约定 |
| --- | --- |
| `OPENCLI_BACKEND_MODULE` | 可信 Backend 入口文件的绝对路径。使用 Node 模块解析时，取 `opencli-backend-ego` 解析后的文件路径。已有启动器可能已设置 |
| `OPENCLI_EGO_BROWSER` | 可选。Backend 默认从 PATH 查找 `ego-browser`，否则指定该可执行文件的路径。直接操作页面时 Agent 也要能调用它 |
| `OPENCLI_CDP_ENDPOINT` | 与外部 Backend 互斥。若其他任务需要 CDP，请隔离这两种调用的环境 |

例如，若当前 Node.js 环境可以解析 Backend，`node -p "require.resolve('opencli-backend-ego')"` 可得到模块入口的绝对路径。无需全局修改 PATH 或替换其他任务的默认浏览器。外部模块与 Adapter 会以当前用户权限执行，在发现命令前确认其来源。

### Skill 加载

当前会话可直接读取 [SKILL.md](skills/ego-opencli/SKILL.md)。需要持久接入时，按框架的能力注册、链接或按需读取整个 `skills/ego-opencli` 目录中的指南。npm 包也包含对应发布版本的目录。若框架不支持 Skill，向执行任务的 Agent 提供该文件内容即可。

`opencli skills read opencli-usage -f plain` 读取宿主的命令指南，`ego-browser skill` 读取浏览器指南。`ego-opencli` 由 Agent 框架加载，无法通过 `opencli skills read ego-opencli` 获取。仅当前会话读过文件时，请说明新会话仍需加载。

## 怎样确认已经可用

从**实际执行任务的 Agent 环境**验证。以下是可观察的结果，示例站点和命令可按环境替换。

| 检查 | 通过依据 |
| --- | --- |
| 页面操作 | 按 Ego 原生指南在自建 Space 打开公开页面，如 `https://example.org/`，读取标题并确认页面身份 |
| 后端配置 | `opencli doctor --strict` 返回 `data.backend=external`、`data.check=file-only`、`data.ok=true`。这项检查不会加载 Backend，也不会连接浏览器 |
| 真实查询 | 从帮助确认命令为只读且依赖浏览器。通过 Ego Lite 得到结构化结果，并用 ID、标题或链接核对来源 |
| 清理与交接 | 核对任务前后新增的 Space。只回收本任务创建且仍持有的资源。用户接管时立即停止，说明保留的页面 |
| 框架可用性 | 当前 Agent 能读取 Skill、选择正确入口并执行。若声称已持久接入，再从新进程或新会话复核 |

例如，查询 B 站热门视频并核对首条详情：

```sh
opencli bilibili hot --help -f json
opencli bilibili hot --limit 2
```

从返回的 `data` 数组取第一条的 `bvid`，作为 `opencli bilibili video` 的位置参数，核对两次结果的 BV 号和标题。

若站点要求登录或验证，按 Skill 暂交控制。若网络受限或无法实测，分别报告已通过的检查和阻塞点。不要用命令列表或 doctor 结果替代真实执行。仅在需要写入时，确认用户授权了具体目标与动作。

## 第三方 Adapter

普通查询优先使用已发现的命令。观猹等第三方站点需要单独接入，按需参考 [opencli-adapters](https://github.com/zerone-agents/opencli-adapters) 和 [上游扩展指南](https://github.com/jackwener/OpenCLI/blob/v2.2.0/docs/zh/guide/extending-opencli.md)。

OpenCLI 2.2 [移除了旧插件系统](https://github.com/jackwener/OpenCLI/pull/3075)。如仍依赖 `opencli plugin`，升级前确认迁移方案。用户 Adapter 位于 `<配置目录>/clis/<site>`，可软链到可信 Git 仓库的站点目录。配置目录取非空的 `OPENCLI_CONFIG_DIR`，默认 `~/.opencli`。本地命令可覆盖同名内置命令。用 `opencli list --site watcha`、`opencli adapter check watcha` 和 `opencli watcha product openworldcraft` 分别检查发现、定义和真实执行。

## 使用边界

- 默认 Profile 可共享登录状态。不同 Space 隔离工作页面，不能当作账号隔离。
- 支持临时 Adapter 与命名页面会话。命名会话用完后主动关闭。暂不支持指定已有页面给 Adapter、持久或池化 Adapter 会话、显式 Chrome Profile 和 Chrome 标签绑定。
- 每次 SDK 调用会启动 Ego 子进程。超时或断连后先核对状态，不能自动重放结果未知的写入。

## 可选参考与开发

[安装脚本](scripts/install.mjs) 展示了 macOS 上的一种实现，适用于接受其目录布局和在线验收的环境。它会构建固定版本的宿主、校验 npm 归档，访问 example.org 和 B 站，通过后才切换 `~/.local/bin/opencli` 和 `~/.agents/skills/ego-opencli`。它保留旧版并拒绝覆盖自定义入口或不同内容的独立 Skill。回退时仅恢复脚本报告的、仍由它管理的旧链接。其他接入方式无需采用这些路径。

开发时本仓库的本地依赖指向相邻的 `../OpenCLI`。在独立检出中使用版本清单指定的宿主提交。宿主与本仓库装好开发依赖后，`sh scripts/stage-local.sh` 可生成独立试装入口，`node scripts/smoke.mjs <入口路径>` 验证命名会话、B 站查询和空间清理。在线测试请串行运行。

`npm run release:check` 执行类型检查、测试、打包、隔离试装和发布演练，不发包。产物位于 `release/bridge/`。CI 在 Node 22 和 24 上验证，不连接个人浏览器。正式版本使用 `bridge-v<版本号>` 标签，详见[发布指南](docs/release.md)。
