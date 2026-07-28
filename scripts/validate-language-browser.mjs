import { spawn } from 'node:child_process';
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLanguageLearningServer } from './language-learning-api.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const chromePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const timeoutMs = Number(process.env.LANGUAGE_BROWSER_SMOKE_TIMEOUT_MS || 30000);
const screenshotDir = process.env.LANGUAGE_BROWSER_SCREENSHOT_DIR || '';

if (typeof WebSocket !== 'function') {
  console.log('skipped - this Node runtime does not expose WebSocket for Chrome DevTools.');
  process.exit(0);
}

try {
  await access(chromePath);
} catch {
  console.log(`skipped - Chrome executable not found at ${chromePath}. Set CHROME_PATH to run browser smoke.`);
  process.exit(0);
}

const tempDir = await mkdtemp(path.join(os.tmpdir(), 'language-browser-smoke-'));
let apiServer;
let chrome;
let cdp;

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

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

async function requestJson(origin, pathname) {
  const response = await fetch(`${origin}${pathname}`);
  assert(response.ok, `${pathname} failed with ${response.status}`);
  return response.json();
}

async function waitFor(fn, description) {
  const start = Date.now();
  let lastError;
  while (Date.now() - start < timeoutMs) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await delay(100);
  }
  throw new Error(`${description} timed out${lastError ? `: ${lastError.message}` : ''}`);
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function launchChrome({ remoteDebuggingPort, userDataDir }) {
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-extensions',
    `--remote-debugging-port=${remoteDebuggingPort}`,
    `--user-data-dir=${userDataDir}`,
    'about:blank'
  ];
  const child = spawn(chromePath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.resume();
  child.stderr.resume();
  child.on('error', () => {});
  return child;
}

async function stopChrome(child) {
  if (!child) return;
  if (child.exitCode !== null || child.signalCode !== null) return;

  const exited = new Promise((resolve) => child.once('exit', resolve));
  child.kill('SIGTERM');
  const terminated = await Promise.race([
    exited.then(() => true),
    delay(3000).then(() => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
      }
      return false;
    })
  ]);
  if (!terminated && child.exitCode === null && child.signalCode === null) {
    await Promise.race([exited, delay(3000)]);
  }
}

async function chromeVersion(remoteDebuggingPort) {
  const response = await fetch(`http://127.0.0.1:${remoteDebuggingPort}/json/version`);
  if (!response.ok) return null;
  return response.json();
}

async function chromeTargets(remoteDebuggingPort) {
  const response = await fetch(`http://127.0.0.1:${remoteDebuggingPort}/json/list`);
  if (!response.ok) return [];
  return response.json();
}

function createCdpClient(webSocketUrl) {
  const ws = new WebSocket(webSocketUrl);
  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();

  const ready = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('Chrome DevTools WebSocket failed to open')), { once: true });
  });

  ws.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data));
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) {
        reject(new Error(message.error.message || JSON.stringify(message.error)));
      } else {
        resolve(message.result);
      }
      return;
    }

    const callbacks = listeners.get(message.method) || [];
    callbacks.forEach((callback) => callback(message.params || {}));
  });

  ws.addEventListener('close', () => {
    for (const { reject } of pending.values()) {
      reject(new Error('Chrome DevTools WebSocket closed'));
    }
    pending.clear();
  });

  return {
    ready,
    on(method, callback) {
      listeners.set(method, [...(listeners.get(method) || []), callback]);
    },
    send(method, params = {}) {
      const id = nextId;
      nextId += 1;
      const payload = JSON.stringify({ id, method, params });
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        ws.send(payload);
      });
    },
    close() {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
    }
  };
}

async function evaluate(expression) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text || 'browser evaluation failed');
  }
  return result.result.value;
}

async function setViewport({ width, height, mobile = false }) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: mobile ? 2 : 1,
    mobile
  });
}

