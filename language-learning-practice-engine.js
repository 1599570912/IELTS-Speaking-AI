(function () {
  const stepOrder = ['gist', 'substitution', 'shadowing', 'roleplay'];

  function createPlan({ item, content }) {
    const activities = item.activities || [];
    const expressions = (item.task.reuse_targets || [])
      .map((id) => content.expressions.find((expression) => expression.id === id))
      .filter(Boolean);
    const learnerLines = (item.dialogue.lines || []).filter((line) => line.speaker === 'learner');
    const gistActivity = activities.find((activity) => activity.type === 'listen_for_gist');
    const substitutionActivity = activities.find((activity) => activity.type === 'substitution');
    const shadowingActivity = activities.find((activity) => activity.type === 'shadowing');
    const roleplayActivity = activities.find((activity) => activity.type === 'roleplay');
    const substitutionTarget = stringOutput(substitutionActivity?.expected_output)
      || expressions[0]?.example_variations?.[0]
      || learnerLines[0]?.text
      || '';
    const shadowingTarget = stringOutput(shadowingActivity?.expected_output)
      || learnerLines.slice(0, 2).map((line) => line.text).join(' ')
      || substitutionTarget;

    return {
      taskId: item.task.id,
      steps: {
        gist: buildGist({ item, content, activity: gistActivity }),
        substitution: {
          id: substitutionActivity?.id || `${item.task.id}_derived_substitution`,
          type: 'substitution',
          prompt: substitutionActivity?.prompt || 'Use one target expression with a different detail.',
          target: substitutionTarget,
          pattern: expressions[0]?.text || substitutionTarget,
          keywords: keywords(substitutionTarget, item.scenario.language),
          examples: uniqueStrings(expressions.flatMap((expression) => expression.example_variations || [])).slice(0, 3),
          derived: !substitutionActivity
        },
        shadowing: {
          id: shadowingActivity?.id || `${item.task.id}_derived_shadowing`,
          type: 'shadowing',
          prompt: shadowingActivity?.prompt || 'Listen, repeat, and check the recognized text.',
          target: shadowingTarget,
          language: item.scenario.language,
          derived: !shadowingActivity
        },
        roleplay: {
          id: roleplayActivity?.id || `${item.task.id}_derived_roleplay`,
          type: 'roleplay',
          prompt: roleplayActivity?.prompt || item.task.goal,
          expectedOutput: stringOutput(roleplayActivity?.expected_output),
          turns: buildRoleplayTurns(item),
          derived: !roleplayActivity
        }
      }
    };
  }

  function createSession(plan, previous, evidence = emptyEvidence()) {
    if (previous?.taskId === plan.taskId && ['practice-session-v1', 'practice-session-v2'].includes(previous.version)) {
      previous.version = 'practice-session-v2';
      previous.adaptation = previous.adaptation || adaptationSnapshot(evidence);
      return previous;
    }
    const startedAt = new Date().toISOString();
    const baseSupport = recommendedSupport(evidence, 'substitution');
    return {
      version: 'practice-session-v2',
      taskId: plan.taskId,
      startedAt,
      currentStep: 'gist',
      actions: 0,
      hintsUsed: 0,
      steps: Object.fromEntries(stepOrder.map((step, index) => [step, {
        status: index === 0 ? 'ready' : 'locked',
        attempts: 0,
        success: false,
        response: '',
        feedback: '',
        startedAt: index === 0 ? startedAt : null,
        completedAt: null
      }])),
      support: {
        substitution: baseSupport,
        roleplay: [0, 1, 2].map((turnIndex) => recommendedSupport(evidence, 'roleplay', turnIndex))
      },
      adaptation: adaptationSnapshot(evidence),
      roleplay: {
        turnIndex: 0,
        responses: [],
        messages: [],
        needsRetry: false,
        retryCount: 0,
        finalFeedback: null
      },
      transfer: null
    };
  }

  function summarizePracticeEvidence(events, taskId) {
    const relevant = (events || []).filter((event) => event.metadata?.taskId === taskId);
    const attempts = relevant
      .filter((event) => ['practice_attempted', 'roleplay_turn_completed'].includes(event.type))
      .map((event) => ({
        activityType: event.type === 'roleplay_turn_completed' ? 'roleplay' : event.metadata.activityType,
        success: event.metadata.success === true,
        supportLevel: clampNumber(event.metadata.supportLevel, 0, 3, 0),
        createdAt: event.createdAt || ''
      }))
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
    const hintCount = relevant.filter((event) => event.type === 'practice_hint_used').length;
    const retryCount = relevant.filter((event) => event.type === 'correction_retry_required').length;
    const score = evidenceScore(attempts, hintCount, retryCount);
    const byStep = Object.fromEntries(stepOrder.map((step) => {
      const stepAttempts = attempts.filter((attempt) => attempt.activityType === step);
      return [step, {
        attempts: stepAttempts.length,
        score: evidenceScore(stepAttempts, 0, 0),
        recommendedSupport: supportFromScore(evidenceScore(stepAttempts, 0, 0), stepAttempts)
      }];
    }));
    const midpoint = Math.floor(attempts.length / 2);
    const trend = attempts.length >= 4
      ? Math.round((attemptQualityAverage(attempts.slice(midpoint)) - attemptQualityAverage(attempts.slice(0, midpoint))) * 100)
      : null;

    return {
      taskId,
      attempts: attempts.length,
      successes: attempts.filter((attempt) => attempt.success).length,
      independentSuccesses: attempts.filter((attempt) => attempt.success && attempt.supportLevel === 0).length,
      hintCount,
      retryCount,
      score,
      trend,
      recommendedSupport: supportFromScore(score, attempts),
      byStep
    };
  }

  function evidenceScore(attempts, hintCount = 0, retryCount = 0) {
    if (!attempts.length) return null;
    const hintPenalty = Math.min(0.12, (hintCount / attempts.length) * 0.08);
    const retryPenalty = Math.min(0.15, retryCount * 0.05);
    return Math.round(Math.max(0, attemptQualityAverage(attempts) - hintPenalty - retryPenalty) * 100);
  }

  function attemptQualityAverage(attempts) {
    if (!attempts.length) return 0;
    const total = attempts.reduce((sum, attempt) => {
      if (!attempt.success) return sum;
      return sum + Math.max(0.52, 1 - (attempt.supportLevel * 0.16));
    }, 0);
    return total / attempts.length;
  }

  function supportFromScore(score, attempts) {
    if (score == null || !attempts.length) return 1;
    const failureRate = attempts.filter((attempt) => !attempt.success).length / attempts.length;
    if (score >= 82 && failureRate <= 0.2) return 0;
    if (score < 58 || failureRate > 0.45) return 2;
    return 1;
  }

  function recommendedSupport(evidence, activityType, turnIndex = 0) {
    const stepEvidence = evidence?.byStep?.[activityType];
    const base = stepEvidence?.attempts >= 2
      ? stepEvidence.recommendedSupport
      : evidence?.recommendedSupport ?? 1;
    if (activityType !== 'roleplay') return clampNumber(base, 0, 2, 1);
    return clampNumber(base + (turnIndex === 0 ? 1 : turnIndex >= 2 ? -1 : 0), 0, 3, 1);
  }

  function supportReason(evidence) {
    if (!evidence?.attempts) return '首次练习，先从关键词支架开始。';
    if (evidence.recommendedSupport === 0) return '近期独立完成较稳定，本轮减少提示。';
    if (evidence.recommendedSupport === 2) return '近期失败或提示较多，本轮增加句型支架。';
    return '当前表现正在稳定，保留关键词支架。';
  }

  function adjustSupportAfterFailure(session, activityType) {
    let previousLevel;
    let nextLevel;
    if (activityType === 'substitution') {
      previousLevel = clampNumber(session.support.substitution, 0, 2, 1);
      nextLevel = Math.min(2, previousLevel + 1);
      session.support.substitution = nextLevel;
    } else if (activityType === 'roleplay') {
      previousLevel = clampNumber(
        session.roleplay.supportLevel ?? session.support.roleplay[Math.min(session.roleplay.turnIndex, 2)],
        0,
        3,
        1
      );
      nextLevel = Math.min(3, previousLevel + 1);
      session.roleplay.supportLevel = nextLevel;
    } else {
      return { changed: false, previousLevel: null, nextLevel: null };
    }
    if (nextLevel !== previousLevel) {
      session.adaptation = session.adaptation || adaptationSnapshot(emptyEvidence());
      session.adaptation.adjustments = (session.adaptation.adjustments || 0) + 1;
    }
    return { changed: nextLevel !== previousLevel, previousLevel, nextLevel };
  }

  function adaptationSnapshot(evidence) {
    return {
      masteryAtStart: evidence?.score ?? null,
      trendAtStart: evidence?.trend ?? null,
      evidenceCount: evidence?.attempts || 0,
      recommendedSupport: evidence?.recommendedSupport ?? 1,
      reason: supportReason(evidence),
      adjustments: 0
    };
  }

  function emptyEvidence() {
    return {
      attempts: 0,
      score: null,
      trend: null,
      recommendedSupport: 1,
      byStep: {}
    };
  }

  function clampNumber(value, minimum, maximum, fallback) {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.min(maximum, Math.max(minimum, number));
  }

  function buildGist({ item, content, activity }) {
    const correct = stringOutput(activity?.expected_output) || item.task.goal;
    const language = item.scenario.language;
    const distractors = activity
      ? content.practice_activities
        .filter((candidate) => candidate.type === 'listen_for_gist' && candidate.task_id !== item.task.id)
        .filter((candidate) => content.tasks.some((task) => (
          task.id === candidate.task_id
          && content.scenarios.find((scenario) => scenario.id === task.scenario_id)?.language === language
        )))
        .map((candidate) => stringOutput(candidate.expected_output))
      : content.tasks
        .filter((task) => task.id !== item.task.id)
        .filter((task) => content.scenarios.find((scenario) => scenario.id === task.scenario_id)?.language === language)
        .map((task) => task.goal);
    const options = rotate(
      uniqueStrings([correct, ...distractors]).slice(0, 3),
      stableNumber(item.task.id) % Math.max(1, Math.min(3, uniqueStrings([correct, ...distractors]).length))
    );
    return {
      id: activity?.id || `${item.task.id}_derived_gist`,
      type: 'gist',
      prompt: activity?.prompt || (language === 'ja' ? 'この場面で何をしますか。' : 'What is the learner trying to do?'),
      correct,
      options,
      derived: !activity
    };
  }

  function buildRoleplayTurns(item) {
    const lines = item.dialogue.lines || [];
    const turns = [];
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      if (line.speaker === 'learner') continue;
      const learnerLine = lines.slice(index + 1).find((candidate) => candidate.speaker === 'learner');
      if (!learnerLine) continue;
      turns.push({
        counterpart: line.text,
        expected: learnerLine.text,
        speaker: line.speaker,
        keywords: keywords(learnerLine.text, item.scenario.language),
        pattern: patternForExpected(learnerLine.text, item.task.reuse_targets || [])
      });
    }
    const fallback = item.scenario.language === 'ja'
      ? { counterpart: 'ほかにありますか。', expected: '大丈夫です。ありがとうございます。', speaker: item.scenario.counterpart_role, keywords: ['大丈夫', 'ありがとう'], pattern: '…です。ありがとうございます。' }
      : { counterpart: 'Anything else I can help with?', expected: "That's all, thank you.", speaker: item.scenario.counterpart_role, keywords: ['all', 'thank'], pattern: "That's all, …" };
    while (turns.length < 3) turns.push({ ...fallback });
    return turns.slice(0, 5);
  }

  function evaluateGist(step, response) {
    const success = normalize(response) === normalize(step.correct);
    return {
      success,
      feedback: success ? '理解正确，可以进入主动表达。' : `再看一次任务目标。正确方向是：${step.correct}`
    };
  }

  function evaluateProduction(step, response, threshold) {
    const score = similarity(response, step.target);
    const success = score >= threshold;
    return {
      success,
      score,
      feedback: success ? '表达基本准确。' : `再试一次，注意保留这个核心结构：${step.pattern || step.target}`
    };
  }

  function evaluateTurn(turn, response) {
    const score = similarity(response, turn.expected);
    const keywordHits = turn.keywords.filter((keyword) => normalize(response).includes(normalize(keyword))).length;
    const success = score >= 0.3 || keywordHits >= Math.min(2, turn.keywords.length) || normalize(response).length >= 8;
    return {
      success,
      score,
      keywordHits,
      feedback: success ? '对话继续。' : `先用这个句型推进任务：${turn.pattern || turn.expected}`
    };
  }

  function supportText(turn, level) {
    if (level >= 3) return turn.expected;
    if (level === 2) return turn.pattern || turn.expected;
    if (level === 1) return turn.keywords.join(' · ');
    return '';
  }

  function nextStep(step) {
    const index = stepOrder.indexOf(step);
    return index >= 0 ? stepOrder[index + 1] || null : null;
  }

  function allPrerequisitesMastered(session) {
    return ['gist', 'substitution', 'shadowing'].every((step) => session.steps[step]?.success);
  }

  function expressionMatches(expression, response) {
    const cleanResponse = normalize(response);
    return [expression.text, ...(expression.example_variations || [])].some((sample) => {
      const parts = String(sample || '')
        .split(/\{[^}]+\}/)
        .map(normalize)
        .filter((part) => part.length >= 2);
      return parts.length ? parts.some((part) => cleanResponse.includes(part)) : cleanResponse.includes(normalize(sample));
    });
  }

  function similarity(left, right) {
    const leftTokens = tokenSet(left);
    const rightTokens = tokenSet(right);
    if (!leftTokens.size || !rightTokens.size) return 0;
    const matches = [...leftTokens].filter((token) => rightTokens.has(token)).length;
    return Math.round((matches / Math.max(leftTokens.size, rightTokens.size)) * 100) / 100;
  }

  function tokenSet(value) {
    const clean = normalize(value);
    if (/^[\x00-\x7F]*$/.test(clean)) {
      return new Set(clean.split(' ').filter(Boolean));
    }
    return new Set([...clean].filter((character) => !/\s/.test(character)));
  }

  function keywords(value, language) {
    const clean = normalize(value);
    if (language === 'ja') {
      return uniqueStrings(clean.match(/[一-龯ぁ-んァ-ンー]{2,}/g) || [clean]).slice(0, 4);
    }
    const ignored = new Set(['a', 'an', 'the', 'i', 'you', 'my', 'your', 'is', 'are', 'to', 'for', 'please']);
    return clean.split(' ').filter((word) => word.length > 1 && !ignored.has(word)).slice(0, 4);
  }

  function patternForExpected(expected) {
    const words = String(expected || '').split(/\s+/);
    if (words.length <= 4) return expected;
    return `${words.slice(0, 3).join(' ')} …`;
  }

  function stringOutput(value) {
    if (typeof value === 'string') return value.trim();
    return value == null ? '' : String(value).trim();
  }

  function normalize(value) {
    return String(value || '')
      .toLowerCase()
      .replace(/[?.,!。！？、；;:'"“”‘’]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function uniqueStrings(values) {
    return [...new Set(values.map((value) => String(value || '').trim()).filter(Boolean))];
  }

  function rotate(values, count) {
    if (!values.length) return [];
    const offset = count % values.length;
    return values.slice(offset).concat(values.slice(0, offset));
  }

  function stableNumber(value) {
    return [...String(value || '')].reduce((total, character) => total + character.charCodeAt(0), 0);
  }

  window.ScenarioPracticeEngine = {
    stepOrder,
    createPlan,
    createSession,
    summarizePracticeEvidence,
    recommendedSupport,
    supportReason,
    adjustSupportAfterFailure,
    evaluateGist,
    evaluateProduction,
    evaluateTurn,
    supportText,
    nextStep,
    allPrerequisitesMastered,
    expressionMatches,
    similarity,
    normalize
  };
})();
