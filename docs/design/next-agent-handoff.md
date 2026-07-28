# Next Agent Handoff

更新时间：2026-07-15

这份文档给后续模型或开发者接手使用。目标是让接手者不用翻完整聊天记录，也能知道当前语言学习 MVP 已经做到哪里、怎么运行验证、哪些边界不能误判、下一步应该怎么继续。

最新交付说明：

```text
docs/design/delivery-2026-07-15-adaptive-mastery.md
docs/design/delivery-2026-07-15-interactive-practice.md
docs/design/delivery-2026-07-15-en-a1-promotion.md
```

## 1. 项目方向

当前项目已经从原始 IELTS speaking 工具，转向一个更通用的英语和日语场景式语言学习系统。

核心学习思路：

- 用真实情景组织学习，而不是单纯背题或背词。
- 围绕“遇见 -> 理解 -> 模仿 -> 替换 -> 使用 -> 反馈 -> 再次重逢”的自然循环设计。
- 内容由结构化语料驱动，AI 后续作为可替换的角色扮演和反馈适配器。
- 当前优先做可本地运行、可验证、可继续替换真实服务的 MVP 闭环。

## 2. 当前已完成

### 原型前端

入口文件：

```text
language-learning-prototype.html
language-learning-prototype.js
language-learning-prototype.css
language-learning-engine.js
language-learning-practice-engine.js
```

已支持：

- 英语和日语切换。
- 今日学习包生成。
- 学习者可见的今日路径：复现热身、理解要点、主动替换、多轮实战。
- 推荐、全部、未完成、已完成、复现关联任务筛选。
- 场景、对话、表达、练习活动展示；完整对话在理解题通过前保持隐藏。
- 四步有状态练习：理解大意、主动替换、听说模仿、3–5 轮 Roleplay。
- Roleplay 在前三步达标后解锁，支持逐级提示、纠错重试和自动任务完成。
- 同任务历史事件会生成掌握分、趋势和推荐支架；新练习按证据调整初始提示，失败后自动增加一级支架。
- 专注练习区与完整进度视图会区分独立成功和高提示成功，自动调整单独记录为 `practice_support_adjusted`。
- 文件状态后端会串行处理写请求并通过临时文件原子替换，避免 Roleplay POST 与状态 PUT 并发时出现半写 JSON。
- session summary 内支持跨场景迁移练习。
- session summary 和最近小结列表。
- 表达记忆状态、到期复现队列、表达详情、表达复现操作。
- 学习事件日志。
- 学习状态侧栏已接入 `/api/progress`，展示下一步建议、最近趋势、错因主题或能力证据；API 不可用时从浏览器本地状态推导 fallback 摘要。
- 侧栏可打开完整进度视图，在主工作区展示学习概览、最近趋势、能力证据、错因主题，并在右侧解释下一步和记忆压力。
- API 优先、本地 `localStorage` fallback。
- roleplay 反馈入口，已通过 provider 边界支持外部 HTTP provider 和 rule-based fallback。
- roleplay 完成后会写入任务进度、表达记忆，并能进入到期复现队列。
- 跟读与 Roleplay 浏览器语音输入，语音不可用时保留文本检查回退。
- 练习状态保存在 `scenario_language_coach_practice_v1`；尝试、提示、逐轮结果和迁移结果进入学习事件流。

### 内容与数据产物

主内容包：

```text
data/language-learning/seed-content-v1.json
```

当前内容规模：

```text
2 languages
4 domains
10 scenarios
14 tasks
14 dialogues
38 expressions
20 grammar points
74 vocabulary items
4 pronunciation points
28 practice activities
15 re-encounter links
```

分级语料候选池：

```text
data/language-learning/corpus/source-manifest-v1.json
data/language-learning/corpus/graded-lexicon-v1.json
data/language-learning/corpus/expression-candidates-v1.json
data/language-learning/corpus/coverage-report-v1.json
```

当前候选规模：

```text
4643 lexical items: A1 1199, A2 1444, N5 799, N4 1201
500 expression candidates: 125 per level
117022 Tatoeba/ManyThings aligned sentence pairs processed
```