async function pageSnapshot() {
  return evaluate(`(() => ({
    title: document.querySelector('#packTitle')?.textContent || '',
    progress: document.querySelector('#progressList')?.textContent || '',
    progressInsight: document.querySelector('#progressInsightList')?.textContent || '',
    dailyPack: document.querySelector('#dailyPack')?.textContent || '',
    visibleTaskIds: [...document.querySelectorAll('#dailyPack [data-task-id]')]
      .map((button) => button.dataset.taskId || ''),
    taskFilter: document.querySelector('#taskFilterSelect')?.value || '',
    sessionHistory: document.querySelector('#sessionHistoryList')?.textContent || '',
    memory: document.querySelector('#memoryList')?.textContent || '',
    events: document.querySelector('#eventLog')?.textContent || '',
    scenario: document.querySelector('#scenarioSurface')?.textContent || '',
    practice: document.querySelector('#practiceRail')?.textContent || '',
    mastery: document.querySelector('.practice-mastery')?.textContent || '',
    masteryScore: document.querySelector('.mastery-value strong')?.textContent.trim() || '',
    activePath: document.querySelector('.path-step.active strong')?.textContent || '',
    activePracticeStep: document.querySelector('.practice-stage')?.dataset.practiceStep || '',
    dialogueGated: Boolean(document.querySelector('.dialogue-gate')),
    roleplayLocked: Boolean(document.querySelector('[data-practice-tab="roleplay"]:disabled')),
    practiceTabCount: document.querySelectorAll('.practice-step-tab').length,
    roleplayTurn: document.querySelector('.activity-heading span')?.textContent || '',
    roleplayValue: document.querySelector('#roleplayInput')?.value || '',
    substitutionSupport: document.querySelector('[data-substitution-support].active')?.dataset.substitutionSupport || '',
    viewportWidth: window.innerWidth,
    bodyClientWidth: document.body.clientWidth,
    bodyScrollWidth: document.body.scrollWidth,
    visibleSections: [...document.querySelectorAll('.sidebar, .workspace, #scenarioSurface, #practiceRail')]
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          selector: element.id ? '#' + element.id : '.' + [...element.classList].join('.'),
          width: Math.round(rect.width),
          height: Math.round(rect.height)
        };
      })
  }))()`);
}

