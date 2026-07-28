import { createServer } from 'node:http';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultRoot = path.resolve(__dirname, '..');
const defaultStatePath = path.join(defaultRoot, '.runtime/language-learning-state-v1.json');
const defaultSqliteStatePath = path.join(defaultRoot, '.runtime/language-learning-state-v1.sqlite');
const roleplayContractVersion = 'roleplay_feedback_v1';

export async function createLanguageLearningServer(options = {}) {
  const root = options.root || defaultRoot;
  const env = options.env || process.env;
  const stateBackend = options.stateBackend || env.LANGUAGE_LEARNING_STATE_BACKEND || 'file';
  const statePath = options.statePath || defaultStatePath;
  const sqliteStatePath = options.sqliteStatePath
    || (options.statePath && stateBackend.startsWith('sqlite') ? options.statePath : null)
    || env.LANGUAGE_LEARNING_SQLITE_STATE_PATH
    || defaultSqliteStatePath;
  const stateStore = await createStateStore({
    backend: stateBackend,
    root,
    statePath,
    sqliteStatePath
  });
  const content = JSON.parse(await readFile(path.join(root, 'data/language-learning/seed-content-v1.json'), 'utf8'));
  const engine = await loadEngine(root);
  const roleplayProvider = options.roleplayProvider || createRoleplayProvider({
    engine,
    env,
    fetchFn: options.fetch || globalThis.fetch
  });
  let mutationQueue = Promise.resolve();

  const server = createServer(async (request, response) => {
    const run = async () => {
      try {
        await handleRequest({ request, response, root, stateStore, content, engine, roleplayProvider });
      } catch (error) {
        sendJson(response, 500, { error: 'server_error', message: error.message });
      }
    };
    if (stateStore.id === 'file' && ['POST', 'PUT', 'DELETE'].includes(request.method)) {
      const mutation = mutationQueue.then(run, run);
      mutationQueue = mutation.catch(() => {});
      await mutation;
      return;
    }
    await run();
  });
  server.on('close', () => {
    stateStore.close?.();
  });
  return server;
}

async function handleRequest(context) {
  const { request, response, root, stateStore, content, engine, roleplayProvider } = context;
  const url = new URL(request.url, 'http://127.0.0.1');
  const pathname = decodeURIComponent(url.pathname);

  if (request.method === 'OPTIONS') {
    sendEmpty(response, 204);
    return;
  }

  if (pathname === '/api/health' && request.method === 'GET') {
    sendJson(response, 200, {
      ok: true,
      service: 'language-learning-api',
      version: 'local-mvp-v1',
      roleplay_provider: roleplayProvider.id,
      roleplay_contract: roleplayContractVersion,
      roleplay_provider_status: roleplayProvider.status || 'ready',
      state_backend: stateStore.id,
      speech_provider: 'browser_speech_api_transcript'
    });
    return;
  }

  if (pathname === '/api/content' && request.method === 'GET') {
    sendJson(response, 200, content);
    return;
  }

  if (pathname === '/api/tables' && request.method === 'GET') {
    const apiContent = JSON.parse(await readFile(path.join(root, 'data/language-learning/static-api-content-v1.json'), 'utf8'));
    sendJson(response, 200, apiContent);
    return;
  }

  if (pathname === '/api/state' && request.method === 'GET') {
    const runtime = await stateStore.loadRuntime();
    sendJson(response, 200, getUserState(runtime, userIdFrom(url)));
    return;
  }

  if (pathname === '/api/progress' && request.method === 'GET') {
    const userId = userIdFrom(url);
    const language = url.searchParams.get('language') || 'en';
    const runtime = await stateStore.loadRuntime();
    const user = getUserState(runtime, userId);
    const abilityEvidence = await stateStore.loadAbilityEvidence?.({ userId, language });
    sendJson(response, 200, buildProgressAnalytics({
      content,
      engine,
      user,
      language,
      abilityEvidence
    }));
    return;
  }

  if (pathname === '/api/state' && request.method === 'PUT') {
    const body = await readJsonBody(request);
    const runtime = await stateStore.loadRuntime();
    runtime.users[userIdFrom(url)] = sanitizeState(body);
    await stateStore.saveRuntime(runtime);
    sendJson(response, 200, runtime.users[userIdFrom(url)]);
    return;
  }

  if (pathname === '/api/state/reset' && request.method === 'POST') {
    const runtime = await stateStore.loadRuntime();
    runtime.users[userIdFrom(url)] = defaultUserState();
    await stateStore.saveRuntime(runtime);
    sendJson(response, 200, runtime.users[userIdFrom(url)]);
    return;
  }

  if (pathname === '/api/daily-pack' && request.method === 'GET') {
    const userId = userIdFrom(url);
    const runtime = await stateStore.loadRuntime();
    const user = getUserState(runtime, userId);
    const language = url.searchParams.get('language') || 'en';
    const minutes = Number(url.searchParams.get('minutes') || 18);
    const pack = engine.generateDailyPack({
      content,
      language,
      minutes,
      progress: user.progress,
      memory: user.memory
    });
    await stateStore.saveDailyPack({
      userId,
      language,
      pack,
      generatedAt: new Date()
    });
    sendJson(response, 200, pack);
    return;
  }

  const completeMatch = pathname.match(/^\/api\/tasks\/([^/]+)\/complete$/);
  if (completeMatch && request.method === 'POST') {
    const taskId = completeMatch[1];
    const body = await readJsonBody(request);
    const runtime = await stateStore.loadRuntime();
    const user = getUserState(runtime, userIdFrom(url));
    const result = completeTask({
      user,
      taskId,
      completed: body.completed !== false,
      source: 'manual_completion',
      content,
      engine
    });
    if (result.error) {
      sendJson(response, 404, result);
      return;
    }
    await stateStore.saveRuntime(runtime);
    sendJson(response, 200, { ...result, state: user });
    return;
  }

  if (pathname === '/api/roleplay' && request.method === 'POST') {
    const body = await readJsonBody(request);
    const runtime = await stateStore.loadRuntime();
    const user = getUserState(runtime, userIdFrom(url));
    const result = await evaluateRoleplay({
      user,
      taskId: body.taskId,
      response: body.response || '',
      content,
      engine,
      roleplayProvider
    });
    if (result.error) {
      sendJson(response, 404, result);
      return;
    }
    await stateStore.saveRuntime(runtime);
    sendJson(response, 200, { ...result, state: user });
    return;
  }

  if (pathname === '/api/expression-review' && request.method === 'POST') {
    const body = await readJsonBody(request);
    const runtime = await stateStore.loadRuntime();
    const user = getUserState(runtime, userIdFrom(url));
    const expression = content.expressions.find((item) => item.id === body.expressionId);
    if (!expression) {
      sendJson(response, 404, { error: 'not_found', message: `Unknown expression: ${body.expressionId}` });
      return;
    }
    user.memory = engine.updateMemoryForExpression({
      memory: user.memory,
      expressionId: body.expressionId,
      content,
      reviewedAt: new Date(),
      success: body.success !== false
    });
    logEvent(user, expression.language, body.success !== false ? 'expression_review_succeeded' : 'expression_review_needs_support', {
      expressionId: body.expressionId,
      source: body.source || 'api'
    });
    await stateStore.saveRuntime(runtime);
    sendJson(response, 200, { state: user, memoryItem: user.memory[body.expressionId] });
    return;
  }

  if (pathname === '/api/speech/check' && request.method === 'POST') {
    const body = await readJsonBody(request);
    const result = checkSpeech({ taskId: body.taskId, transcript: body.transcript || '', content });
    if (result.error) {
      sendJson(response, 404, result);
      return;
    }
    sendJson(response, 200, result);
    return;
  }

  if (pathname.startsWith('/api/')) {
    sendJson(response, 404, { error: 'not_found', message: `Unknown API route: ${pathname}` });
    return;
  }

  if (request.method === 'GET' || request.method === 'HEAD') {
    await serveStatic({ request, response, root, pathname });
    return;
  }

  sendJson(response, 405, { error: 'method_not_allowed' });
}

