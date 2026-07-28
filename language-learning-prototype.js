(function () {
  const contentUrl = './data/language-learning/seed-content-v1.json';
  const stateKey = 'scenario_language_coach_progress_v1';
  const eventKey = 'scenario_language_coach_events_v1';
  const feedbackKey = 'scenario_language_coach_feedback_v1';
  const memoryKey = 'scenario_language_coach_memory_v1';
  const summaryKey = 'scenario_language_coach_latest_summary_v1';
  const sessionHistoryKey = 'scenario_language_coach_session_history_v1';
  const practiceKey = 'scenario_language_coach_practice_v1';
  const apiUserId = 'local';
  const state = {
    language: 'en',
    activeTaskId: null,
    activeReviewExpressionId: null,
    activeMemoryExpressionId: null,
    activeProgressView: false,
    memoryFilter: 'all',
    taskFilter: 'recommended',
    content: null,
    progress: loadStored(stateKey),
    events: loadStored(eventKey, []),
    feedback: loadStored(feedbackKey),
    memory: loadStored(memoryKey),
    latestSummary: loadStored(summaryKey, null),
    sessionHistory: loadStored(sessionHistoryKey, []),
    practiceSessions: loadStored(practiceKey),
    progressSummary: null,
    apiAvailable: false,
    apiStatus: 'browser_local',
    remoteWriteInFlight: false,
    remoteWriteQueued: false
  };

  const els = {
    packTitle: document.getElementById('packTitle'),
    sessionPath: document.getElementById('sessionPath'),
    dailyPack: document.getElementById('dailyPack'),
    scenarioSurface: document.getElementById('scenarioSurface'),
    practiceRail: document.getElementById('practiceRail'),
    progressList: document.getElementById('progressList'),
    progressInsightList: document.getElementById('progressInsightList'),
    reviewList: document.getElementById('reviewList'),
    memoryList: document.getElementById('memoryList'),
    sessionHistoryList: document.getElementById('sessionHistoryList'),
    eventLog: document.getElementById('eventLog'),
    packReason: document.getElementById('packReason'),
    packInsight: document.getElementById('packInsight'),
    timeSelect: document.getElementById('timeSelect'),
    taskFilterSelect: document.getElementById('taskFilterSelect'),
    memoryFilterSelect: document.getElementById('memoryFilterSelect'),
    resetProgressBtn: document.getElementById('resetProgressBtn')
  };

  init();

  async function init() {
    bindEvents();
    const loadedFromApi = await loadFromApi();
    if (loadedFromApi) {
      render();
      return;
    }

    try {
      const response = await fetch(contentUrl);
      if (!response.ok) {
        throw new Error('Content request failed');
      }
      state.content = await response.json();
      render();
    } catch (error) {
      renderError(error);
    }
  }

  function bindEvents() {
    document.querySelectorAll('[data-language]').forEach((button) => {
      button.addEventListener('click', () => {
        state.language = button.dataset.language;
        document.querySelectorAll('[data-language]').forEach((item) => {
          item.classList.toggle('active', item === button);
        });
        state.activeTaskId = null;
        state.activeReviewExpressionId = null;
        state.activeMemoryExpressionId = null;
        state.activeProgressView = false;
        clearLatestSummary();
        logEvent('language_changed', { language: state.language });
        render();
        refreshProgressSummary({ renderAfter: true });
      });
    });

    els.timeSelect.addEventListener('change', render);

    els.taskFilterSelect.addEventListener('change', () => {
      state.taskFilter = els.taskFilterSelect.value;
      state.activeReviewExpressionId = null;
      state.activeMemoryExpressionId = null;
      state.activeProgressView = false;
      clearLatestSummary();
      logEvent('task_filter_changed', { filter: state.taskFilter });
      render();
    });

    els.memoryFilterSelect.addEventListener('change', () => {
      state.memoryFilter = els.memoryFilterSelect.value;
      state.activeMemoryExpressionId = null;
      state.activeProgressView = false;
      logEvent('memory_filter_changed', { filter: state.memoryFilter });
      render();
    });

    els.resetProgressBtn.addEventListener('click', async () => {
      await resetProgress();
    });
  }

  async function loadFromApi() {
    try {
      const health = await apiRequest('/api/health');
      const [content, remoteState] = await Promise.all([
        apiRequest('/api/content'),
        apiRequest('/api/state')
      ]);
      state.content = content;
      state.apiAvailable = true;
      state.apiStatus = health.service || 'language-learning-api';
      applyRemoteState(remoteState);
      await refreshProgressSummary();
      return true;
    } catch (error) {
      state.apiAvailable = false;
      state.apiStatus = 'browser_local';
      return false;
    }
  }

  async function apiRequest(path, options = {}) {
    const requestPath = withUserId(path);
    const init = {
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json'
      }
    };
    if (Object.hasOwn(options, 'body')) {
      init.body = JSON.stringify(options.body);
    }

    const response = await fetch(requestPath, init);
    if (!response.ok) {
      throw new Error(`API request failed: ${response.status}`);
    }
    return response.json();
  }

  function withUserId(path) {
    const separator = path.includes('?') ? '&' : '?';
    return `${path}${separator}userId=${encodeURIComponent(apiUserId)}`;
  }

  function applyRemoteState(remoteState, options = {}) {
    state.progress = remoteState?.progress || {};
    state.events = options.preserveLocalEvents
      ? mergeEvents(remoteState?.events || [], state.events)
      : remoteState?.events || [];
    state.feedback = remoteState?.feedback || {};
    state.memory = remoteState?.memory || {};
    state.latestSummary = remoteState?.latestSummary || null;
    state.sessionHistory = remoteState?.sessionHistory || [];
    state.progressSummary = null;
    storeStateLocally();
  }

  function mergeEvents(remoteEvents, localEvents) {
    const seen = new Set();
    return [...remoteEvents, ...localEvents]
      .filter((event) => {
        const key = `${event.createdAt || ''}|${event.type || ''}|${JSON.stringify(event.metadata || {})}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((left, right) => String(left.createdAt || '').localeCompare(String(right.createdAt || '')))
      .slice(-80);
  }

  async function refreshProgressSummary(options = {}) {
    if (!state.apiAvailable || !state.content) {
      state.progressSummary = null;
      return null;
    }

    const language = state.language;
    try {
      const summary = await apiRequest(`/api/progress?language=${encodeURIComponent(language)}`);
      if (state.language === language) {
        state.progressSummary = summary;
        if (options.renderAfter) {
          render();
        }
      }
      return summary;
    } catch (error) {
      if (state.language === language) {
        state.progressSummary = null;
        if (options.renderAfter) {
          render();
        }
      }
      return null;
    }
  }

  function storeStateLocally() {
    saveLocalStored(stateKey, state.progress);
    saveLocalStored(eventKey, state.events);
    saveLocalStored(feedbackKey, state.feedback);
    saveLocalStored(memoryKey, state.memory);
    if (state.latestSummary) {
      saveLocalStored(summaryKey, state.latestSummary);
    } else {
      localStorage.removeItem(summaryKey);
    }
    saveLocalStored(sessionHistoryKey, state.sessionHistory);
    saveLocalStored(practiceKey, state.practiceSessions);
  }

  function currentStateSnapshot() {
    return {
      progress: state.progress,
      events: state.events,
      feedback: state.feedback,
      memory: state.memory,
      latestSummary: state.latestSummary,
      sessionHistory: state.sessionHistory
    };
  }

  function persistRemoteState() {
    if (!state.apiAvailable) return;
    if (state.remoteWriteInFlight) {
      state.remoteWriteQueued = true;
      return;
    }

    state.remoteWriteInFlight = true;
    apiRequest('/api/state', {
      method: 'PUT',
      body: currentStateSnapshot()
    })
      .catch(() => {
        state.apiAvailable = false;
        state.apiStatus = 'browser_local';
        state.progressSummary = null;
      })
      .finally(() => {
        state.remoteWriteInFlight = false;
        if (state.remoteWriteQueued && state.apiAvailable) {
          state.remoteWriteQueued = false;
          persistRemoteState();
        }
      });
  }

  async function resetProgress() {
    if (state.apiAvailable) {
      try {
        const remoteState = await apiRequest('/api/state/reset', { method: 'POST', body: {} });
        state.practiceSessions = {};
        saveLocalStored(practiceKey, state.practiceSessions);
        state.activeMemoryExpressionId = null;
        state.activeReviewExpressionId = null;
        applyRemoteState(remoteState);
        state.activeProgressView = false;
        await refreshProgressSummary();
        render();
        return;
      } catch (error) {
        state.apiAvailable = false;
        state.apiStatus = 'browser_local';
      }
    }

    state.progress = {};
    state.events = [];
    state.feedback = {};
    state.memory = {};
    state.sessionHistory = [];
    state.practiceSessions = {};
    state.progressSummary = null;
    state.activeMemoryExpressionId = null;
    state.activeReviewExpressionId = null;
    state.activeProgressView = false;
    clearLatestSummary();
    saveStored(stateKey, state.progress);
    saveStored(eventKey, state.events);
    saveStored(feedbackKey, state.feedback);
    saveStored(memoryKey, state.memory);
    saveStored(sessionHistoryKey, state.sessionHistory);
    saveLocalStored(practiceKey, state.practiceSessions);
    render();
  }

  function render() {
    if (!state.content) return;

    const pack = window.ScenarioLearningEngine.generateDailyPack({
      content: state.content,
      language: state.language,
      minutes: Number(els.timeSelect.value || 18),
      progress: state.progress,
      memory: state.memory
    });
    const allTaskItems = getTaskItems();
    if (!state.activeTaskId && (pack.items.length > 0 || allTaskItems.length > 0)) {
      state.activeTaskId = (pack.items[0] || allTaskItems[0]).task.id;
    }

    const activeReview = activeReviewFromPack(pack);
    const activeMemory = activeMemoryFromState();
    const activeItem = allTaskItems.find((item) => item.task.id === state.activeTaskId) || pack.items[0] || allTaskItems[0];
    const activeSummary = activeSummaryFromState(activeItem);
    const progressSummary = progressSummaryForRender(pack, allTaskItems.map((item) => item.task));

    els.packTitle.textContent = `${languageLabel(state.language)} · ${pack.estimatedMinutes} 分钟`;
    els.packReason.textContent = pack.reason;
    renderProgress(pack, progressSummary);
    renderReviewQueue(pack);
    renderMemoryList();
    renderSessionHistory();
    renderEventLog();
    renderSessionPath(pack, activeItem, allTaskItems);
    renderPackInsights(pack, allTaskItems);
    renderPack(pack, allTaskItems);
    if (state.activeProgressView) {
      renderProgressDashboard(progressSummary);
      renderProgressRail(progressSummary, pack);
    } else if (activeReview) {
      renderReviewSession(activeReview);
      renderReviewPractice(activeReview);
    } else if (activeMemory) {
      renderMemoryDetail(activeMemory);
      renderMemoryPractice(activeMemory);
    } else if (activeSummary) {
      renderSessionSummary(activeSummary);
      renderSummaryPractice(activeSummary);
    } else {
      renderScenario(activeItem);
      renderPractice(activeItem);
    }
  }

  function renderProgress(pack, summary) {
    const allTasks = state.content.tasks.filter((task) => scenarioById(task.scenario_id).language === state.language);
    const completed = allTasks.filter((task) => state.progress[task.id]).length;
    const expressions = new Set();
    pack.items.forEach((item) => {
      item.task.reuse_targets.forEach((id) => expressions.add(id));
    });

    els.progressList.innerHTML = [
      row('已完成任务', `${completed}/${allTasks.length}`),
      row('今日表达', `${expressions.size}`),
      row('到期复现', `${pack.reviews.length}`),
      row('学习事件', `${state.events.length}`),
      row('当前语言', languageLabel(state.language)),
      row('存储模式', state.apiAvailable ? '本地 API' : '浏览器本地')
    ].join('');
    renderProgressInsights(summary);
  }

  function progressSummaryForRender(pack, allTasks) {
    const practiceMastery = buildPracticeMasterySummary(allTasks);
    if (state.progressSummary?.language === state.language) {
      return {
        ...state.progressSummary,
        practiceMastery,
        source: 'api'
      };
    }
    return buildLocalProgressSummary(pack, allTasks, practiceMastery);
  }

  function buildLocalProgressSummary(pack, allTasks, practiceMastery = buildPracticeMasterySummary(allTasks)) {
    const completedTasks = allTasks.filter((task) => state.progress[task.id]);
    const memoryItems = getMemoryItems();
    const reviews = pack.reviews || [];

    return {
      language: state.language,
      source: 'local',
      taskCompletion: {
        completed: completedTasks.length,
        total: allTasks.length,
        ratio: allTasks.length ? Math.round((completedTasks.length / allTasks.length) * 100) / 100 : 0,
        completedTaskIds: completedTasks.map((task) => task.id)
      },
      memory: {
        tracked: memoryItems.length,
        due: reviews.length,
        stable: memoryItems.filter((item) => item.status === 'stable').length,
        reviewing: memoryItems.filter((item) => item.status === 'reviewing').length,
        needsSupport: memoryItems.filter((item) => item.status === 'needs_support').length,
        averageStrength: averageNumber(memoryItems.map((item) => item.strength))
      },
      ability: buildLocalAbilitySummary(allTasks, memoryItems),
      practiceMastery,
      timeline: buildLocalProgressTimeline(allTasks, memoryItems),
      errorThemes: buildLocalErrorThemes(memoryItems),
      recentActivity: {
        eventCount: state.events.filter((event) => event.language === state.language).length,
        recentEvents: state.events.filter((event) => event.language === state.language).slice(-5).reverse(),
        latestSummary: state.latestSummary?.language === state.language ? state.latestSummary : null,
        sessionCount: state.sessionHistory.filter((summary) => summary.language === state.language).length
      },
      nextAction: localNextProgressAction(reviews, allTasks)
    };
  }

  function buildPracticeMasterySummary(allTasks) {
    const items = allTasks
      .map((task) => ({
        taskId: task.id,
        title: task.title,
        ...window.ScenarioPracticeEngine.summarizePracticeEvidence(state.events, task.id)
      }))
      .filter((item) => item.attempts > 0)
      .sort((left, right) => right.attempts - left.attempts || right.score - left.score);
    const totalAttempts = items.reduce((sum, item) => sum + item.attempts, 0);
    const trendItems = items.filter((item) => item.trend != null);
    return {
      score: totalAttempts
        ? Math.round(items.reduce((sum, item) => sum + (item.score * item.attempts), 0) / totalAttempts)
        : null,
      trend: trendItems.length
        ? Math.round(trendItems.reduce((sum, item) => sum + item.trend, 0) / trendItems.length)
        : null,
      taskCount: items.length,
      totalAttempts,
      independentSuccesses: items.reduce((sum, item) => sum + item.independentSuccesses, 0),
      needsSupport: items.filter((item) => item.recommendedSupport === 2).length,
      items
    };
  }

  function renderProgressInsights(summary) {
    const latestDay = (summary.timeline || []).at(-1);
    const topTheme = (summary.errorThemes || [])[0];
    const topAbility = [...(summary.ability || [])]
      .sort((a, b) => Number(b.evidenceCount || 0) - Number(a.evidenceCount || 0))[0];

    els.progressInsightList.innerHTML = `
      <div class="progress-insight">
        <span>下一步</span>
        <strong>${escapeHtml(progressActionLabel(summary.nextAction))}</strong>
        <p>${escapeHtml(summary.nextAction?.reason || '继续完成一个小场景，让系统积累更多学习证据。')}</p>
      </div>
      <div class="progress-insight compact">
        <span>最近趋势</span>
        <strong>${escapeHtml(latestDay ? progressTimelineLabel(latestDay) : '等待第一次学习记录')}</strong>
        <p>${escapeHtml(latestDay ? `${formatProgressDate(latestDay.date)} · ${latestDay.events || 0} 个事件 · ${latestDay.memoryUpdates || 0} 次记忆更新` : '提交 roleplay 或完成任务后会出现趋势。')}</p>
      </div>
      <div class="progress-insight compact">
        <span>${topTheme ? '错因主题' : '能力证据'}</span>
        <strong>${escapeHtml(topTheme ? progressThemeLabel(topTheme.theme) : abilityLabel(topAbility?.dimension || 'speaking'))}</strong>
        <p>${escapeHtml(topTheme ? progressThemeDetail(topTheme) : progressAbilityDetail(topAbility))}</p>
      </div>
      <button class="progress-open-button${state.activeProgressView ? ' active' : ''}" type="button" id="openProgressViewBtn">
        ${state.activeProgressView ? '正在查看完整进度' : '查看完整进度'}
      </button>
    `;

    document.getElementById('openProgressViewBtn')?.addEventListener('click', async () => {
      state.activeProgressView = true;
      state.activeReviewExpressionId = null;
      state.activeMemoryExpressionId = null;
      logEvent('progress_view_opened', { source: summary.source || 'local' });
      render();
      await refreshProgressSummary({ renderAfter: true });
    });
  }

  function renderProgressDashboard(summary) {
    const completionPercent = Math.round(Number(summary.taskCompletion?.ratio || 0) * 100);
    const timeline = summary.timeline || [];
    const abilities = [...(summary.ability || [])]
      .sort((a, b) => Number(b.evidenceCount || 0) - Number(a.evidenceCount || 0));
    const themes = summary.errorThemes || [];
    const memory = summary.memory || {};
    const practiceMastery = summary.practiceMastery || {};

    els.scenarioSurface.innerHTML = `
      <header class="scenario-header progress-header">
        <h3>完整进度</h3>
        <p>${escapeHtml(languageLabel(summary.language || state.language))} · ${escapeHtml(summary.source === 'api' ? '来自本地 API progress 摘要' : '浏览器本地推导摘要')}</p>
        <div class="scenario-meta">
          <span class="pill">${escapeHtml(completionPercent)}% 任务完成</span>
          <span class="pill">${escapeHtml(memory.tracked || 0)} 个表达</span>
          <span class="pill">${escapeHtml(summary.recentActivity?.eventCount || 0)} 个学习事件</span>
        </div>
      </header>

      <section class="content-section">
        <h4>学习概览</h4>
        <div class="progress-metric-grid">
          ${progressMetric('任务完成', `${summary.taskCompletion?.completed || 0}/${summary.taskCompletion?.total || 0}`, `${completionPercent}% complete`)}
          ${progressMetric('表达记忆', `${memory.tracked || 0}`, `${memory.due || 0} 到期 · ${memory.needsSupport || 0} 需要支架`)}
          ${progressMetric('平均强度', `${Math.round(Number(memory.averageStrength || 0) * 100)}%`, `${memory.reviewing || 0} 复现中 · ${memory.stable || 0} 已稳定`)}
          ${progressMetric('能力证据', `${abilities.reduce((sum, item) => sum + Number(item.evidenceCount || 0), 0)}`, `${abilities.length || 0} 个维度`)}
          ${progressMetric('练习掌握', practiceMastery.score == null ? '--' : `${practiceMastery.score}`, `${practiceMastery.totalAttempts || 0} 次尝试 · ${practiceMastery.independentSuccesses || 0} 次独立成功`)}
        </div>
      </section>

      <section class="content-section">
        <h4>练习掌握度</h4>
        ${(practiceMastery.items || []).length ? `
          <div class="ability-list">
            ${practiceMastery.items.slice(0, 6).map((item) => renderPracticeMasteryItem(item)).join('')}
          </div>
        ` : '<p class="empty-note light-note">完成理解、替换、跟读或对话尝试后，会按独立程度形成掌握度。</p>'}
      </section>

      <section class="content-section">
        <h4>最近趋势</h4>
        ${timeline.length ? `
          <div class="progress-timeline">
            ${timeline.slice(-7).map((day) => renderTimelineDay(day)).join('')}
          </div>
        ` : '<p class="empty-note light-note">还没有可展示的趋势。完成任务或提交 roleplay 后会形成时间线。</p>'}
      </section>

      <section class="content-section">
        <h4>能力证据</h4>
        ${abilities.length ? `
          <div class="ability-list">
            ${abilities.map((ability) => renderAbilityItem(ability)).join('')}
          </div>
        ` : '<p class="empty-note light-note">完成任务、复现表达或提交 roleplay 后会形成能力证据。</p>'}
      </section>

      <section class="content-section">
        <h4>错因主题</h4>
        ${themes.length ? `
          <div class="progress-theme-list">
            ${themes.map((theme) => renderThemeItem(theme)).join('')}
          </div>
        ` : '<p class="empty-note light-note">当前没有明显反复错因。后续 roleplay 反馈会聚合到这里。</p>'}
      </section>
    `;
  }

  function renderProgressRail(summary, pack) {
    const nextAction = summary.nextAction || {};
    const recentEvents = summary.recentActivity?.recentEvents || [];
    const memory = summary.memory || {};
    const practiceMastery = summary.practiceMastery || {};

    els.practiceRail.innerHTML = `
      <h3>进度解释</h3>
      <div class="practice-block">
        <h4>下一步</h4>
        <p>${escapeHtml(progressActionLabel(nextAction))} · ${escapeHtml(nextAction.reason || '继续完成今日学习包。')}</p>
      </div>
      <div class="practice-block">
        <h4>记忆压力</h4>
        <p>${escapeHtml(memory.due || 0)} 个到期复现 · ${escapeHtml(memory.needsSupport || 0)} 个需要支架 · 今日包 ${escapeHtml(pack.items.length)} 个任务。</p>
      </div>
      <div class="practice-block">
        <h4>练习掌握</h4>
        <p>${practiceMastery.score == null ? '还没有练习证据。' : `${escapeHtml(practiceMastery.score)} 分 · ${escapeHtml(practiceMastery.totalAttempts || 0)} 次尝试 · ${escapeHtml(practiceMastery.needsSupport || 0)} 个场景建议增加支架。`}</p>
      </div>
      <div class="practice-block">
        <h4>最近活动</h4>
        ${recentEvents.length ? `
          <div class="rail-event-list">
            ${recentEvents.slice(0, 4).map((event) => `
              <div class="rail-event">
                <strong>${escapeHtml(eventLabel(event.type))}</strong>
                <span>${escapeHtml(formatFullDate(event.createdAt))}</span>
              </div>
            `).join('')}
          </div>
        ` : '<p>还没有学习事件。</p>'}
      </div>
      <button class="action-button" type="button" id="progressBackToTaskBtn">回到当前任务</button>
    `;

    document.getElementById('progressBackToTaskBtn')?.addEventListener('click', () => {
      state.activeProgressView = false;
      clearLatestSummary();
      logEvent('progress_view_closed', { target: state.activeTaskId });
      render();
    });
  }

  function progressMetric(label, value, detail) {
    return `
      <div class="progress-metric">
        <span>${escapeHtml(label)}</span>
        <strong>${escapeHtml(value)}</strong>
        <p>${escapeHtml(detail)}</p>
      </div>
    `;
  }

  function renderTimelineDay(day) {
    const total = Number(day.completedTasks || 0)
      + Number(day.roleplayTurns || 0)
      + Number(day.reviews || 0)
      + Number(day.memoryUpdates || 0);
    const width = Math.max(8, Math.min(100, total * 18));
    return `
      <div class="timeline-day">
        <div>
          <strong>${escapeHtml(formatProgressDate(day.date))}</strong>
          <span>${escapeHtml(progressTimelineLabel(day))}</span>
        </div>
        <div class="timeline-bar" aria-label="活动量 ${escapeHtml(total)}">
          <span style="width: ${width}%"></span>
        </div>
      </div>
    `;
  }

  function renderAbilityItem(ability) {
    const score = Math.round(Number(ability.score || 0) * 100);
    const confidence = Math.round(Number(ability.confidence || 0) * 100);
    return `
      <div class="ability-item">
        <div>
          <strong>${escapeHtml(abilityLabel(ability.dimension))}</strong>
          <span>${escapeHtml(ability.evidenceCount || 0)} 条证据 · 置信度 ${escapeHtml(confidence)}%</span>
        </div>
        <div class="ability-score">
          <span style="width: ${Math.max(6, Math.min(100, score))}%"></span>
        </div>
      </div>
    `;
  }

  function renderPracticeMasteryItem(item) {
    return `
      <div class="ability-item">
        <div>
          <strong>${escapeHtml(item.title)}</strong>
          <span>${escapeHtml(item.attempts)} 次尝试 · ${escapeHtml(item.independentSuccesses)} 次独立成功 · ${escapeHtml(practiceSupportLabel(item.recommendedSupport))}</span>
        </div>
        <div class="ability-score" aria-label="掌握度 ${escapeHtml(item.score)}">
          <span style="width: ${Math.max(6, Math.min(100, item.score))}%"></span>
        </div>
      </div>
    `;
  }

  function renderThemeItem(theme) {
    return `
      <div class="progress-theme-item">
        <strong>${escapeHtml(progressThemeLabel(theme.theme))}</strong>
        <span>${escapeHtml(theme.count || 1)} 次 · ${escapeHtml(uniqueStrings(theme.sources || []).join('、') || '学习记录')}</span>
        <p>${escapeHtml(progressThemeDetail(theme))}</p>
      </div>
    `;
  }

  function buildLocalAbilitySummary(allTasks, memoryItems) {
    const buckets = {};
    const add = (dimension, score, practicedAt) => {
      if (!dimension) return;
      const bucket = buckets[dimension] || {
        dimension,
        scoreTotal: 0,
        evidenceCount: 0,
        lastPracticedAt: null,
        recentErrors: [],
        recentSuccesses: []
      };
      bucket.scoreTotal += Math.max(0, Math.min(1, Number(score || 0)));
      bucket.evidenceCount += 1;
      bucket.lastPracticedAt = latestIso(bucket.lastPracticedAt, practicedAt);
      buckets[dimension] = bucket;
    };

    allTasks.forEach((task) => {
      const progress = state.progress[task.id];
      if (progress) {
        add(task.focus_skill || 'speaking', 0.7, progress.completedAt);
      }
      const feedback = state.feedback[task.id];
      if (feedback) {
        add(task.focus_skill || 'speaking', feedback.result?.taskCompleted ? 0.82 : 0.38, feedback.createdAt);
        add('interaction', feedback.result?.taskCompleted ? 0.78 : 0.35, feedback.createdAt);
      }
    });
    memoryItems.forEach((item) => {
      add('vocabulary_use', Math.max(0.2, Number(item.strength || 0)), item.lastSeenAt);
    });

    return Object.values(buckets).map((bucket) => ({
      dimension: bucket.dimension,
      score: Math.round((bucket.scoreTotal / bucket.evidenceCount) * 100) / 100,
      confidence: Math.round(Math.min(0.95, 0.25 + bucket.evidenceCount * 0.12) * 100) / 100,
      evidenceCount: bucket.evidenceCount,
      recentErrors: bucket.recentErrors,
      recentSuccesses: bucket.recentSuccesses,
      lastPracticedAt: bucket.lastPracticedAt
    }));
  }

  function buildLocalProgressTimeline(allTasks, memoryItems) {
    const taskIds = new Set(allTasks.map((task) => task.id));
    const expressionIds = new Set(memoryItems.map((item) => item.expressionId));
    const days = {};
    const roleplayTurnDays = new Set(state.events
      .filter((event) => event.language === state.language && event.type === 'roleplay_turn_completed')
      .map((event) => progressDateKey(event.createdAt))
      .filter(Boolean));
    const dayFor = (value) => {
      const key = progressDateKey(value);
      if (!key) return null;
      days[key] = days[key] || {
        date: key,
        completedTasks: 0,
        roleplayTurns: 0,
        reviews: 0,
        memoryUpdates: 0,
        events: 0,
        sessions: 0
      };
      return days[key];
    };

    Object.entries(state.progress).forEach(([taskId, progress]) => {
      if (!taskIds.has(taskId)) return;
      const day = dayFor(progress.completedAt);
      if (day) day.completedTasks += 1;
    });
    state.events.forEach((event) => {
      if (event.language !== state.language) return;
      const day = dayFor(event.createdAt);
      if (!day) return;
      day.events += 1;
      if (event.type === 'roleplay_turn_completed') day.roleplayTurns += 1;
      if (['roleplay_ai_submitted', 'roleplay_mock_submitted'].includes(event.type) && !roleplayTurnDays.has(day.date)) day.roleplayTurns += 1;
      if (event.type?.startsWith('expression_review_')) day.reviews += 1;
    });
    state.sessionHistory.forEach((summary) => {
      if (summary.language !== state.language) return;
      const day = dayFor(summary.completedAt);
      if (day) day.sessions += 1;
    });
    memoryItems.forEach((item) => {
      (Array.isArray(item.history) ? item.history : []).forEach((entry) => {
        if (entry.expressionId && !expressionIds.has(entry.expressionId)) return;
        const day = dayFor(entry.createdAt || item.lastSeenAt);
        if (day) day.memoryUpdates += 1;
      });
    });

    return Object.values(days)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-14);
  }

  function buildLocalErrorThemes(memoryItems) {
    const themes = {};
    const add = (theme, source, evidence) => {
      const cleanTheme = String(theme || '').trim();
      if (!cleanTheme) return;
      const key = cleanTheme.toLowerCase();
      const item = themes[key] || {
        theme: cleanTheme,
        count: 0,
        sources: [],
        taskIds: [],
        expressionIds: [],
        evidence: []
      };
      item.count += 1;
      if (source) item.sources.push(source);
      if (evidence) item.evidence.push(evidence);
      themes[key] = item;
    };

    Object.entries(state.feedback).forEach(([taskId, feedback]) => {
      const task = taskById(taskId);
      if (!task || scenarioById(task.scenario_id)?.language !== state.language) return;
      (feedback.result?.corrections || []).forEach((correction) => {
        const expression = expressionFromCorrection(correction);
        add(expression?.function || correction, 'roleplay_feedback', correction);
      });
    });
    memoryItems.forEach((item) => {
      if (item.status !== 'needs_support') return;
      add(item.expression?.function || item.text || item.expressionId, 'expression_memory', item.text || item.expression?.text);
    });

    return Object.values(themes)
      .map((item) => ({
        ...item,
        sources: uniqueStrings(item.sources),
        evidence: uniqueStrings(item.evidence)
      }))
      .sort((a, b) => b.count - a.count || a.theme.localeCompare(b.theme))
      .slice(0, 5);
  }

  function localNextProgressAction(reviews, allTasks) {
    if (reviews.length) {
      return {
        type: 'review_due',
        expressionId: reviews[0].expressionId,
        reason: reviews[0].reason
      };
    }
    const nextTask = allTasks.find((task) => !state.progress[task.id]);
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

  function renderReviewQueue(pack) {
    if (!pack.reviews.length) {
      els.reviewList.innerHTML = '<p class="empty-note">还没有到期表达。完成任务后，它们会按间隔回到这里。</p>';
      return;
    }

    els.reviewList.innerHTML = pack.reviews.map((review) => `
      <button class="review-item${review.expressionId === state.activeReviewExpressionId ? ' active' : ''}" type="button" data-expression-id="${escapeHtml(review.expressionId)}">
        <strong>${escapeHtml(review.expression.text)}</strong>
        <span>${escapeHtml(review.status)} · ${escapeHtml(review.reason)}</span>
      </button>
    `).join('');

    els.reviewList.querySelectorAll('[data-expression-id]').forEach((button) => {
      button.addEventListener('click', () => {
        state.activeReviewExpressionId = button.dataset.expressionId;
        state.activeProgressView = false;
        logEvent('review_selected', {
          expressionId: button.dataset.expressionId
        });
        render();
      });
    });
  }

  function renderMemoryList() {
    const allMemoryItems = getMemoryItems();
    const memoryItems = allMemoryItems.filter(memoryMatchesFilter);

    if (!allMemoryItems.length) {
      els.memoryList.innerHTML = '<p class="empty-note">完成任务后，表达会进入这里并显示复现节奏。</p>';
      return;
    }

    if (!memoryItems.length) {
      els.memoryList.innerHTML = `<p class="empty-note">当前没有「${escapeHtml(memoryFilterLabel(state.memoryFilter))}」的表达。</p>`;
      return;
    }

    els.memoryList.innerHTML = memoryItems.slice(0, 8).map((item) => {
      const active = item.expressionId === state.activeMemoryExpressionId ? ' active' : '';
      return `
        <button class="memory-item${active}" type="button" data-memory-expression-id="${escapeHtml(item.expressionId)}">
          <div>
            <strong>${escapeHtml(item.expression.text)}</strong>
            <span>${escapeHtml(item.expression.translation)}</span>
          </div>
          <div class="memory-meta">
            <span>${escapeHtml(statusLabel(item.status))}</span>
            <span>${escapeHtml(dueLabel(item.nextDueAt))}</span>
          </div>
          <div class="memory-bar" aria-label="记忆强度 ${escapeHtml(item.strength)}">
            <span style="width: ${Math.max(4, Math.round((item.strength || 0) * 100))}%"></span>
          </div>
        </button>
      `;
    }).join('');

    els.memoryList.querySelectorAll('[data-memory-expression-id]').forEach((button) => {
      button.addEventListener('click', () => {
        state.activeMemoryExpressionId = button.dataset.memoryExpressionId;
        state.activeReviewExpressionId = null;
        state.activeProgressView = false;
        logEvent('memory_selected', {
          expressionId: state.activeMemoryExpressionId
        });
        render();
      });
    });
  }

  function getMemoryItems() {
    return Object.values(state.memory)
      .map((item) => ({
        ...item,
        expression: expressionById(item.expressionId)
      }))
      .filter((item) => item.expression?.language === state.language)
      .sort((a, b) => new Date(a.nextDueAt || 0) - new Date(b.nextDueAt || 0));
  }

  function memoryMatchesFilter(item) {
    if (state.memoryFilter === 'all') return true;
    if (state.memoryFilter === 'due') return isDue(item.nextDueAt);
    return item.status === state.memoryFilter;
  }

  function memoryFilterLabel(filter) {
    const labels = {
      all: '全部表达',
      due: '到期复现',
      needs_support: '需要支架',
      learning: '学习中',
      reviewing: '复现中',
      stable: '已稳定'
    };
    return labels[filter] || filter;
  }

  function renderSessionHistory() {
    const items = state.sessionHistory
      .filter((summary) => summary.language === state.language)
      .slice(0, 6)
      .map((summary) => ({
        ...summary,
        task: taskById(summary.taskId)
      }))
      .filter((summary) => summary.task);

    if (!items.length) {
      els.sessionHistoryList.innerHTML = '<p class="empty-note">完成任务后，小结会保留在这里。</p>';
      return;
    }

    els.sessionHistoryList.innerHTML = items.map((summary) => {
      const active = state.latestSummary?.completedAt === summary.completedAt ? ' active' : '';
      return `
        <button class="session-history-item${active}" type="button" data-summary-at="${escapeHtml(summary.completedAt)}">
          <strong>${escapeHtml(summary.task.title)}</strong>
          <span>${escapeHtml(summarySourceLabel(summary.source))} · ${escapeHtml(formatDueDate(summary.completedAt))} · ${escapeHtml(summary.expressionIds.length)} 表达</span>
        </button>
      `;
    }).join('');

    els.sessionHistoryList.querySelectorAll('[data-summary-at]').forEach((button) => {
      button.addEventListener('click', () => {
        const summary = state.sessionHistory.find((item) => item.completedAt === button.dataset.summaryAt);
        if (!summary) return;
        state.latestSummary = summary;
        state.activeTaskId = summary.taskId;
        state.activeReviewExpressionId = null;
        state.activeMemoryExpressionId = null;
        state.activeProgressView = false;
        saveStored(summaryKey, state.latestSummary);
        logEvent('session_summary_reopened', {
          taskId: summary.taskId,
          completedAt: summary.completedAt
        });
        render();
      });
    });
  }

  function renderEventLog() {
    const recentEvents = state.events
      .filter((event) => event.language === state.language)
      .slice(-6)
      .reverse();

    if (!recentEvents.length) {
      els.eventLog.innerHTML = '<p class="empty-note">还没有学习事件。选择任务、完成练习或提交 roleplay 后会记录在这里。</p>';
      return;
    }

    els.eventLog.innerHTML = recentEvents.map((event) => `
      <div class="event-item">
        <strong>${escapeHtml(eventLabel(event.type))}</strong>
        <span>${escapeHtml(formatEventTime(event.createdAt))}</span>
      </div>
    `).join('');
  }

  function row(label, value) {
    return `<div class="progress-row"><span>${escapeHtml(label)}</span><span>${escapeHtml(value)}</span></div>`;
  }

  function renderPackInsights(pack, allTaskItems) {
    const completed = allTaskItems.filter((item) => item.completed).length;
    const packExpressions = new Set();
    pack.items.forEach((item) => {
      item.task.reuse_targets.forEach((id) => packExpressions.add(id));
    });
    const reviewLinked = allTaskItems.filter(taskHasReviewLink).length;

    els.packInsight.innerHTML = [
      insight('任务覆盖', `${completed}/${allTaskItems.length}`, '已完成 / 当前语言全部任务'),
      insight('今日推荐', `${pack.items.length} 个`, `${packExpressions.size} 个目标表达`),
      insight('复现线索', `${pack.reviews.length} 到期`, `${reviewLinked} 个任务带复现链`)
    ].join('');
  }

  function insight(label, value, detail) {
    return `
      <div class="insight-card">
        <span>${escapeHtml(label)}</span>
        <strong>${escapeHtml(value)}</strong>
        <p>${escapeHtml(detail)}</p>
      </div>
    `;
  }

  function renderSessionPath(pack, activeItem, allTaskItems) {
    const firstReview = pack.reviews[0];
    const firstItem = activeItem || pack.items[0];
    const expressionCount = firstItem?.task.reuse_targets?.length || 0;
    const practiceSession = firstItem ? practiceContext(firstItem).session : null;
    const roleplayReady = practiceSession
      ? window.ScenarioPracticeEngine.allPrerequisitesMastered(practiceSession)
      : false;
    const pathItems = [
      {
        kind: 'review',
        label: '1',
        title: '复现热身',
        detail: firstReview
          ? `${firstReview.expression.text} · ${firstReview.reason}`
          : '完成一次场景后，表达会按间隔回到这里。',
        target: firstReview?.expressionId || ''
      },
      {
        kind: 'task',
        label: '2',
        title: '理解要点',
        detail: firstItem
          ? `${firstItem.scenario.title} · 先判断对话目的，再揭晓完整对话。`
          : '当前语言还没有可练习任务。',
        target: firstItem?.task.id || '',
        practiceStep: 'gist'
      },
      {
        kind: 'task',
        label: '3',
        title: '主动替换',
        detail: firstItem
          ? `${expressionCount} 个目标表达，先回忆句型，再替换场景细节。`
          : '等待场景任务载入。',
        target: firstItem?.task.id || '',
        practiceStep: 'substitution'
      },
      {
        kind: 'task',
        label: '4',
        title: '多轮实战',
        detail: roleplayReady
          ? '完成 3–5 轮对话，系统会根据表现自动完成任务。'
          : '完成理解、替换和跟读后解锁 3–5 轮 Roleplay。',
        target: firstItem?.task.id || '',
        practiceStep: 'roleplay'
      }
    ];

    els.sessionPath.innerHTML = pathItems.map((item) => {
      const disabled = item.kind === 'review' ? !item.target : !item.target;
      const active = item.kind === 'review'
        ? item.target && item.target === state.activeReviewExpressionId
        : item.target && item.target === state.activeTaskId && !state.activeReviewExpressionId && !state.activeMemoryExpressionId;
      return `
        <button class="path-step${active ? ' active' : ''}" type="button" data-path-kind="${escapeHtml(item.kind)}" data-path-target="${escapeHtml(item.target)}" data-practice-step="${escapeHtml(item.practiceStep || '')}"${disabled ? ' disabled' : ''}>
          <span>${escapeHtml(item.label)}</span>
          <strong>${escapeHtml(item.title)}</strong>
          <p>${escapeHtml(item.detail)}</p>
        </button>
      `;
    }).join('');

    els.sessionPath.querySelectorAll('[data-path-target]').forEach((button) => {
      button.addEventListener('click', () => {
        const target = button.dataset.pathTarget;
        if (!target) return;
        state.activeProgressView = false;
        if (button.dataset.pathKind === 'review') {
          state.activeReviewExpressionId = target;
          state.activeMemoryExpressionId = null;
        } else {
          state.activeTaskId = target;
          state.activeReviewExpressionId = null;
          state.activeMemoryExpressionId = null;
          clearLatestSummary();
          const targetItem = allTaskItems.find((item) => item.task.id === target);
          if (targetItem && button.dataset.practiceStep) {
            const { session } = practiceContext(targetItem);
            const requestedStep = button.dataset.practiceStep;
            if (session.steps[requestedStep]?.status !== 'locked') {
              session.currentStep = requestedStep;
              savePracticeSession(session);
            }
          }
        }
        logEvent('session_path_selected', {
          kind: button.dataset.pathKind,
          target,
          practiceStep: button.dataset.practiceStep || null
        });
        render();
      });
    });
  }

  function renderPack(pack, allTaskItems) {
    const visibleItems = getVisibleTaskItems(pack, allTaskItems);

    if (!visibleItems.length) {
      els.dailyPack.innerHTML = `<p class="pack-empty">当前没有「${escapeHtml(taskFilterLabel(state.taskFilter))}」任务。</p>`;
      return;
    }

    els.dailyPack.innerHTML = visibleItems.map((item, index) => {
      const active = item.task.id === state.activeTaskId ? ' active' : '';
      const status = item.completed ? '已完成' : '待练习';
      const prefix = state.taskFilter === 'recommended' ? `Step ${index + 1}` : taskFilterLabel(state.taskFilter);
      return `
        <button class="pack-item${active}" type="button" data-task-id="${escapeHtml(item.task.id)}">
          <span class="pack-type">${escapeHtml(prefix)} · ${escapeHtml(item.task.focus_skill)}</span>
          <strong>${escapeHtml(item.scenario.title)}</strong>
          <span>${escapeHtml(status)} · ${escapeHtml(item.task.estimated_minutes)} min · ${escapeHtml(item.task.reuse_targets.length)} 表达</span>
        </button>
      `;
    }).join('');

    els.dailyPack.querySelectorAll('[data-task-id]').forEach((button) => {
      button.addEventListener('click', () => {
        state.activeTaskId = button.dataset.taskId;
        state.activeReviewExpressionId = null;
        state.activeMemoryExpressionId = null;
        state.activeProgressView = false;
        clearLatestSummary();
        logEvent('task_selected', { taskId: state.activeTaskId });
        render();
      });
    });
  }

  function getTaskItems() {
    return state.content.tasks
      .filter((task) => scenarioById(task.scenario_id)?.language === state.language)
      .map((task) => ({
        task,
        scenario: scenarioById(task.scenario_id),
        dialogue: dialogueByTaskId(task.id),
        activities: activitiesByTaskId(task.id),
        completed: Boolean(state.progress[task.id])
      }));
  }

  function getVisibleTaskItems(pack, allTaskItems) {
    const recommendedIds = new Set(pack.items.map((item) => item.task.id));
    const sortedItems = [...allTaskItems].sort((a, b) => {
      const recommendedDelta = Number(recommendedIds.has(b.task.id)) - Number(recommendedIds.has(a.task.id));
      if (recommendedDelta) return recommendedDelta;
      return Number(a.completed) - Number(b.completed);
    });

    if (state.taskFilter === 'recommended') return pack.items;
    if (state.taskFilter === 'unfinished') return sortedItems.filter((item) => !item.completed);
    if (state.taskFilter === 'completed') return sortedItems.filter((item) => item.completed);
    if (state.taskFilter === 'review_linked') return sortedItems.filter(taskHasReviewLink);
    return sortedItems;
  }

  function taskHasReviewLink(item) {
    const targets = new Set(item.task.reuse_targets || []);
    return state.content.re_encounter_links.some((link) => {
      if (!targets.has(link.expression_id)) return false;
      const source = scenarioById(link.source_scenario_id);
      return source?.language === state.language;
    });
  }

  function taskFilterLabel(filter) {
    const labels = {
      recommended: '今日推荐',
      all: '全部任务',
      unfinished: '待练习',
      completed: '已完成',
      review_linked: '复现关联'
    };
    return labels[filter] || filter;
  }

  function activeReviewFromPack(pack) {
    if (!state.activeReviewExpressionId) return null;
    const review = pack.reviews.find((item) => item.expressionId === state.activeReviewExpressionId);
    if (!review) {
      state.activeReviewExpressionId = null;
      return null;
    }
    return review;
  }

  function activeMemoryFromState() {
    if (!state.activeMemoryExpressionId) return null;
    const item = getMemoryItems().find((memoryItem) => memoryItem.expressionId === state.activeMemoryExpressionId);
    if (!item) {
      state.activeMemoryExpressionId = null;
      return null;
    }
    return item;
  }

  function activeSummaryFromState(activeItem) {
    if (!activeItem || !state.latestSummary) return null;
    if (state.latestSummary.taskId !== activeItem.task.id) return null;
    if (state.latestSummary.language !== state.language) return null;
    return {
      ...state.latestSummary,
      item: activeItem,
      expressions: state.latestSummary.expressionIds.map(expressionById).filter(Boolean)
    };
  }

  function renderReviewSession(review) {
    const expression = review.expression;
    const examples = expression.example_variations || [];

    els.scenarioSurface.innerHTML = `
      <header class="scenario-header review-header">
        <h3>复现：${escapeHtml(expression.text)}</h3>
        <p>${escapeHtml(review.reason)}</p>
        <div class="scenario-meta">
          <span class="pill">${escapeHtml(review.status)}</span>
          <span class="pill">strength ${escapeHtml(review.strength)}</span>
          <span class="pill">${escapeHtml(expression.function)}</span>
        </div>
      </header>

      <section class="content-section">
        <h4>表达意义</h4>
        <div class="review-focus">
          <strong>${escapeHtml(expression.text)}</strong>
          <p>${escapeHtml(expression.translation)}</p>
        </div>
      </section>

      <section class="content-section">
        <h4>可替换例句</h4>
        <div class="expression-grid">
          ${examples.map((example) => `
            <div class="expression-card">
              <strong>${escapeHtml(example)}</strong>
              <p>${escapeHtml(expression.naturalness_notes || '')}</p>
            </div>
          `).join('')}
        </div>
      </section>

      ${review.futureScenario ? `
        <section class="content-section">
          <h4>下一次重逢场景</h4>
          <div class="review-focus">
            <strong>${escapeHtml(review.futureScenario.title)}</strong>
            <p>${escapeHtml(review.futureScenario.setting)}</p>
          </div>
        </section>
      ` : ''}
    `;
  }

  function renderReviewPractice(review) {
    const nextDue = review.nextDueAt ? new Date(review.nextDueAt).toLocaleDateString('zh-CN') : '未安排';

    els.practiceRail.innerHTML = `
      <h3>复现会话</h3>
      <div class="practice-block">
        <h4>为什么现在复现</h4>
        <p>${escapeHtml(review.reason)}</p>
      </div>
      <div class="practice-block">
        <h4>当前记忆状态</h4>
        <p>${escapeHtml(review.status)} · 成功 ${escapeHtml(review.successCount)} 次 · 需要支架 ${escapeHtml(review.failureCount)} 次 · 下次 ${escapeHtml(nextDue)}</p>
      </div>
      <div class="review-actions">
        <button class="action-button" type="button" id="reviewSuccessBtn">记住了</button>
        <button class="action-button support-action" type="button" id="reviewSupportBtn">需要支架</button>
      </div>
      <button class="quiet-button full-width" type="button" id="backToTaskBtn">回到场景任务</button>
    `;

    document.getElementById('reviewSuccessBtn').addEventListener('click', () => {
      completeExpressionReview(review, true);
    });
    document.getElementById('reviewSupportBtn').addEventListener('click', () => {
      completeExpressionReview(review, false);
    });
    document.getElementById('backToTaskBtn').addEventListener('click', () => {
      state.activeReviewExpressionId = null;
      if (review.lastTaskId) {
        state.activeTaskId = review.lastTaskId;
      }
      logEvent('review_returned_to_task', {
        expressionId: review.expressionId,
        taskId: review.lastTaskId
      });
      render();
    });
  }

  async function completeExpressionReview(review, success) {
    if (state.apiAvailable) {
      try {
        const remote = await apiRequest('/api/expression-review', {
          method: 'POST',
          body: {
            expressionId: review.expressionId,
            success,
            source: 'review_queue'
          }
        });
        applyRemoteState(remote.state, { preserveLocalEvents: true });
        state.activeReviewExpressionId = null;
        await refreshProgressSummary();
        render();
        return;
      } catch (error) {
        state.apiAvailable = false;
        state.apiStatus = 'browser_local';
        state.progressSummary = null;
      }
    }

    state.progressSummary = null;
    state.memory = window.ScenarioLearningEngine.updateMemoryForExpression({
      memory: state.memory,
      expressionId: review.expressionId,
      content: state.content,
      reviewedAt: new Date(),
      success
    });
    saveStored(memoryKey, state.memory);
    logEvent(success ? 'expression_review_succeeded' : 'expression_review_needs_support', {
      expressionId: review.expressionId
    });
    state.activeReviewExpressionId = null;
    render();
  }

  function renderMemoryDetail(item) {
    const expression = item.expression;
    const examples = expression.example_variations || [];
    const history = memoryHistory(item);

    els.scenarioSurface.innerHTML = `
      <header class="scenario-header memory-header">
        <h3>${escapeHtml(expression.text)}</h3>
        <p>${escapeHtml(expression.translation)}</p>
        <div class="scenario-meta">
          <span class="pill">${escapeHtml(statusLabel(item.status))}</span>
          <span class="pill">strength ${escapeHtml(item.strength)}</span>
          <span class="pill">${escapeHtml(dueLabel(item.nextDueAt))}</span>
        </div>
      </header>

      <section class="content-section">
        <h4>表达功能</h4>
        <div class="review-focus">
          <strong>${escapeHtml(expression.function)}</strong>
          <p>${escapeHtml(expression.naturalness_notes || '这个表达会在相近场景中反复出现。')}</p>
        </div>
      </section>

      <section class="content-section">
        <h4>可替换例句</h4>
        <div class="expression-grid">
          ${examples.map((example) => `
            <div class="expression-card">
              <strong>${escapeHtml(example)}</strong>
              <p>${escapeHtml(expression.translation)}</p>
            </div>
          `).join('')}
        </div>
      </section>

      <section class="content-section">
        <h4>学习历史</h4>
        ${history.length ? `
          <div class="history-list">
            ${history.map((entry) => renderHistoryItem(entry)).join('')}
          </div>
        ` : '<p class="empty-note light-note">还没有历史记录。下次完成任务或复现表达后会补上。</p>'}
      </section>
    `;
  }

  function renderMemoryPractice(item) {
    const task = taskById(item.lastTaskId);
    const scenario = task ? scenarioById(task.scenario_id) : null;

    els.practiceRail.innerHTML = `
      <h3>表达状态</h3>
      <div class="practice-block">
        <h4>当前节奏</h4>
        <p>${escapeHtml(statusLabel(item.status))} · 成功 ${escapeHtml(item.successCount)} 次 · 需要支架 ${escapeHtml(item.failureCount)} 次</p>
      </div>
      <div class="practice-block">
        <h4>下次复现</h4>
        <p>${escapeHtml(formatFullDate(item.nextDueAt))}</p>
      </div>
      <div class="practice-block">
        <h4>最近场景</h4>
        <p>${escapeHtml(scenario ? `${scenario.title} · ${task.title}` : '还没有绑定到具体场景。')}</p>
      </div>
      <div class="review-actions">
        <button class="action-button" type="button" id="memorySuccessBtn">记住了</button>
        <button class="action-button support-action" type="button" id="memorySupportBtn">需要支架</button>
      </div>
      <button class="quiet-button full-width" type="button" id="backToScenarioBtn">回到场景任务</button>
    `;

    document.getElementById('memorySuccessBtn').addEventListener('click', () => {
      completeMemoryDetailReview(item, true);
    });
    document.getElementById('memorySupportBtn').addEventListener('click', () => {
      completeMemoryDetailReview(item, false);
    });
    document.getElementById('backToScenarioBtn').addEventListener('click', () => {
      state.activeMemoryExpressionId = null;
      if (item.lastTaskId) {
        state.activeTaskId = item.lastTaskId;
      }
      logEvent('memory_returned_to_task', {
        expressionId: item.expressionId,
        taskId: item.lastTaskId
      });
      render();
    });
  }

  async function completeMemoryDetailReview(item, success) {
    if (state.apiAvailable) {
      try {
        const remote = await apiRequest('/api/expression-review', {
          method: 'POST',
          body: {
            expressionId: item.expressionId,
            success,
            source: 'memory_detail'
          }
        });
        applyRemoteState(remote.state, { preserveLocalEvents: true });
        await refreshProgressSummary();
        render();
        return;
      } catch (error) {
        state.apiAvailable = false;
        state.apiStatus = 'browser_local';
        state.progressSummary = null;
      }
    }

    state.progressSummary = null;
    state.memory = window.ScenarioLearningEngine.updateMemoryForExpression({
      memory: state.memory,
      expressionId: item.expressionId,
      content: state.content,
      reviewedAt: new Date(),
      success
    });
    saveStored(memoryKey, state.memory);
    logEvent(success ? 'expression_review_succeeded' : 'expression_review_needs_support', {
      expressionId: item.expressionId,
      source: 'memory_detail'
    });
    render();
  }

  function renderHistoryItem(entry) {
    const task = taskById(entry.taskId);
    const result = entry.success ? '记住了' : '需要支架';
    const source = task ? task.title : '独立复现';

    return `
      <div class="history-item">
        <strong>${escapeHtml(historyLabel(entry.kind))} · ${escapeHtml(result)}</strong>
        <span>${escapeHtml(formatFullDate(entry.createdAt))} · ${escapeHtml(source)}</span>
      </div>
    `;
  }

  function memoryHistory(item) {
    return (Array.isArray(item.history) ? item.history : []).slice(-6).reverse();
  }

  function createSessionSummary(item, source, completedAt) {
    state.latestSummary = {
      taskId: item.task.id,
      language: state.language,
      source,
      completedAt: completedAt.toISOString(),
      expressionIds: item.task.reuse_targets || []
    };
    state.sessionHistory = [
      state.latestSummary,
      ...state.sessionHistory.filter((summary) => summary.completedAt !== state.latestSummary.completedAt)
    ].slice(0, 20);
    saveStored(summaryKey, state.latestSummary);
    saveStored(sessionHistoryKey, state.sessionHistory);
  }

  function clearLatestSummary() {
    state.latestSummary = null;
    localStorage.removeItem(summaryKey);
  }

  function renderSessionSummary(summary) {
    const expressionCards = summary.expressions.map((expression) => {
      const memoryItem = state.memory[expression.id];
      return `
        <div class="expression-card summary-expression">
          <strong>${escapeHtml(expression.text)}</strong>
          <p>${escapeHtml(expression.translation)}</p>
          <span>${escapeHtml(statusLabel(memoryItem?.status || 'learning'))} · ${escapeHtml(dueLabel(memoryItem?.nextDueAt))}</span>
        </div>
      `;
    }).join('');
    const plans = summaryReviewPlans(summary);

    els.scenarioSurface.innerHTML = `
      <header class="scenario-header summary-header">
        <h3>本次完成：${escapeHtml(summary.item.scenario.title)}</h3>
        <p>${escapeHtml(summary.item.task.title)}</p>
        <div class="scenario-meta">
          <span class="pill">${escapeHtml(summarySourceLabel(summary.source))}</span>
          <span class="pill">${escapeHtml(summary.expressions.length)} 个表达</span>
          <span class="pill">${escapeHtml(formatFullDate(summary.completedAt))}</span>
        </div>
      </header>

      <section class="content-section">
        <h4>本次激活的表达</h4>
        <div class="expression-grid">
          ${expressionCards}
        </div>
      </section>

      <section class="content-section">
        <h4>下一次自然重逢</h4>
        ${plans.length ? `
          <div class="summary-plan-list">
            ${plans.map((plan) => `
              <div class="summary-plan">
                <strong>${escapeHtml(plan.expression.text)}</strong>
                <span>${escapeHtml(plan.nextDueLabel)} · ${escapeHtml(plan.futureScenario ? plan.futureScenario.title : '暂未绑定未来场景')}</span>
              </div>
            `).join('')}
          </div>
        ` : '<p class="empty-note light-note">这些表达已经进入记忆队列，后续会按复现间隔回到任务里。</p>'}
      </section>
    `;
  }

  function renderSummaryPractice(summary) {
    const firstExpression = summary.expressions[0];
    const transferPlan = summaryReviewPlans(summary).find((plan) => plan.futureScenario);
    const practiceSession = state.practiceSessions[summary.taskId];
    const transfer = practiceSession?.transfer;

    els.practiceRail.innerHTML = `
      <h3>本次小结</h3>
      <div class="practice-block">
        <h4>完成方式</h4>
        <p>${escapeHtml(summarySourceLabel(summary.source))}</p>
      </div>
      <div class="practice-block">
        <h4>复现安排</h4>
        <p>${escapeHtml(summary.expressions.length)} 个表达已进入本地记忆状态，下一次会优先按到期时间复现。</p>
      </div>
      ${transferPlan ? `
        <div class="transfer-challenge">
          <span class="practice-kicker">跨场景迁移</span>
          <h4>换到「${escapeHtml(transferPlan.futureScenario.title)}」再说一次</h4>
          <p>请继续使用：${escapeHtml(transferPlan.expression.text)}</p>
          <textarea class="practice-input" id="transferInput" rows="3" placeholder="不要照抄原场景，换一个细节重新表达">${escapeHtml(transfer?.response || '')}</textarea>
          <button class="action-button" type="button" id="submitTransferBtn">检查迁移表达</button>
          ${transfer ? `<div class="practice-feedback${transfer.success ? ' success' : ' needs-work'}">${escapeHtml(transfer.feedback)}</div>` : ''}
        </div>
      ` : ''}
      <div class="review-actions">
        <button class="action-button" type="button" id="summaryMemoryBtn"${firstExpression ? '' : ' disabled'}>查看表达记忆</button>
        <button class="action-button secondary-action" type="button" id="summaryBackBtn">回到场景</button>
      </div>
    `;

    const memoryButton = document.getElementById('summaryMemoryBtn');
    if (firstExpression) {
      memoryButton.addEventListener('click', () => {
        state.activeMemoryExpressionId = firstExpression.id;
        state.activeReviewExpressionId = null;
        state.activeProgressView = false;
        logEvent('summary_memory_opened', {
          taskId: summary.taskId,
          expressionId: firstExpression.id
        });
        render();
      });
    }
    document.getElementById('summaryBackBtn').addEventListener('click', () => {
      clearLatestSummary();
      state.activeProgressView = false;
      logEvent('summary_closed', { taskId: summary.taskId });
      render();
    });
    document.getElementById('submitTransferBtn')?.addEventListener('click', () => {
      submitTransferChallenge(summary, transferPlan, document.getElementById('transferInput')?.value || '');
    });
  }

  async function submitTransferChallenge(summary, plan, response) {
    const success = window.ScenarioPracticeEngine.expressionMatches(plan.expression, response);
    const session = state.practiceSessions[summary.taskId] || window.ScenarioPracticeEngine.createSession(
      window.ScenarioPracticeEngine.createPlan({ item: summary.item, content: state.content })
    );
    if (state.apiAvailable) {
      try {
        const remote = await apiRequest('/api/expression-review', {
          method: 'POST',
          body: {
            expressionId: plan.expression.id,
            success,
            source: 'cross_scenario_transfer'
          }
        });
        applyRemoteState(remote.state, { preserveLocalEvents: true });
      } catch (error) {
        state.apiAvailable = false;
        state.apiStatus = 'browser_local';
      }
    }
    if (!state.apiAvailable) {
      state.memory = window.ScenarioLearningEngine.updateMemoryForExpression({
        memory: state.memory,
        expressionId: plan.expression.id,
        content: state.content,
        reviewedAt: new Date(),
        success
      });
      saveStored(memoryKey, state.memory);
    }
    session.actions += 1;
    session.transfer = {
      expressionId: plan.expression.id,
      futureScenarioId: plan.futureScenario.id,
      response,
      success,
      createdAt: new Date().toISOString(),
      feedback: success
        ? '迁移成功：你在新场景中重新调用了这个表达。'
        : `再试一次，保留核心结构：${plan.expression.text}`
    };
    savePracticeSession(session);
    logEvent(success ? 'transfer_challenge_succeeded' : 'transfer_challenge_needs_support', {
      taskId: summary.taskId,
      expressionId: plan.expression.id,
      futureScenarioId: plan.futureScenario.id
    });
    render();
  }

  function summaryReviewPlans(summary) {
    return summary.expressions.map((expression) => {
      const memoryItem = state.memory[expression.id];
      const link = state.content.re_encounter_links.find((item) => item.expression_id === expression.id);
      const futureScenario = link?.future_scenario_ids
        ?.map(scenarioById)
        .find((scenario) => scenario?.language === state.language);
      return {
        expression,
        futureScenario,
        nextDueLabel: dueLabel(memoryItem?.nextDueAt)
      };
    });
  }

  function summarySourceLabel(source) {
    const labels = {
      manual_completion: '手动完成',
      roleplay_completion: 'Roleplay 完成'
    };
    return labels[source] || source;
  }

  function renderScenario(item) {
    if (!item) {
      els.scenarioSurface.innerHTML = emptyState('没有找到适合的学习内容。');
      return;
    }

    const expressions = item.task.reuse_targets.map(expressionById).filter(Boolean);
    const { session } = practiceContext(item);
    const dialogueRevealed = session.steps.gist.success;
    const lines = item.dialogue.lines.map((line) => `
      <div class="line">
        <div class="speaker">${escapeHtml(line.speaker)}</div>
        <div>
          <p class="line-text">${escapeHtml(line.text)}</p>
          <p class="translation">${escapeHtml(line.translation || '')}</p>
        </div>
      </div>
    `).join('');

    els.scenarioSurface.innerHTML = `
      <header class="scenario-header">
        <span class="scenario-context-label">${escapeHtml(item.scenario.setting)}</span>
        <h3>${escapeHtml(item.scenario.title)}</h3>
        <p>${escapeHtml(item.task.goal)}</p>
        <div class="scenario-meta">
          ${item.scenario.target_levels.map((level) => `<span class="pill">${escapeHtml(level)}</span>`).join('')}
          <span class="pill">${escapeHtml(item.scenario.learner_role)}</span>
          <span class="pill">${escapeHtml(item.scenario.counterpart_role)}</span>
        </div>
      </header>

      <section class="content-section">
        <div class="section-heading-row">
          <h4>场景对话</h4>
          <span class="content-status">${dialogueRevealed ? '理解题已完成' : '先完成理解题'}</span>
        </div>
        ${dialogueRevealed
          ? `<div class="dialogue">${lines}</div>`
          : `<div class="dialogue-gate"><strong>先预测，再揭晓</strong><p>完整对话会在你完成右侧理解题后出现。</p></div>`}
      </section>

      <section class="content-section">
        <h4>可复用表达</h4>
        <div class="expression-grid">
          ${expressions.map((expression) => `
            <div class="expression-card">
              <strong>${escapeHtml(expression.text)}</strong>
              <p>${escapeHtml(expression.translation)}</p>
            </div>
          `).join('')}
        </div>
      </section>
    `;
  }

  function renderPractice(item) {
    if (!item) {
      els.practiceRail.innerHTML = '';
      return;
    }
    const { plan, session, evidence } = practiceContext(item);
    const masteredCount = window.ScenarioPracticeEngine.stepOrder
      .filter((step) => session.steps[step].success).length;
    const grammarIds = collectRefs(item.dialogue.lines, 'grammar_refs');
    const grammar = grammarIds.map(grammarById).filter(Boolean);

    els.practiceRail.innerHTML = `
      <div class="practice-focus-header">
        <div>
          <span class="practice-kicker">专注练习</span>
          <h3>${escapeHtml(practiceStepLabel(session.currentStep))}</h3>
        </div>
        <div class="practice-score" aria-label="练习进度">
          <strong>${masteredCount}/4</strong>
          <span>${session.actions} 次动作 · ${session.hintsUsed} 次提示</span>
        </div>
      </div>
      <div class="practice-progress" aria-hidden="true"><span style="width:${masteredCount * 25}%"></span></div>
      ${renderPracticeMastery(evidence, session)}
      <div class="practice-step-tabs" role="tablist">
        ${window.ScenarioPracticeEngine.stepOrder.map((step, index) => renderPracticeTab(session, step, index)).join('')}
      </div>
      <div class="practice-stage" data-practice-step="${escapeHtml(session.currentStep)}">
        ${renderPracticeStage(item, plan, session)}
      </div>
      <div class="practice-language-focus">
        <span>语言焦点</span>
        <p>${escapeHtml(grammar.map((entry) => entry.title).join(' · ') || item.task.reuse_targets.map((id) => expressionById(id)?.text).filter(Boolean).join(' · '))}</p>
      </div>
      ${state.progress[item.task.id] ? `
        <button class="quiet-button restart-practice" type="button" id="restartPracticeBtn">重新练习本场景</button>
      ` : ''}
    `;
    bindPracticeEvents(item, plan, session);
  }

  function practiceContext(item) {
    const plan = window.ScenarioPracticeEngine.createPlan({ item, content: state.content });
    const evidence = window.ScenarioPracticeEngine.summarizePracticeEvidence(state.events, item.task.id);
    const session = window.ScenarioPracticeEngine.createSession(plan, state.practiceSessions[item.task.id], evidence);
    state.practiceSessions[item.task.id] = session;
    saveLocalStored(practiceKey, state.practiceSessions);
    return { plan, session, evidence };
  }

  function renderPracticeMastery(evidence, session) {
    const score = evidence.score == null ? '--' : evidence.score;
    const trend = evidence.trend == null
      ? '积累 4 次尝试后显示趋势'
      : evidence.trend === 0
        ? '近期持平'
        : `较前期 ${evidence.trend > 0 ? '+' : ''}${evidence.trend}`;
    const support = practiceSupportLabel(evidence.recommendedSupport);
    const adjustment = session.adaptation?.adjustments
      ? ` · 本轮已自动调整 ${session.adaptation.adjustments} 次`
      : '';
    return `
      <div class="practice-mastery" aria-label="当前练习掌握度">
        <div class="mastery-value">
          <span>当前掌握</span>
          <strong>${escapeHtml(score)}</strong>
          <small>${escapeHtml(trend)}</small>
        </div>
        <div class="mastery-guidance">
          <span>建议支架 · ${escapeHtml(support)}</span>
          <p>${escapeHtml(window.ScenarioPracticeEngine.supportReason(evidence))}${escapeHtml(adjustment)}</p>
        </div>
      </div>
    `;
  }

  function practiceSupportLabel(level) {
    return ['无提示', '关键词', '句型'][Math.max(0, Math.min(2, Number(level) || 0))];
  }

  function savePracticeSession(session) {
    state.practiceSessions[session.taskId] = session;
    saveLocalStored(practiceKey, state.practiceSessions);
  }

  function renderPracticeTab(session, step, index) {
    const status = session.steps[step].status;
    const active = session.currentStep === step;
    return `
      <button class="practice-step-tab${active ? ' active' : ''}${status === 'mastered' ? ' mastered' : ''}" type="button" role="tab" data-practice-tab="${escapeHtml(step)}"${status === 'locked' ? ' disabled' : ''}>
        <span>${status === 'mastered' ? '✓' : index + 1}</span>
        ${escapeHtml(practiceStepLabel(step))}
      </button>
    `;
  }

  function renderPracticeStage(item, plan, session) {
    const step = session.currentStep;
    if (step === 'gist') return renderGistPractice(plan.steps.gist, session);
    if (step === 'substitution') return renderSubstitutionPractice(plan.steps.substitution, session);
    if (step === 'shadowing') return renderShadowingPractice(plan.steps.shadowing, session);
    return renderInteractiveRoleplay(item, plan.steps.roleplay, session);
  }

  function renderGistPractice(step, session) {
    const progress = session.steps.gist;
    return `
      <div class="activity-heading">
        <span>先判断，再看完整对话</span>
        <h4>${escapeHtml(step.prompt)}</h4>
      </div>
      <div class="gist-options">
        ${step.options.map((option) => `
          <button class="choice-button" type="button" data-gist-option="${escapeHtml(option)}"${progress.success ? ' disabled' : ''}>${escapeHtml(option)}</button>
        `).join('')}
      </div>
      ${practiceFeedback(progress)}
    `;
  }

  function renderSubstitutionPractice(step, session) {
    const progress = session.steps.substitution;
    const supportLevel = session.support.substitution;
    const support = supportLevel === 2
      ? step.pattern
      : supportLevel === 1
        ? step.keywords.join(' · ')
        : '';
    return `
      <div class="activity-heading">
        <span>主动回忆</span>
        <h4>${escapeHtml(step.prompt)}</h4>
      </div>
      <div class="support-control" role="group" aria-label="提示等级">
        ${[0, 1, 2].map((level) => `
          <button type="button" class="support-option${supportLevel === level ? ' active' : ''}" data-substitution-support="${level}">${['无提示', '关键词', '句型'][level]}</button>
        `).join('')}
      </div>
      <div class="support-reveal${support ? '' : ' empty'}">${support ? escapeHtml(support) : '现在不显示提示'}</div>
      <textarea class="practice-input" id="substitutionInput" rows="3" placeholder="写下或说出完整表达">${escapeHtml(progress.response || '')}</textarea>
      <div class="practice-actions">
        <button class="action-button" type="button" id="submitSubstitutionBtn">检查表达</button>
      </div>
      ${practiceFeedback(progress)}
    `;
  }

  function renderShadowingPractice(step, session) {
    const progress = session.steps.shadowing;
    return `
      <div class="activity-heading">
        <span>听一句，说一句</span>
        <h4>${escapeHtml(step.prompt)}</h4>
      </div>
      <blockquote class="shadowing-model">${escapeHtml(step.target)}</blockquote>
      <textarea class="practice-input" id="shadowingInput" rows="3" placeholder="语音识别结果会显示在这里">${escapeHtml(progress.response || '')}</textarea>
      <div class="practice-actions">
        <button class="action-button secondary-action" type="button" id="playShadowingBtn">播放范句</button>
        <button class="action-button voice-action" type="button" id="recordShadowingBtn">开始跟读</button>
        <button class="quiet-button compact-action" type="button" id="checkShadowingBtn">检查文本</button>
      </div>
      ${practiceFeedback(progress)}
    `;
  }

  function renderInteractiveRoleplay(item, step, session) {
    const roleplay = session.roleplay;
    const progress = session.steps.roleplay;
    if (!window.ScenarioPracticeEngine.allPrerequisitesMastered(session)) {
      return `
        <div class="locked-practice">
          <strong>Roleplay 尚未解锁</strong>
          <p>先完成理解、替换和跟读，系统才会进入自由对话。</p>
        </div>
      `;
    }
    const turn = step.turns[roleplay.turnIndex] || step.turns[0];
    const supportLevel = roleplay.supportLevel ?? session.support.roleplay[Math.min(roleplay.turnIndex, 2)] ?? 0;
    const support = window.ScenarioPracticeEngine.supportText(turn, supportLevel);
    const messages = step.turns.slice(0, roleplay.responses.length + 1).map((entry, index) => `
      <div class="roleplay-message counterpart">
        <span>${escapeHtml(entry.speaker || item.scenario.counterpart_role)}</span>
        <p>${escapeHtml(entry.counterpart)}</p>
      </div>
      ${roleplay.responses[index] ? `
        <div class="roleplay-message learner"><span>你</span><p>${escapeHtml(roleplay.responses[index])}</p></div>
      ` : ''}
    `).join('');
    return `
      <div class="activity-heading">
        <span>第 ${Math.min(roleplay.turnIndex + 1, step.turns.length)} / ${step.turns.length} 回合</span>
        <h4>${escapeHtml(step.prompt)}</h4>
      </div>
      <div class="roleplay-thread">${messages}</div>
      ${roleplay.needsRetry ? `
        <div class="correction-retry">
          <strong>根据反馈再完成一次</strong>
          ${renderRoleplayFeedback(roleplay.finalFeedback || {})}
          <button class="action-button" type="button" id="restartRoleplayBtn">按反馈重试</button>
        </div>
      ` : `
        <div class="roleplay-composer">
          <div class="roleplay-support${support ? '' : ' empty'}">${support ? escapeHtml(support) : '自由回答 · 当前无提示'}</div>
          <textarea class="practice-input" id="roleplayInput" rows="3" placeholder="回应对方并推进任务"></textarea>
          <div class="practice-actions">
            <button class="action-button" type="button" id="submitRoleplayTurnBtn">${roleplay.turnIndex === step.turns.length - 1 ? '完成对话' : '发送并继续'}</button>
            <button class="quiet-button compact-action" type="button" id="roleplayHintBtn"${supportLevel >= 3 ? ' disabled' : ''}>增加提示</button>
            <button class="action-button voice-action" type="button" id="recordRoleplayBtn">语音回答</button>
          </div>
        </div>
      `}
      ${practiceFeedback(progress)}
    `;
  }

  function practiceFeedback(progress) {
    if (!progress.feedback) return '';
    return `<div class="practice-feedback${progress.success ? ' success' : ' needs-work'}">${escapeHtml(progress.feedback)}</div>`;
  }

  function bindPracticeEvents(item, plan, session) {
    document.querySelectorAll('[data-practice-tab]').forEach((button) => {
      button.addEventListener('click', () => {
        session.currentStep = button.dataset.practiceTab;
        savePracticeSession(session);
        render();
      });
    });
    document.querySelectorAll('[data-gist-option]').forEach((button) => {
      button.addEventListener('click', () => {
        const result = window.ScenarioPracticeEngine.evaluateGist(plan.steps.gist, button.dataset.gistOption);
        recordPracticeAttempt(item, session, 'gist', button.dataset.gistOption, result);
      });
    });
    document.querySelectorAll('[data-substitution-support]').forEach((button) => {
      button.addEventListener('click', () => {
        const nextLevel = Number(button.dataset.substitutionSupport);
        if (nextLevel > session.support.substitution) {
          session.hintsUsed += 1;
          session.actions += 1;
          logEvent('practice_hint_used', { taskId: item.task.id, activityType: 'substitution', level: nextLevel });
        }
        session.support.substitution = nextLevel;
        savePracticeSession(session);
        render();
      });
    });
    document.getElementById('submitSubstitutionBtn')?.addEventListener('click', () => {
      const response = document.getElementById('substitutionInput')?.value || '';
      const result = window.ScenarioPracticeEngine.evaluateProduction(plan.steps.substitution, response, 0.55);
      recordPracticeAttempt(item, session, 'substitution', response, result, { supportLevel: session.support.substitution });
    });
    document.getElementById('playShadowingBtn')?.addEventListener('click', () => {
      playPracticeModel(plan.steps.shadowing.target, plan.steps.shadowing.language);
      session.actions += 1;
      savePracticeSession(session);
      logEvent('practice_model_played', { taskId: item.task.id, activityType: 'shadowing' });
      render();
    });
    document.getElementById('recordShadowingBtn')?.addEventListener('click', () => {
      startPracticeRecognition(item, plan, session, 'shadowing');
    });
    document.getElementById('checkShadowingBtn')?.addEventListener('click', () => {
      const response = document.getElementById('shadowingInput')?.value || '';
      const result = window.ScenarioPracticeEngine.evaluateProduction(plan.steps.shadowing, response, 0.45);
      recordPracticeAttempt(item, session, 'shadowing', response, result);
    });
    document.getElementById('submitRoleplayTurnBtn')?.addEventListener('click', () => {
      submitRoleplayTurn(item, plan, session);
    });
    document.getElementById('roleplayHintBtn')?.addEventListener('click', () => {
      const roleplay = session.roleplay;
      roleplay.supportLevel = Math.min(3, (roleplay.supportLevel ?? session.support.roleplay[Math.min(roleplay.turnIndex, 2)] ?? 0) + 1);
      session.hintsUsed += 1;
      session.actions += 1;
      savePracticeSession(session);
      logEvent('practice_hint_used', { taskId: item.task.id, activityType: 'roleplay', turn: roleplay.turnIndex + 1, level: roleplay.supportLevel });
      render();
    });
    document.getElementById('recordRoleplayBtn')?.addEventListener('click', () => {
      startPracticeRecognition(item, plan, session, 'roleplay');
    });
    document.getElementById('restartRoleplayBtn')?.addEventListener('click', () => {
      session.roleplay.turnIndex = 0;
      session.roleplay.responses = [];
      session.roleplay.messages = [];
      session.roleplay.needsRetry = false;
      session.roleplay.retryCount += 1;
      session.roleplay.supportLevel = 2;
      session.steps.roleplay.status = 'ready';
      session.steps.roleplay.feedback = '这次请直接使用反馈中的修正版。';
      savePracticeSession(session);
      logEvent('correction_retry_started', { taskId: item.task.id, retryCount: session.roleplay.retryCount });
      render();
    });
    document.getElementById('restartPracticeBtn')?.addEventListener('click', () => {
      delete state.practiceSessions[item.task.id];
      saveLocalStored(practiceKey, state.practiceSessions);
      clearLatestSummary();
      logEvent('practice_session_restarted', { taskId: item.task.id });
      render();
    });
  }

  function recordPracticeAttempt(item, session, stepName, response, result, metadata = {}) {
    const progress = session.steps[stepName];
    const now = new Date();
    progress.attempts += 1;
    progress.response = response;
    progress.feedback = result.feedback;
    progress.success = result.success;
    progress.status = result.success ? 'mastered' : 'ready';
    progress.completedAt = result.success ? now.toISOString() : null;
    session.actions += 1;
    const adjustment = result.success
      ? { changed: false }
      : window.ScenarioPracticeEngine.adjustSupportAfterFailure(session, stepName);
    if (adjustment.changed) {
      progress.feedback = `${progress.feedback} 系统已将提示调整为${practiceSupportLabel(adjustment.nextLevel)}。`;
    }
    if (result.success) {
      const next = window.ScenarioPracticeEngine.nextStep(stepName);
      if (next) {
        session.steps[next].status = 'ready';
        session.steps[next].startedAt = session.steps[next].startedAt || now.toISOString();
        session.currentStep = next;
      }
    }
    savePracticeSession(session);
    logEvent('practice_attempted', {
      taskId: item.task.id,
      activityType: stepName,
      success: result.success,
      attempt: progress.attempts,
      score: result.score ?? null,
      hintsUsed: session.hintsUsed,
      responseTimeMs: progress.startedAt ? Math.max(0, now - new Date(progress.startedAt)) : null,
      ...metadata
    });
    if (adjustment.changed) {
      logEvent('practice_support_adjusted', {
        taskId: item.task.id,
        activityType: stepName,
        previousLevel: adjustment.previousLevel,
        nextLevel: adjustment.nextLevel,
        reason: 'failed_attempt'
      });
    }
    render();
  }

  function playPracticeModel(text, language) {
    if (!window.speechSynthesis || !text) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language === 'ja' ? 'ja-JP' : 'en-US';
    utterance.rate = 0.86;
    window.speechSynthesis.speak(utterance);
  }

  function startPracticeRecognition(item, plan, session, activityType) {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const input = document.getElementById(activityType === 'roleplay' ? 'roleplayInput' : 'shadowingInput');
    if (!Recognition || !input) {
      if (activityType === 'shadowing') {
        const response = input?.value || '';
        const result = window.ScenarioPracticeEngine.evaluateProduction(plan.steps.shadowing, response, 0.45);
        recordPracticeAttempt(item, session, 'shadowing', response, result, { inputMode: 'text_fallback' });
      }
      return;
    }
    const recognition = new Recognition();
    recognition.lang = state.language === 'ja' ? 'ja-JP' : 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      input.value = transcript;
      if (activityType === 'shadowing') {
        const result = window.ScenarioPracticeEngine.evaluateProduction(plan.steps.shadowing, transcript, 0.45);
        recordPracticeAttempt(item, session, 'shadowing', transcript, result, { inputMode: 'speech' });
      }
    };
    recognition.onerror = () => {
      session.steps[activityType].feedback = '没有识别到语音，可以再次录音或手动输入。';
      savePracticeSession(session);
      render();
    };
    session.actions += 1;
    savePracticeSession(session);
    logEvent('speech_started', { taskId: item.task.id, activityType });
    recognition.start();
  }

  async function submitRoleplayTurn(item, plan, session) {
    const response = document.getElementById('roleplayInput')?.value.trim() || '';
    const roleplay = session.roleplay;
    const turn = plan.steps.roleplay.turns[roleplay.turnIndex];
    const result = window.ScenarioPracticeEngine.evaluateTurn(turn, response);
    const supportLevel = roleplay.supportLevel ?? session.support.roleplay[Math.min(roleplay.turnIndex, 2)] ?? 0;
    session.actions += 1;
    session.steps.roleplay.attempts += 1;
    session.steps.roleplay.response = response;
    session.steps.roleplay.feedback = result.feedback;
    logEvent('roleplay_turn_completed', {
      taskId: item.task.id,
      turn: roleplay.turnIndex + 1,
      success: result.success,
      score: result.score,
      supportLevel
    });
    if (!result.success) {
      const adjustment = window.ScenarioPracticeEngine.adjustSupportAfterFailure(session, 'roleplay');
      if (adjustment.changed) {
        session.steps.roleplay.feedback = `${result.feedback} 系统已增加一级对话支架。`;
        logEvent('practice_support_adjusted', {
          taskId: item.task.id,
          activityType: 'roleplay',
          turn: roleplay.turnIndex + 1,
          previousLevel: adjustment.previousLevel,
          nextLevel: adjustment.nextLevel,
          reason: 'failed_turn'
        });
      }
      savePracticeSession(session);
      render();
      return;
    }
    roleplay.responses[roleplay.turnIndex] = response;
    roleplay.supportLevel = null;
    if (roleplay.turnIndex < plan.steps.roleplay.turns.length - 1) {
      roleplay.turnIndex += 1;
      savePracticeSession(session);
      render();
      return;
    }
    savePracticeSession(session);
    await submitRoleplay(item, roleplay.responses.join(' '), { practiceSession: session });
  }

  async function submitRoleplay(item, response, options = {}) {
    let result;
    if (state.apiAvailable) {
      try {
        const remote = await apiRequest('/api/roleplay', {
          method: 'POST',
          body: {
            taskId: item.task.id,
            response
          }
        });
        result = remote.result;
        applyRemoteState(remote.state, { preserveLocalEvents: true });
        finalizePracticeRoleplay(item, options.practiceSession, result, response);
        await refreshProgressSummary();
        render();
        return;
      } catch (error) {
        state.apiAvailable = false;
        state.apiStatus = 'browser_local';
        state.progressSummary = null;
      }
    }

    state.progressSummary = null;
    const expressions = item.task.reuse_targets.map(expressionById).filter(Boolean);
    result = window.ScenarioLearningEngine.evaluateRoleplay({
      task: item.task,
      activities: item.activities,
      expressions,
      response
    });
    result.provider = 'browser_rule_based';
    state.feedback[item.task.id] = {
      response,
      result,
      createdAt: new Date().toISOString()
    };
    if (result.taskCompleted) {
      const completedAt = new Date();
      state.progress[item.task.id] = state.progress[item.task.id] || {
        completedAt: completedAt.toISOString(),
        expressions: item.task.reuse_targets
      };
      state.memory = window.ScenarioLearningEngine.updateMemoryForTask({
        memory: state.memory,
        task: item.task,
        content: state.content,
        completedAt,
        success: true
      });
      createSessionSummary(item, 'roleplay_completion', completedAt);
      saveStored(stateKey, state.progress);
      saveStored(memoryKey, state.memory);
    }
    saveStored(feedbackKey, state.feedback);
    logEvent('roleplay_mock_submitted', {
      taskId: item.task.id,
      taskCompleted: result.taskCompleted
    });
    finalizePracticeRoleplay(item, options.practiceSession, result, response);
    render();
  }

  function finalizePracticeRoleplay(item, session, result, response) {
    if (!session) return;
    const progress = session.steps.roleplay;
    progress.response = response;
    progress.feedback = result.taskCompleted
      ? '任务完成。你已经在连续对话中使用了目标表达。'
      : result.nextAction || '根据反馈再完成一次。';
    session.roleplay.finalFeedback = result;
    if (result.taskCompleted) {
      progress.status = 'mastered';
      progress.success = true;
      progress.completedAt = new Date().toISOString();
      session.roleplay.needsRetry = false;
      logEvent(session.roleplay.retryCount > 0 ? 'correction_retry_completed' : 'practice_roleplay_mastered', {
        taskId: item.task.id,
        turns: session.roleplay.responses.length,
        hintsUsed: session.hintsUsed,
        actions: session.actions,
        retryCount: session.roleplay.retryCount
      });
    } else {
      progress.status = 'ready';
      progress.success = false;
      session.roleplay.needsRetry = true;
      logEvent('correction_retry_required', {
        taskId: item.task.id,
        turns: session.roleplay.responses.length,
        corrections: result.corrections || []
      });
    }
    savePracticeSession(session);
  }

  function renderRoleplayFeedback(result) {
    const successes = Array.isArray(result.successes) ? result.successes : [];
    const corrections = Array.isArray(result.corrections) ? result.corrections : [];
    const providerText = result.providerFallbackFrom
      ? `${result.provider || 'local'} · fallback from ${result.providerFallbackFrom}`
      : result.provider || '';

    return `
      <div class="mock-feedback">
        <strong>${result.taskCompleted ? '任务基本完成' : '还需要一点支架'}</strong>
        ${providerText ? `<p><span>反馈来源：</span>${escapeHtml(providerText)}</p>` : ''}
        ${result.counterpartMessage ? `<p><span>对方回应：</span>${escapeHtml(result.counterpartMessage)}</p>` : ''}
        ${result.hint ? `<p><span>提示：</span>${escapeHtml(result.hint)}</p>` : ''}
        ${result.taskProgress ? `<p><span>任务进度：</span>${escapeHtml(result.taskProgress)}</p>` : ''}
        <ul>
          ${successes.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
          ${corrections.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
        </ul>
        ${result.betterVersion ? `<p><span>更自然版本：</span>${escapeHtml(result.betterVersion)}</p>` : ''}
        <p><span>下一步：</span>${escapeHtml(result.nextAction || '')}</p>
        ${result.contractVersion ? `<p><span>合同版本：</span>${escapeHtml(result.contractVersion)}</p>` : ''}
      </div>
    `;
  }

  function renderError(error) {
    els.packTitle.textContent = '内容载入失败';
    els.scenarioSurface.innerHTML = emptyState(`无法读取 seed content：${error.message}`);
    els.practiceRail.innerHTML = '';
  }

  function emptyState(message) {
    return `<section class="content-section"><h4>空状态</h4><p>${escapeHtml(message)}</p></section>`;
  }

  function scenarioById(id) {
    return state.content.scenarios.find((item) => item.id === id);
  }

  function taskById(id) {
    return state.content.tasks.find((item) => item.id === id);
  }

  function dialogueByTaskId(taskId) {
    return state.content.dialogues.find((item) => item.task_id === taskId);
  }

  function activitiesByTaskId(taskId) {
    return state.content.practice_activities.filter((item) => item.task_id === taskId);
  }

  function expressionById(id) {
    return state.content.expressions.find((item) => item.id === id);
  }

  function grammarById(id) {
    return state.content.grammar_points.find((item) => item.id === id);
  }

  function collectRefs(lines, key) {
    const refs = new Set();
    lines.forEach((line) => {
      (line[key] || []).forEach((id) => refs.add(id));
    });
    return Array.from(refs);
  }

  function practiceStepLabel(type) {
    const labels = {
      gist: '理解大意',
      roleplay: '多轮对话',
      substitution: '替换回忆',
      shadowing: '听说模仿'
    };
    return labels[type] || type;
  }

  function eventLabel(type) {
    const labels = {
      language_changed: '切换语言',
      task_selected: '选择任务',
      task_filter_changed: '筛选任务',
      review_selected: '选择复现',
      review_returned_to_task: '回到任务',
      memory_filter_changed: '筛选记忆',
      memory_selected: '查看表达',
      memory_returned_to_task: '回到任务',
      summary_memory_opened: '查看小结表达',
      summary_closed: '关闭小结',
      session_summary_reopened: '重开小结',
      progress_view_opened: '查看完整进度',
      progress_view_closed: '关闭完整进度',
      expression_review_succeeded: '表达记住',
      expression_review_needs_support: '需要支架',
      task_completed: '完成任务',
      task_uncompleted: '取消完成',
      roleplay_mock_submitted: '提交 Roleplay',
      roleplay_ai_submitted: 'AI Roleplay',
      speech_started: '开始语音',
      speech_checked: '语音检查',
      practice_attempted: '互动练习',
      practice_hint_used: '使用提示',
      practice_support_adjusted: '自动调整支架',
      practice_model_played: '播放范句',
      roleplay_turn_completed: '对话回合',
      practice_roleplay_mastered: '完成多轮对话',
      correction_retry_required: '需要修正重试',
      correction_retry_started: '开始修正重试',
      correction_retry_completed: '修正重试成功',
      practice_session_restarted: '重新练习',
      transfer_challenge_succeeded: '迁移成功',
      transfer_challenge_needs_support: '迁移待加强'
    };
    return labels[type] || type;
  }

  function formatEventTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  }

  function formatDueDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '未安排';
    return date.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
  }

  function formatFullDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '未安排';
    return date.toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function formatProgressDate(value) {
    const date = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime())) return value || '未记录日期';
    return date.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
  }

  function progressDateKey(value) {
    if (!value) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    return date.toISOString().slice(0, 10);
  }

  function latestIso(current, candidate) {
    if (!candidate) return current || null;
    const candidateDate = new Date(candidate);
    if (Number.isNaN(candidateDate.getTime())) return current || null;
    if (!current) return candidateDate.toISOString();
    const currentDate = new Date(current);
    if (Number.isNaN(currentDate.getTime())) return candidateDate.toISOString();
    return candidateDate > currentDate ? candidateDate.toISOString() : currentDate.toISOString();
  }

  function averageNumber(values) {
    const numbers = values.map(Number).filter((value) => !Number.isNaN(value));
    if (!numbers.length) return 0;
    return Math.round((numbers.reduce((sum, value) => sum + value, 0) / numbers.length) * 100) / 100;
  }

  function uniqueStrings(values) {
    return [...new Set((values || []).map((value) => String(value || '').trim()).filter(Boolean))].slice(0, 5);
  }

  function expressionFromCorrection(correction) {
    const value = String(correction || '');
    return state.content.expressions.find((expression) => (
      expression.language === state.language && (
        value.includes(expression.id) ||
        value.includes(expression.text) ||
        (expression.example_variations || []).some((example) => value.includes(example))
      )
    ));
  }

  function progressActionLabel(action) {
    const labels = {
      review_due: '复现到期表达',
      continue_scenario: '继续场景任务',
      expand_content: '扩展新场景'
    };
    return labels[action?.type] || '继续今日学习';
  }

  function progressTimelineLabel(day) {
    const parts = [];
    if (day.completedTasks) parts.push(`${day.completedTasks} 任务`);
    if (day.roleplayTurns) parts.push(`${day.roleplayTurns} roleplay`);
    if (day.reviews) parts.push(`${day.reviews} 复现`);
    if (!parts.length && day.memoryUpdates) parts.push(`${day.memoryUpdates} 记忆更新`);
    return parts.length ? parts.join(' · ') : '有学习活动';
  }

  function progressThemeLabel(theme) {
    const labels = {
      ask_availability: '询问是否有',
      ask_for_bill: '请求结账',
      ask_location: '询问位置',
      ask_permission: '请求许可',
      ask_route: '询问路线',
      change_option: '更改选项',
      choose_option: '选择选项',
      choose_takeout: '外带/堂食选择',
      decline_politely: '礼貌拒绝',
      finish_order: '完成点单',
      give_item: '递交物品',
      give_name: '说明姓名',
      introduce_name: '自我介绍',
      offer_service: '服务回应',
      order_item: '点单表达',
      polite_request: '礼貌请求',
      request_action: '请求动作',
      request_item: '请求物品',
      request_ticket: '购票请求',
      show_item: '出示物品',
      state_booking: '说明预约',
      state_destination: '说明目的地',
      state_need: '说明需求'
    };
    return labels[theme] || theme || '暂无错因';
  }

  function progressThemeDetail(theme) {
    const evidence = uniqueStrings(theme.evidence || [])[0];
    if (evidence) return evidence;
    return `${theme.count || 1} 条证据来自 ${uniqueStrings(theme.sources || []).join('、') || '学习记录'}。`;
  }

  function abilityLabel(dimension) {
    const labels = {
      listening: '听力理解',
      speaking: '口语输出',
      reading: '阅读理解',
      writing: '写作输出',
      vocabulary_use: '表达使用',
      grammar_control: '语法控制',
      pronunciation: '发音',
      interaction: '互动推进'
    };
    return labels[dimension] || dimension || '能力证据';
  }

  function progressAbilityDetail(ability) {
    if (!ability) return '完成任务、复现表达或提交 roleplay 后会形成能力证据。';
    return `${abilityLabel(ability.dimension)} · ${ability.evidenceCount || 0} 条证据 · 置信度 ${Math.round(Number(ability.confidence || 0) * 100)}%`;
  }

  function dueLabel(value) {
    if (!value) return '未安排';
    return isDue(value) ? `已到期 ${formatDueDate(value)}` : `下次 ${formatDueDate(value)}`;
  }

  function isDue(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return false;
    return date <= new Date();
  }

  function statusLabel(status) {
    const labels = {
      new: '新表达',
      learning: '学习中',
      reviewing: '复现中',
      stable: '已稳定',
      needs_support: '需要支架'
    };
    return labels[status] || status;
  }

  function historyLabel(kind) {
    const labels = {
      task_completed: '场景任务',
      expression_review: '表达复现',
      memory_update: '记忆更新'
    };
    return labels[kind] || kind;
  }

  function languageLabel(language) {
    return language === 'ja' ? '日本語' : 'English';
  }

  function logEvent(type, metadata) {
    state.events.push({
      type,
      language: state.language,
      metadata,
      createdAt: new Date().toISOString()
    });
    state.events = state.events.slice(-80);
    saveStored(eventKey, state.events);
  }

  function loadStored(key, fallback = {}) {
    try {
      return JSON.parse(localStorage.getItem(key) || JSON.stringify(fallback));
    } catch (error) {
      return fallback;
    }
  }

  function saveStored(key, value) {
    saveLocalStored(key, value);
    persistRemoteState();
  }

  function saveLocalStored(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  function escapeHtml(value) {
    return String(value || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }
})();
