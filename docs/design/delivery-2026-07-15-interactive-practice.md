# Interactive Practice Delivery

更新时间：2026-07-15

## 目标

把静态“看内容 + 一次回答”的原型改成有状态的学习闭环，让任务完成由学习证据触发，而不是由学习者手动勾选。

## 已交付

每个英语和日语任务都会生成四步练习计划：

1. `gist`：完整对话先隐藏，学习者判断沟通目的；答对后揭晓对话。
2. `substitution`：主动回忆目标表达并替换细节；支持无提示、关键词、句型三级支架。
3. `shadowing`：播放范句，支持浏览器语音识别或文本回退检查。
4. `roleplay`：前三步通过后解锁，完成 3–5 轮对话；每轮可逐级增加提示。

Roleplay 最终反馈未达标时会进入纠错重试；达标后由现有 `/api/roleplay` 完成任务、更新表达记忆和 session summary。小结页增加跨场景迁移题，通过 `/api/expression-review` 更新表达记忆。

练习会在 `scenario_language_coach_practice_v1` 保存设备本地状态。细粒度证据继续写入现有事件流，主要事件包括：

```text
practice_attempted
practice_hint_used
practice_model_played
roleplay_turn_completed
practice_roleplay_mastered
correction_retry_required
correction_retry_started
correction_retry_completed
transfer_challenge_succeeded
transfer_challenge_needs_support
```

动作接口返回服务器状态时会合并尚未同步的本地事件，避免逐轮证据被旧的服务器快照覆盖。API 不可用时，四步练习和自动完成仍可通过 `localStorage` 继续。

## 主要文件

```text
language-learning-practice-engine.js
language-learning-prototype.html
language-learning-prototype.js
language-learning-prototype.css
scripts/validate-language-prototype.mjs
scripts/validate-language-browser.mjs
```

## 验证范围

浏览器 smoke 已覆盖：对话门控、理解题失败与成功、替换练习失败与成功、跟读文本回退、Roleplay 锁定与解锁、三轮对话、提示记录、自动完成、迁移失败与成功、练习状态持久化、API 中断后的完整互动流程、移动端无横向溢出、桌面/移动截图像素和日语派生练习。

完整回归命令：

```bash
npm --script-shell=/bin/zsh run validate:language-system
```

## 下一步

1. 把逐轮规则判断替换为真正的对话 provider，同时保持当前练习状态机和事件合同。
2. 为 shadowing 增加真实音频上传、时间对齐和发音维度反馈。
3. 用 `practice_attempted`、提示等级和重试次数生成掌握度趋势与自适应支架。
4. 验证 API 恢复后设备本地练习状态与服务器事件的冲突合并策略。
