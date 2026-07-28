# Delivery: English A1 Content Promotion

日期：2026-07-15

## 完成内容

- 新增按场景生成词汇和表达候选的 promotion 工具。
- 新增可审计的候选队列和批准批次。
- 新增批准内容的必填字段、来源、等级、例句、常见错误和复现关系验证。
- 批准并写入 53 个英语 A1 词汇、8 个表达和 8 条复现关系。
- 五个现有英语场景全部达到 15 个词汇、8 个表达的最低覆盖。
- `validate:content-promotion` 已纳入完整系统验证。

## 数据变化

```text
seed expressions: 30 -> 38
seed vocabulary: 21 -> 74
re-encounter links: 7 -> 15
seed SQL/static API rows: 227 -> 296
```

## 验证命令

```bash
npm --script-shell=/bin/zsh run validate:content-promotion
npm --script-shell=/bin/zsh run validate:language-corpus
npm --script-shell=/bin/zsh run validate:language-system
```

## 当前边界

- 本批只扩充词汇、表达及复现图，没有增加新场景或任务。
- promotion 是 JSON + CLI 审核流程，不是面向非技术内容编辑的可视化后台。
- 已批准表达使用人工编写的中文释义和教学说明；有语料候选时保留候选 ID，没有候选时标记为项目自编内容。
- 下一批应使用新的规则与审核文件处理英语 A2，不应改写本批审核记录。
