import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createOpenAIRoleplayProviderServer } from './openai-roleplay-provider.mjs';

const tempDir = await mkdtemp(path.join(os.tmpdir(), 'openai-roleplay-provider-'));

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
  const contentType = response.headers.get('content-type') || '';
  const body = contentType.includes('application/json') ? await response.json() : await response.text();
  return { response, body };
}

const providerInput = {
  contractVersion: 'roleplay_feedback_v1',
  language: 'en',
  learnerLevel: 'A1',
  scenario: {
    id: 'en_daily_coffee_shop',
    title: 'Ordering at a coffee shop',
    setting: 'A small coffee shop in the morning',
    learnerRole: 'customer',
    counterpartRole: 'barista',
    communicationGoals: ['order_item']
  },
  task: {
    id: 'en_coffee_order_iced_latte',
    title: 'Order an iced latte without sugar',
    goal: 'Ask for a drink and change two options politely.',
    successCriteria: ['uses a polite request pattern'],
    focusSkill: 'speaking',
    reuseTargets: ['en_could_i_have', 'en_without_noun']
  },
  dialogue: {
    id: 'en_coffee_order_iced_latte_dialogue',
    lines: []
  },
  activities: [],
  targetExpressions: [{
    id: 'en_could_i_have',
    text: 'Could I have {item}?',
    translation: '我可以要……吗？',
    function: 'polite_request',
    formality: 'polite_daily',
    level: 'A1',
    slots: [],
    exampleVariations: ['Could I have a latte?'],
    naturalnessNotes: 'Useful in service situations.'
  }],
  learnerResponse: 'Could I have an iced latte without sugar, please?'
};

const checks = [];
let failed = 0;

function check(name, fn) {
  checks.push({ name, fn });
}

check('health reports missing key without calling OpenAI', async () => {
  const server = createOpenAIRoleplayProviderServer({ env: {}, fetch: async () => {
    throw new Error('fetch should not be called without an API key');
  } });
  const port = await listen(server);
  const origin = `http://127.0.0.1:${port}`;

  try {
    const health = await request(origin, '/health');
    assert(health.response.ok, 'health should be ok without API key');
    assert(health.body.provider === 'openai_responses', 'health should report OpenAI Responses provider');
    assert(health.body.contractVersion === 'roleplay_feedback_v1', 'health should report contract');
    assert(!health.body.configured, 'health should report missing key');

    const roleplay = await request(origin, '/roleplay', {
      method: 'POST',
      body: providerInput
    });
    assert(roleplay.response.status === 503, 'roleplay should fail safely without API key');
    assert(roleplay.body.error === 'missing_openai_api_key', 'missing key error should be explicit');
  } finally {
    await close(server);
  }
});

check('roleplay endpoint requires an explicit model', async () => {
  const server = createOpenAIRoleplayProviderServer({
    env: {
      OPENAI_API_KEY: 'test-openai-key'
    },
    fetch: async () => {
      throw new Error('fetch should not be called without a configured model');
    }
  });
  const port = await listen(server);
  const origin = `http://127.0.0.1:${port}`;

  try {
    const health = await request(origin, '/health');
    assert(health.response.ok, 'health should be ok without configured model');
    assert(health.body.status === 'missing_openai_model', 'health should report missing model');
    assert(!health.body.configured, 'health should not be configured without model');

    const roleplay = await request(origin, '/roleplay', {
      method: 'POST',
      body: providerInput
    });
    assert(roleplay.response.status === 503, 'roleplay should fail safely without model');
    assert(roleplay.body.error === 'missing_openai_model', 'missing model error should be explicit');
  } finally {
    await close(server);
  }
});

check('roleplay endpoint sends structured OpenAI request and returns contract output', async () => {
  let openAIRequest = null;
  const server = createOpenAIRoleplayProviderServer({
    env: {
      OPENAI_API_KEY: 'test-openai-key',
      OPENAI_ROLEPLAY_MODEL: 'test-roleplay-model',
      OPENAI_BASE_URL: 'https://mock.openai.local/v1'
    },
    fetch: async (url, options) => {
      openAIRequest = {
        url,
        headers: options.headers,
        body: JSON.parse(options.body)
      };
      return {
        ok: true,
        status: 200,
        json: async () => ({
          output_text: JSON.stringify({
            task_completed: true,
            successes: ['You used a polite request.'],
            corrections: [{
              issue: 'Keep the option inside the same request.',
              better: 'Could I have an iced latte without sugar, please?',
              linked_expression_id: 'en_without_noun'
            }],
            better_version: 'Could I have an iced latte without sugar, please?',
            next_action: 'Try the same request pattern in a hotel task.',
            counterpart_message: 'Sure. One iced latte without sugar.',
            hint: '',
            task_progress: 'completed'
          })
        })
      };
    }
  });
  const port = await listen(server);
  const origin = `http://127.0.0.1:${port}`;

  try {
    const roleplay = await request(origin, '/roleplay', {
      method: 'POST',
      body: providerInput
    });
    assert(roleplay.response.ok, 'roleplay should succeed with mock OpenAI response');
    assert(roleplay.body.task_completed, 'roleplay output should complete task');
    assert(roleplay.body.counterpart_message.includes('iced latte'), 'roleplay output should include counterpart message');
    assert(openAIRequest.url === 'https://mock.openai.local/v1/responses', 'provider should call Responses endpoint');
    assert(openAIRequest.headers.Authorization === 'Bearer test-openai-key', 'provider should keep API key server-side');
    assert(openAIRequest.body.model === 'test-roleplay-model', 'provider should use configured model');
    assert(openAIRequest.body.store === false, 'provider should disable response storage');
    assert(openAIRequest.body.text.format.name === 'roleplay_feedback_v1', 'provider should request structured contract output');
    assert(openAIRequest.body.input[1].content[0].text.includes('"learnerResponse"'), 'provider should send roleplay contract input');
  } finally {
    await close(server);
  }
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
  await rm(tempDir, { recursive: true, force: true });
}

if (failed) {
  console.error(`\n${failed} validation check(s) failed.`);
  process.exit(1);
}

console.log(`\n${checks.length} OpenAI roleplay provider validation checks passed.`);
