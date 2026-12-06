/* Optional grounded tutor UI; local rules remain available without the gateway. GPL-3.0. */
(function () {
  'use strict';
  const Core = window.AtlasTutorCore, Evidence = window.AtlasDomain;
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
      const research = node('div'); research.className = 'tutor-shortcuts';
      const toggle = node('label', undefined, research); toggle.className = 'tutor-online-toggle';
      const checkbox = node('input', undefined, toggle); checkbox.type = 'checkbox'; checkbox.id = 'tutor-online'; checkbox.checked = true;
      checkbox.setAttribute('aria-label', '联网查证：将本次问题关键词发送到公开资料站点，无需模型');
      node('span', '联网查证（无需模型）', toggle);
      toggle.title = '查询维基百科与维基文库；只发送本次关键词，不发送对话历史。';
      get('tutor-status').before(research);
      const learningLabel = node('label', undefined, get('tutor-context-heading').parentElement); learningLabel.className = 'tutor-learning-toggle';
      const learningToggle = node('input', undefined, learningLabel); learningToggle.id = 'tutor-learning-summary'; learningToggle.type = 'checkbox';
      node('span', '参考本机练习摘要（不含历史记录）', learningLabel);
      get('tutor-message').placeholder = '如：苏轼为什么被贬黄州？或“青春”是什么意思？';
      get('act-tutor').addEventListener('click', () => get('tutor-panel').hidden ? this._openTutor() : this._closeTutor());
      get('tutor-close').addEventListener('click', () => this._closeTutor());
      get('tutor-clear').addEventListener('click', () => {
        this._tutorSequence++; this._tutorAbort?.abort(); this._tutorLastReply = null; this._tutorLastContext = null;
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
      window.AtlasWorkspace?.activate('tutor');
      this._initTutor(); get('tutor-panel').hidden = false;
      get('act-tutor').setAttribute('aria-expanded', 'true');
      get('viewport-frame').classList.add('has-tutor-open');
      this._tutorManualContext = false;
      const context = this._currentTutorContext(); get('tutor-year').value = context.year; get('tutor-place').value = context.place || '';
      this._tutorStatus('无需模型也能提问。开启联网查证可读来源摘要；关闭后使用地图、人物与诗词课例。');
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
    _tutorFocus() { return this._tutorLastReply?.evidence.find(e => e.sourceKind === 'project_record' && ['person', 'place', 'corridor', 'poem'].includes(e.entityType))?.title || ''; }
    async _ensureTutorResources() {
      await Promise.all([
        resource('js/atlas_tutor_research.js', 'vTutorResearch', 'AtlasTutorResearch'),
        window.AtlasWorkspace ? window.AtlasWorkspace.ensure('lessons') : resource('assets/poetry/core.js', 'vTutorPoetryCore', 'AtlasPoetryCore')
          .then(() => resource('assets/poetry/templates.js', 'vTutorPoetry', 'AtlasPoetryTemplates'))
      ]);
    }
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
        return { query: args.query, results: hits.slice(0, args.limit || 5).map(h => ({ kind: h.kind, titleZh: h.titleZh, subZh: h.subZh, year: h.year, personKey: h.personKey })) };
      }
      if (name === 'inspect_place') return window.atlasAPI.inspect({ year: args.year, place: args.place });
      if (name === 'inspect_person') return window.atlasAPI.inspect({ person: args.person });
      if (name === 'compare_periods') {
        await window.AtlasWorkspace?.ensure('compare');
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
    async _localTutorReply(request, reason, signal) {
      await Promise.all([this._ensureApi(), this._ensureLoreDetail(), this._ensureTutorResources()]);
      const atlas = { dynasties: this.dynasties, corridors: this.corridors, lore: window.ATLAS_LORE_DATA, datasetProfile: window.ATLAS_DATASET_PROFILE };
      const inquiry = await Core.buildInquiry(request, (name, args) => this._executeLocalTutorTool(name, args), atlas);
      let reply = Core.guidedResponse(inquiry, reason);
      if (request.research?.enabled && !signal?.aborted) {
        const Research = window.AtlasTutorResearch;
        this._tutorResearchClient ||= Research.createClient();
        reply = Core.withResearch(reply, await this._tutorResearchClient.search(Research.queryFor(request), { signal }));
      }
      return reply;
    }
    async askTutor(options) {
      window.AtlasWorkspace?.activate('tutor');
      this._initTutor();
      const sequence = ++this._tutorSequence; this._tutorAbort?.abort();
      const request = { ...options, context: options?.context || this._currentTutorContext(),
        research: options?.research || { enabled: get('tutor-online').checked } };
      const topic = this._tutorLastReply?.evidence.find(e => e.entityType === 'poem')?.title;
      if (topic && typeof request.message === 'string' && /^(?:那|再|继续|这首诗|这首词|这篇)?的?(?:创作背景|写作背景|背景|原文|全文|翻译|释义|主旨|意象|修辞|答案|解析|给我一道练习题|练习题)[？?。！!呢吧]*$/.test(request.message.trim())) {
        request.message = `《${topic}》${request.message.trim()}`;
        if (!options.context && !this._tutorManualContext && this._tutorLastContext) request.context = this._tutorLastContext;
      }
      if (get('tutor-learning-summary').checked && !request.learner) {
        const summary = await window.atlasAPI.getLearningSummary();
        if (summary.skills.length) request.learner = summary;
      }
      if (sequence !== this._tutorSequence) return null;
      Core.validateRequest(request);
      if (get('tutor-panel').hidden) {
        get('tutor-panel').hidden = false; get('viewport-frame').classList.add('has-tutor-open');
        get('act-tutor').setAttribute('aria-expanded', 'true');
      }
      this._tutorBusy(true); get('tutor-status').setAttribute('role', 'status');
      get('tutor-context-heading').textContent = `本次上下文：${request.context.year} 年${request.context.place ? ' · ' + request.context.place : ''}`;
      this._tutorStatus(request.research.enabled ? '正在查询本地资料与联网来源…' : '正在查询本地地图、人物与诗词课例…');
      const user = node('article', undefined, get('tutor-log')); user.className = 'tutor-user';
      node('p', `${request.context.year} 年 · ${request.context.place || (request.context.experiment ? '实验情景' : request.context.compare ? '时空对比' : '地图上下文')}`, user).className = 'compare-note';
      node('p', request.message, user);
      let controller = this._tutorAbort = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      let reply;
      try {
        await this._ensureTutorResources();
        const endpoint = new URL(window.__ATLAS_TUTOR_ENDPOINT__ || '/api/ai/tutor', location.href);
        if (endpoint.origin !== location.origin) throw new Error('导师地址须与页面同源。');
        const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(request), signal: controller.signal, credentials: 'same-origin' });
        if (!response.ok) throw new Error(response.status === 504 ? 'timeout' : 'network_unavailable');
        reply = Core.assertSchema(await response.json(), Core.RESPONSE_SCHEMA);
      } catch (error) {
        if (sequence !== this._tutorSequence) return null;
        const reason = controller.signal.aborted || error.message === 'timeout' ? 'timeout' : 'network_unavailable';
        if (controller.signal.aborted) controller = this._tutorAbort = new AbortController();
        reply = await this._localTutorReply(request, reason, controller.signal);
      } finally { clearTimeout(timer); }
      if (sequence !== this._tutorSequence) return null;
      this._tutorLastReply = reply; this._tutorLastContext = JSON.parse(JSON.stringify(request.context));
      this._renderTutorReply(reply); this._tutorBusy(false);
      const online = reply.research;
      const prefix = online?.results.length ? '联网查证完成，已返回来源摘要。' : online?.status === 'unavailable' ? '联网来源暂不可用，已返回本地回答。' :
        online?.status === 'empty' ? '联网未找到相关条目，已返回本地回答。' : '已返回本地资料与教学解读。';
      const model = reply.service.mode === 'model' ? '模型补充了学习追问。' : ['provider_unavailable', 'response_invalid', 'model_timeout'].includes(reply.service.reason) ? '模型未响应，仍可继续提问。' : '无需连接模型。';
      this._tutorStatus(prefix + model);
      return reply;
    }
    _renderTutorReply(reply) {
      const log = get('tutor-log'), article = node('article', undefined, log); article.className = 'tutor-answer';
      node('p', reply.research?.results.length ? '联网资料摘录 + 本地解读' : reply.service.mode === 'model' ? '检索结果 + AI 追问' : '本地资料回答（无需模型）', article).className = 'tutor-mode';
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
