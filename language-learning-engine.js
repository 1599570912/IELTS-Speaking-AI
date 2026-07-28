(function () {
  function buildIndex(content) {
    return {
      scenarios: byId(content.scenarios),
      dialoguesByTask: byField(content.dialogues, 'task_id'),
      activitiesByTask: groupBy(content.practice_activities, 'task_id'),
      expressions: byId(content.expressions),
      grammar: byId(content.grammar_points)
    };
  }

  function generateDailyPack(options) {
    const { content, language, minutes, progress, memory = {}, today = new Date() } = options;
    const index = buildIndex(content);
    const dueReviews = buildReviewQueue({ content, language, memory, today });
    const tasks = content.tasks
      .filter((task) => index.scenarios[task.scenario_id]?.language === language)
      .map((task) => ({
        task,
        scenario: index.scenarios[task.scenario_id],
        dialogue: index.dialoguesByTask[task.id],
        activities: index.activitiesByTask[task.id] || [],
        completed: Boolean(progress[task.id])
      }));

    const dueFirst = [...tasks].sort((a, b) => Number(a.completed) - Number(b.completed));
    const itemCount = minutes <= 10 ? 2 : minutes >= 25 ? 4 : 3;

    return {
      estimatedMinutes: minutes,
      reviews: dueReviews.slice(0, minutes <= 10 ? 2 : 4),
      items: dueFirst.slice(0, itemCount),
      reason: dueReviews.length
        ? '先复现到期表达，再安排未完成场景。'
        : '优先安排未完成任务，并让高频表达在相近场景中复现。'
    };
  }

  function updateMemoryForTask(options) {
    const { memory = {}, task, content, completedAt = new Date(), success = true } = options;
    const nextMemory = { ...memory };
    const date = toDate(completedAt);

    for (const expressionId of task.reuse_targets || []) {
      const expression = content.expressions.find((item) => item.id === expressionId);
      if (!expression) continue;

      nextMemory[expressionId] = updateMemoryItem({
        previous: nextMemory[expressionId],
        expression,
        date,
        success,
        lastTaskId: task.id,
        source: {
          kind: 'task_completed',
          taskId: task.id
        }
      });
    }

    return nextMemory;
  }

  function updateMemoryForExpression(options) {
    const { memory = {}, expressionId, content, reviewedAt = new Date(), success = true } = options;
    const expression = content.expressions.find((item) => item.id === expressionId);
    if (!expression) return { ...memory };

    return {
      ...memory,
      [expressionId]: updateMemoryItem({
        previous: memory[expressionId],
        expression,
        date: toDate(reviewedAt),
        success,
        lastTaskId: memory[expressionId]?.lastTaskId || null,
        source: {
          kind: 'expression_review',
          taskId: memory[expressionId]?.lastTaskId || null
        }
      })
    };
  }

  function updateMemoryItem(options) {
    const { previous, expression, date, success, lastTaskId, source } = options;
    const base = previous || {
      expressionId: expression.id,
      status: 'new',
      strength: 0,
      successCount: 0,
      failureCount: 0,
      lastSeenAt: null,
      nextDueAt: null,
      lastTaskId: null,
      history: []
    };
    const successCount = success ? base.successCount + 1 : base.successCount;
    const failureCount = success ? base.failureCount : base.failureCount + 1;
    const strength = Math.max(0, Math.min(1, base.strength + (success ? 0.28 : -0.18)));
    const history = (Array.isArray(base.history) ? base.history : []).concat({
      kind: source?.kind || 'memory_update',
      success,
      createdAt: date.toISOString(),
      taskId: source?.taskId || lastTaskId || null,
      expressionId: expression.id
    }).slice(-20);

    return {
      ...base,
      expressionId: expression.id,
      text: expression.text,
      translation: expression.translation,
      status: memoryStatus(successCount, failureCount, strength),
      strength: round(strength),
      successCount,
      failureCount,
      lastSeenAt: date.toISOString(),
      nextDueAt: addDays(date, nextIntervalDays(successCount, success)).toISOString(),
      lastTaskId,
      history
    };
  }

  function buildReviewQueue(options) {
    const { content, language, memory = {}, today = new Date() } = options;
    const index = buildIndex(content);
    const current = toDate(today);

    return Object.values(memory)
      .filter((item) => index.expressions[item.expressionId]?.language === language)
      .filter((item) => item.nextDueAt && toDate(item.nextDueAt) <= current)
      .map((item) => {
        const link = content.re_encounter_links.find((link) => link.expression_id === item.expressionId);
        const futureScenario = link?.future_scenario_ids
          ?.map((id) => index.scenarios[id])
          .find((scenario) => scenario?.language === language);

        return {
          ...item,
          expression: index.expressions[item.expressionId],
          futureScenario,
          reason: futureScenario
            ? `这个表达会在「${futureScenario.title}」里再次出现。`
            : '这个表达已到复现时间。'
        };
      })
      .sort((a, b) => toDate(a.nextDueAt) - toDate(b.nextDueAt));
  }

  function nextIntervalDays(successCount, success) {
    if (!success) return 1;
    if (successCount <= 1) return 1;
    if (successCount === 2) return 3;
    if (successCount === 3) return 7;
    return 21;
  }

  function memoryStatus(successCount, failureCount, strength) {
    if (failureCount > successCount) return 'needs_support';
    if (successCount >= 4 && strength >= 0.8) return 'stable';
    if (successCount >= 2) return 'reviewing';
    return 'learning';
  }

  function evaluateRoleplay(options) {
    const { task, activities, expressions, response } = options;
    const cleanResponse = normalize(response);
    const roleplay = activities.find((activity) => activity.type === 'roleplay');

    if (!cleanResponse) {
      return {
        taskCompleted: false,
        successes: [],
        corrections: ['先写一句你会在这个场景里说的话。'],
        betterVersion: roleplay?.expected_output || '',
        nextAction: '可以先照着关键表达替换一个词，再做自由输出。'
      };
    }

    const matched = expressions.filter((expression) => expressionMatches(expression, cleanResponse));
    const missing = expressions.filter((expression) => !matched.includes(expression));
    const taskCompleted = matched.length > 0 && cleanResponse.length >= 8;

    return {
      taskCompleted,
      successes: matched.length
        ? matched.map((expression) => `你用到了「${expression.text}」这个表达。`)
        : ['你已经尝试用目标语言完成这个场景。'],
      corrections: missing.slice(0, 2).map((expression) => `可以尝试加入「${expression.text}」。`),
      betterVersion: roleplay?.expected_output || expressions[0]?.example_variations?.[0] || '',
      nextAction: taskCompleted
        ? '下次系统会把这些表达放进另一个场景里复现。'
        : '先完成一个关键表达，再进入更自由的对话。'
    };
  }

  function expressionMatches(expression, cleanResponse) {
    const samples = [expression.text].concat(expression.example_variations || []);
    return samples.some((sample) => {
      const parts = normalize(sample)
        .split(/\{[^}]+\}/)
        .map((part) => part.trim())
        .filter((part) => part.length >= 2);

      if (!parts.length) {
        return cleanResponse.includes(normalize(sample));
      }
      return parts.some((part) => cleanResponse.includes(part));
    });
  }

  function byId(items) {
    return Object.fromEntries(items.map((item) => [item.id, item]));
  }

  function byField(items, field) {
    return Object.fromEntries(items.map((item) => [item[field], item]));
  }

  function groupBy(items, field) {
    return items.reduce((groups, item) => {
      const key = item[field];
      groups[key] = groups[key] || [];
      groups[key].push(item);
      return groups;
    }, {});
  }

  function normalize(value) {
    return String(value || '')
      .toLowerCase()
      .replace(/[?.,!。！？、]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function toDate(value) {
    return value instanceof Date ? value : new Date(value);
  }

  function addDays(date, days) {
    const next = new Date(date);
    next.setDate(next.getDate() + days);
    return next;
  }

  function round(value) {
    return Math.round(value * 100) / 100;
  }

  window.ScenarioLearningEngine = {
    buildIndex,
    generateDailyPack,
    evaluateRoleplay,
    updateMemoryForTask,
    updateMemoryForExpression,
    buildReviewQueue
  };
})();