来源为 CEFR-J、NGSL、JMdict 和 Tatoeba/ManyThings。日语等级是明确标注的内部 N5/N4 估计，不是官方 JLPT 清单；表达必须经过人工审核后才能进入主 seed。完整流程见 `docs/design/language-corpus-pipeline.md`。

内容 promotion 流程：

```text
data/language-learning/promotion/scenario-rules-v1.json
data/language-learning/promotion/en-a1-candidate-queue-v1.json
data/language-learning/promotion/en-a1-reviewed-v1.json
data/language-learning/promotion/en-a1-promotion-report-v1.json
```

首批英语 A1 已批准并写入 53 个词汇、8 个表达和 8 条复现关系。五个英语场景均达到至少 15 个 A1 词汇、8 个 A1 表达。`validate:content-promotion` 会验证来源、审核状态、候选队列、表达教学字段、复现链接和场景覆盖。完整流程见 `docs/design/content-promotion-pipeline.md`。

已生成的后端准备产物：

```text
data/language-learning/schema-v1.sql
data/language-learning/seed-content-v1.sql
data/language-learning/static-api-content-v1.json
```

说明：

- `schema-v1.sql` 是 SQLite 风格 schema 草案。
- `seed-content-v1.sql` 是由 seed JSON 确定性生成的 insert SQL。
- `static-api-content-v1.json` 是按 schema 表结构展开的静态 API mock。
- `practice_activities` 已补进 schema，并纳入 seed-to-schema 验证。

### 本地 API

API 服务文件：

```text
scripts/language-learning-api.mjs
scripts/openai-roleplay-provider.mjs
```

启动命令：

```bash
npm --script-shell=/bin/zsh run start:language-api
```

可选 OpenAI roleplay provider：

```bash
OPENAI_API_KEY=<secret> \
OPENAI_ROLEPLAY_MODEL=<model> \
npm --script-shell=/bin/zsh run start:openai-roleplay-provider
```

然后用环境变量把主 API 指向 provider：

```bash
LANGUAGE_LEARNING_ROLEPLAY_PROVIDER=http \
LANGUAGE_LEARNING_ROLEPLAY_ENDPOINT=http://127.0.0.1:8024/roleplay \
npm --script-shell=/bin/zsh run start:language-api
```

默认地址：

```text
http://127.0.0.1:8022/language-learning-prototype.html
```

本地状态文件：

```text
.runtime/language-learning-state-v1.json
```

可选 SQLite 状态文件：

```text
.runtime/language-learning-state-v1.sqlite
```

`.runtime/` 已加入 `.gitignore`。这是本地学习进度，不应提交。

已实现 API：

```text
GET  /api/health
GET  /api/content
GET  /api/tables
GET  /api/state
PUT  /api/state
POST /api/state/reset
GET  /api/progress?language=en
GET  /api/daily-pack?language=en&minutes=18
POST /api/tasks/:taskId/complete
POST /api/roleplay
POST /api/expression-review
POST /api/speech/check
```

重要边界：

- 当前默认 roleplay provider 是 `server_rule_based`，不是付费或真实大模型 AI。
- `/api/roleplay` 已抽成 provider 边界，合同版本是 `roleplay_feedback_v1`。
- 可通过 `LANGUAGE_LEARNING_ROLEPLAY_PROVIDER=http`、`LANGUAGE_LEARNING_ROLEPLAY_ENDPOINT`、`LANGUAGE_LEARNING_ROLEPLAY_API_KEY` 接外部 HTTP AI provider；API key 只在服务端使用。
- 外部 provider 失败时会回退到 `server_rule_based`，并在结果里返回 `providerFallbackFrom`。
- `scripts/openai-roleplay-provider.mjs` 是一个 OpenAI Responses API provider endpoint；没有 `OPENAI_API_KEY` 或显式模型名时会 503，不会调用外部模型。
- 当前 speech provider 是 `browser_speech_api_transcript`，依赖浏览器 Web Speech API 或手动文本，不上传原始音频。
- 当前默认持久化是文件状态。也可以通过 `LANGUAGE_LEARNING_STATE_BACKEND=sqlite` 启用 SQLite snapshot 状态后端，或通过 `LANGUAGE_LEARNING_STATE_BACKEND=sqlite_repository` 启用表驱动 repository 状态后端。两者都保持现有 `/api/state` 合同不变；`sqlite_repository` 已把任务进度、表达记忆、学习事件、session summary、roleplay session、生成过的 daily pack recommendation 和派生 ability evidence 写入业务表。`GET /api/progress` 会在不改变 `/api/state` 的前提下返回任务完成、表达记忆、能力证据、日期级 timeline、错因主题、最近活动和 next action 摘要。

