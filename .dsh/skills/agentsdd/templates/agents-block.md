## Spec-driven development

本项目用 `.spec-driven-dev/` 记录工作约定和当前行为：

- `.spec-driven-dev/spec-workflow/spec.md` — 怎么工作；改动行为前必须读。
- `.spec-driven-dev/<项目>/spec.md` — 本项目当前的可观察行为。大项目的可能会很长，善用查找与过滤。

**MUST** 在改动可观察行为前阅读这两份 spec，并在同一次改动中直接维护项目 spec，使其保持真实。
**MUST** 工作方式变化时同步更新 workflow spec 和本段落。
不要强制 change 目录、提案、任务清单、增量或归档；不要求固定步骤顺序，但是最终保留的只有 spec 文档。
