---
name: agentsdd
description: "Spec-driven development workflow and background: read and maintain a project's workflow spec and project spec directly in Markdown under .spec-driven-dev/, and explain SDD concepts (spec-first/spec-anchored/spec-as-source, Kiro and GitHub Spec Kit shapes, EARS acceptance criteria, common pitfalls). No tools, no change folders, no archive. Use when a task changes observable behavior, when the project has a .spec-driven-dev/ directory, or when planning, writing, or reviewing a spec."
---

# AgentSDD: spec-driven development

在任务改变可观察行为，或项目已有 `.spec-driven-dev/` 时使用本 skill。这套工作流本身没有工具、CLI 或归档：所有内容都是普通 Markdown，由 Agent 直接用文件读写维护。工作规则以项目内的 `.spec-driven-dev/spec-workflow/spec.md` 为准；本文件是它的默认基线，后半部分附 SDD 背景知识，冲突时同样以项目 spec 为准。

## 三处约定

- `.spec-driven-dev/spec-workflow/spec.md` — 本项目怎么工作。它是一切的权威；存在时先读它并遵守。
- `.spec-driven-dev/dsh-git-sidepanel/spec.md` — 项目当前的可观察行为。
- 项目根 `AGENTS.md` 的 `## Spec-driven development` 段落 — 始终生效的指针。

## 必须做的事

1. **改动行为前先查阅。** 阅读 workflow spec、项目 spec，再读受影响代码。任一份缺失时，先按下方 Bootstrap 创建，再继续。
2. **同一次改动中直接维护项目 spec。** 新增、修改或删除可观察行为后，编辑项目 spec 使其与实际一致。不创建 change 目录、提案、任务清单、增量或归档；不保留过时内容。
3. **只写真实、可观察的行为。** spec 与代码冲突且无法判断意图时，询问用户。
4. **工作方式变化时同步更新。** 改布局、命名、格式或义务时，编辑 workflow spec 与 AGENTS.md 的 `## Spec-driven development` 段落，不要引入归档。
5. **服从项目自己的规则。** 项目内的 workflow spec 可能更具体，以它为准；本指南只是初始化基线。
6. **spec 变大时拆成索引 + 分片。** 单份 `spec.md` 超过约 300 行时改成「索引 + `requirements/` 分片」；没超过就保持单文件。

没有规定步骤顺序：阅读、实现、写 spec 的先后由任务决定；只有上面的义务是必须的。

## Bootstrap

仅在文件缺失时执行。项目名取 `package.json` 的 `name`（去掉 `@scope/`），否则取仓库目录名，使用小写 kebab-case。布局：

```text
.spec-driven-dev/
  spec-workflow/spec.md
  dsh-git-sidepanel/spec.md             # 默认单文件；变大后作为索引
  dsh-git-sidepanel/requirements/*.md   # 可选：按需求拆分后的分片
```

从本 skill 的 base directory 读取模板并写入对应位置：

- `templates/spec-workflow.md` → `.spec-driven-dev/spec-workflow/spec.md`（替换模板里的占位项目名）
- `templates/project-spec.md` → `.spec-driven-dev/dsh-git-sidepanel/spec.md`（替换标题与 Purpose）
- `templates/agents-block.md` → 项目根 `AGENTS.md`（替换模板里的占位项目名；用 `## Spec-driven development` 标题定位，只保留一份，不加 HTML 注释标记）

没有工具或命令可依赖，用普通文件读写完成。已有的 spec 不要覆盖：先读，再按第 2 条直接维护。

## 规模：单文件还是索引 + 分片

默认所有需求写在一份 `spec.md` 里，它更好读、也更好一次看完。当它超过约 300 行（约 20 KB），或需求已经多到难以快速定位时，改成分布式结构：

```text
.spec-driven-dev/dsh-git-sidepanel/
  spec.md                       # 只做索引
  requirements/<kebab-名称>.md  # 每条需求一个文件
```

`spec.md` 只保留项目标题、`## Purpose` 和需求索引：

```markdown
## Requirements

- [登录限流](requirements/login-rate-limit.md) — 同一账号每分钟最多 5 次失败登录。
```

每个分片就是内联时的那一段，标题层级不变，方便整体搬来搬去：

```markdown
### Requirement: 登录限流

同一账号每分钟最多 5 次失败登录。

#### Scenario: 连续失败

- **WHEN** 同一账号一分钟内第 6 次登录失败
- **THEN** 返回 429，不再校验密码
```

拆分只搬内容、不改语义：新增需求先写分片再补索引；删除需求时同时删分片和索引条目；改行为只动对应分片，索引里的那句承诺也跟着事实走。需求变少、分片合并后低于阈值时可以收回单文件。没有超过阈值就不要拆——目录多了，跨文件的一致性成本也跟着涨。

## SDD 背景知识

以下是词汇和参考，不是额外义务。项目规则仍以 `.spec-driven-dev/spec-workflow/spec.md` 为准。

