---
name: release
description: "Release dsh-git-sidepanel: ask the maintainer for the version before anything else, update the changelog and package.json, build and check, commit, create and push the annotated tag, and let the Release workflow publish the GitHub Release; leave npm publishing to the maintainer. Use when asked to release, tag, or publish a version."
---

# 发布版本

发布 `dsh-git-sidepanel`。规则以 [docs/CONTRIBUTING.md](../../../docs/CONTRIBUTING.md#releases) 的 Releases 一节为准；本 skill 固定已经跑通的步骤。下面是参考顺序，可按实际情况合并步骤，但「先问版本号」「GitHub Release 由 workflow 创建」「npm 留给维护者」不能省。

## 先问版本号

做任何改动前先询问维护者版本号（例如 `1.8.2` 或 `1.9.0-dev.1`），绝不从提交类型、changelog 或 SemVer 猜测。

## 流程

1. 读 Releases 一节，确认当前分支、工作区和远端状态。
2. 准备发布说明：把 `docs/CHANGELOG.md` 的 `## Unreleased` 改为 `## <version>`，条目写成面向用户的短句，必要时先精简；把版本号写入 `package.json`。
3. 运行 `pnpm build` 和 `pnpm check`（Linux sandbox 设置 `XDG_RUNTIME_DIR="$PWD/.temp/cache/runtime"`）。
4. 提交。changelog 整理可以单独 commit；版本提升惯例是 `chore: bump version to <version>`，只包含 `package.json` 与 changelog 标题。
5. 在版本提交上打附注 tag：`git tag -a v<version> -m "dsh-git-sidepanel <version>"`。
6. 推送 `main` 和 tag。推送 tag 会触发 `.github/workflows/release.yml`，由它构建、检查并用 changelog 片段创建 GitHub Release；不要手工 `gh release create`。
7. 跟踪并验证：`gh run watch <run-id> --exit-status`、`gh release view v<version>`。workflow 失败时修复后对已有 tag 重跑 workflow，不要手写 release。
8. npm 发布留给维护者：不要执行 `pnpm publish` 或索要 2FA 码；结束时提醒维护者自行发布（稳定版 `pnpm publish`，预览版 `pnpm publish --tag dev`）。

## 约定

- 不猜版本号；一次发布一个版本。
- GitHub Release 只由 Release workflow 创建，发布说明来自 changelog。
- 保持 tag 不可变；需要重试时复用已有 tag 刷新 release body。
- 推送如果因系统 ssh_config 权限报错，可临时覆盖命令而不改仓库配置：
  `GIT_SSH_COMMAND="ssh -F /dev/null -o UserKnownHostsFile=$HOME/.ssh/known_hosts -i $HOME/.ssh/id_ed25519 -o IdentitiesOnly=yes" git push origin main v<version>`
- 若仓库流程文档与本文件不一致，以 `docs/CONTRIBUTING.md` 为准并顺手更新本文件。
