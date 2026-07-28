import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const contractVersion = 'roleplay_feedback_v1';
const defaultOpenAIBaseUrl = 'https://api.openai.com/v1';

const roleplayFeedbackSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'task_completed',
    'successes',
    'corrections',
    'better_version',
    'next_action',
    'counterpart_message',
    'hint',
    'task_progress'
  ],
  properties: {
    task_completed: { type: 'boolean' },
    successes: {
      type: 'array',
      items: { type: 'string' }
    },
    corrections: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['issue', 'better', 'linked_expression_id'],
        properties: {
          issue: { type: 'string' },
          better: { type: 'string' },
          linked_expression_id: { type: 'string' }
        }
      }
    },
    better_version: { type: 'string' },
    next_action: { type: 'string' },
    counterpart_message: { type: 'string' },
    hint: { type: 'string' },
    task_progress: { type: 'string' }
  }
};

export function createOpenAIRoleplayProviderServer(options = {}) {
  const env = options.env || process.env;
  const fetchFn = options.fetch || globalThis.fetch;

  return createServer(async (request, response) => {
    try {
      await handleRequest({ request, response, env, fetchFn });
    } catch (error) {
      sendJson(response, 500, { error: 'server_error', message: error.message });
    }
  });
}

async function handleRequest({ request, response, env, fetchFn }) {
  const url = new URL(request.url, 'http://127.0.0.1');

  if (request.method === 'OPTIONS') {
    sendEmpty(response, 204);
    return;
  }

  if (url.pathname === '/health' && request.method === 'GET') {
    sendJson(response, 200, providerHealth(env, fetchFn));
    return;
  }

  if (url.pathname === '/roleplay' && request.method === 'POST') {
    const health = providerHealth(env, fetchFn);
    if (!health.configured) {
      sendJson(response, 503, health.error);
      return;
    }
    if (!health.fetchAvailable) {
      sendJson(response, 503, {
        error: 'fetch_unavailable',
        message: 'This Node runtime does not expose fetch.'
      });
      return;
    }

    const input = await readJsonBody(request);
    const validationError = validateProviderInput(input);
    if (validationError) {
      sendJson(response, 400, { error: 'invalid_roleplay_contract', message: validationError });
      return;
    }

    try {
      const feedback = await requestOpenAIRoleplayFeedback({ input, env, fetchFn });
      sendJson(response, 200, feedback);
    } catch (error) {
      sendJson(response, 502, { error: 'openai_roleplay_failed', message: error.message });
    }
    return;
  }

  sendJson(response, 404, { error: 'not_found', message: `Unknown route: ${url.pathname}` });
}

function providerHealth(env, fetchFn) {
  return {
    ok: true,
    service: 'openai-roleplay-provider',
    provider: 'openai_responses',
    contractVersion,
    model: configuredModel(env),
    configured: Boolean(env.OPENAI_API_KEY && configuredModel(env)),
    fetchAvailable: typeof fetchFn === 'function',
    status: providerStatus(env, fetchFn),
    error: providerConfigError(env, fetchFn)
  };
}

