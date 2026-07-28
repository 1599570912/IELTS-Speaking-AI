import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createLanguageLearningServer } from './language-learning-api.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tempDir = await mkdtemp(path.join(os.tmpdir(), 'language-learning-api-'));
const statePath = path.join(tempDir, 'state.json');
const server = await createLanguageLearningServer({ root, statePath });

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

function close(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

async function request(origin, pathname, options = {}) {
  const response = await fetch(`${origin}${pathname}`, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json'
    },
    body: Object.hasOwn(options, 'body') ? JSON.stringify(options.body) : undefined
  });
  assert(response.ok, `${pathname} failed with ${response.status}`);
  const contentType = response.headers.get('content-type') || '';
  return contentType.includes('application/json') ? response.json() : response.text();
}

function assertNoKey(value, forbiddenKey, currentPath = '$') {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoKey(item, forbiddenKey, `${currentPath}[${index}]`));
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    assert(key !== forbiddenKey, `provider payload should not include internal ${forbiddenKey} key at ${currentPath}.${key}`);
    assertNoKey(child, forbiddenKey, `${currentPath}.${key}`);
  }
}

let failed = 0;
const checks = [];

function check(name, fn) {
  checks.push({ name, fn });
}

const port = await listen(server);
const origin = `http://127.0.0.1:${port}`;

check('health endpoint reports local API providers', async () => {
  const health = await request(origin, '/api/health');
  assert(health.ok, 'health should be ok');
  assert(health.roleplay_provider === 'server_rule_based', 'roleplay provider should be server-side rule based');
  assert(health.roleplay_contract === 'roleplay_feedback_v1', 'roleplay contract should be reported');
  assert(health.roleplay_provider_status === 'ready', 'roleplay provider should be ready');
  assert(health.state_backend === 'file', 'default state backend should stay file-backed');
  assert(health.speech_provider === 'browser_speech_api_transcript', 'speech provider should describe browser transcript flow');
});

check('content and static table endpoints expose seed data', async () => {
  const content = await request(origin, '/api/content');
  const tables = await request(origin, '/api/tables');
  assert(content.scenarios.length >= 10, 'content should include scenarios');
  assert(tables.tables.tasks.length === content.tasks.length, 'table mock task count should match seed tasks');
  assert(tables.tables.practice_activities.length === content.practice_activities.length, 'table mock activity count should match seed activities');
});

check('daily pack endpoint uses persisted user state shape', async () => {
  const state = await request(origin, '/api/state');
  assert(Object.keys(state.progress).length === 0, 'initial progress should be empty');
  const pack = await request(origin, '/api/daily-pack?language=en&minutes=18');
  assert(pack.items.length > 0, 'daily pack should include tasks');
  assert(Array.isArray(pack.reviews), 'daily pack should include reviews array');
});

check('file state remains readable during concurrent mutations', async () => {
  const concurrentStatePath = path.join(tempDir, 'concurrent-state.json');
  const concurrentServer = await createLanguageLearningServer({ root, statePath: concurrentStatePath });
  const concurrentPort = await listen(concurrentServer);
  const concurrentOrigin = `http://127.0.0.1:${concurrentPort}`;
  try {
    const writes = Array.from({ length: 12 }, (_, index) => request(concurrentOrigin, '/api/state', {
      method: 'PUT',
      body: {
        progress: {},
        events: [{
          type: 'concurrent_write',
          language: 'en',
          metadata: { index, payload: 'x'.repeat(12000) },
          createdAt: new Date(2026, 6, 15, 0, 0, index).toISOString()
        }],
        feedback: {},
        memory: {},
        latestSummary: null,
        sessionHistory: []
      }
    }));
    const reads = Array.from({ length: 30 }, () => request(concurrentOrigin, '/api/state'));
    await Promise.all([...writes, ...reads]);
    const persisted = JSON.parse(await readFile(concurrentStatePath, 'utf8'));
    assert(persisted.users.local.events[0]?.type === 'concurrent_write', 'concurrent writes should leave a complete state snapshot');
  } finally {
    await close(concurrentServer);
  }
});