async function loadEngine(root) {
  const source = await readFile(path.join(root, 'language-learning-engine.js'), 'utf8');
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(source, context, { filename: 'language-learning-engine.js' });
  return context.window.ScenarioLearningEngine;
}

function completeTask({ user, taskId, completed, source, content, engine }) {
  const item = taskItem(content, taskId);
  if (!item) {
    return { error: 'not_found', message: `Unknown task: ${taskId}` };
  }

  if (!completed) {
    delete user.progress[taskId];
    if (user.latestSummary?.taskId === taskId) {
      user.latestSummary = null;
    }
    logEvent(user, item.scenario.language, 'task_uncompleted', { taskId });
    return { taskCompleted: false };
  }

  const completedAt = new Date();
  user.progress[taskId] = {
    completedAt: completedAt.toISOString(),
    expressions: item.task.reuse_targets || []
  };
  user.memory = engine.updateMemoryForTask({
    memory: user.memory,
    task: item.task,
    content,
    completedAt,
    success: true
  });
  user.latestSummary = createSessionSummary(item, source, completedAt);
  user.sessionHistory = [
    user.latestSummary,
    ...user.sessionHistory.filter((summary) => summary.completedAt !== user.latestSummary.completedAt)
  ].slice(0, 20);
  logEvent(user, item.scenario.language, 'task_completed', {
    taskId,
    expressions: item.task.reuse_targets || [],
    source
  });

  return { taskCompleted: true, summary: user.latestSummary };
}

async function evaluateRoleplay({ user, taskId, response, content, engine, roleplayProvider }) {
  const item = taskItem(content, taskId);
  if (!item) {
    return { error: 'not_found', message: `Unknown task: ${taskId}` };
  }

  const expressions = (item.task.reuse_targets || [])
    .map((id) => content.expressions.find((expression) => expression.id === id))
    .filter(Boolean);
  const input = buildRoleplayProviderInput({ item, expressions, response });
  const result = normalizeRoleplayFeedback(
    await roleplayProvider.evaluate(input, { item, expressions }),
    roleplayProvider.id
  );

  user.feedback[taskId] = {
    response,
    result,
    createdAt: new Date().toISOString()
  };

  if (result.taskCompleted) {
    completeTask({
      user,
      taskId,
      completed: true,
      source: 'roleplay_completion',
      content,
      engine
    });
  }

  logEvent(user, item.scenario.language, 'roleplay_ai_submitted', {
    taskId,
    taskCompleted: result.taskCompleted,
    provider: result.provider,
    providerFallbackFrom: result.providerFallbackFrom || null
  });

  return { result };
}

function createRoleplayProvider({ engine, env, fetchFn }) {
  const fallbackProvider = createRuleBasedRoleplayProvider(engine);
  const providerName = env.LANGUAGE_LEARNING_ROLEPLAY_PROVIDER || 'rule_based';
  const endpoint = env.LANGUAGE_LEARNING_ROLEPLAY_ENDPOINT || '';

  if ((providerName === 'http' || providerName === 'external_http') && endpoint) {
    return createHttpRoleplayProvider({
      endpoint,
      apiKey: env.LANGUAGE_LEARNING_ROLEPLAY_API_KEY || '',
      fetchFn,
      fallbackProvider
    });
  }

  return fallbackProvider;
}

function createRuleBasedRoleplayProvider(engine) {
  return {
    id: 'server_rule_based',
    status: 'ready',
    async evaluate(input, context) {
      return {
        ...engine.evaluateRoleplay({
          task: context.item.task,
          activities: context.item.activities,
          expressions: context.expressions,
          response: input.learnerResponse
        }),
        provider: 'server_rule_based',
        contractVersion: roleplayContractVersion
      };
    }
  };
}

function createHttpRoleplayProvider({ endpoint, apiKey, fetchFn, fallbackProvider }) {
  return {
    id: 'external_ai_http',
    status: typeof fetchFn === 'function' ? 'ready' : 'missing_fetch',
    async evaluate(input, context) {
      if (typeof fetchFn !== 'function') {
        return fallbackRoleplayResult({
          fallbackProvider,
          input,
          context,
          provider: 'external_ai_http',
          error: new Error('fetch is unavailable')
        });
      }

      try {
        const headers = { 'Content-Type': 'application/json' };
        if (apiKey) {
          headers.Authorization = `Bearer ${apiKey}`;
        }
        const response = await fetchFn(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(input)
        });
        if (!response.ok) {
          throw new Error(`AI provider returned ${response.status}`);
        }
        return {
          ...(await response.json()),
          provider: 'external_ai_http',
          contractVersion: roleplayContractVersion
        };
      } catch (error) {
        return fallbackRoleplayResult({
          fallbackProvider,
          input,
          context,
          provider: 'external_ai_http',
          error
        });
      }
    }
  };
}

async function fallbackRoleplayResult({ fallbackProvider, input, context, provider, error }) {
  return {
    ...(await fallbackProvider.evaluate(input, context)),
    providerFallbackFrom: provider,
    providerError: error.message
  };
}

