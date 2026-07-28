import { readFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const httpArgIndex = args.indexOf('--http');
const httpOrigin = httpArgIndex >= 0 ? normalizeOrigin(args[httpArgIndex + 1]) : null;

const checks = [];

function check(name, fn) {
  checks.push({ name, fn });
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function uniqIds(items, groupName) {
  const seen = new Set();
  for (const item of items) {
    assert(item.id, `${groupName} item is missing id`);
    assert(!seen.has(item.id), `${groupName} has duplicate id: ${item.id}`);
    seen.add(item.id);
  }
  return seen;
}

function byId(items) {
  return new Map(items.map((item) => [item.id, item]));
}

function normalizeOrigin(value) {
  if (!value) return null;
  return value.replace(/\/$/, '');
}

async function readText(relativePath) {
  return readFile(path.join(root, relativePath), 'utf8');
}

async function readJson(relativePath) {
  return JSON.parse(await readText(relativePath));
}

function refsFromDialogueLines(dialogues, key) {
  return dialogues.flatMap((dialogue) =>
    dialogue.lines.flatMap((line) => line[key] || [])
  );
}

function loadEngine(engineSource) {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(engineSource, context, { filename: 'language-learning-engine.js' });
  return context.window.ScenarioLearningEngine;
}

function loadPracticeEngine(source) {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(source, context, { filename: 'language-learning-practice-engine.js' });
  return context.window.ScenarioPracticeEngine;
}

const content = await readJson('data/language-learning/seed-content-v1.json');
const html = await readText('language-learning-prototype.html');
const prototypeSource = await readText('language-learning-prototype.js');
const engineSource = await readText('language-learning-engine.js');
const practiceEngineSource = await readText('language-learning-practice-engine.js');

const ids = {
  languages: uniqIds(content.languages, 'languages'),
  domains: uniqIds(content.domains, 'domains'),
  scenarios: uniqIds(content.scenarios, 'scenarios'),
  tasks: uniqIds(content.tasks, 'tasks'),
  dialogues: uniqIds(content.dialogues, 'dialogues'),
  expressions: uniqIds(content.expressions, 'expressions'),
  grammar: uniqIds(content.grammar_points, 'grammar_points'),
  vocabulary: uniqIds(content.vocabulary_items, 'vocabulary_items'),
  pronunciation: uniqIds(content.pronunciation_points, 'pronunciation_points'),
  activities: uniqIds(content.practice_activities, 'practice_activities'),
  reEncounter: uniqIds(content.re_encounter_links, 're_encounter_links')
};

const maps = {
  languages: byId(content.languages),
  domains: byId(content.domains),
  scenarios: byId(content.scenarios),
  tasks: byId(content.tasks),
  dialogues: byId(content.dialogues),
  expressions: byId(content.expressions),
  grammar: byId(content.grammar_points),
  vocabulary: byId(content.vocabulary_items),
  pronunciation: byId(content.pronunciation_points)
};

check('seed content has expected top-level collections', () => {
  for (const key of [
    'languages',
    'domains',
    'scenarios',
    'tasks',
    'dialogues',
    'expressions',
    'grammar_points',
    'vocabulary_items',
    'pronunciation_points',
    'practice_activities',
    're_encounter_links'
  ]) {
    assert(Array.isArray(content[key]), `missing array: ${key}`);
    assert(content[key].length > 0, `empty array: ${key}`);
  }
});

check('content language/domain/scenario/task references are valid', () => {
  for (const domain of content.domains) {
    assert(ids.languages.has(domain.language), `domain ${domain.id} references unknown language ${domain.language}`);
  }

  for (const scenario of content.scenarios) {
    assert(ids.languages.has(scenario.language), `scenario ${scenario.id} references unknown language ${scenario.language}`);
    assert(ids.domains.has(scenario.domain_id), `scenario ${scenario.id} references unknown domain ${scenario.domain_id}`);
    assert(maps.domains.get(scenario.domain_id).language === scenario.language, `scenario ${scenario.id} language does not match domain`);
  }

  for (const task of content.tasks) {
    assert(ids.scenarios.has(task.scenario_id), `task ${task.id} references unknown scenario ${task.scenario_id}`);
    for (const expressionId of task.reuse_targets || []) {
      assert(ids.expressions.has(expressionId), `task ${task.id} references unknown expression ${expressionId}`);
    }
  }
});

check('dialogue and activity references are valid', () => {
  for (const dialogue of content.dialogues) {
    assert(ids.tasks.has(dialogue.task_id), `dialogue ${dialogue.id} references unknown task ${dialogue.task_id}`);
    assert(Array.isArray(dialogue.lines) && dialogue.lines.length > 0, `dialogue ${dialogue.id} has no lines`);
  }

  for (const expressionId of refsFromDialogueLines(content.dialogues, 'expression_refs')) {
    assert(ids.expressions.has(expressionId), `dialogue line references unknown expression ${expressionId}`);
  }
  for (const grammarId of refsFromDialogueLines(content.dialogues, 'grammar_refs')) {
    assert(ids.grammar.has(grammarId), `dialogue line references unknown grammar point ${grammarId}`);
  }
  for (const vocabularyId of refsFromDialogueLines(content.dialogues, 'vocabulary_refs')) {
    assert(ids.vocabulary.has(vocabularyId), `dialogue line references unknown vocabulary item ${vocabularyId}`);
  }
  for (const pronunciationId of refsFromDialogueLines(content.dialogues, 'pronunciation_refs')) {
    assert(ids.pronunciation.has(pronunciationId), `dialogue line references unknown pronunciation point ${pronunciationId}`);
  }

  const validActivityInputRefs = new Set([...ids.dialogues, ...ids.expressions, ...ids.grammar, ...ids.vocabulary, ...ids.pronunciation]);
  for (const activity of content.practice_activities) {
    assert(ids.tasks.has(activity.task_id), `activity ${activity.id} references unknown task ${activity.task_id}`);
    for (const inputRef of activity.input_refs || []) {
      assert(validActivityInputRefs.has(inputRef), `activity ${activity.id} references unknown input ${inputRef}`);
    }
  }
});

check('expression, grammar, vocabulary, pronunciation language references are valid', () => {
  for (const collection of [content.expressions, content.grammar_points, content.vocabulary_items, content.pronunciation_points]) {
    for (const item of collection) {
      assert(ids.languages.has(item.language), `${item.id} references unknown language ${item.language}`);
    }
  }

  for (const grammar of content.grammar_points) {
    for (const expressionId of grammar.linked_expressions || []) {
      assert(ids.expressions.has(expressionId), `grammar ${grammar.id} references unknown expression ${expressionId}`);
    }
    for (const scenarioId of grammar.linked_scenarios || []) {
      assert(ids.scenarios.has(scenarioId), `grammar ${grammar.id} references unknown scenario ${scenarioId}`);
    }
  }

  for (const vocab of content.vocabulary_items) {
    for (const scenarioId of vocab.scenario_refs || []) {
      assert(ids.scenarios.has(scenarioId), `vocabulary ${vocab.id} references unknown scenario ${scenarioId}`);
    }
  }
});

check('re-encounter links are valid', () => {
  for (const link of content.re_encounter_links) {
    assert(ids.expressions.has(link.expression_id), `re-encounter ${link.id} references unknown expression ${link.expression_id}`);
    assert(ids.scenarios.has(link.source_scenario_id), `re-encounter ${link.id} references unknown source scenario ${link.source_scenario_id}`);
    for (const scenarioId of link.future_scenario_ids || []) {
      assert(ids.scenarios.has(scenarioId), `re-encounter ${link.id} references unknown future scenario ${scenarioId}`);
    }
  }
});

check('seed content meets prototype MVP coverage', () => {
  const scenariosByLanguage = content.scenarios.reduce((counts, scenario) => {
    counts[scenario.language] = (counts[scenario.language] || 0) + 1;
    return counts;
  }, {});
  assert((scenariosByLanguage.en || 0) >= 5, 'English seed content should include at least 5 scenarios');
  assert((scenariosByLanguage.ja || 0) >= 5, 'Japanese seed content should include at least 5 scenarios');

  const tasksByScenario = new Map();
  const activitiesByTask = new Map();
  for (const task of content.tasks) {
    const tasks = tasksByScenario.get(task.scenario_id) || [];
    tasks.push(task);
    tasksByScenario.set(task.scenario_id, tasks);
  }
  for (const activity of content.practice_activities) {
    const activities = activitiesByTask.get(activity.task_id) || [];
    activities.push(activity);
    activitiesByTask.set(activity.task_id, activities);
  }

  for (const scenario of content.scenarios) {
    assert((tasksByScenario.get(scenario.id) || []).length > 0, `scenario ${scenario.id} has no task`);
  }
  const multiTaskScenarios = Array.from(tasksByScenario.values()).filter((tasks) => tasks.length >= 2);
  assert(multiTaskScenarios.length >= 4, 'seed content should include at least 4 multi-task scenarios');

  for (const task of content.tasks) {
    const scenario = maps.scenarios.get(task.scenario_id);
    const dialogue = content.dialogues.find((item) => item.task_id === task.id);
    const activities = activitiesByTask.get(task.id) || [];

    assert(dialogue, `task ${task.id} has no dialogue`);
    assert(activities.length >= 2, `task ${task.id} should have at least two practice activities`);
    assert(activities.some((activity) => activity.type === 'roleplay'), `task ${task.id} should include a roleplay activity`);

    for (const expressionId of task.reuse_targets || []) {
      const expression = maps.expressions.get(expressionId);
      assert(expression.language === scenario.language, `task ${task.id} reuse target ${expressionId} language does not match scenario`);
    }
  }

  for (const dialogue of content.dialogues) {
    const task = maps.tasks.get(dialogue.task_id);
    const scenario = maps.scenarios.get(task.scenario_id);

    for (const line of dialogue.lines) {
      for (const expressionId of line.expression_refs || []) {
        const expression = maps.expressions.get(expressionId);
        assert(expression.language === scenario.language, `dialogue ${dialogue.id} expression ${expressionId} language does not match scenario`);
      }
      for (const grammarId of line.grammar_refs || []) {
        const grammar = maps.grammar.get(grammarId);
        assert(grammar.language === scenario.language, `dialogue ${dialogue.id} grammar ${grammarId} language does not match scenario`);
      }
    }
  }
});

check('prototype HTML contains required assets and mount points', () => {
  for (const snippet of [
    'language-learning-prototype.css',
    'language-learning-engine.js',
    'language-learning-practice-engine.js',
    'language-learning-prototype.js',
    'id="sessionPath"',
    'id="dailyPack"',
    'id="taskFilterSelect"',
    'id="packInsight"',
    'id="scenarioSurface"',
    'id="practiceRail"',
    'id="progressList"',
    'id="progressInsightList"',
    'id="reviewList"',
    'id="memoryFilterSelect"',
    'id="memoryList"',
    'id="sessionHistoryList"',
    'id="eventLog"',
    'id="packReason"'
  ]) {
    assert(html.includes(snippet), `prototype HTML missing ${snippet}`);
  }
});

check('prototype JS references the seed content path', async () => {
  const match = prototypeSource.match(/const contentUrl = '([^']+)'/);
  assert(match, 'prototype JS is missing contentUrl');
  const contentPath = match[1].replace(/^\.\//, '');
  await readText(contentPath);
  assert(prototypeSource.includes('scenario_language_coach_memory_v1'), 'prototype JS is missing memory storage key');
  assert(prototypeSource.includes('scenario_language_coach_latest_summary_v1'), 'prototype JS is missing session summary storage key');
  assert(prototypeSource.includes('scenario_language_coach_session_history_v1'), 'prototype JS is missing session history storage key');
  assert(prototypeSource.includes('scenario_language_coach_practice_v1'), 'prototype JS is missing practice session storage key');
  assert(prototypeSource.includes('taskFilterSelect'), 'prototype JS is missing task filter control wiring');
  assert(prototypeSource.includes('renderSessionPath'), 'prototype JS is missing learner-facing session path rendering');
  assert(prototypeSource.includes('session_path_selected'), 'prototype JS is missing session path selection event');
  assert(prototypeSource.includes('renderPackInsights'), 'prototype JS is missing daily pack insight rendering');
  assert(prototypeSource.includes('refreshProgressSummary'), 'prototype JS is missing progress summary refresh');
  assert(prototypeSource.includes('/api/progress?language='), 'prototype JS is missing progress summary API call');
  assert(prototypeSource.includes('renderProgressInsights'), 'prototype JS is missing progress insight rendering');
  assert(prototypeSource.includes('renderProgressDashboard'), 'prototype JS is missing full progress dashboard rendering');
  assert(prototypeSource.includes('renderProgressRail'), 'prototype JS is missing full progress rail rendering');
  assert(prototypeSource.includes('activeProgressView'), 'prototype JS is missing progress view state');
  assert(prototypeSource.includes('buildLocalProgressSummary'), 'prototype JS is missing local progress summary fallback');
  assert(prototypeSource.includes('getVisibleTaskItems'), 'prototype JS is missing filtered task rendering');
  assert(prototypeSource.includes('taskHasReviewLink'), 'prototype JS is missing review-linked task filtering');
  assert(prototypeSource.includes('createSessionSummary'), 'prototype JS is missing session summary creation');
  assert(prototypeSource.includes('renderSessionSummary'), 'prototype JS is missing session summary rendering');
  assert(prototypeSource.includes('renderSessionHistory'), 'prototype JS is missing session history rendering');
  assert(prototypeSource.includes('summaryReviewPlans'), 'prototype JS is missing session summary review planning');
  assert(prototypeSource.includes('renderReviewQueue'), 'prototype JS is missing review queue rendering');
  assert(prototypeSource.includes('renderReviewSession'), 'prototype JS is missing focused review session rendering');
  assert(prototypeSource.includes('completeExpressionReview'), 'prototype JS is missing expression review completion');
  assert(prototypeSource.includes('renderMemoryList'), 'prototype JS is missing memory list rendering');
  assert(prototypeSource.includes('renderMemoryDetail'), 'prototype JS is missing memory detail rendering');
  assert(prototypeSource.includes('memoryFilterSelect'), 'prototype JS is missing memory filter control wiring');
  assert(prototypeSource.includes('activeMemoryExpressionId'), 'prototype JS is missing active memory detail state');
  assert(prototypeSource.includes('renderEventLog'), 'prototype JS is missing event log rendering');
  assert(prototypeSource.includes('loadFromApi'), 'prototype JS is missing API bootstrap');
  assert(prototypeSource.includes('apiRequest'), 'prototype JS is missing API request adapter');
  assert(prototypeSource.includes('/api/roleplay'), 'prototype JS is missing server roleplay call');
  assert(prototypeSource.includes('/api/expression-review'), 'prototype JS is missing server expression review call');
  assert(prototypeSource.includes('startPracticeRecognition'), 'prototype JS is missing practice speech input handler');
  assert(prototypeSource.includes('playPracticeModel'), 'prototype JS is missing shadowing model playback');
  assert(prototypeSource.includes('providerFallbackFrom'), 'prototype JS is missing roleplay provider fallback rendering');
  assert(prototypeSource.includes('counterpartMessage'), 'prototype JS is missing AI counterpart message rendering');
  assert(prototypeSource.includes('contractVersion'), 'prototype JS is missing roleplay contract version rendering');
  assert(prototypeSource.includes('practice_attempted'), 'prototype JS is missing practice attempt events');
  assert(prototypeSource.includes('roleplay_turn_completed'), 'prototype JS is missing roleplay turn events');
  assert(prototypeSource.includes('transfer_challenge_succeeded'), 'prototype JS is missing transfer challenge events');
});

check('practice engine creates gated four-step, multi-turn sessions', () => {
  const engine = loadEngine(engineSource);
  const practiceEngine = loadPracticeEngine(practiceEngineSource);
  assert(practiceEngine, 'ScenarioPracticeEngine was not registered');

  const pack = engine.generateDailyPack({ content, language: 'en', minutes: 18, progress: {} });
  const item = pack.items.find((candidate) => candidate.task.id === 'en_coffee_order_iced_latte') || pack.items[0];
  const plan = practiceEngine.createPlan({ item, content });
  const session = practiceEngine.createSession(plan);

  assert(Object.keys(plan.steps).join(',') === 'gist,substitution,shadowing,roleplay', 'practice plan should contain four ordered steps');
  assert(plan.steps.gist.options.includes(plan.steps.gist.correct), 'gist options should contain the correct answer');
  assert(plan.steps.substitution.target.length > 0, 'substitution should have a target');
  assert(plan.steps.shadowing.target.length > 0, 'shadowing should have a target');
  assert(plan.steps.roleplay.turns.length >= 3 && plan.steps.roleplay.turns.length <= 5, 'roleplay should contain 3–5 turns');
  assert(session.steps.gist.status === 'ready', 'gist should be ready initially');
  assert(['substitution', 'shadowing', 'roleplay'].every((step) => session.steps[step].status === 'locked'), 'later steps should be locked initially');
  assert(!practiceEngine.allPrerequisitesMastered(session), 'roleplay prerequisites should not initially be mastered');

  const wrongGist = plan.steps.gist.options.find((option) => option !== plan.steps.gist.correct);
  assert(!practiceEngine.evaluateGist(plan.steps.gist, wrongGist).success, 'wrong gist answer should fail');
  assert(practiceEngine.evaluateGist(plan.steps.gist, plan.steps.gist.correct).success, 'correct gist answer should pass');
  assert(practiceEngine.evaluateProduction(plan.steps.substitution, plan.steps.substitution.target, 0.55).success, 'target substitution should pass');
  assert(!practiceEngine.evaluateProduction(plan.steps.substitution, '', 0.55).success, 'empty substitution should fail');
  assert(practiceEngine.evaluateProduction(plan.steps.shadowing, plan.steps.shadowing.target, 0.45).success, 'target shadowing should pass');
  assert(practiceEngine.evaluateTurn(plan.steps.roleplay.turns[0], plan.steps.roleplay.turns[0].expected).success, 'expected roleplay turn should pass');
  assert(practiceEngine.supportText(plan.steps.roleplay.turns[0], 1).length > 0, 'level-one support should expose keywords');
  assert(practiceEngine.supportText(plan.steps.roleplay.turns[0], 3) === plan.steps.roleplay.turns[0].expected, 'level-three support should expose the model answer');
  assert(practiceEngine.similarity('Could I have coffee please', 'Could I have coffee please') === 1, 'identical expressions should have full similarity');

  const evidenceEvents = [
    { type: 'practice_attempted', createdAt: '2026-07-15T00:00:01.000Z', metadata: { taskId: item.task.id, activityType: 'gist', success: false } },
    { type: 'practice_attempted', createdAt: '2026-07-15T00:00:02.000Z', metadata: { taskId: item.task.id, activityType: 'gist', success: true } },
    { type: 'practice_attempted', createdAt: '2026-07-15T00:00:03.000Z', metadata: { taskId: item.task.id, activityType: 'substitution', success: true, supportLevel: 2 } },
    { type: 'roleplay_turn_completed', createdAt: '2026-07-15T00:00:04.000Z', metadata: { taskId: item.task.id, success: false, supportLevel: 1 } },
    { type: 'roleplay_turn_completed', createdAt: '2026-07-15T00:00:05.000Z', metadata: { taskId: item.task.id, success: true, supportLevel: 1 } },
    { type: 'roleplay_turn_completed', createdAt: '2026-07-15T00:00:06.000Z', metadata: { taskId: item.task.id, success: true, supportLevel: 0 } },
    { type: 'practice_hint_used', createdAt: '2026-07-15T00:00:07.000Z', metadata: { taskId: item.task.id, activityType: 'roleplay' } },
    { type: 'correction_retry_required', createdAt: '2026-07-15T00:00:08.000Z', metadata: { taskId: item.task.id } }
  ];
  const evidence = practiceEngine.summarizePracticeEvidence(evidenceEvents, item.task.id);
  assert(evidence.attempts === 6 && evidence.successes === 4, 'practice evidence should count attempts and successes');
  assert(evidence.score < 58, 'supported and retried performance should not count as independent mastery');
  assert(evidence.recommendedSupport === 2, 'struggling evidence should recommend sentence support');
  assert(typeof evidence.trend === 'number', 'four or more attempts should produce a trend');

  const adaptiveSession = practiceEngine.createSession(plan, null, evidence);
  assert(adaptiveSession.support.substitution === 2, 'adaptive session should use evidence for substitution support');
  assert(adaptiveSession.support.roleplay.join(',') === '2,1,0', 'adaptive roleplay support should use step evidence and fade across turns');
  adaptiveSession.support.substitution = 0;
  const adjustment = practiceEngine.adjustSupportAfterFailure(adaptiveSession, 'substitution');
  assert(adjustment.changed && adaptiveSession.support.substitution === 1, 'failed substitution should raise support by one level');
});

check('learning engine generates packs, memory, and roleplay feedback', () => {
  const engine = loadEngine(engineSource);
  assert(engine, 'ScenarioLearningEngine was not registered');

  const enPack = engine.generateDailyPack({ content, language: 'en', minutes: 18, progress: {} });
  const jaPack = engine.generateDailyPack({ content, language: 'ja', minutes: 18, progress: {} });
  assert(enPack.items.length > 0, 'English daily pack is empty');
  assert(jaPack.items.length > 0, 'Japanese daily pack is empty');
  assert(enPack.items.every((item) => item.scenario.language === 'en'), 'English pack contains non-English item');
  assert(jaPack.items.every((item) => item.scenario.language === 'ja'), 'Japanese pack contains non-Japanese item');
  assert(Array.isArray(enPack.reviews), 'English pack is missing reviews array');
  assert(Array.isArray(jaPack.reviews), 'Japanese pack is missing reviews array');

  const coffeeItem = enPack.items.find((item) => item.task.id === 'en_coffee_order_iced_latte') || enPack.items[0];
  const expressions = coffeeItem.task.reuse_targets.map((id) => maps.expressions.get(id)).filter(Boolean);
  const completedAt = new Date('2026-06-01T00:00:00.000Z');
  const memory = engine.updateMemoryForTask({
    memory: {},
    task: coffeeItem.task,
    content,
    completedAt,
    success: true
  });
  const memoryItems = Object.values(memory);
  assert(memoryItems.length === coffeeItem.task.reuse_targets.length, 'memory should contain task reuse targets');
  assert(memoryItems.every((item) => item.status === 'learning'), 'new memory items should start as learning');
  assert(memoryItems.every((item) => item.nextDueAt === '2026-06-02T00:00:00.000Z'), 'first success should schedule next day review');
  assert(memoryItems.every((item) => Array.isArray(item.history) && item.history.length === 1), 'new memory items should include one history entry');
  assert(memoryItems.every((item) => item.history[0].kind === 'task_completed'), 'task completion memory history should record source kind');
  assert(memoryItems.every((item) => item.history[0].taskId === coffeeItem.task.id), 'task completion memory history should record task id');

  const earlyReviews = engine.buildReviewQueue({
    content,
    language: 'en',
    memory,
    today: new Date('2026-06-01T12:00:00.000Z')
  });
  const dueReviews = engine.buildReviewQueue({
    content,
    language: 'en',
    memory,
    today: new Date('2026-06-02T00:00:00.000Z')
  });
  assert(earlyReviews.length === 0, 'review queue should be empty before due date');
  assert(dueReviews.length === memoryItems.length, 'review queue should include all due memory items');
  assert(dueReviews.some((item) => item.futureScenario?.id === 'en_travel_hotel_checkin'), 'review should point to future scenario when configured');

  const afterExpressionSuccess = engine.updateMemoryForExpression({
    memory,
    expressionId: 'en_could_i_have',
    content,
    reviewedAt: new Date('2026-06-02T00:00:00.000Z'),
    success: true
  });
  assert(afterExpressionSuccess.en_could_i_have.status === 'reviewing', 'second expression success should move item to reviewing');
  assert(afterExpressionSuccess.en_could_i_have.nextDueAt === '2026-06-05T00:00:00.000Z', 'second success should schedule three-day review');
  assert(afterExpressionSuccess.en_could_i_have.history.length === 2, 'expression review should append to memory history');
  assert(afterExpressionSuccess.en_could_i_have.history.at(-1).kind === 'expression_review', 'expression review history should record source kind');
  assert(afterExpressionSuccess.en_could_i_have.history.at(-1).success === true, 'expression review history should record success result');

  const afterExpressionFailure = engine.updateMemoryForExpression({
    memory: {},
    expressionId: 'en_could_i_have',
    content,
    reviewedAt: new Date('2026-06-02T00:00:00.000Z'),
    success: false
  });
  assert(afterExpressionFailure.en_could_i_have.status === 'needs_support', 'first expression failure should mark needs_support');
  assert(afterExpressionFailure.en_could_i_have.nextDueAt === '2026-06-03T00:00:00.000Z', 'expression failure should schedule next-day support');
  assert(afterExpressionFailure.en_could_i_have.history.at(-1).success === false, 'expression failure history should record support result');

  const reviewPack = engine.generateDailyPack({
    content,
    language: 'en',
    minutes: 18,
    progress: {},
    memory,
    today: new Date('2026-06-02T00:00:00.000Z')
  });
  assert(reviewPack.reviews.length > 0, 'daily pack should include due reviews');

  const positive = engine.evaluateRoleplay({
    task: coffeeItem.task,
    activities: coffeeItem.activities,
    expressions,
    response: 'Could I have an iced latte without sugar, please?'
  });
  const empty = engine.evaluateRoleplay({
    task: coffeeItem.task,
    activities: coffeeItem.activities,
    expressions,
    response: ''
  });

  assert(positive.taskCompleted, 'positive roleplay response should complete task');
  assert(!empty.taskCompleted, 'empty roleplay response should not complete task');
});

if (httpOrigin) {
  check('HTTP smoke test returns prototype and seed content', async () => {
    const pageResponse = await fetch(`${httpOrigin}/language-learning-prototype.html`);
    assert(pageResponse.ok, `prototype HTTP request failed: ${pageResponse.status}`);
    const page = await pageResponse.text();
    assert(page.includes('language-learning-engine.js'), 'served prototype is missing engine script');

    const contentResponse = await fetch(`${httpOrigin}/data/language-learning/seed-content-v1.json`);
    assert(contentResponse.ok, `seed content HTTP request failed: ${contentResponse.status}`);
    const servedContent = await contentResponse.json();
    assert(servedContent.languages.length === content.languages.length, 'served content language count mismatch');
    assert(servedContent.scenarios.length === content.scenarios.length, 'served content scenario count mismatch');
  });
}

let failed = 0;
for (const item of checks) {
  try {
    await item.fn();
    console.log(`ok - ${item.name}`);
  } catch (error) {
    failed += 1;
    console.error(`not ok - ${item.name}`);
    console.error(`  ${error.message}`);
  }
}

if (failed) {
  console.error(`\n${failed} validation check(s) failed.`);
  process.exit(1);
}

console.log(`\n${checks.length} validation checks passed.`);