check('roleplay endpoint evaluates, completes task, and persists state', async () => {
  const result = await request(origin, '/api/roleplay', {
    method: 'POST',
    body: {
      taskId: 'en_coffee_order_iced_latte',
      response: 'Could I have an iced latte without sugar, please?'
    }
  });
  assert(result.result.taskCompleted, 'roleplay should complete the task');
  assert(result.result.provider === 'server_rule_based', 'roleplay should run through server provider');
  assert(result.result.contractVersion === 'roleplay_feedback_v1', 'roleplay should use the feedback contract');
  assert(result.state.progress.en_coffee_order_iced_latte, 'completed task should be in progress');
  assert(result.state.memory.en_could_i_have, 'memory should include target expression');
  assert(result.state.feedback.en_coffee_order_iced_latte, 'feedback should be persisted');

  const saved = JSON.parse(await readFile(statePath, 'utf8'));
  assert(saved.users.local.progress.en_coffee_order_iced_latte, 'state file should persist completed task');
});

check('progress endpoint summarizes learning state and ability signals', async () => {
  const partialRoleplay = await request(origin, '/api/roleplay', {
    method: 'POST',
    body: {
      taskId: 'en_coffee_order_iced_latte',
      response: 'Could I have an iced latte, please?'
    }
  });
  assert(partialRoleplay.result.taskCompleted, 'partial roleplay should still complete with one target expression');
  assert(partialRoleplay.result.corrections.some((item) => item.includes('without')), 'partial roleplay should create a missing-expression correction');

  const progress = await request(origin, '/api/progress?language=en');
  assert(progress.language === 'en', 'progress summary should be language-scoped');
  assert(progress.taskCompletion.completed >= 1, 'progress summary should count completed tasks');
  assert(progress.taskCompletion.total > progress.taskCompletion.completed, 'progress summary should include total task count');
  assert(progress.memory.tracked >= 1, 'progress summary should count tracked expressions');
  assert(progress.ability.some((item) => item.dimension === 'speaking' && item.evidenceCount >= 1), 'progress summary should include speaking ability evidence');
  assert(progress.ability.some((item) => item.dimension === 'interaction'), 'progress summary should include interaction ability evidence');
  assert(progress.ability.some((item) => item.dimension === 'vocabulary_use'), 'progress summary should include vocabulary ability evidence');
  assert(progress.timeline.some((item) => item.completedTasks >= 1), 'progress timeline should include completed task counts');
  assert(progress.timeline.some((item) => item.roleplayTurns >= 1), 'progress timeline should include roleplay turns');
  assert(progress.errorThemes.some((item) => item.sources.includes('roleplay_feedback') && item.evidence.some((line) => line.includes('without'))), 'progress summary should derive recurring error themes from feedback corrections');
  assert(progress.recentActivity.latestSummary?.source === 'roleplay_completion', 'progress summary should include latest session summary');
  assert(progress.nextAction?.type, 'progress summary should recommend a next action');
});

check('roleplay completion feeds expression memory and due review pack', async () => {
  const loopStatePath = path.join(tempDir, 'loop-state.json');
  const loopServer = await createLanguageLearningServer({ root, statePath: loopStatePath });
  const loopPort = await listen(loopServer);
  const loopOrigin = `http://127.0.0.1:${loopPort}`;

  try {
    const roleplay = await request(loopOrigin, '/api/roleplay', {
      method: 'POST',
      body: {
        taskId: 'en_coffee_order_iced_latte',
        response: 'Could I have an iced latte without sugar, please?'
      }
    });
    assert(roleplay.state.progress.en_coffee_order_iced_latte, 'roleplay should persist task progress');
    assert(roleplay.state.memory.en_could_i_have, 'roleplay should activate expression memory');
    assert(roleplay.state.latestSummary?.source === 'roleplay_completion', 'roleplay should create a completion summary');

    const runtime = JSON.parse(await readFile(loopStatePath, 'utf8'));
    runtime.users.local.memory.en_could_i_have.nextDueAt = '2000-01-01T00:00:00.000Z';
    await writeFile(loopStatePath, `${JSON.stringify(runtime, null, 2)}\n`, 'utf8');

    const pack = await request(loopOrigin, '/api/daily-pack?language=en&minutes=18');
    const dueReview = pack.reviews.find((item) => item.expressionId === 'en_could_i_have');
    assert(dueReview, 'daily pack should include the due expression after roleplay completion');
    assert(dueReview.expression.text === 'Could I have {item}?', 'due review should include expression details');
    assert(dueReview.reason, 'due review should explain why it is appearing');
  } finally {
    await close(loopServer);
  }
});

