# Delivery: Browser Fallback Hardening

日期：2026-07-07

这份交付说明给后续智能体或开发者快速接手使用。它记录本轮小步完成了什么、为什么做、验证证据是什么，以及下一步应该沿哪个方向继续。

## 1. 本轮目标

继续把语言学习 MVP 从“能跑一条 happy path”推进到“关键学习闭环能经受真实浏览器交互和服务中断”的状态。

本轮聚焦：

- 真实浏览器 smoke 覆盖更多学习闭环交互。
- 验证 API 运行中断线后，前端能切到 `localStorage` fallback。
- 保持现有 API 合同、默认文件状态后端和前端 API-first 设计不变。

## 2. 已完成内容

### Browser Smoke 加固

文件：

```text
scripts/validate-language-browser.mjs
```

现在 headless Chrome smoke 会覆盖：

- 页面加载和 daily session path 点击。
- roleplay 提交并写入任务进度、表达记忆和反馈。
- 侧栏 compact progress 和完整进度视图打开/返回。
- session history 重新打开小结。
- 任务筛选：已完成、未完成。
- 手动完成任务、手动取消完成任务。
- 表达记忆详情和复现操作。
- 语音文本反馈和本地反馈持久化。
- 运行中关闭临时 API 服务，继续完成任务，并验证浏览器本地状态生效。
- 移动端视口布局无横向溢出。
- 英语/日语切换。

新增的 API 失效场景是：

```text
启动临时 API -> 页面完成正常 API 流程 -> 关闭临时 API -> 前端继续完成 en_station_buy_one_way_ticket -> 检查页面显示浏览器本地 -> 检查 localStorage 写入 progress/events/latest summary
```

成功输出现在包含：

```text
localStorage fallback checked
```

### 交接文档同步

文件：

```text
docs/design/prototype-notes.md
docs/design/next-agent-handoff.md
docs/design/README.md
```

同步点：

- `validate-language-browser` 已覆盖运行中 API 失效后的 `localStorage` fallback。
- 原先“API 失效 fallback 待覆盖”的下一步，改成“API 恢复后的本地离线编辑同步和冲突处理”。
- 浏览器 smoke 的最近验证输出加入 `localStorage fallback checked`。

## 3. 验证证据

已运行：

```bash
npm --script-shell=/bin/zsh run validate:language-system
```

通过结果包括：

```text
schema ok - 21 tables validated
seed map ok - 11 collections mapped into 12 tables (227 rows validated)
sqlite seed ok - 21 tables created, 227 content rows loaded, 9 learning-state writes checked
9 prototype validation checks passed
12 API validation checks passed
sqlite state ok - snapshot and repository backends persisted API state, daily packs, ability evidence, and progress summaries
browser smoke ok - page loaded, roleplay submitted, progress insight rendered, full progress view rendered, session history reopened, task filters checked, task completion toggled, memory reviewed, speech checked, localStorage fallback checked, mobile layout checked, language switch rendered
3 OpenAI roleplay provider validation checks passed
```

## 4. 当前系统判断

当前系统已经形成一个可本地验证的 MVP 闭环：

```text
scenario task -> roleplay -> task progress -> expression memory -> due review -> progress explanation -> local fallback
```

这不是生产系统，但已经不是单页 demo。它有：

- 结构化内容和 seed/schema 映射。
- 本地 API 和文件状态默认后端。
- SQLite snapshot/repository 验证路径。
- roleplay provider 边界。
- OpenAI provider mock 验证。
- 浏览器真实交互 smoke。
- API 运行中断线后的浏览器本地 fallback 验证。

## 5. 重要边界

- 默认状态后端仍是文件状态；`.runtime/` 是本地状态，不应提交。
- `server_rule_based` 只是本地可验证 fallback provider，不是真实 AI。
- OpenAI provider 必须显式配置 `OPENAI_ROLEPLAY_MODEL` 或 `OPENAI_MODEL`，没有硬编码模型默认值。
- 不要改动 `/api/state` 合同，除非明确做状态协议升级。
- 前端应继续保持 API-first + `localStorage` fallback。
- 暂时不要重构原始 React Native / IELTS legacy app，当前语言学习成果集中在 `language-learning-*`、`data/language-learning/`、`scripts/validate-language-*` 和 `docs/design/`。

## 6. 下一步方向

推荐下一步按优先级：

1. 配置真实 `OPENAI_API_KEY` 和显式 `OPENAI_ROLEPLAY_MODEL`，运行 `smoke:openai-roleplay-e2e`。
2. 增加 API 恢复后的本地离线编辑同步和冲突处理验证。
3. 继续加深 progress analytics：长周期趋势、能力维度变化曲线、跨 session 对比。
4. 改进 daily pack 推荐：结合表达强度、学习间隔、最近错误和用户目标。
5. 后续再考虑账号、多设备同步、真实音频上传和深度发音评分。

接手时建议先跑：

```bash
npm --script-shell=/bin/zsh run validate:language-system
```

如果有真实 OpenAI 配置，再跑：

```bash
OPENAI_API_KEY=<secret> \
OPENAI_ROLEPLAY_MODEL=<model> \
npm --script-shell=/bin/zsh run smoke:openai-roleplay-e2e
```