### 验证脚本

关键脚本：

```text
scripts/validate-language-schema.mjs
scripts/validate-language-seed-map.mjs
scripts/validate-language-sqlite.py
scripts/validate-language-state-sqlite.mjs
scripts/validate-language-prototype.mjs
scripts/validate-language-api.mjs
scripts/validate-language-browser.mjs
scripts/validate-openai-roleplay-provider.mjs
scripts/smoke-openai-roleplay-e2e.mjs
```

package scripts：

```bash
npm --script-shell=/bin/zsh run build:language-seed
npm --script-shell=/bin/zsh run validate:language-schema
npm --script-shell=/bin/zsh run validate:language-seed-map
npm --script-shell=/bin/zsh run validate:language-sqlite
npm --script-shell=/bin/zsh run validate:language-state-sqlite
npm --script-shell=/bin/zsh run validate:language-prototype
npm --script-shell=/bin/zsh run validate:language-api
npm --script-shell=/bin/zsh run validate:language-browser
npm --script-shell=/bin/zsh run validate:language-system
npm --script-shell=/bin/zsh run validate:openai-roleplay-provider
npm --script-shell=/bin/zsh run smoke:openai-roleplay-e2e
```

HTTP smoke test：

```bash
npm --script-shell=/bin/zsh run validate:language-prototype -- --http http://127.0.0.1:8022
```

真实 OpenAI provider 端到端 smoke test：

```bash
OPENAI_API_KEY=<secret> \
OPENAI_ROLEPLAY_MODEL=<model> \
npm --script-shell=/bin/zsh run smoke:openai-roleplay-e2e
```

这个 smoke 会临时启动 OpenAI provider 和主语言学习 API，提交一次 `en_coffee_order_iced_latte` roleplay，并验证真实 provider 返回后能写入任务进度、表达记忆和 due review。没有 `OPENAI_API_KEY` 或显式模型名时会输出 `skipped`，不会调用外部模型。

最近一次验证结果：

```text
schema ok - 21 tables validated
seed map ok - 11 collections mapped into 12 tables (296 rows validated)
language corpus ok - 4643 lexical items, 500 expression candidates, 117022 aligned sentences checked
content promotion validated - 53 vocabulary, 8 expressions, 8 re-encounter links; all five English scenarios meet coverage floors
sqlite seed ok - 21 tables created, 296 content rows loaded, 9 learning-state writes checked
10 prototype validation checks passed
13 API validation checks passed
sqlite state ok - snapshot and repository backends persisted API state, daily packs, ability evidence, and progress summaries
browser smoke ok - page loaded, roleplay submitted, progress insight rendered, full progress view rendered, session history reopened, task filters checked, task completion toggled, memory reviewed, speech checked, localStorage fallback checked, mobile layout checked, language switch rendered
3 OpenAI roleplay provider validation checks passed
10 HTTP validation checks passed
```

## 3. 当前架构简图