check('external roleplay provider falls back through the same contract', async () => {
  let providerPayload = null;
  const fallbackServer = await createLanguageLearningServer({
    root,
    statePath: path.join(tempDir, 'fallback-state.json'),
    env: {
      LANGUAGE_LEARNING_ROLEPLAY_PROVIDER: 'http',
      LANGUAGE_LEARNING_ROLEPLAY_ENDPOINT: 'http://127.0.0.1/unavailable-roleplay'
    },
    fetch: async (_url, options) => {
      providerPayload = JSON.parse(options.body);
      return {
        ok: false,
        status: 503,
        json: async () => ({})
      };
    }
  });
  const fallbackPort = await listen(fallbackServer);
  const fallbackOrigin = `http://127.0.0.1:${fallbackPort}`;

  try {
    const health = await request(fallbackOrigin, '/api/health');
    assert(health.roleplay_provider === 'external_ai_http', 'health should report configured external provider');
    assert(health.roleplay_contract === 'roleplay_feedback_v1', 'external provider should share contract');

    const result = await request(fallbackOrigin, '/api/roleplay', {
      method: 'POST',
      body: {
        taskId: 'en_coffee_order_iced_latte',
        response: 'Could I have an iced latte without sugar, please?'
      }
    });
    assert(providerPayload.contractVersion === 'roleplay_feedback_v1', 'external provider payload should include contract version');
    assert(providerPayload.task.id === 'en_coffee_order_iced_latte', 'external provider payload should include task identity');
    assert(providerPayload.scenario.learnerRole === 'customer', 'external provider payload should include scenario role');
    assert(providerPayload.targetExpressions.length > 0, 'external provider payload should include target expressions');
    assertNoKey(providerPayload, 'raw');
    assert(result.result.taskCompleted, 'fallback roleplay should still complete the task');
    assert(result.result.provider === 'server_rule_based', 'fallback should use rule-based provider output');
    assert(result.result.providerFallbackFrom === 'external_ai_http', 'fallback should report failed provider');
    assert(result.result.contractVersion === 'roleplay_feedback_v1', 'fallback result should keep contract version');
  } finally {
    await close(fallbackServer);
  }
});

check('external roleplay provider response normalizes and persists', async () => {
  let providerPayload = null;
  const aiServer = await createLanguageLearningServer({
    root,
    statePath: path.join(tempDir, 'ai-state.json'),
    env: {
      LANGUAGE_LEARNING_ROLEPLAY_PROVIDER: 'http',
      LANGUAGE_LEARNING_ROLEPLAY_ENDPOINT: 'http://127.0.0.1/mock-roleplay',
      LANGUAGE_LEARNING_ROLEPLAY_API_KEY: 'test-secret'
    },
    fetch: async (_url, options) => {
      providerPayload = JSON.parse(options.body);
      assert(options.headers.Authorization === 'Bearer test-secret', 'external provider request should use server-side API key');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          task_completed: true,
          successes: ['You completed the order politely.'],
          corrections: [{
            issue: 'Add the option in one smooth sentence.',
            better: 'Could I have an iced latte without sugar, please?',
            linked_expression_id: 'en_without_noun'
          }],
          better_version: 'Could I have an iced latte without sugar, please?',
          next_action: 'Reuse "Could I have..." in the next service scenario.',
          counterpart_message: 'Sure. One iced latte without sugar.',
          task_progress: 'completed'
        })
      };
    }
  });
  const aiPort = await listen(aiServer);
  const aiOrigin = `http://127.0.0.1:${aiPort}`;

  try {
    const result = await request(aiOrigin, '/api/roleplay', {
      method: 'POST',
      body: {
        taskId: 'en_coffee_order_iced_latte',
        response: 'Could I have an iced latte without sugar, please?'
      }
    });
    assert(providerPayload.contractVersion === 'roleplay_feedback_v1', 'external provider payload should include contract version');
    assertNoKey(providerPayload, 'raw');
    assert(result.result.taskCompleted, 'external provider completion should complete task');
    assert(result.result.provider === 'external_ai_http', 'successful external provider should be reported');
    assert(result.result.counterpartMessage.includes('iced latte'), 'external counterpart message should be normalized');
    assert(result.result.taskProgress === 'completed', 'external task progress should be normalized');
    assert(result.result.corrections[0].includes('Could I have'), 'object corrections should be flattened for current UI');
    assert(result.state.progress.en_coffee_order_iced_latte, 'external provider completion should persist progress');
    assert(result.state.feedback.en_coffee_order_iced_latte.result.provider === 'external_ai_http', 'external feedback should be persisted');
  } finally {
    await close(aiServer);
  }
});