function buildRoleplayProviderInput({ item, expressions, response }) {
  return {
    contractVersion: roleplayContractVersion,
    language: item.scenario.language,
    learnerLevel: (item.scenario.target_levels || [])[0] || null,
    scenario: {
      id: item.scenario.id,
      title: item.scenario.title,
      setting: item.scenario.setting,
      learnerRole: item.scenario.learner_role,
      counterpartRole: item.scenario.counterpart_role,
      communicationGoals: item.scenario.communication_goals || []
    },
    task: {
      id: item.task.id,
      title: item.task.title,
      goal: item.task.goal,
      successCriteria: item.task.success_criteria || [],
      focusSkill: item.task.focus_skill,
      reuseTargets: item.task.reuse_targets || []
    },
    dialogue: {
      id: item.dialogue.id,
      lines: item.dialogue.lines || []
    },
    activities: item.activities.map((activity) => ({
      id: activity.id,
      type: activity.type,
      prompt: activity.prompt,
      expectedOutput: activity.expected_output,
      evaluationRubric: activity.evaluation_rubric || {}
    })),
    targetExpressions: expressions.map((expression) => ({
      id: expression.id,
      text: expression.text,
      translation: expression.translation,
      function: expression.function,
      formality: expression.formality,
      level: expression.level,
      slots: expression.slots || [],
      exampleVariations: expression.example_variations || [],
      naturalnessNotes: expression.naturalness_notes || ''
    })),
    learnerResponse: String(response || '')
  };
}

function normalizeRoleplayFeedback(value, fallbackProvider) {
  const raw = value && typeof value === 'object' ? value : {};
  return {
    taskCompleted: Boolean(raw.taskCompleted ?? raw.task_completed),
    successes: normalizeFeedbackLines(raw.successes, ['你已经提交了一次情景输出。']),
    corrections: normalizeFeedbackLines(raw.corrections, []),
    betterVersion: stringValue(raw.betterVersion ?? raw.better_version),
    nextAction: stringValue(raw.nextAction ?? raw.next_action) || '继续用目标表达完成这个场景。',
    counterpartMessage: stringValue(raw.counterpartMessage ?? raw.counterpart_message),
    hint: stringValue(raw.hint),
    taskProgress: stringValue(raw.taskProgress ?? raw.task_progress),
    provider: stringValue(raw.provider) || fallbackProvider,
    contractVersion: stringValue(raw.contractVersion ?? raw.contract_version) || roleplayContractVersion,
    providerFallbackFrom: stringValue(raw.providerFallbackFrom ?? raw.provider_fallback_from),
    providerError: stringValue(raw.providerError ?? raw.provider_error)
  };
}

function normalizeFeedbackLines(value, fallback) {
  const items = Array.isArray(value) ? value : [];
  const lines = items
    .map((item) => {
      if (typeof item === 'string') return item;
      if (!item || typeof item !== 'object') return '';
      return [item.issue, item.better, item.linked_expression_id]
        .filter(Boolean)
        .join(' ');
    })
    .map((item) => item.trim())
    .filter(Boolean);
  return lines.length ? lines : fallback;
}

function stringValue(value) {
  return value == null ? '' : String(value);
}

function checkSpeech({ taskId, transcript, content }) {
  const item = taskItem(content, taskId);
  if (!item) {
    return { error: 'not_found', message: `Unknown task: ${taskId}` };
  }

  const cleanTranscript = String(transcript || '').trim();
  const pronunciationIds = new Set();
  for (const line of item.dialogue.lines || []) {
    for (const id of line.pronunciation_refs || []) {
      pronunciationIds.add(id);
    }
  }
  const points = content.pronunciation_points
    .filter((point) => point.language === item.scenario.language)
    .filter((point) => pronunciationIds.size === 0 || pronunciationIds.has(point.id))
    .slice(0, 2);

  return {
    provider: 'browser_speech_api_transcript',
    taskId,
    transcript: cleanTranscript,
    available: Boolean(cleanTranscript),
    pronunciationFeedback: cleanTranscript
      ? points.map((point) => ({
          title: point.title,
          feedback: point.feedback_template,
          examples: point.examples || []
        }))
      : [{
          title: 'No transcript yet',
          feedback: '先录音或输入一句回答，再查看语音反馈。',
          examples: []
        }],
    nextAction: cleanTranscript
      ? '把识别出的句子提交到 roleplay，系统会同时看表达是否用上。'
      : '如果当前浏览器不支持语音识别，可以先手动输入回答。'
  };
}

function taskItem(content, taskId) {
  const task = content.tasks.find((item) => item.id === taskId);
  if (!task) return null;
  const scenario = content.scenarios.find((item) => item.id === task.scenario_id);
  const dialogue = content.dialogues.find((item) => item.task_id === taskId);
  const activities = content.practice_activities.filter((item) => item.task_id === taskId);
  if (!scenario || !dialogue) return null;
  return { task, scenario, dialogue, activities };
}

function createSessionSummary(item, source, completedAt) {
  return {
    taskId: item.task.id,
    language: item.scenario.language,
    source,
    completedAt: completedAt.toISOString(),
    expressionIds: item.task.reuse_targets || []
  };
}

function logEvent(user, language, type, metadata) {
  user.events.push({
    type,
    language,
    metadata,
    createdAt: new Date().toISOString()
  });
  user.events = user.events.slice(-100);
}

async function loadRuntime(statePath) {
  try {
    const runtime = JSON.parse(await readFile(statePath, 'utf8'));
    runtime.users = runtime.users || {};
    runtime.users.local = runtime.users.local || defaultUserState();
    return runtime;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return {
      version: 'language-learning-runtime-v1',
      users: {
        local: defaultUserState()
      }
    };
  }
}

async function saveRuntime(statePath, runtime) {
  await mkdir(path.dirname(statePath), { recursive: true });
  const temporaryPath = `${statePath}.${process.pid}.${Date.now()}.${stateWriteSequence += 1}.tmp`;
  try {
    await writeFile(temporaryPath, `${JSON.stringify(runtime, null, 2)}\n`, 'utf8');
    await rename(temporaryPath, statePath);
  } finally {
    await rm(temporaryPath, { force: true }).catch(() => {});
  }
}

let stateWriteSequence = 0;

async function createStateStore({ backend, root, statePath, sqliteStatePath }) {
  if (backend === 'file') {
    return createFileStateStore(statePath);
  }
  if (backend === 'sqlite') {
    return createSqliteStateStore(sqliteStatePath);
  }
  if (backend === 'sqlite_repository') {
    return createSqliteRepositoryStateStore({ root, sqliteStatePath });
  }
  throw new Error(`Unknown state backend: ${backend}`);
}

function createFileStateStore(statePath) {
  return {
    id: 'file',
    loadRuntime() {
      return loadRuntime(statePath);
    },
    saveRuntime(runtime) {
      return saveRuntime(statePath, runtime);
    },
    async saveDailyPack() {
      // File state keeps the public API contract unchanged; daily pack history is repository-only.
    },
    async loadAbilityEvidence() {
      return [];
    }
  };
}