async function click(selector) {
  return evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    element?.click();
    return Boolean(element);
  })()`);
}

async function fill(selector, value) {
  return evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (!element) return false;
    element.value = ${JSON.stringify(value)};
    element.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
}

async function submitRoleplayTurnFromFullHint() {
  for (let count = 0; count < 3; count += 1) {
    const hintState = await evaluate(`(() => ({
      exists: Boolean(document.querySelector('#roleplayHintBtn')),
      disabled: Boolean(document.querySelector('#roleplayHintBtn')?.disabled)
    }))()`);
    assert(hintState.exists, 'roleplay hint button should be rendered');
    if (hintState.disabled) break;
    await click('#roleplayHintBtn');
    await delay(30);
  }
  const model = await evaluate(`document.querySelector('.roleplay-support')?.textContent.trim() || ''`);
  assert(model && !model.includes('当前无提示'), 'full roleplay hint should expose a model response');
  await fill('#roleplayInput', model);
  await click('#submitRoleplayTurnBtn');
}

async function completeVisiblePractice() {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const step = (await pageSnapshot()).activePracticeStep;
    if (step !== 'gist') break;
    const option = await evaluate(`[...document.querySelectorAll('[data-gist-option]')][${attempt}]?.dataset.gistOption || ''`);
    assert(option, 'gist option should be available');
    await evaluate(`(() => {
      const button = [...document.querySelectorAll('[data-gist-option]')]
        .find((entry) => entry.dataset.gistOption === ${JSON.stringify(option)});
      button?.click();
      return Boolean(button);
    })()`);
    await delay(30);
  }
  await waitFor(async () => (await pageSnapshot()).activePracticeStep === 'substitution', 'generic gist completion');

  await click('[data-substitution-support="2"]');
  const pattern = await evaluate(`document.querySelector('.support-reveal')?.textContent.trim() || ''`);
  const substitution = pattern
    .replace(/\{[^}]+\}/g, 'a ticket')
    .replace('…', 'a ticket')
    .replace('现在不显示提示', 'Could I have a ticket?');
  await fill('#substitutionInput', substitution);
  await click('#submitSubstitutionBtn');
  await waitFor(async () => (await pageSnapshot()).activePracticeStep === 'shadowing', 'generic substitution completion');

  const model = await evaluate(`document.querySelector('.shadowing-model')?.textContent.trim() || ''`);
  assert(model, 'shadowing model should be rendered');
  await fill('#shadowingInput', model);
  await click('#checkShadowingBtn');
  await waitFor(async () => (await pageSnapshot()).activePracticeStep === 'roleplay', 'generic shadowing completion');

  for (let turn = 0; turn < 5; turn += 1) {
    if (!await evaluate(`Boolean(document.querySelector('#roleplayInput'))`)) break;
    await submitRoleplayTurnFromFullHint();
    await delay(60);
  }
}

async function main() {
  const userDataDir = path.join(tempDir, 'chrome-user-data');
  const statePath = path.join(tempDir, 'state.json');
  apiServer = await createLanguageLearningServer({ root, statePath });
  const apiPort = await listen(apiServer);
  const apiOrigin = `http://127.0.0.1:${apiPort}`;

  const remoteDebuggingPort = await freePort();
  chrome = await launchChrome({ remoteDebuggingPort, userDataDir });
  await waitFor(async () => {
    const version = await chromeVersion(remoteDebuggingPort).catch(() => null);
    return version?.Browser;
  }, 'Chrome DevTools endpoint');

  const pageTarget = await waitFor(async () => {
    const targets = await chromeTargets(remoteDebuggingPort).catch(() => []);
    return targets.find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
  }, 'Chrome page target');
  cdp = createCdpClient(pageTarget.webSocketDebuggerUrl);
  await cdp.ready;

  const runtimeErrors = [];
  cdp.on('Runtime.exceptionThrown', (params) => {
    runtimeErrors.push(params.exceptionDetails?.text || 'runtime exception');
  });
  cdp.on('Runtime.consoleAPICalled', (params) => {
    if (params.type === 'error') {
      runtimeErrors.push(params.args.map((arg) => arg.value || arg.description || '').join(' '));
    }
  });

  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await setViewport({ width: 1280, height: 900 });
  await cdp.send('Page.navigate', { url: `${apiOrigin}/language-learning-prototype.html` });

  await waitFor(async () => {
    const snapshot = await pageSnapshot();
    return snapshot.title.includes('English')
      && snapshot.practice.includes('理解大意')
      && snapshot.practiceTabCount === 4;
  }, 'prototype initial render');

  const initial = await pageSnapshot();
  assert(initial.dialogueGated, 'dialogue should be gated until gist succeeds');
  assert(initial.activePracticeStep === 'gist', 'practice should start with gist');
  assert(initial.roleplayLocked, 'roleplay should initially be locked');
  assert(initial.mastery.includes('首次练习'), 'new practice should explain its initial support');

  await evaluate(`(() => {
    const roleplayPath = [...document.querySelectorAll('.path-step')]
      .find((button) => button.textContent.includes('多轮实战'));
    roleplayPath?.click();
    return true;
  })()`);

  await waitFor(async () => {
    const snapshot = await pageSnapshot();
    return snapshot.events.includes('session_path_selected') || snapshot.events.includes('今日学习路径');
  }, 'session path click handling').catch(async () => {
    const state = await requestJson(apiOrigin, '/api/state?userId=local');
    assert(
      state.events.some((event) => event.type === 'session_path_selected'),
      'session path click should log an event'
    );
    return true;
  });
  assert((await pageSnapshot()).activePracticeStep === 'gist', 'locked path should keep the learner at gist');

  await evaluate(`(() => {
    const wrong = [...document.querySelectorAll('[data-gist-option]')]
      .find((button) => button.dataset.gistOption !== 'An iced latte without sugar.');
    wrong?.click();
    return true;
  })()`);
  await waitFor(async () => (await pageSnapshot()).practice.includes('正确方向是'), 'gist correction feedback');
  assert((await pageSnapshot()).dialogueGated, 'wrong gist answer should keep dialogue gated');

  await evaluate(`(() => {
    const correct = [...document.querySelectorAll('[data-gist-option]')]
      .find((button) => button.dataset.gistOption === 'An iced latte without sugar.');
    correct?.click();
    return true;
  })()`);
  await waitFor(async () => {
    const snapshot = await pageSnapshot();
    return !snapshot.dialogueGated && snapshot.activePracticeStep === 'substitution';
  }, 'correct gist unlocks dialogue and substitution');

  await click('[data-substitution-support="0"]');
  await fill('#substitutionInput', 'hello');
  await click('#submitSubstitutionBtn');
  await waitFor(async () => {
    const snapshot = await pageSnapshot();
    return snapshot.practice.includes('系统已将提示调整为关键词')
      && snapshot.substitutionSupport === '1';
  }, 'adaptive substitution support');
  assert((await pageSnapshot()).activePracticeStep === 'substitution', 'failed substitution should remain active');

  await click('[data-substitution-support="2"]');
  await fill('#substitutionInput', 'Could I have a latte?');
  await click('#submitSubstitutionBtn');
  await waitFor(async () => {
    return (await pageSnapshot()).activePracticeStep === 'shadowing';
  }, 'successful substitution unlocks shadowing');

  const shadowingModel = await evaluate(`document.querySelector('.shadowing-model')?.textContent.trim() || ''`);
  assert(shadowingModel, 'shadowing should show a model sentence');
  await fill('#shadowingInput', shadowingModel);
  await click('#checkShadowingBtn');

  await waitFor(async () => {
    const snapshot = await pageSnapshot();
    return snapshot.activePracticeStep === 'roleplay'
      && !snapshot.roleplayLocked
      && snapshot.practice.includes('第 1 / 3 回合');
  }, 'shadowing unlocks multi-turn roleplay');

  const preRoleplay = await pageSnapshot();
  assert(preRoleplay.masteryScore && preRoleplay.masteryScore !== '--', 'practice attempts should produce a mastery score');
  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    const adaptiveShot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await writeFile(path.join(screenshotDir, 'practice-adaptive.png'), Buffer.from(adaptiveShot.data, 'base64'));
  }

  await fill('#roleplayInput', 'x');
  await click('#submitRoleplayTurnBtn');
  await waitFor(async () => (await pageSnapshot()).practice.includes('系统已增加一级对话支架'), 'adaptive roleplay support');

  await submitRoleplayTurnFromFullHint();
  await waitFor(async () => (await pageSnapshot()).practice.includes('第 2 / 3 回合'), 'second roleplay turn');
  await submitRoleplayTurnFromFullHint();
  await waitFor(async () => (await pageSnapshot()).practice.includes('第 3 / 3 回合'), 'third roleplay turn');
  await submitRoleplayTurnFromFullHint();

  await waitFor(async () => {
    const snapshot = await pageSnapshot();
    const state = await requestJson(apiOrigin, '/api/state?userId=local');
    return state.progress.en_coffee_order_iced_latte
      && state.memory.en_could_i_have
      && state.feedback.en_coffee_order_iced_latte
      && state.latestSummary?.source === 'roleplay_completion'
      && snapshot.scenario.includes('本次完成')
      && snapshot.practice.includes('跨场景迁移');
  }, 'multi-turn roleplay automatically completes the task');

  const state = await waitFor(async () => {
    const current = await requestJson(apiOrigin, '/api/state?userId=local');
    return current.events.filter((event) => event.type === 'roleplay_turn_completed').length === 4
      ? current
      : null;
  }, 'roleplay event persistence');
  assert(state.feedback.en_coffee_order_iced_latte.result.provider === 'server_rule_based', 'browser roleplay should use server provider');
  assert(state.events.filter((event) => event.type === 'practice_attempted').length >= 5, 'practice attempts should be persisted');
  assert(state.events.filter((event) => event.type === 'roleplay_turn_completed').length === 4, 'failed and successful roleplay turns should be persisted');
  assert(state.events.some((event) => event.type === 'practice_hint_used'), 'hint use should be persisted');
  assert(state.events.filter((event) => event.type === 'practice_support_adjusted').length >= 2, 'automatic support adjustments should be persisted');

  const storedPractice = await evaluate(`(() => JSON.parse(localStorage.getItem('scenario_language_coach_practice_v1') || '{}'))()`);
  assert(storedPractice.en_coffee_order_iced_latte?.steps?.roleplay?.success, 'practice completion should persist in localStorage');

  await fill('#transferInput', 'hello');
  await click('#submitTransferBtn');
  await waitFor(async () => (await pageSnapshot()).practice.includes('保留核心结构'), 'transfer failure feedback');
  await fill('#transferInput', 'Could I have a room key, please?');
  await click('#submitTransferBtn');
  await waitFor(async () => (await pageSnapshot()).practice.includes('迁移成功'), 'transfer success feedback');

  const transferState = await requestJson(apiOrigin, '/api/state?userId=local');
  assert(transferState.events.some((event) => event.type === 'transfer_challenge_needs_support'), 'failed transfer should be recorded');
  assert(transferState.events.some((event) => event.type === 'transfer_challenge_succeeded'), 'successful transfer should be recorded');

  await click('#summaryBackBtn');
  await waitFor(async () => (await pageSnapshot()).masteryScore !== '', 'return to adaptive practice');
  await click('#openProgressViewBtn');
  await waitFor(async () => {
    const snapshot = await pageSnapshot();
    return snapshot.scenario.includes('练习掌握度')
      && snapshot.scenario.includes('Order an iced latte without sugar')
      && snapshot.practice.includes('练习掌握');
  }, 'practice mastery progress dashboard');
  await click('#progressBackToTaskBtn');
  await waitFor(async () => (await pageSnapshot()).masteryScore !== '', 'return from mastery dashboard');

  const desktopShot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  assert(desktopShot.data.length > 10000, 'desktop screenshot should contain rendered pixels');
  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    await writeFile(path.join(screenshotDir, 'practice-desktop.png'), Buffer.from(desktopShot.data, 'base64'));
  }

  await setViewport({ width: 390, height: 844, mobile: true });
  await delay(100);
  const mobileSnapshot = await pageSnapshot();
  assert(mobileSnapshot.title.includes('English'), 'mobile viewport should keep the English pack rendered');
  assert(mobileSnapshot.scenario.length > 0, 'mobile viewport should keep scenario content rendered');
  assert(mobileSnapshot.practice.length > 0, 'mobile viewport should keep practice content rendered');
  assert(
    mobileSnapshot.visibleSections.every((section) => section.width > 0 && section.height > 0),
    'mobile viewport should keep key sections visible'
  );
  assert(
    mobileSnapshot.bodyScrollWidth <= mobileSnapshot.viewportWidth + 2,
    `mobile viewport should not introduce horizontal overflow (${mobileSnapshot.bodyScrollWidth} > ${mobileSnapshot.viewportWidth})`
  );
  await evaluate(`(() => {
    document.querySelector('#practiceRail')?.scrollIntoView({ block: 'start' });
    return true;
  })()`);
  await delay(100);
  const mobileShot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  assert(mobileShot.data.length > 5000, 'mobile screenshot should contain rendered pixels');
  if (screenshotDir) {
    await writeFile(path.join(screenshotDir, 'practice-mobile.png'), Buffer.from(mobileShot.data, 'base64'));
  }

  await evaluate(`(() => {
    document.querySelector('[data-language="ja"]').click();
    return true;
  })()`);
  await waitFor(async () => {
    const snapshot = await pageSnapshot();
    return snapshot.title.includes('日本語')
      && snapshot.practice.includes('理解大意')
      && snapshot.practiceTabCount === 4;
  }, 'language switch render');

  await setViewport({ width: 1280, height: 900 });
  await evaluate(`(() => {
    document.querySelector('[data-language="en"]')?.click();
    const select = document.querySelector('#taskFilterSelect');
    if (select) {
      select.value = 'all';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return true;
  })()`);
  await waitFor(async () => (await pageSnapshot()).title.includes('English'), 'return to English');

  await close(apiServer);
  apiServer = null;
  const selectedFallbackTask = await click('[data-task-id="en_station_buy_one_way_ticket"]');
  assert(selectedFallbackTask, 'fallback task should be available in the English task list');
  await waitFor(async () => (await pageSnapshot()).activePracticeStep === 'gist', 'fallback task initial render');
  await completeVisiblePractice();
  await waitFor(async () => {
    const snapshot = await pageSnapshot();
    const localProgress = await evaluate(`(() => JSON.parse(localStorage.getItem('scenario_language_coach_progress_v1') || '{}'))()`);
    const localSummary = await evaluate(`(() => JSON.parse(localStorage.getItem('scenario_language_coach_latest_summary_v1') || 'null'))()`);
    return snapshot.progress.includes('浏览器本地')
      && snapshot.scenario.includes('本次完成')
      && localProgress.en_station_buy_one_way_ticket
      && localSummary?.taskId === 'en_station_buy_one_way_ticket';
  }, 'interactive localStorage fallback after API outage');

  assert(runtimeErrors.length === 0, `browser runtime errors: ${runtimeErrors.join('; ')}`);
  console.log('browser smoke ok - gated gist, active recall, adaptive support, mastery analytics, shadowing, multi-turn roleplay, automatic completion, transfer, local fallback, mobile layout, screenshots, and Japanese derived practice verified');
}

try {
  await main();
} catch (error) {
  if (error.code === 'ENOENT') {
    console.log(`skipped - Chrome executable not found at ${chromePath}. Set CHROME_PATH to run browser smoke.`);
  } else {
    throw error;
  }
} finally {
  cdp?.close();
  await stopChrome(chrome);
  await close(apiServer);
  await rm(tempDir, { recursive: true, force: true });
}
