# 发布 opencli-backend-ego

发布对象为公开 npm 包 `opencli-backend-ego` 和随包提供的 `ego-opencli` Skill。GitHub Release 另附独立 Skill 压缩包和 SHA-256 校验文件。OpenCLI 宿主和 Ego Lite 需单独安装，兼容版本见 [README](../README.md#兼容范围)。请保留旧 MCP 的 npm 包、标签和历史版本。

## 发布前验证

1. 在分支上用 `npm version patch --no-git-tag-version` 更新后续补丁版本，按实际变更选择版本级别。首次使用已有的 0.1.0。版本改动与锁文件一起评审。
2. 按 README 构建指定的相邻 OpenCLI 仓库。本地需安装 `jq` 以测试 GitHub 分页过滤。运行 `npm run release:check`，再用独立目录运行 README 中的真实冒烟测试，记录命名会话、站点查询及空间清理结果。CI 的 doctor 只验证配置和文件。
3. 合并后确认 main 上的 Node 22 和 24 都通过。需要演练时，在 Actions → Bridge release 选择 main 并手动运行。手动运行只上传 Node 24 生成的 `bridge-release`，不会写入 npm 或 GitHub Releases。

## 首次建立 npm 发布权限

新包独立配置发布权限。若包已存在，先核实维护权限及版本，跳过手动创建包的步骤。不要复用旧 MCP 的凭据。

首次发布需获得正式发版授权。选择上述 main 演练的运行 ID，确认提交与要打标签的提交相同。用已登录 npm 且有发布权限的账号，直接发布该次演练生成的归档。以下命令在已同步的 main 仓库根目录执行。

```sh
set -eu
: "${RUN_ID:?请先设置 main 上成功的 Bridge release 手动运行 ID}"
test "$(gh run view "$RUN_ID" --json headSha --jq .headSha)" = "$(git rev-parse HEAD)"
test "$(gh run view "$RUN_ID" --json conclusion --jq .conclusion)" = success
dir=$(mktemp -d)
gh run download "$RUN_ID" -n bridge-release -D "$dir"
(cd "$dir" && shasum -a 256 -c SHA256SUMS)
version=$(node -p "require('./package.json').version")
npm publish "$dir/opencli-backend-ego-$version.tgz" --access public --ignore-scripts --registry=https://registry.npmjs.org
```

在 npm 包设置中按 [Trusted Publishers 指南](https://docs.npmjs.com/trusted-publishers/) 添加 GitHub Actions，组织填 `zerone-agents`，仓库填 `opencli-backend-ego`，工作流文件填 `release.yml`，Environment 留空。授权直接发布。只在准备好下一次实际 OIDC 发布时配置，注意 npm 对首次验证的有效期。无需在 GitHub 保存长期 npm token。

## 推送正式标签

仅在已授权发版后执行。首次手动发布后也用此步骤补齐 GitHub Release。建议在 GitHub 为 `bridge-v*` 设置标签规则，限制创建者并禁止改写标签。

```sh
set -eu
git fetch origin main --tags
test "$(git branch --show-current)" = main
test "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)"
test -z "$(git status --porcelain)"
tag="bridge-v$(node -p "require('./package.json').version")"
git tag -a "$tag" -m "$tag"
git push origin "refs/tags/$tag"
```

工作流检查稳定版本、标签与 main 历史，复用两版 Node 的 CI。发布任务只使用通过检查的 Node 24 归档，校验 SHA-256，通过 GitHub OIDC 申请 npm 发布权限并生成来源证明。首次本地发布不带 Actions 来源证明。官方源返回的 SHA-512 必须匹配归档，之后才创建 GitHub Release。

创建 GitHub Release 前，工作流会重新查询所有已发布的 Bridge 稳定版。GitHub CLI 每页仅输出最高稳定版标签，避免发布说明和附件信息占满进程输出缓冲区。若已有更高版本，补发时使用 `--latest=false`，保留当前 Latest 标记。首次发布和正常升级使用 `--latest=true`。旧 MCP 标签、草稿和预发布版本不参与比较。查询失败时停止创建，可重跑该任务。

npm 接受发布后，工作流每隔 5 秒查询一次官方源。若版本仍返回 404，最多查询 60 次，累计等待 5 分钟，另计请求耗时。最后一次查询仍可通过校验。轮询只读取版本信息，不会重复发包。归档摘要不匹配或其他请求错误会立即终止校验。

## 失败恢复与核对

- 远端已存在相同版本时，内容一致则跳过 npm 写入。内容不同则停止，检查来源并通过新版本修正，勿移动标签或覆盖已有包。
- npm 已发布而后续核验或 GitHub 创建失败时，优先在 Actions 重跑失败任务，复用该次归档。检查 npm 所有者、可信发布者绑定、工作流文件名和标签。GitHub Release 若已存在，先核对附件再补缺。
- 发布后核对 `npm view opencli-backend-ego version dist.integrity --registry=https://registry.npmjs.org` 和 `gh release view "$tag"`，下载附件后执行 `shasum -a 256 -c SHA256SUMS`。如需回退本地安装，恢复上一个已验证的启动器与 Skill。
