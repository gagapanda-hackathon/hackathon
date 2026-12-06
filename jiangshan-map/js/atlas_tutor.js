/* Optional grounded tutor UI; local rules remain available without the gateway. GPL-3.0. */
(function () {
  'use strict';
  const Core = window.AtlasTutorCore, Evidence = window.AtlasDomain;
  const SETTINGS_KEY = 'jiangshan.tutor.settings.v1';
  const get = id => document.getElementById(id);
  function node(tag, text, parent) {
    const el = document.createElement(tag); if (text !== undefined) el.textContent = text;
    if (parent) parent.appendChild(el); return el;
  }
  const resources = new Map();
  function resource(file, hashKey, globalName) {
    if (window[globalName]) return Promise.resolve();
    if (!resources.has(file)) resources.set(file, new Promise((resolve, reject) => {
      const script = document.createElement('script'), hash = get('atlas-app-script').dataset[hashKey];
      script.src = `${file}${hash ? '?v=' + hash : ''}`;
      script.onload = resolve;
      script.onerror = () => { resources.delete(file); script.remove(); reject(new Error('教学资料加载失败，请检查本地静态服务后重试。')); };
      document.head.appendChild(script);
    }));
    return resources.get(file);
  }
  class AtlasTutorMixin {
    _initTutor() {
      if (this._tutorInitialized) return;
      this._tutorInitialized = true; this._tutorSequence = 0; this._tutorSourceCache = new Map();
      this._tutorLive = null;
      this._tutorBindScroll();
      const settings = this._tutorSettings();
      this._tutorSessionId = typeof settings.sessionId === 'string' ? settings.sessionId : null;
      get('tutor-online').checked = settings.research !== false;
      get('tutor-learning-summary').checked = settings.learningSummary === true;
      this._bindTutorControls();
      this._loadTutorIdentities();
      this._loadTutorHealth();
    }
    _closeTutorMenu() { document.querySelector('.tutor-menu')?.removeAttribute('open'); }
    _bindTutorControls() {
      const closeMenu = () => this._closeTutorMenu();
      get('act-tutor').addEventListener('click', () => get('tutor-panel').hidden ? this._openTutor() : this._closeTutor());
      get('tutor-close').addEventListener('click', () => this._closeTutor());
      get('tutor-clear').addEventListener('click', () => {
        this._tutorSequence++; this._tutorAbort?.abort(); this._tutorLastReply = null; this._tutorLastContext = null; this._tutorLive = null;
        get('tutor-log').replaceChildren(); this._tutorBusy(false);
        if (this._tutorStore && this._tutorSessionId) this._tutorStore.clear(this._tutorSessionId).catch(() => {});
        this._tutorStatus('已清空当前会话消息；会话本身仍保留在本地。');
      });
      get('tutor-stop').addEventListener('click', () => {
        this._tutorSequence++; this._tutorAbort?.abort(); this._tutorLive = null; this._tutorBusy(false);
        this._tutorStatus('已停止本轮回答；已收到的内容保留在对话里。');
      });
      get('tutor-session').addEventListener('change', () => {
        const id = get('tutor-session').value || null;
        if (!id) { this._newTutorSession(); return; }
        this._tutorSessionId = id; this._saveTutorSettings({ sessionId: id });
        this._loadTutorSession(id).catch(error => this._tutorError(error));
      });
      get('tutor-new').addEventListener('click', () => { closeMenu(); this._newTutorSession(); });
      get('tutor-rename').addEventListener('click', () => {
        closeMenu();
        if (!this._tutorStore || !this._tutorSessionId) return this._tutorStatus('先提问一次，本地会话才会建立。');
        const title = window.prompt('会话名称', get('tutor-session').selectedOptions[0]?.textContent || '');
        if (!title || !title.trim()) return;
        this._tutorStore.rename(this._tutorSessionId, title.trim()).then(() => this._refreshTutorSessions()).catch(error => this._tutorError(error));
      });
      get('tutor-delete').addEventListener('click', () => {
        closeMenu();
        if (!this._tutorStore || !this._tutorSessionId) return this._tutorStatus('当前没有本地会话可删除。');
        if (!window.confirm('删除这个本地会话及其消息？')) return;
        this._tutorStore.remove(this._tutorSessionId).then(() => { this._tutorSessionId = null; this._saveTutorSettings({ sessionId: null }); return this._refreshTutorSessions(); })
          .then(() => { get('tutor-log').replaceChildren(); this._tutorStatus('已删除本地会话。'); }).catch(error => this._tutorError(error));
      });
      get('tutor-export').addEventListener('click', () => {
        closeMenu();
        if (!this._tutorStore) return this._tutorStatus('本地会话未就绪，暂不能导出。');
        this._tutorStore.exportAll().then(archive => {
          const blob = new Blob([JSON.stringify(archive, null, 2)], { type: 'application/json' });
          const link = node('a'); link.href = URL.createObjectURL(blob); link.download = `jiangshan-tutor-${new Date().toISOString().slice(0, 10)}.json`;
          document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 4000);
          this._tutorStatus(`已导出 ${archive.sessions.length} 个会话。`);
        }).catch(error => this._tutorError(error));
      });
      get('tutor-import').addEventListener('click', () => { closeMenu(); get('tutor-import-file').click(); });
      get('tutor-import-file').addEventListener('change', () => {
        const input = get('tutor-import-file'), file = input.files && input.files[0]; if (!file) return;
        file.text().then(text => new Promise((resolve, reject) => { try { resolve(JSON.parse(text)); } catch (_) { reject(new Error('导入文件不是有效的 JSON。')); } }))
          .then(json => { if (!this._tutorStore) throw new Error('本地会话未就绪，暂不能导入。'); return this._tutorStore.importAll(json); })
          .then(count => this._refreshTutorSessions().then(() => this._tutorStatus(`已导入 ${count} 个会话（原有会话已替换）。`)))
          .catch(error => this._tutorError(error)).finally(() => { input.value = ''; });
      });
      get('tutor-identity').addEventListener('change', () => {
        this._saveTutorSettings({ identity: this._tutorIdentityId() });
        this._tutorStatus(`导师身份已切换为「${get('tutor-identity').selectedOptions[0]?.textContent || this._tutorIdentityId()}」。`);
      });
      get('tutor-online').addEventListener('change', () => this._saveTutorSettings({ research: get('tutor-online').checked }));
      get('tutor-learning-summary').addEventListener('change', () => this._saveTutorSettings({ learningSummary: get('tutor-learning-summary').checked }));
      for (const button of document.querySelectorAll('#tutor-empty [data-example]')) button.addEventListener('click', () => {
        get('tutor-message').value = button.dataset.example || '';
        get('tutor-form').requestSubmit();
      });
      get('tutor-panel').addEventListener('keydown', e => {
        e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); this._closeTutor(); }
      });
      get('tutor-panel').addEventListener('click', event => { if (!event.target.closest('.tutor-menu')) this._closeTutorMenu(); });
      get('tutor-form').addEventListener('submit', e => {
        e.preventDefault(); const message = get('tutor-message').value.trim();
        if (!message) return;
        // Clear immediately so the box is ready for the next question while the answer streams.
        get('tutor-message').value = '';
        this.askTutor({ message }).catch(error => this._tutorError(error));
      });
      // Enter sends, Shift+Enter (or IME composition) keeps the newline.
      get('tutor-message').addEventListener('keydown', e => {
        if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        get('tutor-form').requestSubmit();
      });
      for (const id of ['tutor-year', 'tutor-place']) get(id).addEventListener('input', () => { this._tutorManualContext = true; });
      get('tutor-settings-open').addEventListener('click', () => this._tutorSettingsSheet(get('tutor-settings').hidden));
      get('tutor-settings-close').addEventListener('click', () => this._tutorSettingsSheet(false));
      get('tutor-model-save').addEventListener('click', () => this._saveTutorModel());
      get('tutor-model-test').addEventListener('click', () => this._testTutorModel());
      get('tutor-model-clear').addEventListener('click', () => this._clearTutorModel());
    }
    _tutorSettingsSheet(show) {
      const sheet = get('tutor-settings'), button = get('tutor-settings-open');
      if (!sheet || !button) return;
      sheet.hidden = !show; button.setAttribute('aria-expanded', String(Boolean(show)));
      if (show) get('tutor-model-name').focus();
    }
    _tutorModelChip(health) {
      const chip = get('tutor-model-chip');
      if (!chip) return;
      chip.textContent = health?.providerConfigured ? (health.model ? `导师：${health.model}` : '导师：模型') : '导师：未配置模型';
      chip.title = health?.providerConfigured ? `provider ${health.provider || ''}` : '未配置模型：请先在设置中填写模型名、API 地址与密钥';
    }
    async _postTutorSettings(payload, pathname = '/api/ai/settings') {
      const endpoint = new URL(pathname, location.href);
      if (endpoint.origin !== location.origin) throw new Error('模型设置须与页面同源。');
      const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload), credentials: 'same-origin' });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error?.message || '模型设置未能保存。');
      return result;
    }
    _tutorModelResult(text, ok) {
      const line = get('tutor-model-result');
      if (!line) return;
      line.textContent = text; line.dataset.ok = String(Boolean(ok));
    }
    async _saveTutorModel() {
      const button = get('tutor-model-save');
      const payload = { model: get('tutor-model-name').value.trim(), apiBaseUrl: get('tutor-model-url').value.trim(), apiKey: get('tutor-model-key').value.trim() };
      if (!payload.model || !payload.apiBaseUrl) { this._tutorStatus('请填写模型名与 API 地址；首次配置还需 API Key。'); return; }
      button.disabled = true; this._tutorModelResult('正在保存并测试模型…', true);
      try {
        const saved = await this._postTutorSettings(payload);
        get('tutor-model-key').value = '';
        this._tutorModelChip(saved);
        const tested = await this._postTutorSettings(payload, '/api/ai/settings/test');
        this._tutorModelResult(tested.ok ? `模型可用：${tested.model}，${tested.latencyMs} ms` : `模型已保存，但测试失败：${tested.message || tested.code}`, tested.ok);
        this._tutorStatus(tested.ok ? '模型已保存并测试通过，接下来的回答由模型优先处理。' : '模型已保存，但暂时无法调用；请检查地址与密钥。');
      } catch (error) { this._tutorModelResult(error.message, false); this._tutorError(error); } finally { button.disabled = false; }
    }
    async _testTutorModel() {
      const button = get('tutor-model-test');
      button.disabled = true; this._tutorModelResult('正在测试已保存的模型…', true);
      try {
        const tested = await this._postTutorSettings({}, '/api/ai/settings/test');
        this._tutorModelResult(tested.ok ? `模型可用：${tested.model}，${tested.latencyMs} ms` : `测试失败：${tested.message || tested.code}`, tested.ok);
        this._tutorStatus(tested.ok ? '模型可用。' : '模型暂时不可用，请检查地址与密钥。');
      } catch (error) { this._tutorModelResult(error.message, false); this._tutorError(error); } finally { button.disabled = false; }
    }
    async _clearTutorModel() {
      try {
        const result = await this._postTutorSettings({ clear: true });
        this._tutorModelChip(result); this._tutorModelResult('已清除模型设置。', true);
        this._tutorStatus('已清除模型设置；配置模型前无法提问。');
      } catch (error) { this._tutorError(error); }
    }
    _tutorSettings() {
      try { const raw = window.localStorage.getItem(SETTINGS_KEY); const parsed = raw ? JSON.parse(raw) : null; return parsed && typeof parsed === 'object' ? parsed : {}; }
      catch (_) { return {}; }
    }
    _saveTutorSettings(patch) {
      try { window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...this._tutorSettings(), ...patch })); } catch (_) {}
    }
    _tutorIdentityId() { const select = get('tutor-identity'); return select && select.value ? select.value : 'history-teacher'; }
    _loadTutorIdentities() {
      const select = get('tutor-identity');
      if (!select || this._tutorIdentitiesLoaded) return;
      this._tutorIdentitiesLoaded = true;
      fetch('data/ai/identities.json').then(response => (response.ok ? response.json() : null)).then(rows => {
        if (!Array.isArray(rows) || !rows.length) return;
        select.replaceChildren();
        for (const row of rows) if (row && typeof row.id === 'string' && row.id.length <= 40) {
          const option = node('option', String(row.label || row.id), select); option.value = row.id;
        }
        select.value = this._tutorSettings().identity || 'history-teacher';
      }).catch(() => {});
    }
    _loadTutorHealth() {
      if (!get('tutor-model-chip') || this._tutorHealthChecked) return;
      this._tutorHealthChecked = true;
      fetch('/api/ai/health', { credentials: 'same-origin' }).then(response => (response.ok ? response.json() : null)).then(health => {
        this._tutorModelChip(health);
        if (health?.model) get('tutor-model-name').value = health.model;
        if (health?.apiBaseUrl) get('tutor-model-url').value = health.apiBaseUrl;
      }).catch(() => this._tutorModelChip(null));
    }
    async _loadTutorChat() {
      if (this._tutorStore) return this._tutorStore;
      await resource('js/atlas_tutor_chat.js', 'vTutorChat', 'AtlasTutorChat');
      this._tutorStore = await window.AtlasTutorChat.createStore({ indexedDB: window.indexedDB });
      const known = await this._tutorStore.list().catch(() => []);
      if (!this._tutorSessionId || !known.some(session => session.id === this._tutorSessionId)) {
        this._tutorSessionId = known.length ? known[0].id : window.AtlasTutorChat.newId();
        this._saveTutorSettings({ sessionId: this._tutorSessionId });
      }
      await this._refreshTutorSessions();
      await this._loadTutorSession(this._tutorSessionId);
      if (!this._tutorStore.persistent) this._tutorStatus('本次会话不会保存：浏览器未提供可用的本地存储。');
      return this._tutorStore;
    }
    async _refreshTutorSessions() {
      const select = get('tutor-session');
      if (!select || !this._tutorStore) return;
      const sessions = await this._tutorStore.list().catch(() => []);
      const current = this._tutorSessionId;
      select.replaceChildren();
      const placeholder = node('option', '新对话', select); placeholder.value = '';
      for (const session of sessions) { const option = node('option', session.title || '未命名会话', select); option.value = session.id; }
      select.value = sessions.some(session => session.id === current) ? current : '';
    }
    async _loadTutorSession(id) {
      const log = get('tutor-log');
      log.replaceChildren(); this._tutorLastReply = null; this._tutorLastContext = null; this._tutorLive = null;
      get('tutor-message').value = ''; this._tutorStatus('');
      if (!this._tutorStore || !id) return;
      const { messages } = await this._tutorStore.load(id).catch(() => ({ messages: [] }));
      for (const message of messages) {
        const article = node('article', undefined, log);
        if (message.role === 'assistant') { article.className = 'tutor-answer'; node('p', message.content, article).className = 'tutor-answer-text'; }
        else { article.className = 'tutor-user'; node('p', message.content, article); }
      }
      log.scrollTop = log.scrollHeight;
    }
    _newTutorSession() {
      this._tutorSequence++; this._tutorAbort?.abort();
      this._tutorSessionId = this._tutorStore ? window.AtlasTutorChat.newId() : null;
      this._saveTutorSettings({ sessionId: this._tutorSessionId });
      this._tutorLastReply = null; this._tutorLastContext = null; this._tutorLive = null;
      get('tutor-log').replaceChildren(); get('tutor-session').value = ''; get('tutor-message').value = ''; this._tutorBusy(false);
      this._tutorStatus('已新建本地会话；提问后会自动保存到本浏览器。');
      get('tutor-message').focus();
    }
    _openTutor() {
      window.AtlasWorkspace?.activate('tutor');
      this._initTutor(); get('tutor-panel').hidden = false;
      get('act-tutor').setAttribute('aria-expanded', 'true');
      get('viewport-frame').classList.add('has-tutor-open');
      this._tutorManualContext = false;
      const context = this._currentTutorContext(); get('tutor-year').value = context.year; get('tutor-place').value = context.place || '';
      this._tutorStatus('直接提问，或点下面的例子。');
      this._tutorChatReady ||= this._loadTutorChat().catch(error => { this._tutorStatus(error.message); return null; });
      get('tutor-message').focus();
    }
    _closeTutor() {
      this._tutorSequence++; this._tutorAbort?.abort(); this._tutorBusy(false);
      get('tutor-panel').hidden = true; get('viewport-frame').classList.remove('has-tutor-open');
      get('act-tutor').setAttribute('aria-expanded', 'false'); get('act-tutor').focus();
    }
    _currentTutorContext() {
      const context = { year: this.year };
      if (this.activeTrace?.[2]) context.place = this.activeTrace[2].zh || this.activeTrace[2].ancient || '';
      if (this._comparePair && !get('compare-panel').hidden) {
        const state = this._compareState;
        context.year = state.yearB; context.compare = { yearA: state.yearA, yearB: state.yearB, mode: state.mode };
      }
      if (this._experimentRun && !get('experiment-panel').hidden) {
        const run = this._experimentRun;
        context.year = run.selectedYear;
        context.experiment = { experimentId: run.experimentId, selectedYear: run.selectedYear, inputs: run.inputs };
        if (run.baseline) context.experiment.baseline = run.baseline;
      }
      if (this._tutorManualContext) { context.year = Number(get('tutor-year').value); context.place = get('tutor-place').value.trim(); }
      return context;
    }
    _tutorStatus(text) { get('tutor-status').textContent = text; }
    _tutorBusy(busy) {
      get('tutor-panel').setAttribute('aria-busy', String(busy));
      get('tutor-send').textContent = busy ? '重新提问' : '发送';
      get('tutor-stop').hidden = !busy;
    }
    _tutorError(error) {
      this._tutorBusy(false); this._tutorStatus(error.message); get('tutor-status').setAttribute('role', 'alert'); get('tutor-status').focus();
    }
    _tutorFocus() { return this._tutorLastReply?.evidence.find(e => e.sourceKind === 'project_record' && ['person', 'place', 'corridor', 'poem'].includes(e.entityType))?.title || ''; }
    async _ensureTutorResources() {
      await Promise.all([
        resource('js/atlas_tutor_research.js', 'vTutorResearch', 'AtlasTutorResearch'),
        resource('js/atlas_tutor_stream.js', 'vTutorStream', 'AtlasTutorStream'),
        window.AtlasWorkspace ? window.AtlasWorkspace.ensure('lessons') : resource('assets/poetry/core.js', 'vTutorPoetryCore', 'AtlasPoetryCore')
          .then(() => resource('assets/poetry/templates.js', 'vTutorPoetry', 'AtlasPoetryTemplates'))
      ]);
    }
    async _streamTutorReply(request, onEvent) {
      const Stream = window.AtlasTutorStream;
      if (!Stream) throw new Error('stream_unavailable');
      const endpoint = new URL(window.__ATLAS_TUTOR_STREAM_ENDPOINT__ || '/api/ai/tutor/stream', location.href);
      if (endpoint.origin !== location.origin) throw new Error('导师地址须与页面同源。');
      const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request), signal: this._tutorAbort.signal, credentials: 'same-origin' });
      const type = response.headers.get('content-type') || '';
      if (!response.ok || !type.includes('text/event-stream') || !response.body) {
        try { await response.body?.cancel(); } catch (_) {}
        throw new Error('stream_unavailable');
      }
      const parser = Stream.createParser(), reducer = Stream.createReducer();
      const reader = response.body.getReader(), decoder = new TextDecoder();
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          for (const event of parser.push(decoder.decode(value, { stream: true }))) { reducer.push(event); onEvent(event, reducer.state); }
        }
      } finally { try { reader.releaseLock(); } catch (_) {} }
      for (const event of parser.flush()) { reducer.push(event); onEvent(event, reducer.state); }
      return reducer.state;
    }
    _ensureTutorLiveAnswer() {
      if (this._tutorLive) return this._tutorLive;
      const article = node('article', undefined, get('tutor-log')); article.className = 'tutor-answer tutor-live';
      const mode = node('p', '正在思考…', article); mode.className = 'tutor-mode';
      const tools = node('ul', undefined, article); tools.className = 'tutor-tools';
      const chips = node('div', undefined, article); chips.className = 'tutor-sources';
      const text = node('p', '', article); text.className = 'tutor-answer-text tutor-streaming';
      this._tutorLive = { article, mode, tools, chips, text, sources: [], toolRows: new Map() };
      return this._tutorLive;
    }
    _tutorToolRow(data) {
      const live = this._ensureTutorLiveAnswer();
      const name = String(data.name || 'tool');
      const rows = live.toolRows.get(name) || [];
      live.toolRows.set(name, rows);
      let row = [...rows].reverse().find(entry => entry.state === 'running');
      if (data.status === 'running' || !row) {
        const el = node('li'); el.className = 'tutor-tool'; el.dataset.state = data.status === 'running' ? 'running' : (data.status || 'ok');
        node('span', '•', el).className = 'tutor-tool-dot';
        node('span', data.label || name, el);
        const note = node('span', data.summary || '', el); note.className = 'tutor-tool-note';
        live.tools.appendChild(el);
        row = { el, note, state: data.status || 'ok' };
        rows.push(row);
        return;
      }
      row.state = data.status || 'ok';
      row.el.dataset.state = row.state;
      if (data.summary) row.note.textContent = data.summary;
    }
    _clearTutorLiveAnswer() {
      if (!this._tutorLive) return;
      this._tutorLive.article.remove(); this._tutorLive = null;
    }
    // Follow the stream only while the reader is already at the bottom; scrolling up pauses it until they return.
    _tutorScrollPinned() {
      const log = get('tutor-log');
      if (!log) return false;
      return log.scrollHeight - log.scrollTop - log.clientHeight < 48;
    }
    _tutorScrollToEnd(force = false) {
      const log = get('tutor-log');
      if (!log) return;
      if (!force && this._tutorPinned === false) return;
      log.scrollTop = log.scrollHeight;
      if (this._tutorRepaintScroll) this._tutorRepaintScroll();
    }
    // Shared drawing routine: same visual language for the log and the settings sheet.
    _tutorCustomScrollbar(scroller) {
      if (!scroller || scroller.dataset.drawn === '1') return null;
      scroller.dataset.drawn = '1';
      const host = scroller.parentElement; if (!host) return null;
      const track = node('div', undefined, host); track.className = 'tutor-sheet-scroll'; track.setAttribute('aria-hidden', 'true');
      const thumb = node('div', undefined, track); thumb.className = 'tutor-sheet-scroll-thumb';
      const paint = () => {
        const ratio = scroller.clientHeight / Math.max(1, scroller.scrollHeight);
        if (ratio >= 0.999) { track.classList.add('is-hidden'); return; }
        track.classList.remove('is-hidden');
        const height = Math.max(28, Math.round(scroller.clientHeight * ratio));
        const max = scroller.scrollHeight - scroller.clientHeight;
        thumb.style.height = `${height}px`;
        thumb.style.transform = `translateY(${max > 0 ? Math.round((scroller.scrollTop / max) * (scroller.clientHeight - height)) : 0}px)`;
      };
      scroller.addEventListener('scroll', paint, { passive: true });
      new ResizeObserver(paint).observe(scroller);
      let drag = null;
      const move = event => {
        if (!drag) return; event.preventDefault();
        const max = scroller.scrollHeight - scroller.clientHeight;
        const travel = Math.max(1, scroller.clientHeight - thumb.offsetHeight);
        scroller.scrollTop = drag.top + ((event.clientY - drag.y) / travel) * max;
      };
      const up = () => { drag = null; track.classList.remove('is-dragging'); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
      thumb.addEventListener('pointerdown', event => {
        event.preventDefault(); drag = { y: event.clientY, top: scroller.scrollTop };
        track.classList.add('is-dragging'); window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
      });
      paint();
      return paint;
    }
    _tutorBindScroll() {
      const log = get('tutor-log');
      if (!log || log.dataset.scrollBound === '1') return;
      log.dataset.scrollBound = '1';
      this._tutorCustomScrollbar(get('tutor-settings')?.querySelector('.tutor-sheet-body'));
      this._tutorPinned = true;
      // A drawn scrollbar replaces the native one: same value, painted by us, so it looks identical in every browser.
      const scroller = log.parentElement;
      let track = null, thumb = null;
      if (scroller) {
        track = node('div', undefined, scroller); track.className = 'tutor-scrollbar'; track.setAttribute('aria-hidden', 'true');
        thumb = node('div', undefined, track); thumb.className = 'tutor-scrollbar-thumb';
        this._tutorScrollTrack = track;
        this._tutorScrollThumb = thumb;
        log.classList.add('tutor-log-custom-scroll');
      }
      const paint = () => {
        if (!track || !thumb) return;
        const ratio = log.clientHeight / Math.max(1, log.scrollHeight);
        if (ratio >= 0.999) { track.classList.add('is-hidden'); return; }
        track.classList.remove('is-hidden');
        const height = Math.max(28, Math.round(log.clientHeight * ratio));
        const maxScroll = log.scrollHeight - log.clientHeight;
        const top = maxScroll > 0 ? Math.round((log.scrollTop / maxScroll) * (log.clientHeight - height)) : 0;
        thumb.style.height = `${height}px`;
        thumb.style.transform = `translateY(${top}px)`;
      };
      const sync = () => { paint(); };
      log.addEventListener('scroll', sync, { passive: true });
      new ResizeObserver(paint).observe(log);
      let dragging = null;
      const move = event => {
        if (!dragging) return;
        event.preventDefault();
        const delta = event.clientY - dragging.startY;
        const maxScroll = log.scrollHeight - log.clientHeight;
        const travel = Math.max(1, log.clientHeight - thumb.offsetHeight);
        log.scrollTop = dragging.startTop + (delta / travel) * maxScroll;
      };
      const up = () => { dragging = null; track.classList.remove('is-dragging'); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
      thumb.addEventListener('pointerdown', event => {
        event.preventDefault();
        dragging = { startY: event.clientY, startTop: log.scrollTop };
        track.classList.add('is-dragging');
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      });
      track.addEventListener('pointerdown', event => {
        if (event.target === thumb) return;
        const rect = track.getBoundingClientRect();
        const ratio = (event.clientY - rect.top) / Math.max(1, rect.height);
        log.scrollTop = Math.max(0, ratio * log.scrollHeight - log.clientHeight / 2);
      });
      this._tutorRepaintScroll = paint;
      log.addEventListener('scroll', () => {
        this._tutorPinned = this._tutorScrollPinned();
        log.classList.toggle('at-end', this._tutorPinned);
        log.classList.toggle('has-more', !this._tutorPinned);
      }, { passive: true });
      paint();
    }
    _tutorSourceLabel(source) {
      const title = String(source?.title || '').replace(/\s+/g, ' ').trim();
      return `[${source.id}] ${title.length > 12 ? title.slice(0, 12) + '…' : title}`;
    }
    _tutorSourceChip(source) {
      const live = this._ensureTutorLiveAnswer();
      if (!source?.id || live.sources.some(row => row.id === source.id)) return;
      live.sources.push(source);
      const chip = node('button', this._tutorSourceLabel(source), live.chips);
      chip.type = 'button'; chip.className = 'tutor-source-chip';
      chip.title = `${source.title}${source.url ? ' · ' + source.url : ''}`;
      chip.addEventListener('click', () => this._focusTutorSource(source));
    }
    _focusTutorSource(source) {
      const article = this._tutorLive?.article || get('tutor-log').lastElementChild;
      const card = [...(article?.querySelectorAll('.tutor-evidence-card') || [])].find(row => source?.title && row.textContent.includes(source.title));
      const details = card?.closest('details') || article?.querySelector('details');
      if (details && card) { details.open = true; card.scrollIntoView({ block: 'nearest' }); return; }
      if (source?.url) { this._tutorStatus(`来源 [${source.id}] ${source.title}：${source.url}`); return; }
      this._tutorStatus(`来源 [${source.id}] ${source.title || ''}`.trim());
    }
    _tutorStreamEvent(event, state) {
      const name = event?.event, data = event?.data || {};
      if (name === 'status') {
        if (data.phase === 'thinking') {
          this._ensureTutorLiveAnswer().mode.textContent = data.elapsedMs ? `正在思考… ${Math.round(data.elapsedMs / 1000)}s` : '正在思考…';
          return;
        }
        if (data.phase === 'answering') { const live = this._tutorLive; if (live && !live.text.textContent) live.mode.textContent = '正在作答…'; }
        this._tutorStatus(data.phase === 'research' ? '正在联网查证来源…' : data.phase === 'tools' ? '正在检索地图、人物与证据…' : `正在回答（${data.label || '导师'}）…`);
        return;
      }
      if (name === 'source') { this._tutorSourceChip(data); return; }
      if (name === 'delta' && typeof data.text === 'string') {
        this._ensureTutorLiveAnswer().text.textContent += data.text;
        this._tutorPartialText = (this._tutorPartialText || '') + data.text;
        this._tutorScrollToEnd();
        return;
      }
      if (name === 'tool') { this._tutorToolRow(data); this._tutorScrollToEnd(); return; }
      if (name === 'error') {
        this._tutorStatusText = data.message || '模型本轮未通过校验。';
        this._tutorStatus(this._tutorStatusText);
      }
    }
    async askTutor(options) {
      window.AtlasWorkspace?.activate('tutor');
      this._initTutor();
      const sequence = ++this._tutorSequence; this._tutorAbort?.abort();
      const request = { ...options, context: options?.context || this._currentTutorContext(),
        research: options?.research || { enabled: get('tutor-online').checked } };
      request.identity = options?.identity || { id: this._tutorIdentityId() };
      if (this._tutorSessionId) request.sessionId = this._tutorSessionId;
      const topic = this._tutorLastReply?.evidence.find(e => e.entityType === 'poem')?.title;
      if (topic && typeof request.message === 'string' && /^(?:那|再|继续|这首诗|这首词|这篇)?的?(?:创作背景|写作背景|背景|原文|全文|翻译|释义|主旨|意象|修辞|答案|解析|给我一道练习题|练习题)[？?。！!呢吧]*$/.test(request.message.trim())) {
        request.message = `《${topic}》${request.message.trim()}`;
        if (!options.context && !this._tutorManualContext && this._tutorLastContext) request.context = this._tutorLastContext;
      }
      this._tutorChatReady ||= this._loadTutorChat().catch(error => { this._tutorStatus(error.message); return null; });
      const store = await this._tutorChatReady.catch(() => null);
      if (sequence !== this._tutorSequence) return null;
      if (get('tutor-send-history').checked && store && this._tutorSessionId) {
        const { messages } = await store.load(this._tutorSessionId).catch(() => ({ messages: [] }));
        const { history } = Core.planHistory(messages);
        if (history.length) { request.history = history; request.context.reuseHistory = true; }
      }
      if (get('tutor-learning-summary').checked && !request.learner) {
        const summary = await window.atlasAPI.getLearningSummary();
        if (summary.skills.length) request.learner = summary;
      }
      Core.validateRequest(request);
      if (get('tutor-panel').hidden) {
        get('tutor-panel').hidden = false; get('viewport-frame').classList.add('has-tutor-open');
        get('act-tutor').setAttribute('aria-expanded', 'true');
      }
      this._tutorBusy(true); get('tutor-status').setAttribute('role', 'status');
      this._tutorPartialText = ''; this._tutorStatusText = '';
      get('tutor-context-heading').textContent = `本次上下文：${request.context.year} 年${request.context.place ? ' · ' + request.context.place : ''}`;
      this._tutorStatus(request.research.enabled ? '正在查询本地资料与联网来源…' : '正在查询本地地图、人物与诗词课例…');
      this._clearTutorLiveAnswer();
      const user = node('article', undefined, get('tutor-log')); user.className = 'tutor-user';
      node('p', `${request.context.year} 年 · ${request.context.place || (request.context.experiment ? '实验情景' : request.context.compare ? '时空对比' : '地图上下文')}`, user).className = 'compare-note';
      node('p', request.message, user);
      let controller = this._tutorAbort = new AbortController();
      const timer = setTimeout(() => controller.abort(), 120000);
      let reply = null;
      try {
        await this._ensureTutorResources();
        if (!this._tutorStreamUnavailable) {
          try {
            const streamed = await this._streamTutorReply(request, (event, state) => this._tutorStreamEvent(event, state));
            if (streamed?.final) reply = Core.assertSchema(streamed.final, Core.RESPONSE_SCHEMA);
            if (!reply) throw new Error('stream_unavailable');
          } catch (error) {
            if (controller.signal.aborted) throw error;
            if (error.message === 'stream_unavailable') { this._tutorStreamUnavailable = true; this._clearTutorLiveAnswer(); }
            else throw error;
          }
        }
        if (!reply) {
          const endpoint = new URL(window.__ATLAS_TUTOR_ENDPOINT__ || '/api/ai/tutor', location.href);
          if (endpoint.origin !== location.origin) throw new Error('导师地址须与页面同源。');
          const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(request), signal: controller.signal, credentials: 'same-origin' });
          if (!response.ok) throw new Error(response.status === 504 ? 'timeout' : 'network_unavailable');
          reply = Core.assertSchema(await response.json(), Core.RESPONSE_SCHEMA);
        }
      } catch (error) {
        if (sequence !== this._tutorSequence) return null;
        this._tutorBusy(false);
        // API-only: no rule-answer substitution. Prose that already passed the gate stays on screen.
        const partial = this._tutorPartialText || '';
        this._tutorPartialText = '';
        if (!partial) { this._clearTutorLiveAnswer(); this._tutorError(error); return null; }
        if (this._tutorLive) this._tutorLive.mode.textContent = '回答中断 · 仅保留已校验内容';
        get('tutor-status').setAttribute('role', 'alert');
        this._tutorStatus(this._tutorStatusText || error.message);
        return null;
      } finally { clearTimeout(timer); }
      if (sequence !== this._tutorSequence) return null;
      this._tutorLastReply = reply; this._tutorLastContext = JSON.parse(JSON.stringify(request.context));
      this._renderTutorReply(reply, this._tutorLive?.article || null); this._tutorLive = null; this._tutorBusy(false);
      // A locate/period answer must move the map: the model's prose is not the only deliverable.
      const autoAction = request.map?.autoApply === false ? null
        : reply.mapActions.find(candidate => candidate.type === 'period' || candidate.type === 'locate');
      if (autoAction) await this._applyTutorAction(autoAction, { keepPanel: autoAction.type === 'locate' }).catch(() => {});
      if (store && this._tutorSessionId) {
        try {
          await store.append(this._tutorSessionId, { role: 'user', content: request.message, sources: [] });
          await store.append(this._tutorSessionId, { role: 'assistant', content: reply.answer.text, sources: reply.sources || [], evidenceIds: reply.evidence.map(e => e.evidenceId) });
          this._saveTutorSettings({ sessionId: this._tutorSessionId });
          await this._refreshTutorSessions();
        } catch (_) { this._tutorStatus('会话未能保存到本地存储。'); }
      }
      const online = reply.research;
      const prefix = online?.results.length ? '联网查证完成，已附来源摘要。' : online?.status === 'unavailable' ? '联网来源暂不可用；本轮回答只依据地图与证据。' :
        online?.status === 'empty' ? '联网未找到相关条目；本轮回答只依据地图与证据。' : '';
      const model = reply.service.mode === 'agentic' ? `模型完成 ${reply.rounds ?? reply.service.rounds} 轮工具查证。`
        : reply.service.mode === 'model' ? '模型按本轮资料作答。' : '本轮未使用模型。';
      this._tutorStatus(prefix + model);
      return reply;
    }
    _renderTutorReply(reply, target) {
      const log = get('tutor-log');
      let article = target;
      if (article) { article.replaceChildren(); article.className = 'tutor-answer'; }
      else { article = node('article', undefined, log); article.className = 'tutor-answer'; }
      node('p', reply.service.mode === 'agentic' ? '模型回答 · 多轮工具查证'
        : reply.service.mode === 'model' ? '模型回答 · 引用本轮资料' : '本轮未使用模型', article).className = 'tutor-mode';
      if ((reply.sources || []).length) {
        const chips = node('div', undefined, article); chips.className = 'tutor-sources';
        for (const source of reply.sources) {
          const chip = node('button', this._tutorSourceLabel(source), chips);
          chip.type = 'button'; chip.className = 'tutor-source-chip';
          chip.title = `${source.title}${source.url ? ' · ' + source.url : ''}`;
          chip.addEventListener('click', () => this._focusTutorSource(source));
        }
      }
      node('p', reply.answer.text, article).className = 'tutor-answer-text';
      if (reply.research && reply.research.status !== 'disabled') {
        const found = reply.research, section = node('details', undefined, article); section.open = true; section.className = 'tutor-research';
        node('summary', `联网来源（${found.results.length}）`, section);
        node('p', found.note, section).className = 'compare-note';
        if (found.searchedAt) node('p', `检索时间：${new Date(found.searchedAt).toLocaleString()}${found.cached ? ' · 本轮使用五分钟内的检索缓存' : ''}`, section).className = 'compare-note';
        found.results.forEach((record, i) => {
          const url = window.AtlasTutorResearch.safeSourceUrl(record.url); if (!url) return;
          const card = node('div', undefined, section); card.className = 'tutor-evidence-card';
          const link = node('a', `[${i + 1}] ${record.source} · ${record.title}`, card); link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer';
          const more = node('button', `继续探索：${record.title}`, card); more.type = 'button';
          more.addEventListener('click', () => this.askTutor({ message: `继续查证：${record.title}`, research: { enabled: true } }).catch(error => this._tutorError(error)));
        });
        for (const item of window.AtlasTutorResearch.searchLinks(found.query)) {
          const p = node('p', undefined, section), link = node('a', item.title, p); link.href = item.url; link.target = '_blank'; link.rel = 'noopener noreferrer';
        }
      }
      const evidence = node('details', undefined, article);
      node('summary', `证据与项目记录（${reply.evidence.length}）`, evidence);
      for (const record of reply.evidence) {
        const card = node('div', undefined, evidence); card.className = 'tutor-evidence-card';
        node('strong', record.title, card);
        node('p', record.sourceStatus === 'linked_source' ? `已关联来源 · ${record.chapter}` : '项目记录 · 不是原始史料', card);
        node('p', record.confidenceNote, card).className = 'compare-note';
        const url = Evidence.safeUrl(record.url);
        if (url) { const link = node('a', '打开原出处', card); link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer'; }
      }
      for (const uncertainty of reply.uncertainties) node('p', uncertainty, article).className = 'tutor-uncertainty';
      const questions = node('div', undefined, article); questions.className = 'tutor-questions';
      for (const question of reply.questions) {
        const button = node('button', question, questions); button.type = 'button';
        button.addEventListener('click', () => {
          const focus = this._tutorFocus();
          this.askTutor({ message: `${focus ? focus + '：' : ''}${question}` }).catch(error => this._tutorError(error));
        });
      }
      node('p', `下一任务：${reply.nextTask.title}`, article).className = 'tutor-next-task';
      const practice = node('button', '完成查证练习', article); practice.type = 'button';
      practice.addEventListener('click', () => { void window.AtlasWorkspace.practice('tutor').catch(() => {}); });
      for (const action of reply.mapActions) {
        const title = action.type === 'locate' ? `地图定位：${action.place}（${action.year} 年）`
          : action.type === 'period' ? `时间轴定位：${action.period}（${action.year} 年）`
            : action.type === 'openPerson' ? '查看人物行迹' : action.type === 'comparePeriods' ? '打开这组地图对比' : '在实验室查看本次情景';
        const button = node('button', title, article); button.type = 'button';
        button.addEventListener('click', () => this._applyTutorAction(action).catch(error => this._tutorError(error)));
      }
      const tools = node('details', undefined, article); node('summary', `本轮查询（${reply.toolTrace.length}）`, tools);
      const list = node('ol', undefined, tools); for (const step of reply.toolTrace) node('li', `${step.name} · ${step.status}`, list);
      while (log.children.length > 12) log.firstElementChild.remove();
      this._tutorScrollToEnd(true);
    }
    async _applyTutorAction(action, { keepPanel = false } = {}) {
      Core.assertSchema(action, Core.ACTION_SCHEMA);
      if (!this._tutorLastReply?.mapActions.some(candidate => Core.canonical(candidate) === Core.canonical(action))) throw new Error('地图动作并非当前检索结果。');
      // Auto-applied locates keep the panel open so the learner can read the answer while the map moves.
      if (!keepPanel) this._closeTutor();
      const { type, ...args } = action;
      if (type === 'comparePeriods') return window.atlasAPI.comparePeriods(args);
      if (type === 'runExperiment') return window.atlasAPI.runExperiment(args);
      if (!get('compare-panel').hidden) this.closeComparison();
      if (!get('experiment-panel').hidden) this._closeExperimentLab();
      if (type === 'locate') return window.atlasAPI.locate(args);
      // Period actions move the timeline only; the camera stays where the learner left it.
      if (type === 'period') return window.atlasAPI.locate({ year: action.year });
      if (type === 'openPerson') return window.atlasAPI.openPerson(args.person);
      throw new Error('未提供此地图动作。');
    }
  }
  const install = Controller => Controller._extendPrototype(AtlasTutorMixin);
  if (window.HistoricalAtlasController) install(window.HistoricalAtlasController);
  else (window.__ATLAS_MIXINS = window.__ATLAS_MIXINS || []).push(install);
  const boot = () => {
    if (!window.atlasApp || !window.atlasAPI) return;
    window.atlasApp._initTutor(); window.atlasAPI.askTutor = input => window.atlasApp.askTutor(input);
    window.AtlasTutorUIReady = true;
  };
  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
