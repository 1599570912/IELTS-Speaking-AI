# Content Promotion Pipeline

更新时间：2026-07-15

## 1. 目的

这条流水线把抓取生成的候选语料转成可审核、可验证、可幂等写入的正式课程内容。

```text
graded corpus
  -> scenario rules
  -> candidate queue
  -> reviewed batch
  -> quality gates
  -> seed-content-v1.json
  -> SQL/static API artifacts
```

未经审核的候选不会直接进入主 seed。

## 2. 文件

```text
data/language-learning/promotion/scenario-rules-v1.json
data/language-learning/promotion/en-a1-candidate-queue-v1.json
data/language-learning/promotion/en-a1-reviewed-v1.json
data/language-learning/promotion/en-a1-promotion-report-v1.json
scripts/build-content-promotion.mjs
scripts/apply-content-promotion.mjs
```

`scenario-rules-v1.json` 定义场景词汇、交际功能和表达标记。队列生成器对分级词库和表达候选评分；审核文件保存最终释义、插槽、例句、常见错误、来源和批准状态。

## 3. 使用

重建候选队列：

```bash
npm --script-shell=/bin/zsh run build:content-promotion
```

只验证审核批次，不修改 seed：

```bash
npm --script-shell=/bin/zsh run validate:content-promotion
```

应用批准批次：

```bash
npm --script-shell=/bin/zsh run apply:content-promotion
npm --script-shell=/bin/zsh run build:language-seed
```

应用脚本按 ID upsert，可重复运行。候选队列保留 `candidate_id`、分数、推荐原因和审核决定；已经进入 seed 的词项会标记为 `already_curated`。

## 4. 质量门槛

英语 A1 首批审核要求：

- 覆盖五个现有英语场景。
- 每个场景至少 15 个 A1 词汇。
- 每个场景至少 8 个 A1 表达。
- 外部词汇必须能追溯到分级候选 ID。
- 项目自编内容必须声明 `project_seed_v1` 来源。
- 每个新表达至少有 3 个例句、1 个常见错误、自然度说明和审核状态。
- 每个新表达必须有跨场景 `re_encounter_link`。
- 语料 coverage report 必须与当前 seed 同步，并覆盖全部正式词汇。

## 5. 当前英语 A1 结果

本批次批准：

```text
53 vocabulary items
8 reusable expressions
8 re-encounter links
```

应用后的场景覆盖：

```text
coffee shop: 15 vocabulary / 8 expressions
hotel check-in: 16 vocabulary / 9 expressions
station directions: 16 vocabulary / 9 expressions
pharmacy: 15 vocabulary / 9 expressions
restaurant: 15 vocabulary / 9 expressions
```

新增表达包括 `I'd like {item}, please.`、`How much is {item}?`、`Can I pay by card?`、`Excuse me.`、`What time is {event}?`、`Is there {place_or_service}?`、`For here or to go?` 和 `Turn {direction}.`。

## 6. 后续扩展

复制流程时应新增独立规则和审核批次，不要覆盖当前英语 A1 审核记录。推荐顺序是英语 A2、日语 N5、日语 N4。日语批次必须继续保留“内部等级估计、非官方 JLPT 清单”的披露。
