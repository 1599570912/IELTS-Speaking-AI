import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createLanguageLearningServer } from './language-learning-api.mjs';

let DatabaseSync;
try {
  ({ DatabaseSync } = await import('node:sqlite'));
} catch (error) {
  console.log('skipped - this Node runtime does not expose node:sqlite for API state smoke.');
  process.exit(0);
}

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tempDir = await mkdtemp(path.join(os.tmpdir(), 'language-state-sqlite-'));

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
  if (!server) return Promise.resolve();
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
  return response.json();
}

async function withStateServer({ stateBackend, sqliteStatePath }, fn) {
  const server = await createLanguageLearningServer({
    root,
    stateBackend,
    sqliteStatePath
  });
  const port = await listen(server);
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await close(server);
  }
}

async function smokeStateBackend({ stateBackend, sqliteStatePath }) {
  await withStateServer({ stateBackend, sqliteStatePath }, async (origin) => {
    const health = await request(origin, '/api/health');
    assert(health.state_backend === stateBackend, `health should report ${stateBackend} state backend`);

    const roleplay = await request(origin, '/api/roleplay', {
      method: 'POST',
      body: {
        taskId: 'en_coffee_order_iced_latte',
        response: 'Could I have an iced latte without sugar, please?'
      }
    });
    assert(roleplay.state.progress.en_coffee_order_iced_latte, 'sqlite state should persist task progress');
    assert(roleplay.state.memory.en_could_i_have, 'sqlite state should persist expression memory');
    assert(roleplay.state.feedback.en_coffee_order_iced_latte, 'sqlite state should persist roleplay feedback');

    const review = await request(origin, '/api/expression-review', {
      method: 'POST',
      body: {
        expressionId: 'en_could_i_have',
        success: true,
        source: 'sqlite_state_smoke'
      }
    });
    assert(review.memoryItem.successCount >= 2, 'sqlite state should update expression review count');

    const partialRoleplay = await request(origin, '/api/roleplay', {
      method: 'POST',
      body: {
        taskId: 'en_coffee_order_iced_latte',
        response: 'Could I have an iced latte, please?'
      }
    });
    assert(partialRoleplay.result.corrections.some((item) => item.includes('without')), 'sqlite state should persist correction-bearing roleplay feedback');

    const pack = await request(origin, '/api/daily-pack?language=en&minutes=18');
    assert(pack.items.length > 0, 'sqlite state should generate a daily pack');
    assert(Array.isArray(pack.reviews), 'sqlite state should return daily pack reviews');
  });

  await withStateServer({ stateBackend, sqliteStatePath }, async (origin) => {
    const state = await request(origin, '/api/state');
    assert(state.progress.en_coffee_order_iced_latte, 'sqlite state should survive server restart');
    assert(state.memory.en_could_i_have?.successCount >= 2, 'sqlite expression memory should survive server restart');
    assert(state.feedback.en_coffee_order_iced_latte?.result?.provider === 'server_rule_based', 'sqlite feedback should survive server restart');
    assert(state.latestSummary?.source === 'roleplay_completion', 'sqlite latest summary should survive server restart');
    assert(state.events.some((event) => event.type === 'expression_review_succeeded'), 'sqlite events should survive server restart');

    const progress = await request(origin, '/api/progress?language=en');
    assert(progress.taskCompletion.completed >= 1, 'sqlite progress summary should count completed tasks');
    assert(progress.memory.tracked >= 1, 'sqlite progress summary should count tracked expressions');
    assert(progress.ability.some((item) => item.dimension === 'speaking'), 'sqlite progress summary should include speaking ability');
    assert(progress.ability.some((item) => item.dimension === 'interaction'), 'sqlite progress summary should include interaction ability');
    assert(progress.ability.some((item) => item.dimension === 'vocabulary_use'), 'sqlite progress summary should include vocabulary ability');
    assert(progress.timeline.some((item) => item.completedTasks >= 1), 'sqlite progress timeline should include completed tasks');
    assert(progress.timeline.some((item) => item.roleplayTurns >= 1), 'sqlite progress timeline should include roleplay turns');
    assert(progress.errorThemes.some((item) => item.sources.includes('roleplay_feedback') && item.evidence.some((line) => line.includes('without'))), 'sqlite progress summary should derive error themes from feedback');
    assert(progress.nextAction?.type, 'sqlite progress summary should include a next action');
  });
}

function assertSnapshotStore(sqliteStatePath) {
  const db = new DatabaseSync(sqliteStatePath, { readOnly: true });
  try {
    const row = db.prepare('SELECT version, runtime_json FROM runtime_snapshots WHERE id = ?').get('default');
    assert(row?.version === 'language-learning-runtime-v1', 'sqlite snapshot should store runtime version');
    const runtime = JSON.parse(row.runtime_json);
    assert(runtime.users.local.progress.en_coffee_order_iced_latte, 'sqlite snapshot should contain local user progress');
  } finally {
    db.close();
  }
}

