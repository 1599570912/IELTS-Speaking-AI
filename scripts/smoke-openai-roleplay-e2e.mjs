import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLanguageLearningServer } from './language-learning-api.mjs';
import { createOpenAIRoleplayProviderServer } from './openai-roleplay-provider.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const model = process.env.OPENAI_ROLEPLAY_MODEL || process.env.OPENAI_MODEL || '';
const timeoutMs = Number(process.env.OPENAI_ROLEPLAY_SMOKE_TIMEOUT_MS || 90000);

if (!process.env.OPENAI_API_KEY || !model) {
  console.log('skipped - set OPENAI_API_KEY and OPENAI_ROLEPLAY_MODEL or OPENAI_MODEL to run the real OpenAI roleplay smoke.');
  process.exit(0);
}

if (typeof fetch !== 'function') {
  console.log('skipped - this Node runtime does not expose fetch.');
  process.exit(0);
}

const tempDir = await mkdtemp(path.join(os.tmpdir(), 'openai-roleplay-e2e-'));
const statePath = path.join(tempDir, 'state.json');
let providerServer;
let apiServer;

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
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${origin}${pathname}`, {
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json'
      },
      body: Object.hasOwn(options, 'body') ? JSON.stringify(options.body) : undefined,
      signal: controller.signal
    });
    const contentType = response.headers.get('content-type') || '';
    const body = contentType.includes('application/json') ? await response.json() : await response.text();
    if (!response.ok) {
      throw new Error(`${pathname} failed with ${response.status}: ${JSON.stringify(body)}`);
    }
    return body;
  } finally {
    clearTimeout(timeout);
  }
}

try {
  providerServer = createOpenAIRoleplayProviderServer();
  const providerPort = await listen(providerServer);
  const providerOrigin = `http://127.0.0.1:${providerPort}`;

  const providerHealth = await request(providerOrigin, '/health');
  assert(providerHealth.configured, 'OpenAI provider should be configured for real smoke');
  assert(providerHealth.status === 'ready', `OpenAI provider should be ready, got ${providerHealth.status}`);

  apiServer = await createLanguageLearningServer({
    root,
    statePath,
    env: {
      ...process.env,
      LANGUAGE_LEARNING_ROLEPLAY_PROVIDER: 'http',
      LANGUAGE_LEARNING_ROLEPLAY_ENDPOINT: `${providerOrigin}/roleplay`
    }
  });
  const apiPort = await listen(apiServer);
  const apiOrigin = `http://127.0.0.1:${apiPort}`;

  const apiHealth = await request(apiOrigin, '/api/health');
  assert(apiHealth.roleplay_provider === 'external_ai_http', 'language API should route roleplay through the external provider');
  assert(apiHealth.roleplay_contract === 'roleplay_feedback_v1', 'language API should report the roleplay contract');

  const taskId = 'en_coffee_order_iced_latte';
  const expressionId = 'en_could_i_have';
  const roleplay = await request(apiOrigin, '/api/roleplay', {
    method: 'POST',
    body: {
      taskId,
      response: 'Could I have an iced latte without sugar, please?'
    }
  });

  assert(roleplay.result.provider === 'external_ai_http', `expected OpenAI provider path, got ${roleplay.result.provider}`);
  assert(!roleplay.result.providerFallbackFrom, `unexpected provider fallback from ${roleplay.result.providerFallbackFrom}`);
  assert(roleplay.result.contractVersion === 'roleplay_feedback_v1', 'roleplay result should use the contract version');
  assert(roleplay.result.taskCompleted, 'provider-backed roleplay should complete the exact coffee order task');
  assert(roleplay.state.progress[taskId], 'provider-backed completion should persist task progress');
  assert(roleplay.state.memory[expressionId], 'provider-backed completion should update expression memory');
  assert(roleplay.state.feedback[taskId]?.result?.provider === 'external_ai_http', 'provider-backed feedback should be persisted');
  console.log('ok - real OpenAI provider completed roleplay through the language API');

  const runtime = JSON.parse(await readFile(statePath, 'utf8'));
  runtime.users.local.memory[expressionId].nextDueAt = '2000-01-01T00:00:00.000Z';
  await writeFile(statePath, `${JSON.stringify(runtime, null, 2)}\n`, 'utf8');

  const pack = await request(apiOrigin, '/api/daily-pack?language=en&minutes=18');
  const dueReview = pack.reviews.find((item) => item.expressionId === expressionId);
  assert(dueReview, 'daily pack should include the provider-completed expression when it is due');
  assert(dueReview.expression.text === 'Could I have {item}?', 'due review should include expression details');
  console.log('ok - provider-backed completion feeds expression memory and due review');

  console.log('\nOpenAI roleplay e2e smoke passed.');
} finally {
  await close(apiServer);
  await close(providerServer);
  await rm(tempDir, { recursive: true, force: true });
}