async function requestOpenAIRoleplayFeedback({ input, env, fetchFn }) {
  const response = await fetchFn(`${openAIBaseUrl(env)}/responses`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.OPENAI_API_KEY}`
    },
    body: JSON.stringify(openAIRequestBody(input, env))
  });

  if (!response.ok) {
    const errorText = await safeResponseText(response);
    throw new Error(`OpenAI returned ${response.status}${errorText ? `: ${errorText}` : ''}`);
  }

  const payload = await response.json();
  return parseStructuredFeedback(payload);
}

function openAIRequestBody(input, env) {
  return {
    model: configuredModel(env),
    store: false,
    input: [
      {
        role: 'system',
        content: [
          {
            type: 'input_text',
            text: [
              'You are the roleplay feedback engine for a scenario-based language learning app.',
              'Stay inside the provided scenario, task, target expressions, and learner level.',
              'Give short, actionable feedback for a beginner or lower-intermediate learner.',
              'Do not invent curriculum, scores, or unrelated grammar. Empty optional strings are allowed.'
            ].join(' ')
          }
        ]
      },
      {
        role: 'user',
        content: [
          {
            type: 'input_text',
            text: JSON.stringify(input)
          }
        ]
      }
    ],
    text: {
      format: {
        type: 'json_schema',
        name: contractVersion,
        strict: true,
        schema: roleplayFeedbackSchema
      }
    }
  };
}

function configuredModel(env) {
  return env.OPENAI_ROLEPLAY_MODEL || env.OPENAI_MODEL || '';
}

function providerStatus(env, fetchFn) {
  if (!env.OPENAI_API_KEY) return 'missing_openai_api_key';
  if (!configuredModel(env)) return 'missing_openai_model';
  if (typeof fetchFn !== 'function') return 'fetch_unavailable';
  return 'ready';
}

function providerConfigError(env, fetchFn) {
  const status = providerStatus(env, fetchFn);
  if (status === 'missing_openai_api_key') {
    return {
      error: 'missing_openai_api_key',
      message: 'Set OPENAI_API_KEY before using the model-backed roleplay provider.'
    };
  }
  if (status === 'missing_openai_model') {
    return {
      error: 'missing_openai_model',
      message: 'Set OPENAI_ROLEPLAY_MODEL or OPENAI_MODEL before using the model-backed roleplay provider.'
    };
  }
  if (status === 'fetch_unavailable') {
    return {
      error: 'fetch_unavailable',
      message: 'This Node runtime does not expose fetch.'
    };
  }
  return null;
}

function parseStructuredFeedback(payload) {
  const text = extractOutputText(payload);
  const parsed = JSON.parse(text);
  const validationError = validateProviderOutput(parsed);
  if (validationError) {
    throw new Error(`OpenAI output did not match ${contractVersion}: ${validationError}`);
  }
  return parsed;
}

function extractOutputText(payload) {
  if (typeof payload.output_text === 'string') {
    return payload.output_text;
  }

  for (const item of payload.output || []) {
    for (const content of item.content || []) {
      if (typeof content.text === 'string') return content.text;
      if (typeof content.output_text === 'string') return content.output_text;
    }
  }

  throw new Error('OpenAI response did not include output text.');
}

function validateProviderInput(input) {
  if (!input || typeof input !== 'object') return 'request body must be an object';
  if (input.contractVersion !== contractVersion) return `contractVersion must be ${contractVersion}`;
  if (!input.language) return 'language is required';
  if (!input.scenario?.id) return 'scenario.id is required';
  if (!input.task?.id) return 'task.id is required';
  if (typeof input.learnerResponse !== 'string') return 'learnerResponse must be a string';
  if (!Array.isArray(input.targetExpressions)) return 'targetExpressions must be an array';
  return '';
}

function validateProviderOutput(output) {
  if (!output || typeof output !== 'object') return 'output must be an object';
  if (typeof output.task_completed !== 'boolean') return 'task_completed must be boolean';
  if (!Array.isArray(output.successes)) return 'successes must be an array';
  if (!Array.isArray(output.corrections)) return 'corrections must be an array';
  for (const key of ['better_version', 'next_action', 'counterpart_message', 'hint', 'task_progress']) {
    if (typeof output[key] !== 'string') return `${key} must be a string`;
  }
  for (const correction of output.corrections) {
    if (!correction || typeof correction !== 'object') return 'correction must be an object';
    for (const key of ['issue', 'better', 'linked_expression_id']) {
      if (typeof correction[key] !== 'string') return `correction.${key} must be a string`;
    }
  }
  return '';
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

async function safeResponseText(response) {
  try {
    return (await response.text()).slice(0, 500);
  } catch {
    return '';
  }
}

function openAIBaseUrl(env) {
  return (env.OPENAI_BASE_URL || defaultOpenAIBaseUrl).replace(/\/$/, '');
}

function sendJson(response, status, value) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
  });
  response.end(`${JSON.stringify(value, null, 2)}\n`);
}

function sendEmpty(response, status) {
  response.writeHead(status, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
  });
  response.end();
}

function parsePort() {
  const portIndex = process.argv.indexOf('--port');
  return Number(process.argv[portIndex + 1] || process.env.PORT || 8024);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = parsePort();
  const server = createOpenAIRoleplayProviderServer();
  server.listen(port, '127.0.0.1', () => {
    const address = server.address();
    console.log(`OpenAI roleplay provider ready at http://127.0.0.1:${address.port}`);
  });
}