check('model-backed provider outage falls back and preserves learning loop', async () => {
  const outageStatePath = path.join(tempDir, 'provider-outage-state.json');
  const outageServer = await createLanguageLearningServer({
    root,
    statePath: outageStatePath,
    env: {
      LANGUAGE_LEARNING_ROLEPLAY_PROVIDER: 'http',
      LANGUAGE_LEARNING_ROLEPLAY_ENDPOINT: 'http://127.0.0.1:8024/roleplay'
    },
    fetch: async () => ({
      ok: false,
      status: 503,
      json: async () => ({
        error: 'missing_openai_api_key',
        message: 'Set OPENAI_API_KEY before using the model-backed roleplay provider.'
      })
    })
  });
  const outagePort = await listen(outageServer);
  const outageOrigin = `http://127.0.0.1:${outagePort}`;

  try {
    const result = await request(outageOrigin, '/api/roleplay', {
      method: 'POST',
      body: {
        taskId: 'en_coffee_order_iced_latte',
        response: 'Could I have an iced latte without sugar, please?'
      }
    });
    assert(result.result.taskCompleted, 'fallback should still complete task when model provider is unavailable');
    assert(result.result.provider === 'server_rule_based', 'model provider outage should fall back to rule-based provider');
    assert(result.result.providerFallbackFrom === 'external_ai_http', 'result should report provider fallback');
    assert(result.state.memory.en_could_i_have, 'fallback completion should still update expression memory');
    assert(result.state.latestSummary?.source === 'roleplay_completion', 'fallback completion should still create session summary');
  } finally {
    await close(outageServer);
  }
});

check('expression review endpoint updates memory history', async () => {
  const result = await request(origin, '/api/expression-review', {
    method: 'POST',
    body: {
      expressionId: 'en_could_i_have',
      success: true,
      source: 'validation'
    }
  });
  assert(result.memoryItem.status === 'reviewing', 'second success should move expression to reviewing');
  assert(result.memoryItem.history.length >= 2, 'expression review should append history');
});

check('speech check endpoint returns pronunciation feedback', async () => {
  const result = await request(origin, '/api/speech/check', {
    method: 'POST',
    body: {
      taskId: 'en_coffee_order_iced_latte',
      transcript: 'Could I have an iced latte?'
    }
  });
  assert(result.provider === 'browser_speech_api_transcript', 'speech check should report transcript provider');
  assert(result.available, 'speech check should mark transcript as available');
  assert(result.pronunciationFeedback.length > 0, 'speech check should include feedback');
});

check('server serves prototype page from same origin', async () => {
  const page = await request(origin, '/language-learning-prototype.html');
  assert(page.includes('language-learning-prototype.js'), 'prototype page should include app script');
  assert(page.includes('language-learning-engine.js'), 'prototype page should include engine script');
});

try {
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
} finally {
  await close(server);
  await rm(tempDir, { recursive: true, force: true });
}

if (failed) {
  console.error(`\n${failed} validation check(s) failed.`);
  process.exit(1);
}

console.log(`\n${checks.length} API validation checks passed.`);
