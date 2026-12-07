# Spec Workflow

## Purpose

本文件是项目的 spec 工作约定：规定 Agent 必须如何查阅和维护 spec，以及两处 spec 放在哪里、写什么。除这里列出的义务外，不要求任何固定阶段、命令或变更记录。本项目采用 spec-anchored 的 living spec：项目 spec 持续保留、直接维护，不追求 spec-as-source，也不为每次变更单独建 spec。

## Rules

1. **先查阅，再动手。** 修改任何可观察行为之前，必须阅读本文件与 `.spec-driven-dev/dsh-git-sidepanel/spec.md`，并对照受影响代码确认 spec 仍然准确。项目 spec 还不存在时，先按本文件创建，再继续。
2. **同一次改动里直接维护项目 spec。** 新增、修改或删除可观察行为后，必须在同一次改动中编辑项目 spec，使其与实际行为一致。不创建 change 目录，不写提案、任务清单、增量或归档；不保留“已废弃”内容。
3. **只写当前真实、可观察的行为。** 需求是用户或调用方能观察到的行为承诺，不是计划、实现细节或历史。spec 与代码或用户说法冲突且无法判断时，先询问用户；不要让 spec 与行为长期不一致。
4. **工作方式变化时同步本文件。** 若目录、命名、格式或义务本身改变，直接编辑本文件，并在同一次改动中更新项目根 `AGENTS.md` 的 `## Spec-driven development` 段落。不要引入归档或按变更分目录的做法。
5. **工作区布局固定。** 项目内使用：

   ```text
   .spec-driven-dev/
     spec-workflow/spec.md      # 本文件，全项目一份
     dsh-git-sidepanel/spec.md             # 每个项目一份；变大后只做索引
     dsh-git-sidepanel/requirements/*.md   # 可选：按需求拆分后的分片
   ```

   项目目录名取 `package.json` 的 `name`（去掉 `@scope/`），没有时取仓库目录名，使用小写 kebab-case 且保持稳定。多个项目各留一份 spec，不把不同项目的需求混在一起。
6. **不强制步骤。** 阅读、实现、写 spec 的先后顺序由 Agent 决定；除第 1、2 条外没有必须执行的命令或阶段。spec 是普通 Markdown，直接读写。
7. **AGENTS.md 必须有 spec 段落。** 项目根 `AGENTS.md` 必须包含一个 `## Spec-driven development` 段落，范围是从该标题到下一个一级或二级标题，简短指向本文件与项目 spec，并使用强制语气（必须 / MUST）。用标题标识段落，不要加 HTML 注释标记：安装器按标题定位并整段替换。本文件或项目 spec 改名时同步更新该段落。
8. **spec 过大时拆成索引 + 分片。** 单份 `spec.md` 超过约 300 行（约 20 KB）时，把它改成索引：保留 `# dsh-git-sidepanel Specification` 与 `## Purpose`，`## Requirements` 下每条需求只留一行 `- [<名称>](requirements/<kebab-名称>.md) — 约两句的行为概括`；每条需求的正文移入 `requirements/<kebab-名称>.md`，内容仍是原来的 `### Requirement:` 块（含可选的 `#### Scenario:`），不额外包标题层级。新增或删除需求时同步维护索引与分片，改行为只动对应分片；需求减少、合回后低于阈值时可以收回单文件。没超过阈值就保持单文件，不要提前拆分。

## Project spec format

项目 spec 用 Markdown 记录当前行为，至少包含：

```markdown
# dsh-git-sidepanel Specification

## Purpose

一句话说明项目为什么存在。

## Requirements

### Requirement: <行为名称>

一句可验证的行为承诺。容易产生歧义时补一个场景：

#### Scenario: <情形>

- **WHEN** ...
- **THEN** ...
```

- 每条需求一个三级标题；需求必须能被至少一个具体场景验证，场景本身可选，行为有歧义时再写出来。
- 只写用户或调用方可观察的行为，不写内部实现、文件布局或待办；技术方案放在代码或单独的设计文档里。
- 合并重复需求、删除过时内容；宁可少而准。
- 索引行是约两句话的行为概括，只保留承诺与关键边界；具体规则、尺寸、状态和场景留在对应分片里，不要在两处重复展开。