### 一句话定义

Spec-driven development 指先写 spec、再让 AI 写代码，并让 spec 成为人和 AI 的共同事实来源。术语仍在演化；Thoughtworks 在 2025 年 11 月的 Technology Radar 中把它列为 **Assess**，并指出不同工具的实现差异很大。

### 三个层次

Birgitta Böckeler（Thoughtworks）区分了三种深度，实践时按项目需要选择，不必都做到：

| 层次 | 含义 | 典型做法 |
| --- | --- | --- |
| spec-first | 先写一份经过思考的 spec，再用于当前任务的 AI 开发 | 大多数 SDD 工具至少做到这一层 |
| spec-anchored | 任务完成后保留 spec，继续用它演进和维护该功能 | 本项目默认的 living spec 属于这一层 |
| spec-as-source | spec 成为主要源文件，人只改 spec，代码由 spec 生成 | Tessl 在探索；思路接近过去的 MDD |

### spec 是什么

- 结构化、行为导向、用自然语言写的工件（或一组工件），描述软件功能，指导 AI 编码。
- 与「上下文文件」不同：`AGENTS.md`、constitution、Kiro steering、产品与架构说明是所有任务共享的记忆库；spec 描述具体功能的行为。它可以是一次变更的 spec，也可以像本项目这样维护成一份项目级 living spec，但内容始终是可观察行为。
- 不是「更长的 prompt」，也不是实现设计：需求与实现分开；技术方案不必写进 spec，需要时放在设计文档或代码里。

### 常见工件与流程

不同工具形态不同，不要把某一种流程当成标准：

- **Kiro**：`requirements.md`（用户故事 + EARS 验收标准）→ `design.md` → `tasks.md`；另有 Design-First 和 Bugfix Spec 变体。EARS 的基本句式是 `WHEN <条件/事件> THE SYSTEM SHALL <预期行为>`，目的是让需求可测试、可追踪。
- **GitHub Spec Kit**：先为项目建 constitution（不可变原则），再按 feature 走 specify → plan → tasks → implement → converge；模板、checklist 和 `[NEEDS CLARIFICATION]` 标记用来暴露歧义。命令名随版本变化，不必照抄。
- **Tessl**：更激进，尝试让 spec 成为主要维护对象，代码从 spec 生成（spec-as-source），生成的代码会标记为不要手改。

多数工具的共同模式是 **先明确 WHAT/WHY，再决定 HOW，再把工作拆成可执行任务**；这是描述，不是本项目的强制步骤——本项目只强制「查阅 + 直接维护」，顺序自定。

### 写好 spec 的准则

1. **写行为，不写实现。** 需求描述用户或调用方能观察到的结果；技术栈、文件结构、类名不必写进 spec，放在设计文档或代码里。
2. **可测试。** 每条需求至少能被一个具体场景验证；场景可以只存在于验收或测试里，不强制写进 spec。EARS 的 WHEN/SHALL 或 Given-When-Then 都可以，关键是条件和结果可判定。
3. **暴露不确定。** 不知道就问，或用 `[NEEDS CLARIFICATION: ...]` 标出来；不要让 AI 猜一个看似合理的答案。
4. **小步迭代。** 按任务大小决定 spec 深度；小 bug 和探索性改动不需要 Kiro/Spec Kit 的完整三件套。直接改现有 living spec 里受影响的最小部分，再边做边补；只要行为变了，就在同一次改动里更新它。
5. **保持同步。** spec 是活文档：行为变了就改 spec，过时内容直接删改，不要留「已废弃」段落。这也是本项目直接维护项目 spec 的原因。
6. **只写有依据的需求。** 不要为「以后可能需要」加投机功能；每条需求都应能追溯到用户目标或约束。

### 常见失败模式

- **一刀切重流程**：对 3 分任务跑完整 requirements/design/tasks，审查成本超过收益（Böckeler 形容为「sledgehammer to crack a nut」）。
- **spec 过长、难评审**：大量重复的 Markdown 会让人宁愿直接看代码；Thoughtworks 提醒「为 AI 手写详细规则最终不可扩展」。单文件超过约 300 行就换成索引 + `requirements/` 分片，按需只读受影响的那条需求。
- **虚假的控制感**：写了模板和 checklist，agent 仍可能忽略指令或过度遵循某条原则；关键处要人工复核。
- **功能与技术的边界混乱**：过早把实现细节写进需求，或需求停留在无法测试的抽象层。
- **spec 漂移**：spec 与代码各说各话；没有「同一次改动里更新 spec」的纪律时，spec 很快变成历史文档。

### 灵活性

- 默认采用 spec-anchored 的轻量实现：项目 spec 放在 `.spec-driven-dev/dsh-git-sidepanel/spec.md`，是持续维护的 living spec，不追求 spec-as-source。
- 需要更重的流程（constitution、plan、tasks、归档）时，可以借鉴 Kiro/Spec Kit 的工件，但不要把那些工具的固定步骤强加给本项目。