function assertRepositoryStore(sqliteStatePath) {
  const db = new DatabaseSync(sqliteStatePath, { readOnly: true });
  try {
    const progress = db.prepare('SELECT task_id, expressions_json FROM task_progress_states WHERE user_id = ?').get('local');
    assert(progress?.task_id === 'en_coffee_order_iced_latte', 'repository should persist task progress row');
    assert(JSON.parse(progress.expressions_json).includes('en_could_i_have'), 'repository progress row should persist expression ids');

    const memory = db.prepare(`
      SELECT expression_id, success_count, last_task_id
      FROM expression_memory_states
      WHERE user_id = ? AND expression_id = ?
    `).get('local', 'en_could_i_have');
    assert(memory?.success_count >= 2, 'repository should persist expression memory row');
    assert(memory.last_task_id === 'en_coffee_order_iced_latte', 'repository should persist memory last task');

    const eventCount = db.prepare('SELECT COUNT(*) AS count FROM learning_events WHERE user_id = ?').get('local').count;
    assert(eventCount >= 2, 'repository should persist learning events');

    const latestSummary = db.prepare('SELECT source FROM session_summaries WHERE user_id = ? AND is_latest = 1').get('local');
    assert(latestSummary?.source === 'roleplay_completion', 'repository should persist latest session summary');

    const roleplay = db.prepare('SELECT result_json FROM roleplay_sessions WHERE user_id = ? AND task_id = ?').get('local', 'en_coffee_order_iced_latte');
    assert(JSON.parse(roleplay.result_json).provider === 'server_rule_based', 'repository should persist roleplay result');

    const dailyPack = db.prepare(`
      SELECT estimated_minutes, reason, items_json, reviews_json
      FROM daily_packs
      WHERE user_id = ? AND language_id = ?
    `).get('local', 'en');
    assert(dailyPack?.estimated_minutes === 18, 'repository should persist daily pack estimated minutes');
    assert(dailyPack.reason, 'repository should persist daily pack reason');
    const packItems = JSON.parse(dailyPack.items_json);
    const packReviews = JSON.parse(dailyPack.reviews_json);
    assert(packItems.some((item) => item.task_id), 'repository should persist daily pack task refs');
    assert(Array.isArray(packReviews), 'repository should persist daily pack review refs');

    const speakingAbility = db.prepare(`
      SELECT score, confidence, evidence_count, recent_successes_json, recent_errors_json
      FROM ability_evidence
      WHERE user_id = ? AND language_id = ? AND dimension = ?
    `).get('local', 'en', 'speaking');
    assert(speakingAbility?.score > 0, 'repository should derive speaking ability score');
    assert(speakingAbility.confidence > 0, 'repository should derive speaking ability confidence');
    assert(speakingAbility.evidence_count >= 2, 'repository should count speaking ability evidence from progress and feedback');
    assert(JSON.parse(speakingAbility.recent_successes_json).length > 0, 'repository should persist ability successes');
    assert(Array.isArray(JSON.parse(speakingAbility.recent_errors_json)), 'repository should persist ability errors as JSON');

    const interactionAbility = db.prepare(`
      SELECT evidence_count
      FROM ability_evidence
      WHERE user_id = ? AND language_id = ? AND dimension = ?
    `).get('local', 'en', 'interaction');
    assert(interactionAbility?.evidence_count >= 1, 'repository should derive interaction ability from roleplay feedback');

    const vocabularyAbility = db.prepare(`
      SELECT evidence_count
      FROM ability_evidence
      WHERE user_id = ? AND language_id = ? AND dimension = ?
    `).get('local', 'en', 'vocabulary_use');
    assert(vocabularyAbility?.evidence_count >= 1, 'repository should derive vocabulary ability from expression memory');

    const snapshotTable = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'runtime_snapshots'").get();
    assert(!snapshotTable, 'repository backend should not use runtime snapshot table');
  } finally {
    db.close();
  }
}

try {
  const snapshotPath = path.join(tempDir, 'state-snapshot.sqlite');
  await smokeStateBackend({ stateBackend: 'sqlite', sqliteStatePath: snapshotPath });
  assertSnapshotStore(snapshotPath);

  const repositoryPath = path.join(tempDir, 'state-repository.sqlite');
  await smokeStateBackend({ stateBackend: 'sqlite_repository', sqliteStatePath: repositoryPath });
  assertRepositoryStore(repositoryPath);

  console.log('sqlite state ok - snapshot and repository backends persisted API state, daily packs, ability evidence, and progress summaries');
} finally {
  await rm(tempDir, { recursive: true, force: true });
}