async function createSqliteStateStore(sqliteStatePath) {
  await mkdir(path.dirname(sqliteStatePath), { recursive: true });
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(sqliteStatePath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS runtime_snapshots (
      id TEXT PRIMARY KEY,
      version TEXT NOT NULL,
      runtime_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const getSnapshot = db.prepare('SELECT runtime_json FROM runtime_snapshots WHERE id = ?');
  const saveSnapshot = db.prepare(`
    INSERT INTO runtime_snapshots (id, version, runtime_json, updated_at)
    VALUES (?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(id) DO UPDATE SET
      version = excluded.version,
      runtime_json = excluded.runtime_json,
      updated_at = CURRENT_TIMESTAMP
  `);

  return {
    id: 'sqlite',
    loadRuntime() {
      const row = getSnapshot.get('default');
      if (!row) return defaultRuntime();
      const runtime = JSON.parse(row.runtime_json);
      runtime.users = runtime.users || {};
      runtime.users.local = runtime.users.local || defaultUserState();
      return runtime;
    },
    saveRuntime(runtime) {
      const safeRuntime = normalizeRuntime(runtime);
      saveSnapshot.run('default', safeRuntime.version, JSON.stringify(safeRuntime));
    },
    async saveDailyPack() {
      // Snapshot mode stores only the current runtime state.
    },
    async loadAbilityEvidence() {
      return [];
    },
    close() {
      db.close();
    }
  };
}

async function createSqliteRepositoryStateStore({ root, sqliteStatePath }) {
  await mkdir(path.dirname(sqliteStatePath), { recursive: true });
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(sqliteStatePath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(await readFile(path.join(root, 'data/language-learning/schema-v1.sql'), 'utf8'));
  const languageCount = db.prepare('SELECT COUNT(*) AS count FROM languages').get().count;
  if (languageCount === 0) {
    db.exec(await readFile(path.join(root, 'data/language-learning/seed-content-v1.sql'), 'utf8'));
  }

  return {
    id: 'sqlite_repository',
    loadRuntime() {
      return loadRuntimeFromRepository(db);
    },
    saveRuntime(runtime) {
      saveRuntimeToRepository(db, normalizeRuntime(runtime));
    },
    saveDailyPack({ userId, language, pack, generatedAt }) {
      saveDailyPackToRepository(db, {
        userId,
        languageId: language,
        pack,
        generatedAt
      });
    },
    loadAbilityEvidence({ userId, language }) {
      return loadAbilityEvidenceFromRepository(db, { userId, languageId: language });
    },
    close() {
      db.close();
    }
  };
}

function loadRuntimeFromRepository(db) {
  const runtime = {
    version: 'language-learning-runtime-v1',
    users: {}
  };
  const users = db.prepare('SELECT id FROM users ORDER BY created_at, id').all();
  for (const user of users) {
    runtime.users[user.id] = loadUserStateFromRepository(db, user.id);
  }
  runtime.users.local = runtime.users.local || defaultUserState();
  return runtime;
}

function loadUserStateFromRepository(db, userId) {
  const state = defaultUserState();

  for (const row of db.prepare(`
    SELECT task_id, completed_at, expressions_json
    FROM task_progress_states
    WHERE user_id = ? AND status = 'completed'
    ORDER BY completed_at
  `).all(userId)) {
    state.progress[row.task_id] = {
      completedAt: row.completed_at,
      expressions: parseJson(row.expressions_json, [])
    };
  }

  for (const row of db.prepare(`
    SELECT memory.expression_id, memory.status, memory.strength, memory.success_count,
      memory.failure_count, memory.last_seen_at, memory.next_due_at, memory.last_task_id,
      memory.history_json, expressions.text, expressions.translation
    FROM expression_memory_states AS memory
    JOIN expressions ON expressions.id = memory.expression_id
    WHERE memory.user_id = ?
    ORDER BY memory.updated_at, memory.expression_id
  `).all(userId)) {
    state.memory[row.expression_id] = {
      expressionId: row.expression_id,
      text: row.text,
      translation: row.translation,
      status: row.status,
      strength: row.strength,
      successCount: row.success_count,
      failureCount: row.failure_count,
      lastSeenAt: row.last_seen_at,
      nextDueAt: row.next_due_at,
      lastTaskId: row.last_task_id,
      history: parseJson(row.history_json, [])
    };
  }

  state.events = db.prepare(`
    SELECT language_id, event_type, metadata_json, created_at
    FROM learning_events
    WHERE user_id = ?
    ORDER BY created_at, id
  `).all(userId).map((row) => ({
    type: row.event_type,
    language: row.language_id,
    metadata: parseJson(row.metadata_json, {}),
    createdAt: row.created_at
  })).slice(-100);

  for (const row of db.prepare(`
    SELECT task_id, response_text, result_json, speech_json, created_at
    FROM roleplay_sessions
    WHERE user_id = ?
    ORDER BY created_at, id
  `).all(userId)) {
    const speech = parseJson(row.speech_json, {});
    state.feedback[row.task_id] = {
      response: row.response_text,
      result: parseJson(row.result_json, {}),
      createdAt: row.created_at
    };
    if (Object.keys(speech).length) {
      state.feedback[row.task_id].speech = speech;
    }
  }

  state.sessionHistory = db.prepare(`
    SELECT language_id, task_id, source, completed_at, expression_ids_json, is_latest
    FROM session_summaries
    WHERE user_id = ?
    ORDER BY completed_at DESC, id DESC
    LIMIT 20
  `).all(userId).map((row) => {
    const summary = summaryFromRepositoryRow(row);
    if (row.is_latest) {
      state.latestSummary = summary;
    }
    return summary;
  });

  return state;
}

function loadAbilityEvidenceFromRepository(db, { userId, languageId }) {
  return db.prepare(`
    SELECT dimension, score, confidence, evidence_count, recent_errors_json,
      recent_successes_json, last_practiced_at
    FROM ability_evidence
    WHERE user_id = ? AND language_id = ?
    ORDER BY evidence_count DESC, dimension
  `).all(userId, languageId).map((row) => ({
    dimension: row.dimension,
    score: row.score,
    confidence: row.confidence,
    evidenceCount: row.evidence_count,
    recentErrors: parseJson(row.recent_errors_json, []),
    recentSuccesses: parseJson(row.recent_successes_json, []),
    lastPracticedAt: row.last_practiced_at
  }));
}

function saveRuntimeToRepository(db, runtime) {
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const [userId, userState] of Object.entries(runtime.users || {})) {
      saveUserStateToRepository(db, userId, sanitizeState(userState));
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function saveUserStateToRepository(db, userId, userState) {
  db.prepare(`
    INSERT INTO users (id, display_name, auth_provider, updated_at)
    VALUES (?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(id) DO UPDATE SET updated_at = CURRENT_TIMESTAMP
  `).run(userId, 'Local learner', 'anonymous');

  for (const table of [
    'ability_evidence',
    'task_progress_states',
    'expression_memory_states',
    'learning_events',
    'session_summaries',
    'roleplay_sessions'
  ]) {
    db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(userId);
  }

  Object.entries(userState.progress).forEach(([taskId, item]) => {
    const languageId = languageIdForTask(db, taskId);
    if (!languageId) return;
    db.prepare(`
      INSERT INTO task_progress_states
        (id, user_id, language_id, task_id, status, completed_at, expressions_json)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      stableId('progress', userId, taskId),
      userId,
      languageId,
      taskId,
      'completed',
      item.completedAt || new Date().toISOString(),
      JSON.stringify(Array.isArray(item.expressions) ? item.expressions : [])
    );
  });

  Object.entries(userState.memory).forEach(([expressionId, item]) => {
    const languageId = languageIdForExpression(db, expressionId);
    if (!languageId) return;
    const lastTaskId = taskExists(db, item.lastTaskId) ? item.lastTaskId : null;
    db.prepare(`
      INSERT INTO expression_memory_states
        (id, user_id, language_id, expression_id, status, strength, success_count,
         failure_count, last_seen_at, next_due_at, last_task_id, last_scenario_id, history_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      stableId('memory', userId, expressionId),
      userId,
      languageId,
      expressionId,
      item.status || 'learning',
      Number(item.strength || 0),
      Number(item.successCount || 0),
      Number(item.failureCount || 0),
      item.lastSeenAt || null,
      item.nextDueAt || null,
      lastTaskId,
      lastTaskId ? scenarioIdForTask(db, lastTaskId) : null,
      JSON.stringify(Array.isArray(item.history) ? item.history : [])
    );
  });

  userState.events.forEach((event, index) => {
    const languageId = languageExists(db, event.language) ? event.language : 'en';
    db.prepare(`
      INSERT INTO learning_events
        (id, user_id, language_id, event_type, content_refs_json, result_json, metadata_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      stableId('event', userId, index, event.createdAt || '', event.type || 'event'),
      userId,
      languageId,
      event.type || 'event',
      JSON.stringify(contentRefsFromMetadata(event.metadata)),
      JSON.stringify({}),
      JSON.stringify(event.metadata || {}),
      event.createdAt || new Date().toISOString()
    );
  });

  const summaries = [...userState.sessionHistory];
  if (userState.latestSummary && !summaries.some((item) => item.completedAt === userState.latestSummary.completedAt)) {
    summaries.unshift(userState.latestSummary);
  }
  summaries.slice(0, 20).forEach((summary, index) => {
    const languageId = languageExists(db, summary.language) ? summary.language : languageIdForTask(db, summary.taskId);
    if (!languageId || !taskExists(db, summary.taskId)) return;
    const isLatest = userState.latestSummary?.completedAt === summary.completedAt ? 1 : 0;
    db.prepare(`
      INSERT INTO session_summaries
        (id, user_id, language_id, task_id, source, completed_at, expression_ids_json, review_plan_json, is_latest)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      stableId('summary', userId, index, summary.completedAt || '', summary.taskId || ''),
      userId,
      languageId,
      summary.taskId,
      summary.source || 'unknown',
      summary.completedAt || new Date().toISOString(),
      JSON.stringify(Array.isArray(summary.expressionIds) ? summary.expressionIds : []),
      JSON.stringify([]),
      isLatest
    );
  });

  Object.entries(userState.feedback).forEach(([taskId, feedback]) => {
    const languageId = languageIdForTask(db, taskId);
    if (!languageId) return;
    const result = feedback.result || {};
    db.prepare(`
      INSERT INTO roleplay_sessions
        (id, user_id, language_id, task_id, response_text, result_json, speech_json, task_completed, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      stableId('roleplay', userId, taskId, feedback.createdAt || ''),
      userId,
      languageId,
      taskId,
      String(feedback.response || ''),
      JSON.stringify(result),
      JSON.stringify(feedback.speech || {}),
      result.taskCompleted ? 1 : 0,
      feedback.createdAt || new Date().toISOString()
    );
  });

  saveAbilityEvidenceToRepository(db, userId, userState);
}

function saveAbilityEvidenceToRepository(db, userId, userState) {
  const buckets = new Map();
  const addEvidence = ({ languageId, dimension, score, practicedAt, successes = [], errors = [] }) => {
    if (!languageExists(db, languageId) || !dimension) return;
    const key = `${languageId}::${dimension}`;
    const bucket = buckets.get(key) || {
      languageId,
      dimension,
      scoreTotal: 0,
      evidenceCount: 0,
      recentErrors: [],
      recentSuccesses: [],
      lastPracticedAt: null
    };
    bucket.scoreTotal += Math.max(0, Math.min(1, Number(score || 0)));
    bucket.evidenceCount += 1;
    bucket.recentSuccesses.push(...normalizeEvidenceLines(successes));
    bucket.recentErrors.push(...normalizeEvidenceLines(errors));
    bucket.lastPracticedAt = latestIso(bucket.lastPracticedAt, practicedAt);
    buckets.set(key, bucket);
  };

  Object.entries(userState.progress).forEach(([taskId, item]) => {
    const task = taskAbilityInfo(db, taskId);
    if (!task) return;
    addEvidence({
      languageId: task.language_id,
      dimension: task.focus_skill || 'speaking',
      score: 0.7,
      practicedAt: item.completedAt,
      successes: [`Completed: ${task.title}`]
    });
  });

  Object.entries(userState.feedback).forEach(([taskId, feedback]) => {
    const task = taskAbilityInfo(db, taskId);
    if (!task) return;
    const result = feedback.result || {};
    const taskCompleted = Boolean(result.taskCompleted);
    const successes = result.successes || [];
    const errors = result.corrections || [];
    addEvidence({
      languageId: task.language_id,
      dimension: task.focus_skill || 'speaking',
      score: taskCompleted ? 0.82 : 0.38,
      practicedAt: feedback.createdAt,
      successes,
      errors
    });
    addEvidence({
      languageId: task.language_id,
      dimension: 'interaction',
      score: taskCompleted ? 0.78 : 0.35,
      practicedAt: feedback.createdAt,
      successes,
      errors
    });
  });

  Object.entries(userState.memory).forEach(([expressionId, item]) => {
    const languageId = languageIdForExpression(db, expressionId);
    if (!languageId) return;
    addEvidence({
      languageId,
      dimension: 'vocabulary_use',
      score: Math.max(0.2, Number(item.strength || 0)),
      practicedAt: item.lastSeenAt,
      successes: item.successCount > 0 ? [item.text || expressionId] : [],
      errors: item.status === 'needs_support' ? [item.text || expressionId] : []
    });
  });

  for (const bucket of buckets.values()) {
    const score = roundTo(bucket.scoreTotal / bucket.evidenceCount);
    const confidence = roundTo(Math.min(0.95, 0.25 + bucket.evidenceCount * 0.12));
    db.prepare(`
      INSERT INTO ability_evidence
        (id, user_id, language_id, dimension, score, confidence, evidence_count,
         recent_errors_json, recent_successes_json, last_practiced_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      stableId('ability', userId, bucket.languageId, bucket.dimension),
      userId,
      bucket.languageId,
      bucket.dimension,
      score,
      confidence,
      bucket.evidenceCount,
      JSON.stringify(uniqueRecent(bucket.recentErrors)),
      JSON.stringify(uniqueRecent(bucket.recentSuccesses)),
      bucket.lastPracticedAt
    );
  }
}

function saveDailyPackToRepository(db, { userId, languageId, pack, generatedAt }) {
  if (!languageExists(db, languageId)) return;
  const createdAt = generatedAt instanceof Date ? generatedAt : new Date();
  const packDate = createdAt.toISOString().slice(0, 10);

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(`
      INSERT INTO users (id, display_name, auth_provider, updated_at)
      VALUES (?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(id) DO UPDATE SET updated_at = CURRENT_TIMESTAMP
    `).run(userId, 'Local learner', 'anonymous');

    db.prepare(`
      INSERT INTO daily_packs
        (id, user_id, language_id, pack_date, estimated_minutes, status, reason, items_json, reviews_json, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(id) DO UPDATE SET
        estimated_minutes = excluded.estimated_minutes,
        status = excluded.status,
        reason = excluded.reason,
        items_json = excluded.items_json,
        reviews_json = excluded.reviews_json,
        updated_at = CURRENT_TIMESTAMP
    `).run(
      stableId('daily_pack', userId, languageId, packDate),
      userId,
      languageId,
      packDate,
      Number(pack?.estimatedMinutes || 0),
      'planned',
      String(pack?.reason || ''),
      JSON.stringify(dailyPackItemsForRepository(pack?.items || [])),
      JSON.stringify(dailyPackReviewsForRepository(pack?.reviews || []))
    );
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function dailyPackItemsForRepository(items) {
  return items.map((item) => ({
    type: 'scenario_session',
    task_id: item.task?.id || null,
    scenario_id: item.scenario?.id || null,
    focus_skill: item.task?.focus_skill || null,
    activity_ids: (item.activities || []).map((activity) => activity.id),
    completed: Boolean(item.completed)
  }));
}

function dailyPackReviewsForRepository(reviews) {
  return reviews.map((review) => ({
    expression_id: review.expressionId || null,
    next_due_at: review.nextDueAt || null,
    future_scenario_id: review.futureScenario?.id || null,
    reason: review.reason || ''
  }));
}

function buildProgressAnalytics({ content, engine, user, language, abilityEvidence = [] }) {
  const scenarioById = new Map(content.scenarios.map((item) => [item.id, item]));
  const expressionById = new Map(content.expressions.map((item) => [item.id, item]));
  const tasks = content.tasks.filter((task) => scenarioById.get(task.scenario_id)?.language === language);
  const completedTasks = tasks.filter((task) => user.progress[task.id]);
  const memoryItems = Object.values(user.memory)
    .filter((item) => expressionById.get(item.expressionId)?.language === language);
  const reviews = engine.buildReviewQueue({
    content,
    language,
    memory: user.memory,
    today: new Date()
  });
  const abilities = abilityEvidence.length
    ? abilityEvidence
    : deriveAbilityEvidenceFromRuntime({ content, user, language });
  const abilitySummaries = abilities.map(normalizeAbilitySummary);
  const recentEvents = user.events
    .filter((event) => event.language === language)
    .slice(-5)
    .reverse();
  const latestSummary = user.latestSummary?.language === language ? user.latestSummary : null;

  return {
    language,
    generatedAt: new Date().toISOString(),
    taskCompletion: {
      completed: completedTasks.length,
      total: tasks.length,
      ratio: tasks.length ? roundTo(completedTasks.length / tasks.length) : 0,
      completedTaskIds: completedTasks.map((task) => task.id)
    },
    memory: {
      tracked: memoryItems.length,
      due: reviews.length,
      stable: memoryItems.filter((item) => item.status === 'stable').length,
      reviewing: memoryItems.filter((item) => item.status === 'reviewing').length,
      needsSupport: memoryItems.filter((item) => item.status === 'needs_support').length,
      averageStrength: average(memoryItems.map((item) => item.strength))
    },
    ability: abilitySummaries,
    timeline: buildProgressTimeline({
      user,
      language,
      tasks,
      memoryItems
    }),
    errorThemes: buildErrorThemes({
      content,
      user,
      language,
      ability: abilitySummaries
    }),
    recentActivity: {
      eventCount: user.events.filter((event) => event.language === language).length,
      recentEvents,
      latestSummary,
      sessionCount: user.sessionHistory.filter((summary) => summary.language === language).length
    },
    nextAction: nextProgressAction({ reviews, tasks, user })
  };
}

function buildProgressTimeline({ user, language, tasks, memoryItems }) {
  const taskIds = new Set(tasks.map((task) => task.id));
  const expressionIds = new Set(memoryItems.map((item) => item.expressionId));
  const roleplayTurnDays = new Set(user.events
    .filter((event) => event.language === language && event.type === 'roleplay_turn_completed')
    .map((event) => dateKey(event.createdAt))
    .filter(Boolean));
  const days = new Map();
  const dayFor = (dateValue) => {
    const day = dateKey(dateValue);
    if (!day) return null;
    if (!days.has(day)) {
      days.set(day, {
        date: day,
        completedTasks: 0,
        roleplayTurns: 0,
        reviews: 0,
        memoryUpdates: 0,
        events: 0,
        sessions: 0
      });
    }
    return days.get(day);
  };

  for (const [taskId, progress] of Object.entries(user.progress)) {
    if (!taskIds.has(taskId)) continue;
    const day = dayFor(progress.completedAt);
    if (day) day.completedTasks += 1;
  }

  for (const event of user.events) {
    if (event.language !== language) continue;
    const day = dayFor(event.createdAt);
    if (!day) continue;
    day.events += 1;
    if (event.type === 'roleplay_turn_completed') day.roleplayTurns += 1;
    if (event.type === 'roleplay_ai_submitted' && !roleplayTurnDays.has(day.date)) day.roleplayTurns += 1;
    if (event.type?.startsWith('expression_review_')) day.reviews += 1;
  }

  for (const summary of user.sessionHistory) {
    if (summary.language !== language) continue;
    const day = dayFor(summary.completedAt);
    if (day) day.sessions += 1;
  }

  for (const item of memoryItems) {
    const history = Array.isArray(item.history) ? item.history : [];
    for (const entry of history) {
      if (entry.expressionId && !expressionIds.has(entry.expressionId)) continue;
      const day = dayFor(entry.createdAt || item.lastSeenAt);
      if (day) day.memoryUpdates += 1;
    }
  }

  return [...days.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-14);
}

function buildErrorThemes({ content, user, language, ability }) {
  const taskById = new Map(content.tasks.map((item) => [item.id, item]));
  const scenarioById = new Map(content.scenarios.map((item) => [item.id, item]));
  const expressionById = new Map(content.expressions.map((item) => [item.id, item]));
  const themes = new Map();
  const addTheme = ({ theme, source, taskId = null, expressionId = null, evidence = '' }) => {
    const cleanTheme = String(theme || '').trim();
    if (!cleanTheme) return;
    const key = expressionId || cleanTheme.toLowerCase();
    const item = themes.get(key) || {
      theme: cleanTheme,
      count: 0,
      sources: [],
      taskIds: [],
      expressionIds: [],
      evidence: []
    };
    item.count += 1;
    if (source) item.sources.push(source);
    if (taskId) item.taskIds.push(taskId);
    if (expressionId) item.expressionIds.push(expressionId);
    if (evidence) item.evidence.push(evidence);
    themes.set(key, item);
  };

  for (const [taskId, feedback] of Object.entries(user.feedback)) {
    const task = taskById.get(taskId);
    if (!task || scenarioById.get(task.scenario_id)?.language !== language) continue;
    for (const correction of normalizeEvidenceLines(feedback.result?.corrections || [])) {
      const expressionId = linkedExpressionId(correction, expressionById, language);
      const expression = expressionId ? expressionById.get(expressionId) : null;
      addTheme({
        theme: expression?.function || correction,
        source: 'roleplay_feedback',
        taskId,
        expressionId,
        evidence: correction
      });
    }
  }

  for (const item of ability) {
    for (const error of item.recentErrors || []) {
      addTheme({
        theme: item.dimension,
        source: 'ability_evidence',
        evidence: error
      });
    }
  }

  for (const item of Object.values(user.memory)) {
    const expression = expressionById.get(item.expressionId);
    if (expression?.language !== language || item.status !== 'needs_support') continue;
    addTheme({
      theme: expression.function || item.text || item.expressionId,
      source: 'expression_memory',
      expressionId: item.expressionId,
      evidence: item.text || expression.text
    });
  }

  return [...themes.values()]
    .map((item) => ({
      theme: item.theme,
      count: item.count,
      sources: uniqueRecent(item.sources),
      taskIds: uniqueRecent(item.taskIds),
      expressionIds: uniqueRecent(item.expressionIds),
      evidence: uniqueRecent(item.evidence)
    }))
    .sort((a, b) => b.count - a.count || a.theme.localeCompare(b.theme))
    .slice(0, 5);
}

function deriveAbilityEvidenceFromRuntime({ content, user, language }) {
  const scenarioById = new Map(content.scenarios.map((item) => [item.id, item]));
  const taskById = new Map(content.tasks.map((item) => [item.id, item]));
  const expressionById = new Map(content.expressions.map((item) => [item.id, item]));
  const buckets = new Map();
  const add = ({ dimension, score, practicedAt, successes = [], errors = [] }) => {
    if (!dimension) return;
    const bucket = buckets.get(dimension) || {
      dimension,
      scoreTotal: 0,
      evidenceCount: 0,
      recentSuccesses: [],
      recentErrors: [],
      lastPracticedAt: null
    };
    bucket.scoreTotal += Math.max(0, Math.min(1, Number(score || 0)));
    bucket.evidenceCount += 1;
    bucket.recentSuccesses.push(...normalizeEvidenceLines(successes));
    bucket.recentErrors.push(...normalizeEvidenceLines(errors));
    bucket.lastPracticedAt = latestIso(bucket.lastPracticedAt, practicedAt);
    buckets.set(dimension, bucket);
  };

  for (const [taskId, progress] of Object.entries(user.progress)) {
    const task = taskById.get(taskId);
    if (!task || scenarioById.get(task.scenario_id)?.language !== language) continue;
    add({
      dimension: task.focus_skill || 'speaking',
      score: 0.7,
      practicedAt: progress.completedAt,
      successes: [`Completed: ${task.title}`]
    });
  }

  for (const [taskId, feedback] of Object.entries(user.feedback)) {
    const task = taskById.get(taskId);
    if (!task || scenarioById.get(task.scenario_id)?.language !== language) continue;
    const result = feedback.result || {};
    const taskCompleted = Boolean(result.taskCompleted);
    add({
      dimension: task.focus_skill || 'speaking',
      score: taskCompleted ? 0.82 : 0.38,
      practicedAt: feedback.createdAt,
      successes: result.successes || [],
      errors: result.corrections || []
    });
    add({
      dimension: 'interaction',
      score: taskCompleted ? 0.78 : 0.35,
      practicedAt: feedback.createdAt,
      successes: result.successes || [],
      errors: result.corrections || []
    });
  }

  for (const [expressionId, item] of Object.entries(user.memory)) {
    if (expressionById.get(expressionId)?.language !== language) continue;
    add({
      dimension: 'vocabulary_use',
      score: Math.max(0.2, Number(item.strength || 0)),
      practicedAt: item.lastSeenAt,
      successes: item.successCount > 0 ? [item.text || expressionId] : [],
      errors: item.status === 'needs_support' ? [item.text || expressionId] : []
    });
  }

  return [...buckets.values()].map((bucket) => ({
    dimension: bucket.dimension,
    score: roundTo(bucket.scoreTotal / bucket.evidenceCount),
    confidence: roundTo(Math.min(0.95, 0.25 + bucket.evidenceCount * 0.12)),
    evidenceCount: bucket.evidenceCount,
    recentErrors: uniqueRecent(bucket.recentErrors),
    recentSuccesses: uniqueRecent(bucket.recentSuccesses),
    lastPracticedAt: bucket.lastPracticedAt
  }));
}

function normalizeAbilitySummary(item) {
  return {
    dimension: item.dimension,
    score: roundTo(item.score),
    confidence: roundTo(item.confidence),
    evidenceCount: Number(item.evidenceCount || 0),
    recentErrors: Array.isArray(item.recentErrors) ? item.recentErrors : [],
    recentSuccesses: Array.isArray(item.recentSuccesses) ? item.recentSuccesses : [],
    lastPracticedAt: item.lastPracticedAt || null
  };
}

function nextProgressAction({ reviews, tasks, user }) {
  if (reviews.length) {
    return {
      type: 'review_due',
      expressionId: reviews[0].expressionId,
      reason: reviews[0].reason
    };
  }
  const nextTask = tasks.find((task) => !user.progress[task.id]);
  if (nextTask) {
    return {
      type: 'continue_scenario',
      taskId: nextTask.id,
      reason: '继续完成一个未完成场景，给能力证据增加新样本。'
    };
  }
  return {
    type: 'expand_content',
    reason: '当前语言的 seed 任务已完成，可以添加新场景或提高支架难度。'
  };
}

function average(values) {
  const numbers = values.map(Number).filter((value) => !Number.isNaN(value));
  if (!numbers.length) return 0;
  return roundTo(numbers.reduce((sum, value) => sum + value, 0) / numbers.length);
}

function dateKey(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

function linkedExpressionId(text, expressionById, language) {
  const value = String(text || '');
  for (const [id, expression] of expressionById.entries()) {
    if (expression.language === language && value.includes(id)) {
      return id;
    }
  }
  return null;
}

function taskAbilityInfo(db, taskId) {
  if (!taskId) return null;
  return db.prepare(`
    SELECT tasks.title, tasks.focus_skill, scenarios.language_id
    FROM tasks
    JOIN scenarios ON scenarios.id = tasks.scenario_id
    WHERE tasks.id = ?
  `).get(taskId) || null;
}

function normalizeEvidenceLines(value) {
  const items = Array.isArray(value) ? value : [value];
  return items
    .map((item) => {
      if (typeof item === 'string') return item;
      if (!item || typeof item !== 'object') return '';
      return [item.issue, item.better, item.linked_expression_id]
        .filter(Boolean)
        .join(' ');
    })
    .map((item) => item.trim())
    .filter(Boolean);
}

function uniqueRecent(items) {
  return [...new Set(items.map((item) => String(item || '').trim()).filter(Boolean))].slice(-5);
}

function latestIso(current, candidate) {
  if (!candidate) return current;
  if (!current) return String(candidate);
  const currentDate = new Date(current);
  const candidateDate = new Date(candidate);
  if (Number.isNaN(candidateDate.getTime())) return current;
  if (Number.isNaN(currentDate.getTime())) return String(candidate);
  return candidateDate > currentDate ? String(candidate) : current;
}

function roundTo(value) {
  return Math.round(Number(value || 0) * 100) / 100;
}

function parseJson(value, fallback) {
  try {
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

function summaryFromRepositoryRow(row) {
  return {
    taskId: row.task_id,
    language: row.language_id,
    source: row.source,
    completedAt: row.completed_at,
    expressionIds: parseJson(row.expression_ids_json, [])
  };
}

function stableId(...parts) {
  return parts
    .map((part) => String(part ?? 'none').replace(/[^a-zA-Z0-9_-]+/g, '_'))
    .join('__')
    .slice(0, 240);
}

function contentRefsFromMetadata(metadata = {}) {
  const refs = {};
  for (const key of ['taskId', 'expressionId', 'expressions']) {
    if (metadata[key]) refs[key] = metadata[key];
  }
  return refs;
}

function languageIdForTask(db, taskId) {
  if (!taskId) return null;
  const row = db.prepare(`
    SELECT scenarios.language_id
    FROM tasks
    JOIN scenarios ON scenarios.id = tasks.scenario_id
    WHERE tasks.id = ?
  `).get(taskId);
  return row?.language_id || null;
}

function languageIdForExpression(db, expressionId) {
  if (!expressionId) return null;
  const row = db.prepare('SELECT language_id FROM expressions WHERE id = ?').get(expressionId);
  return row?.language_id || null;
}

function scenarioIdForTask(db, taskId) {
  if (!taskId) return null;
  const row = db.prepare('SELECT scenario_id FROM tasks WHERE id = ?').get(taskId);
  return row?.scenario_id || null;
}

function taskExists(db, taskId) {
  if (!taskId) return false;
  return Boolean(db.prepare('SELECT 1 AS ok FROM tasks WHERE id = ?').get(taskId));
}

function languageExists(db, languageId) {
  if (!languageId) return false;
  return Boolean(db.prepare('SELECT 1 AS ok FROM languages WHERE id = ?').get(languageId));
}

function defaultRuntime() {
  return {
    version: 'language-learning-runtime-v1',
    users: {
      local: defaultUserState()
    }
  };
}

function normalizeRuntime(runtime) {
  const safeRuntime = runtime && typeof runtime === 'object' ? runtime : defaultRuntime();
  safeRuntime.version = safeRuntime.version || 'language-learning-runtime-v1';
  safeRuntime.users = safeRuntime.users || {};
  safeRuntime.users.local = safeRuntime.users.local || defaultUserState();
  return safeRuntime;
}

function getUserState(runtime, userId) {
  runtime.users[userId] = runtime.users[userId] || defaultUserState();
  return runtime.users[userId];
}

function defaultUserState() {
  return {
    progress: {},
    events: [],
    feedback: {},
    memory: {},
    latestSummary: null,
    sessionHistory: []
  };
}

function sanitizeState(value) {
  const state = value && typeof value === 'object' ? value : {};
  return {
    progress: plainObject(state.progress),
    events: Array.isArray(state.events) ? state.events.slice(-100) : [],
    feedback: plainObject(state.feedback),
    memory: plainObject(state.memory),
    latestSummary: state.latestSummary || null,
    sessionHistory: Array.isArray(state.sessionHistory) ? state.sessionHistory.slice(0, 20) : []
  };
}

function plainObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function userIdFrom(url) {
  return url.searchParams.get('userId') || 'local';
}

async function readJsonBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 1024 * 1024) {
      throw new Error('Request body too large');
    }
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  return text ? JSON.parse(text) : {};
}

async function serveStatic({ request, response, root, pathname }) {
  const requestPath = pathname === '/' ? '/language-learning-prototype.html' : pathname;
  const filePath = path.normalize(path.join(root, requestPath));
  const relative = path.relative(root, filePath);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    sendEmpty(response, 403);
    return;
  }

  try {
    const body = await readFile(filePath);
    response.writeHead(200, {
      'Content-Type': contentType(filePath),
      'Cache-Control': 'no-store'
    });
    if (request.method === 'HEAD') {
      response.end();
    } else {
      response.end(body);
    }
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EISDIR') {
      sendEmpty(response, 404);
      return;
    }
    throw error;
  }
}

function sendJson(response, status, value) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS'
  });
  response.end(`${JSON.stringify(value, null, 2)}\n`);
}

function sendEmpty(response, status) {
  response.writeHead(status, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS'
  });
  response.end();
}

function contentType(filePath) {
  const ext = path.extname(filePath);
  const types = {
    '.css': 'text/css; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.sql': 'text/plain; charset=utf-8'
  };
  return types[ext] || 'application/octet-stream';
}

function parsePort() {
  const portIndex = process.argv.indexOf('--port');
  return Number(process.argv[portIndex + 1] || process.env.PORT || 8022);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = parsePort();
  const server = await createLanguageLearningServer();
  server.listen(port, '127.0.0.1', () => {
    const address = server.address();
    console.log(`Language learning API ready at http://127.0.0.1:${address.port}`);
  });
}