```text
seed-content-v1.json
  -> validate-language-seed-map.mjs
    -> seed-content-v1.sql
    -> static-api-content-v1.json

schema-v1.sql + seed-content-v1.sql
  -> validate-language-sqlite.py
    -> temporary SQLite database
    -> validates content rows, foreign keys, JSON columns, indexes, and learning-state writes

LANGUAGE_LEARNING_STATE_BACKEND=sqlite
  -> language-learning-api.mjs
    -> optional SQLite runtime snapshot store
    -> validate-language-state-sqlite.mjs verifies restart persistence

LANGUAGE_LEARNING_STATE_BACKEND=sqlite_repository
  -> language-learning-api.mjs
  -> table-backed state repository over schema-v1.sql
  -> persists task progress, expression memory, events, summaries, roleplay sessions, generated daily packs, and derived ability evidence

language-learning-engine.js
  -> daily pack
  -> memory scheduling
  -> rule-based roleplay evaluation

language-learning-api.mjs
  -> serves static prototype
  -> exposes content/state/pack/roleplay/speech APIs
  -> calls roleplay provider through roleplay_feedback_v1
  -> persists local user state to file by default, SQLite snapshot, or SQLite repository when configured

openai-roleplay-provider.mjs
  -> optional OpenAI Responses API provider endpoint
  -> requires OPENAI_API_KEY plus explicit OPENAI_ROLEPLAY_MODEL or OPENAI_MODEL
  -> returns roleplay_feedback_v1, validated with mock fetch

smoke-openai-roleplay-e2e.mjs
  -> optional real-provider smoke when OPENAI_API_KEY and model are configured
  -> starts temporary provider/API servers and uses temporary state
  -> verifies roleplay completion, expression memory, and due review

language-learning-prototype.js
  -> loads API when available
  -> falls back to seed JSON + localStorage when API is unavailable
  -> renders compact and full progress views from /api/progress with local fallback

validate-language-browser.mjs
  -> starts temporary language API and headless Chrome
  -> verifies real page load, session path click, roleplay submit, compact and full progress rendering, session history reopening, task filters, task completion toggles, expression memory review, speech text feedback, runtime API outage with localStorage fallback, mobile layout, and language switch
  -> skips safely if Chrome is unavailable; set CHROME_PATH to override
```

## 4. 接手时建议先做什么

建议新模型先执行：

```bash
npm --script-shell=/bin/zsh run validate:language-system
```

如果本机配置了真实 OpenAI key 和显式模型名，再额外执行：

```bash
OPENAI_API_KEY=<secret> \
OPENAI_ROLEPLAY_MODEL=<model> \
npm --script-shell=/bin/zsh run smoke:openai-roleplay-e2e
```

然后启动本地服务：

```bash
npm --script-shell=/bin/zsh run start:language-api
```

打开：

```text
http://127.0.0.1:8022/language-learning-prototype.html
```

如果端口被占用，可以直接运行：

```bash
node scripts/language-learning-api.mjs --port 8023
```

然后用对应端口做 HTTP 验证。

## 5. 还有待完善

### 高优先级

1. 用真实 key/model 跑 OpenAI roleplay 端到端 smoke test。

当前 `/api/roleplay` 已经有 provider 边界和 `roleplay_feedback_v1` 输入输出合同，`scripts/openai-roleplay-provider.mjs` 也已经实现了 OpenAI Responses API provider endpoint。现在可用 `scripts/smoke-openai-roleplay-e2e.mjs` 做真实端到端验收：

```bash
OPENAI_API_KEY=<secret>
OPENAI_ROLEPLAY_MODEL=<model>
npm --script-shell=/bin/zsh run smoke:openai-roleplay-e2e
```

API key 必须只放服务端，不能写进前端。这个 smoke 使用临时状态文件，不会污染 `.runtime/`。没有 key 或模型名时会安全跳过；provider 服务本身没有 key 或模型名时会显式失败，主 API 仍可 fallback 到 `server_rule_based`。

2. 继续加深 SQLite repository 状态后端。

当前 `.runtime/language-learning-state-v1.json` 仍是默认本地状态；`LANGUAGE_LEARNING_STATE_BACKEND=sqlite` 可以把当前 `/api/state` runtime snapshot 写入 SQLite；`LANGUAGE_LEARNING_STATE_BACKEND=sqlite_repository` 已经可以把核心状态拆进业务表，并由 `scripts/validate-language-state-sqlite.mjs` 验证重启后可读回。`scripts/validate-language-state-sqlite.mjs` 也已经会触发 `/api/daily-pack` 并检查 `daily_packs` 表，同时检查从 progress、roleplay feedback 和 expression memory 派生出的 `ability_evidence`，并验证 `/api/progress` 能从 snapshot 和 repository 两种 SQLite 后端返回日期级 timeline 和错因主题。`scripts/validate-language-sqlite.py` 证明当前 schema 和 seed SQL 可以真实装入临时 SQLite，并能写入用户、能力证据、任务进度、表达记忆、daily pack、学习事件、session summary 和 roleplay session。下一步可以用：

