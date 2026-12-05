/* Optional grounded tutor UI; local rules remain available without the gateway. GPL-3.0. */
(function () {
  'use strict';
  const Core = window.AtlasTutorCore, Evidence = window.AtlasDomain;
  const get = id => document.getElementById(id);
  function node(tag, text, parent) {
    const el = document.createElement(tag); if (text !== undefined) el.textContent = text;
    if (parent) parent.appendChild(el); return el;
  }
  class AtlasTutorMixin {
    _initTutor() {
      if (this._tutorInitialized) return;
      this._tutorInitialized = true; this._tutorSequence = 0; this._tutorSourceCache = new Map();
      get('act-tutor').addEventListener('click', () => get('tutor-panel').hidden ? this._openTutor() : this._closeTutor());
      get('tutor-close').addEventListener('click', () => this._closeTutor());
      get('tutor-clear').addEventListener('click', () => {
        this._tutorSequence++; this._tutorAbort?.abort(); this._tutorLastReply = null;
        get('tutor-log').replaceChildren(); this._tutorBusy(false); this._tutorStatus('本次会话已清除；对话不保存到本地存储。');
      });
      get('tutor-panel').addEventListener('keydown', e => {
        e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); this._closeTutor(); }
      });
      get('tutor-form').addEventListener('submit', e => {
        e.preventDefault(); const message = get('tutor-message').value.trim();
        this.askTutor({ message }).catch(error => this._tutorError(error));
      });
      for (const id of ['tutor-year', 'tutor-place']) get(id).addEventListener('input', () => { this._tutorManualContext = true; });
      const quick = { 'tutor-hint': '给我提示', 'tutor-evidence': '查看证据', 'tutor-explain': '解释实验结果' };
      for (const [id, message] of Object.entries(quick)) get(id).addEventListener('click', () => {
        const focus = this._tutorFocus();
        this.askTutor({ message: id === 'tutor-explain' ? message : `${focus ? focus + '：' : ''}${message}` }).catch(error => this._tutorError(error));
      });
      get('tutor-locate').addEventListener('click', () => {
        const action = this._tutorLastReply?.mapActions.find(a => ['locate', 'openPerson'].includes(a.type));
        if (action) this._applyTutorAction(action).catch(error => this._tutorError(error));
        else this._tutorStatus('先查询一个地点或人物，再从检索结果定位到地图。');
      });
    }
    _openTutor() {
      this._initTutor(); get('tutor-panel').hidden = false;
      get('act-tutor').setAttribute('aria-expanded', 'true');
      get('viewport-frame').classList.add('has-tutor-open');
      this._tutorManualContext = false;
      const context = this._currentTutorContext(); get('tutor-year').value = context.year; get('tutor-place').value = context.place || '';
      this._tutorStatus('可查询地图资料或解释实验。模型未配置或服务不可用时，将明确切换为本地规则提示。');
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
    _tutorBusy(busy) { get('tutor-panel').setAttribute('aria-busy', String(busy)); get('tutor-send').textContent = busy ? '重新提问' : '发送'; }
    _tutorError(error) {
      this._tutorBusy(false); this._tutorStatus(error.message); get('tutor-status').setAttribute('role', 'alert'); get('tutor-status').focus();
    }
    _tutorFocus() { return this._tutorLastReply?.evidence.find(e => e.sourceKind === 'project_record' && ['person', 'place', 'corridor'].includes(e.entityType))?.title || ''; }
    async _readTutorSource(key) {
      const allowed = ['works', 'persons', 'journeys', ...this.dynasties.map(d => d.key)];
      if (!allowed.includes(key)) throw new Error('来源文件不在白名单中。');
      if (!this._tutorSourceCache.has(key)) this._tutorSourceCache.set(key, fetch(`data/sources/${key}.json`)
        .then(r => { if (!r.ok) throw new Error('来源文件未提供。'); return r.json(); })
        .catch(error => { this._tutorSourceCache.delete(key); throw error; }));
      return this._tutorSourceCache.get(key);
    }
    async _executeLocalTutorTool(name, args) {
      if (!Core.TOOLS.includes(name)) throw new Error('工具不在白名单中。');
      if (name === 'search_atlas') {
        const hits = await window.atlasAPI.search(args.query);
        return { query: args.query, results: hits.slice(0, args.limit || 5).map(h => ({ kind: h.kind, titleZh: h.titleZh, year: h.year, personKey: h.personKey })) };
      }
      if (name === 'inspect_place') return window.atlasAPI.inspect({ year: args.year, place: args.place });
      if (name === 'inspect_person') return window.atlasAPI.inspect({ person: args.person });
      if (name === 'compare_periods') {
        const session = new window.AtlasCompare.ComparisonSession(this);
        session.entities = this._comparison?.entities || [];
        return (await session.compare(args)).result;
      }
      if (name === 'list_experiments' || name === 'run_experiment') {
        const engine = await this._getExperimentEngine();
        return name === 'list_experiments' ? engine.listExperiments() : engine.runExperiment(args);
      }
      if (name === 'get_learning_summary') return Evidence.learningSummary(args.summary);
      let { entityType, entityId } = args; const projects = [];
      if (entityType === 'person') {
        const person = await window.atlasAPI.inspect({ person: entityId });
        if (person?.person) {
          entityId = person.person.key;
          const p = window.ATLAS_LORE_DATA.PERSON_PROFILES.find(x => x.key === entityId);
          if (p) projects.push(Evidence.projectRecord('person', entityId, p.zh, p.descZh || p.courtesyZh));
        }
      } else if (entityType === 'place') {
        const place = await window.atlasAPI.inspect({ year: args.year, place: entityId });
        if (place?.coord) projects.push(Evidence.projectRecord('place', `${place.resolvedName}:${args.year}`, place.resolvedName,
          [place.dynasty?.title, place.polity, place.modern, place.lore?.desc].filter(Boolean).join('；'), args.year));
      } else if (entityType === 'corridor') {
        const route = this.corridors.find(r => r.key === entityId);
        if (route) projects.push(Evidence.projectRecord('corridor', route.key, route.title, `${route.summary}；适用年份 ${route.span?.join(' 至 ')}`));
      } else if (entityType === 'event') {
        const event = window.ATLAS_LORE_DATA.PLACE_LANDMARK_EVENTS.find(e => e.id === entityId);
        if (event) projects.push(Evidence.projectRecord('event', event.id, event.zh, `${event.site}；${event.zh}`, event.year));
      }
      const file = Evidence.sourceFileFor(entityType, entityId, this.dynasties.map(d => d.key));
      const [works, records] = await Promise.all([this._readTutorSource('works'), file ? this._readTutorSource(file) : {}]);
      return Evidence.evidenceBundle(entityType, entityId, works, records, projects);
    }
    async _localTutorReply(request, reason) {
      await Promise.all([this._ensureApi(), this._ensureLoreDetail()]);
      const atlas = { dynasties: this.dynasties, corridors: this.corridors, lore: window.ATLAS_LORE_DATA, datasetProfile: window.ATLAS_DATASET_PROFILE };
      const inquiry = await Core.buildInquiry(request, (name, args) => this._executeLocalTutorTool(name, args), atlas);
      return Core.guidedResponse(inquiry, reason);
    }
    async askTutor(options) {
      this._initTutor();
      const sequence = ++this._tutorSequence; this._tutorAbort?.abort();
      const request = { ...options, context: options?.context || this._currentTutorContext() };
      Core.validateRequest(request);
      if (get('tutor-panel').hidden) {
        get('tutor-panel').hidden = false; get('viewport-frame').classList.add('has-tutor-open');
        get('act-tutor').setAttribute('aria-expanded', 'true');
      }
      this._tutorBusy(true); get('tutor-status').setAttribute('role', 'status');
      get('tutor-context-heading').textContent = `本次上下文：${request.context.year} 年${request.context.place ? ' · ' + request.context.place : ''}`;
      this._tutorStatus('正在检索资料与证据…');
      const user = node('article', undefined, get('tutor-log')); user.className = 'tutor-user';
      node('p', `${request.context.year} 年 · ${request.context.place || (request.context.experiment ? '实验情景' : request.context.compare ? '时空对比' : '地图上下文')}`, user).className = 'compare-note';
      node('p', request.message, user);
      const controller = this._tutorAbort = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      let reply;
      try {
        const endpoint = new URL(window.__ATLAS_TUTOR_ENDPOINT__ || '/api/ai/tutor', location.href);
        if (endpoint.origin !== location.origin) throw new Error('导师地址须与页面同源。');
        const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(request), signal: controller.signal, credentials: 'same-origin' });
        if (!response.ok) throw new Error(response.status === 504 ? 'timeout' : 'network_unavailable');
        reply = Core.assertSchema(await response.json(), Core.RESPONSE_SCHEMA);
      } catch (error) {
        if (sequence !== this._tutorSequence) return null;
        reply = await this._localTutorReply(request, controller.signal.aborted || error.message === 'timeout' ? 'timeout' : 'network_unavailable');
      } finally { clearTimeout(timer); }
      if (sequence !== this._tutorSequence) return null;
      this._tutorLastReply = reply; this._renderTutorReply(reply); this._tutorBusy(false);
      this._tutorStatus(reply.service.mode === 'model' ? '已完成证据检索，模型生成了追问；事实与数字来自项目工具。' : '本地规则提示（非在线模型回答）。可继续查证，地图与实验不受影响。');
      return reply;
    }
    _renderTutorReply(reply) {
      const log = get('tutor-log'), article = node('article', undefined, log); article.className = 'tutor-answer';
      node('p', reply.service.mode === 'model' ? '检索结果 + AI 追问' : '检索结果 + 规则提示', article).className = 'tutor-mode';
      node('p', reply.answer.text, article).className = 'tutor-answer-text';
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
      for (const action of reply.mapActions) {
        const title = action.type === 'locate' ? `地图定位：${action.place}（${action.year} 年）` : action.type === 'openPerson' ? '查看人物行迹' : action.type === 'comparePeriods' ? '打开这组地图对比' : '在实验室查看本次情景';
        const button = node('button', title, article); button.type = 'button';
        button.addEventListener('click', () => this._applyTutorAction(action).catch(error => this._tutorError(error)));
      }
      const tools = node('details', undefined, article); node('summary', `本轮查询（${reply.toolTrace.length}）`, tools);
      const list = node('ol', undefined, tools); for (const step of reply.toolTrace) node('li', `${step.name} · ${step.status}`, list);
      while (log.children.length > 12) log.firstElementChild.remove();
      log.scrollTop += article.getBoundingClientRect().top - log.getBoundingClientRect().top;
    }
    async _applyTutorAction(action) {
      Core.assertSchema(action, Core.ACTION_SCHEMA);
      if (!this._tutorLastReply?.mapActions.some(candidate => Core.canonical(candidate) === Core.canonical(action))) throw new Error('地图动作并非当前检索结果。');
      this._closeTutor();
      const { type, ...args } = action;
      if (type === 'comparePeriods') return window.atlasAPI.comparePeriods(args);
      if (type === 'runExperiment') return window.atlasAPI.runExperiment(args);
      if (!get('compare-panel').hidden) this.closeComparison();
      if (!get('experiment-panel').hidden) this._closeExperimentLab();
      if (type === 'locate') return window.atlasAPI.locate(args);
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