```text
data/language-learning/schema-v1.sql
data/language-learning/seed-content-v1.sql
```

继续把更长周期的趋势对比、按能力维度的变化曲线和跨 session 对比接进 progress 层，同时保持现有 API 响应合同。当前侧栏 compact progress insight 和完整进度视图已经共用 `/api/progress` 摘要形状，可作为后续趋势分析的信息架构基础。

3. 继续扩展前端真实交互测试。

当前 `scripts/validate-language-browser.mjs` 已经用 headless Chrome 覆盖真实页面加载、路径点击、roleplay 提交、compact/full progress 渲染、session history 重新打开小结、任务筛选切换、完成/取消完成、表达记忆详情/复现、语音文本反馈、运行中 API 失效后的 localStorage fallback、移动端视口布局和英语/日语切换。后续建议继续扩展：

- API 恢复后的本地离线编辑同步和冲突处理路径。

### 中优先级

4. 改进推荐算法。

当前 daily pack 规则比较简单，主要按未完成任务和到期表达排序。后续可以引入：

- 表达强度。
- 学习间隔。
- 场景难度。
- 用户目标。
- 最近错误。
- 语言维度，比如英语重音节奏、日语敬体/普通体。

5. 扩展内容 authoring pipeline。

当前 seed 内容手写维护。后续可以做：

- 内容 lint。
- schema-aware authoring template。
- 批量导入 CSV/Markdown。
- 内容版本管理。
- 内容覆盖报表。

6. 增加真实语音能力。

当前语音是浏览器识别文本 + 规则提示。后续可以加入：

- 原始音频录制。
- 音频上传。
- ASR。
- 发音评分。
- 音素、重音、节奏、语调反馈。

### 低优先级或生产化阶段

7. 用户账号和多设备同步。

当前只有 anonymous local user。生产化需要：

- auth。
- user profile。
- device sync。
- 数据删除和导出。

8. 部署和安全。

生产部署前需要：

- server-side secret management。
- CORS 收紧。
- rate limit。
- request size limit。
- logging 和 monitoring。
- user data privacy policy。

## 6. 接手注意事项

- 不要重构原始 React Native / IELTS app，除非明确要把新语言学习系统迁过去。当前成果主要在 `language-learning-*`、`data/language-learning/`、`scripts/validate-language-*` 和 `docs/design/`。
- 不要把 `server_rule_based` 描述成真实 AI。它只是本地可验证 fallback provider。
- 外部 AI provider 必须遵守 `roleplay_feedback_v1`，不要把 seed/content 的内部 raw 对象透传给 provider。
- OpenAI provider 没有 hard-coded model default，必须显式配置 `OPENAI_ROLEPLAY_MODEL` 或 `OPENAI_MODEL`。
- 不要把 `.runtime/` 提交。它是本地用户状态。
- `sqlite_repository` 已经是表驱动状态后端，但仍是本地 MVP repository，不要把它说成完整生产数据库。
- 改 `seed-content-v1.json` 后，要运行 `npm run build:language-seed` 重新生成 SQL 和 static API mock。
- 改内容结构后，要同步更新 schema、seed-map validator、prototype validator 和 API validator。
- 改前端状态逻辑时，要保持 API-first + localStorage fallback，除非明确决定移除静态模式。
- 任何后续改动至少跑：

```bash
npm --script-shell=/bin/zsh run validate:language-system
```

## 7. 推荐下一步路线

互动练习状态机和服务端 adapter 边界已经打稳。下一步推荐：

1. 用真实对话 provider 驱动逐轮 Roleplay，同时保持当前状态机、支架等级和事件合同。
2. 使用跨日、跨 session 数据校准当前掌握度启发式。
3. 为 shadowing 增加真实音频上传、时间对齐和发音维度反馈。
4. 扩充英语 A2 和日语 N5/N4，并验证 API 恢复后的离线同步与事件冲突合并。

这样继续保持“本地可验证”，同时把真实 AI 接入风险限制在一个清晰边界内。
