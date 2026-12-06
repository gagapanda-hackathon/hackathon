/* 江山时序 2.0 — deterministic, shared browser/Node experiment engine. GPL-3.0. */
(function (root) {
  'use strict';
  const EXPERIMENT_ID = 'silk_road_route_v1';
  const ROUTE_IDS = ['silk_hexi', 'silk_north', 'silk_south'];
  const DISCLAIMER = '模型模拟，不代表历史事实';
  const STORAGE_KEY = 'jiangshan_experiment_runs_v1';
  const plain = x => Boolean(x && typeof x === 'object' && !Array.isArray(x));
  const copy = x => JSON.parse(JSON.stringify(x));
  class InputError extends Error {
    constructor(message, field = '') { super(message); this.name = 'ExperimentInputError'; this.field = field; }
  }
  function number(value, min, max, field) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
      throw new InputError(`${field} 须为 ${min} 至 ${max} 之间的有限数值。`, field);
    }
    return value;
  }
  function haversine(a, b) {
    for (const c of [a, b]) {
      if (!Array.isArray(c) || c.length !== 2) throw new InputError('路线坐标无效。');
      number(c[0], -180, 180, '经度'); number(c[1], -90, 90, '纬度');
    }
    const rad = Math.PI / 180, lat1 = a[1] * rad, lat2 = b[1] * rad;
    const h = Math.sin((lat2 - lat1) / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin((b[0] - a[0]) * rad / 2) ** 2;
    return 6371.0088 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
  }
  function routeDistance(segments) {
    if (!Array.isArray(segments) || !segments.length) throw new InputError('路线缺少折线数据。');
    let distance = 0;
    for (const segment of segments) {
      if (!Array.isArray(segment) || segment.length < 2) throw new InputError('路线折线至少需要两个坐标。');
      for (let i = 1; i < segment.length; i++) distance += haversine(segment[i - 1], segment[i]);
    }
    if (distance <= 0) throw new InputError('路线估算长度必须大于 0。');
    return distance;
  }
  function fingerprint(value) {
    let h = 2166136261;
    for (const c of JSON.stringify(value)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(16).padStart(8, '0');
  }
  function compareRuns(baseline, current) {
    for (const field of ['experimentId', 'modelVersion', 'dataVersion', 'selectedYear']) {
      if (baseline[field] !== current[field]) throw new InputError('只可比较相同实验、版本、路线数据与年份的运行记录。', 'baseline');
    }
    return current.outputs.filter(x => x.applicable).map(row => {
      const before = baseline.outputs.find(x => x.routeId === row.routeId && x.applicable);
      if (!before) throw new InputError('基准候选路线不匹配。', 'baseline');
      return { routeId: row.routeId, costDelta: row.cost - before.cost, rankDelta: row.rank - before.rank,
        contributions: Object.fromEntries(Object.keys(row.contributions).map(k => [k, row.contributions[k] - before.contributions[k]])) };
    });
  }
  function createEngine(definitions, corridors) {
    const definition = definitions.find(d => d.id === EXPERIMENT_ID);
    if (!definition || definition.model !== 'weighted_route_cost_v1' || definition.version !== '1.0.0') throw new InputError('实验定义或模型版本不受支持。');
    const routes = ROUTE_IDS.map(id => (corridors || []).find(c => c.key === id)).filter(Boolean);
    const dataVersion = `corridors-fnv1a-${fingerprint(routes.map(r => [r.key, r.span, r.segments]))}`;
    function inputsFor(raw) {
      if (!plain(raw)) throw new InputError('inputs 必须是参数对象。', 'inputs');
      const allowed = [...Object.keys(definition.inputs), 'routeParameters'];
      for (const key of Object.keys(raw)) if (!allowed.includes(key)) throw new InputError(`未知参数：${key}`, key);
      const result = {};
      for (const [key, spec] of Object.entries(definition.inputs)) result[key] = number(raw[key] === undefined ? spec.default : raw[key], spec.min, spec.max, key);
      if (Math.abs(result.distanceWeight + result.terrainWeight + result.riskWeight - 1) > 1e-9) {
        throw new InputError('距离、地形、安全权重之和必须等于 1。', 'distanceWeight');
      }
      if (raw.routeParameters !== undefined && !plain(raw.routeParameters)) throw new InputError('routeParameters 必须是路线参数对象。', 'routeParameters');
      result.routeParameters = {};
      for (const id of Object.keys(raw.routeParameters || {})) if (!ROUTE_IDS.includes(id)) throw new InputError(`未知路线：${id}`, 'routeParameters');
      for (const id of ROUTE_IDS) {
        const params = raw.routeParameters?.[id] === undefined ? {} : raw.routeParameters[id];
        if (!plain(params) || Object.keys(params).some(k => !['terrainDifficulty', 'securityRisk'].includes(k))) throw new InputError('路线参数只接受地形难度和安全风险。', 'routeParameters');
        result.routeParameters[id] = {
          terrainDifficulty: number(params.terrainDifficulty === undefined ? result.terrainDifficulty : params.terrainDifficulty, 1, 5, `terrain:${id}`),
          securityRisk: number(params.securityRisk === undefined ? result.securityRisk : params.securityRisk, 1, 5, `risk:${id}`),
        };
      }
      return result;
    }
    function calculate(selectedYear, raw) {
      if (!Number.isInteger(selectedYear) || selectedYear === 0 || selectedYear < definition.validYearRange[0] || selectedYear > definition.validYearRange[1]) {
        throw new InputError('实验年份须为 -121 至 1400 的整数，且不存在公元 0 年。', 'selectedYear');
      }
      const inputs = inputsFor(raw);
      const candidates = routes.filter(r => !r.span || (selectedYear >= r.span[0] && selectedYear <= r.span[1]));
      if (!candidates.length) throw new InputError('该年份没有适用且已提供几何的路线。', 'selectedYear');
      const distances = new Map(candidates.map(r => [r.key, routeDistance(r.segments)]));
      const maxDistance = Math.max(...distances.values());
      const outputs = ROUTE_IDS.map(routeId => {
        const r = routes.find(x => x.key === routeId), applicable = distances.has(routeId);
        const base = { routeId, title: r?.title || routeId, applicable, span: r?.span || null,
          status: !r ? '路线数据未提供' : applicable ? '适用' : '该时期不适用',
          distanceKm: applicable ? distances.get(routeId) : null, cost: null, rank: null, contributions: null };
        if (!applicable) return base;
        const scenario = inputs.routeParameters[routeId];
        const contributions = {
          distance: 100 * inputs.distanceWeight * distances.get(routeId) / maxDistance,
          terrain: 100 * inputs.terrainWeight * (scenario.terrainDifficulty - 1) / 4,
          risk: 100 * inputs.riskWeight * (scenario.securityRisk - 1) / 4,
        };
        return { ...base, contributions, cost: contributions.distance + contributions.terrain + contributions.risk };
      });
      const ranked = outputs.filter(r => r.applicable).sort((a, b) => a.cost - b.cost || (a.routeId < b.routeId ? -1 : 1));
      ranked.forEach((r, i) => { r.rank = i && Math.abs(r.cost - ranked[i - 1].cost) < 1e-10 ? ranked[i - 1].rank : i + 1; });
      return { experimentId: EXPERIMENT_ID, model: definition.model, modelVersion: definition.version, dataVersion,
        selectedYear, inputs, outputs, formula: definition.formula, assumptions: copy(definition.assumptions),
        evidenceRefs: copy(definition.dataRefs), evidence: copy(definition.provenance), disclaimer: DISCLAIMER,
        distanceNote: '基于现有路线折线的估算长度', baselineDelta: [] };
    }
    return {
      listExperiments: () => [{ id: definition.id, title: definition.title, version: definition.version, status: 'active', validYearRange: [...definition.validYearRange] },
        { id: 'yellow_river_flood', title: '黄河水患实验', status: 'data_pending', reason: '缺少分时期河道、水文、堤防、洪泛区与经核验事件数据；暂不可运行。' }],
      getExperiment: id => { if (id !== EXPERIMENT_ID) throw new InputError('实验 ID 不在可运行白名单中。', 'experimentId'); return copy(definition); },
      getRoutes: () => routes.slice(),
      runExperiment: request => {
        if (!plain(request) || request.experimentId !== EXPERIMENT_ID) throw new InputError('实验 ID 不在可运行白名单中。', 'experimentId');
        const run = calculate(request.selectedYear, request.inputs);
        if (request.baseline) {
          const b = request.baseline;
          if (b.modelVersion && (b.modelVersion !== run.modelVersion || b.dataVersion !== run.dataVersion)) throw new InputError('基准版本与当前模型或数据不一致。', 'baseline');
          const baseline = calculate(b.selectedYear ?? request.selectedYear, b.inputs || b);
          run.baselineDelta = compareRuns(baseline, run);
          run.baseline = { experimentId: baseline.experimentId, modelVersion: baseline.modelVersion, dataVersion: baseline.dataVersion, selectedYear: baseline.selectedYear, inputs: baseline.inputs };
        }
        return run;
      }, compareRuns,
    };
  }
  function restoreRuns(storage, engine) {
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (!raw || raw.length > 1000000) return [];
      const records = JSON.parse(raw);
      if (records.schemaVersion !== 1 || !Array.isArray(records.runs)) return [];
      return records.runs.slice(-20).flatMap(record => {
        try {
          const result = engine.runExperiment({ experimentId: record.experimentId, selectedYear: record.selectedYear, inputs: record.inputs, baseline: record.baseline });
          if (result.modelVersion !== record.modelVersion || result.dataVersion !== record.dataVersion) return [];
          return [{ ...result, runId: String(record.runId || '').slice(0, 80), createdAt: String(record.createdAt || '').slice(0, 40),
            reflection: typeof record.reflection === 'string' ? record.reflection.slice(0, 2000) : '' }];
        } catch (_) { return []; }
      });
    } catch (_) { return []; }
  }
  const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function reportHtml(run) {
    return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>丝路实验报告</title><style>body{max-width:850px;margin:40px auto;padding:20px;font:16px/1.7 sans-serif;color:#2b2622}table{border-collapse:collapse;width:100%}td,th{padding:8px;border:1px solid #bbb}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style><h1>丝绸之路路线选择模拟</h1><p>${DISCLAIMER}</p><p>年份 ${run.selectedYear} · ${escape(run.model)} / ${escape(run.modelVersion)} · 数据 ${escape(run.dataVersion)}</p><p>${escape(run.formula)}</p><table><tr><th>路线</th><th>适用状态</th><th>排序</th><th>成本指数</th></tr>${run.outputs.map(r => `<tr><td>${escape(r.title)}</td><td>${escape(r.status)}</td><td>${r.rank ?? '—'}</td><td>${r.cost?.toFixed(2) ?? '—'}</td></tr>`).join('')}</table><h2>教学假设与限制</h2><ul>${run.assumptions.map(a => `<li>${escape(a)}</li>`).join('')}</ul><h2>证据状态</h2><p>${escape(run.evidence.source)} · ${escape(run.evidence.evidenceNote)}</p><h2>学习者反思</h2><p>${escape(run.reflection || '尚未填写')}</p><h2>可复现参数与完整输出</h2><pre>${escape(JSON.stringify(run, null, 2))}</pre></html>`;
  }
  function element(tag, content, parent) {
    const node = document.createElement(tag); if (content !== undefined) node.textContent = content;
    if (parent) parent.appendChild(node); return node;
  }
  function saveFile(content, type, name) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement('a'); a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  class AtlasExperimentsMixin {
    _initExperiments() {
      if (this._experimentInit) return;
      this._experimentInit = true; this._experimentSequence = 0;
      const get = id => document.getElementById(id);
      get('act-experiments').addEventListener('click', () => this._openExperimentLab().catch(e => this._experimentError(e)));
      get('experiment-close').addEventListener('click', () => this._closeExperimentLab());
      get('experiment-compare-map').addEventListener('click', () => get('act-compare').click());
      get('experiment-panel').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); this._closeExperimentLab(); } });
      get('experiment-form').addEventListener('submit', e => {
        e.preventDefault();
        const inputs = {}, routeParameters = {};
        for (const key of ['distanceWeight', 'terrainWeight', 'riskWeight']) inputs[key] = Number(get(`experiment-${key}`).value);
        for (const id of ROUTE_IDS) routeParameters[id] = { terrainDifficulty: Number(get(`experiment-terrain-${id}`).value), securityRisk: Number(get(`experiment-risk-${id}`).value) };
        this.runExperiment({ experimentId: EXPERIMENT_ID, selectedYear: Number(get('experiment-year').value), inputs: { ...inputs, routeParameters },
          baseline: this._experimentBaseline?.selectedYear === Number(get('experiment-year').value) ? this._experimentBaseline : undefined }).catch(e => this._experimentError(e));
      });
      get('experiment-set-baseline').addEventListener('click', () => {
        if (!this._experimentRun) return;
        this._experimentBaseline = copy(this._experimentRun); this._experimentMessage('已将本次运行设为基准。');
      });
      for (const [id, type, suffix] of [['experiment-json', 'application/json', 'json'], ['experiment-report', 'text/html', 'html']]) get(id).addEventListener('click', () => {
        if (!this._experimentRun) return;
        this._experimentRun.reflection = get('experiment-reflection').value.slice(0, 2000);
        saveFile(suffix === 'json' ? JSON.stringify(this._experimentRun, null, 2) : reportHtml(this._experimentRun), type, `silk-road-report.${suffix}`);
      });
      get('experiment-save-reflection').addEventListener('click', () => {
        if (!this._experimentRun) return;
        this._experimentRun.reflection = get('experiment-reflection').value.slice(0, 2000);
        if (this._persistExperimentRuns()) this._experimentMessage('反思已保存在本机。建议说明变量贡献、路线差异与史料限制。');
      });
      get('experiment-clear').addEventListener('click', () => {
        this._experimentRuns = []; this._experimentBaseline = null;
        this._experimentRun = null; get('experiment-results').hidden = true;
        document.getElementById('grp-experiment-routes')?.remove();
        this.svg.classList.remove('atlas-experiment-active');
        try { localStorage.removeItem(STORAGE_KEY); this._experimentMessage('本机实验记录已清空。'); }
        catch (_) { this._experimentMessage('浏览器未允许访问本地存储；本次会话记录已清空。'); }
        get('experiment-history').replaceChildren();
      });
      this._experimentResize = new ResizeObserver(() => {
        if (this._experimentRun && !get('experiment-panel').hidden) this._fitExperimentRoutes();
      });
      this._experimentResize.observe(this.svg);
    }
    async _getExperimentEngine() {
      if (!this._experimentEnginePromise) this._experimentEnginePromise = fetch('data/experiments/silk_road_route_v1.json')
        .then(response => { if (!response.ok) throw new Error('实验定义加载失败，请检查静态服务。'); return response.json(); })
        .then(definition => {
          const engine = createEngine([definition], this.corridors);
          this._experimentEngine = engine;
          try { this._experimentRuns = restoreRuns(localStorage, engine); } catch (_) { this._experimentRuns = []; }
          this._buildExperimentInputs(definition, engine); return engine;
        }).catch(error => { this._experimentEnginePromise = null; throw error; });
      return this._experimentEnginePromise;
    }
    _buildExperimentInputs(definition, engine) {
      const weights = document.getElementById('experiment-weights'); weights.replaceChildren();
      document.getElementById('experiment-run').disabled = false;
      const labels = { distanceWeight: '距离权重', terrainWeight: '地形权重', riskWeight: '安全风险权重' };
      for (const [key, label] of Object.entries(labels)) {
        const row = element('label', label, weights), value = element('output', '0', row), input = element('input', undefined, row);
        row.className = 'compare-control'; input.id = `experiment-${key}`; input.type = 'range';
        input.min = '0'; input.max = '1'; input.step = '0.05'; input.value = definition.inputs[key].default;
        row.htmlFor = input.id; value.value = input.value;
        input.addEventListener('input', () => { value.value = input.value; });
      }
      const params = document.getElementById('experiment-route-inputs'); params.replaceChildren();
      for (const id of ROUTE_IDS) {
        const group = element('fieldset', undefined, params), route = engine.getRoutes().find(r => r.key === id);
        element('legend', route?.title || `${id}（数据未提供）`, group);
        for (const [key, label] of [['terrain', '地形难度（1–5）'], ['risk', '安全风险（1–5）']]) {
          const row = element('label', label, group), input = element('input', undefined, row);
          input.id = `experiment-${key}-${id}`; input.type = 'number'; input.min = '1'; input.max = '5'; input.step = '1'; input.value = '3'; row.htmlFor = input.id;
        }
      }
      document.getElementById('experiment-question').textContent = definition.question;
      const assumptions = document.getElementById('experiment-assumptions'); assumptions.replaceChildren();
      for (const assumption of definition.assumptions) element('li', assumption, assumptions);
      document.getElementById('experiment-formula').textContent = definition.formula;
      document.getElementById('experiment-evidence').textContent = `${definition.provenance.source}。${definition.provenance.evidenceNote}`;
      this._renderExperimentHistory();
    }
    async _openExperimentLab() {
      root.AtlasWorkspace?.activate('experiments');
      this._initExperiments();
      const modeToken = this._workspaceModeToken = (this._workspaceModeToken || 0) + 1;
      const compareYear = this._comparePair?.b.year;
      if (!document.getElementById('compare-panel').hidden) this.closeComparison();
      document.getElementById('experiment-panel').hidden = false;
      document.getElementById('act-experiments').setAttribute('aria-expanded', 'true');
      this._experimentMessage('正在加载实验定义…');
      await this._getExperimentEngine();
      if (modeToken !== this._workspaceModeToken || document.getElementById('experiment-panel').hidden) return;
      const carriedYear = Number.isInteger(compareYear) && compareYear >= -121 && compareYear <= 1400 && compareYear !== 0 ? compareYear : null;
      if (carriedYear !== null && this._experimentRun?.selectedYear !== carriedYear) this._experimentRun = null;
      if (this._experimentRun) { this.jumpToYear(this._experimentRun.selectedYear); this._renderExperimentResult(); this._fitExperimentRoutes(); return; }
      const year = carriedYear ?? (this.year >= -121 && this.year <= 1400 && this.year !== 0 ? this.year : 741);
      if (!this._experimentRun) document.getElementById('experiment-year').value = year;
      this._experimentMessage(`${carriedYear !== null ? `已带入对比年份 B：${year}。` : `实验年份：${year}。`}先设置权重与教学假设，再运行模型。结果不代表史实。`);
    }
    _closeExperimentLab() {
      this._experimentSequence = (this._experimentSequence || 0) + 1;
      document.getElementById('experiment-panel').hidden = true;
      document.getElementById('workspace-body').classList.remove('has-atlas-experiment');
      document.getElementById('act-experiments').setAttribute('aria-expanded', 'false');
      this.svg.classList.remove('atlas-experiment-active');
      document.getElementById('grp-experiment-routes')?.remove();
      document.getElementById('act-experiments').focus();
    }
    _experimentMessage(message) { document.getElementById('experiment-status').textContent = message; }
    _experimentError(error) {
      const status = document.getElementById('experiment-status'); status.textContent = error.message;
      status.setAttribute('role', 'alert'); status.focus();
      const field = error.field;
      const id = field === 'selectedYear' ? 'experiment-year' : `experiment-${field}`;
      if (document.getElementById(id)) {
        const link = element('a', '前往相关参数', status); link.href = `#${id}`;
        link.addEventListener('click', e => { e.preventDefault(); document.getElementById(id).focus(); });
      }
    }
    async runExperiment(request) {
      root.AtlasWorkspace?.activate('experiments');
      this._initExperiments();
      const sequence = ++this._experimentSequence;
      const modeToken = this._workspaceModeToken = (this._workspaceModeToken || 0) + 1;
      if (!plain(request)) throw new InputError('实验请求必须是参数对象。');
      const contextYear = this._comparePair?.b.year ?? this.year;
      if (!document.getElementById('compare-panel').hidden) this.closeComparison();
      const engine = await this._getExperimentEngine();
      if (sequence !== this._experimentSequence || modeToken !== this._workspaceModeToken) return null;
      const run = engine.runExperiment({ ...request, selectedYear: request.selectedYear === undefined ? contextYear : request.selectedYear });
      if (!document.getElementById('compare-panel').hidden) this.closeComparison();
      document.getElementById('experiment-panel').hidden = false;
      document.getElementById('workspace-body').classList.add('has-atlas-experiment');
      document.getElementById('act-experiments').setAttribute('aria-expanded', 'true');
      if (this.playing) this.stopAutoplay();
      this.jumpToYear(run.selectedYear);
      this._experimentRun = { ...run, runId: root.crypto?.randomUUID?.() || `local-${Date.now()}-${Math.random().toString(36).slice(2)}`, createdAt: new Date().toISOString(), reflection: '' };
      if (!this._experimentBaseline || this._experimentBaseline.selectedYear !== run.selectedYear) this._experimentBaseline = copy(run);
      this._experimentRuns.push(this._experimentRun); this._experimentRuns = this._experimentRuns.slice(-20);
      const saved = this._persistExperimentRuns(); this._renderExperimentResult(); this._renderExperimentHistory(); this._fitExperimentRoutes();
      if (!saved) this._experimentMessage('计算完成，但浏览器未允许保存；请导出结果，刷新后可能丢失。');
      return copy(run);
    }
    _persistExperimentRuns() {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ schemaVersion: 1, runs: this._experimentRuns })); return true; }
      catch (_) { this._experimentMessage('浏览器未允许保存；本次结果可导出，但刷新后可能丢失。'); return false; }
    }
    _renderExperimentHistory() {
      const list = document.getElementById('experiment-history'); list.replaceChildren();
      for (const record of (this._experimentRuns || []).slice().reverse()) {
        const item = element('li', undefined, list), button = element('button', `${record.selectedYear} 年 · ${new Date(record.createdAt).toLocaleString()}`, item);
        button.type = 'button'; button.addEventListener('click', () => {
          this._experimentRun = record; this.jumpToYear(record.selectedYear); this._renderExperimentResult();
        });
      }
    }
    _renderExperimentResult() {
      const run = this._experimentRun, get = id => document.getElementById(id);
      document.getElementById('workspace-body').classList.add('has-atlas-experiment');
      get('experiment-year').value = run.selectedYear;
      for (const key of ['distanceWeight', 'terrainWeight', 'riskWeight']) {
        get(`experiment-${key}`).value = run.inputs[key]; get(`experiment-${key}`).previousElementSibling.value = run.inputs[key];
      }
      for (const id of ROUTE_IDS) {
        get(`experiment-terrain-${id}`).value = run.inputs.routeParameters[id].terrainDifficulty;
        get(`experiment-risk-${id}`).value = run.inputs.routeParameters[id].securityRisk;
      }
      get('experiment-results').hidden = false; get('experiment-reflection').value = run.reflection || '';
      get('experiment-version').textContent = `模型 ${run.model} / ${run.modelVersion} · 数据 ${run.dataVersion}`;
      const body = get('experiment-ranking'); body.replaceChildren();
      if (!get('experiment-practice')) {
        const practice = element('button', '完成探究练习', get('experiment-results')); practice.id = 'experiment-practice'; practice.type = 'button';
        practice.addEventListener('click', () => { void root.AtlasWorkspace.practice('experiment').catch(() => {}); });
      }
      for (const row of run.outputs.slice().sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))) {
        const tr = element('tr', undefined, body);
        const routeCell = element('td', undefined, tr), button = element('button', row.title, routeCell); button.type = 'button'; button.disabled = !row.applicable;
        button.addEventListener('click', () => this._drawExperimentRoutes(row.routeId));
        for (const value of [row.applicable ? row.rank : row.status, row.cost?.toFixed(2) ?? '—', row.distanceKm?.toFixed(0) ?? '—']) element('td', value, tr);
        const contributions = row.contributions ? `距离 ${row.contributions.distance.toFixed(2)} / 地形 ${row.contributions.terrain.toFixed(2)} / 安全 ${row.contributions.risk.toFixed(2)}` : '不参加归一化与排序';
        element('td', contributions, tr);
        const delta = run.baselineDelta.find(d => d.routeId === row.routeId);
        element('td', delta ? `${delta.costDelta >= 0 ? '+' : ''}${delta.costDelta.toFixed(2)}` : '—', tr);
      }
      this._drawExperimentRoutes(run.outputs.find(r => r.rank === 1)?.routeId);
      get('experiment-status').setAttribute('role', 'status');
      this._experimentMessage(`计算完成。${DISCLAIMER}；点击路线名称在地图高亮。路线起终点不同，不能将排序理解为同起终点的真实路线决策。`);
    }
    _drawExperimentRoutes(selected) {
      document.getElementById('grp-experiment-routes')?.remove();
      const group = this._svgNode('g', { id: 'grp-experiment-routes' }, document.getElementById('camera-rig'));
      this.svg.classList.add('atlas-experiment-active');
      let order = 0;
      for (const route of this._experimentEngine.getRoutes()) {
        const output = this._experimentRun.outputs.find(r => r.routeId === route.key);
        if (!output?.applicable) continue;
        order++;
        const data = route.segments.map(line => line.map((point, i) => {
          const [x, y] = this.projector.toScreen(...point); return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
        }).join('')).join('');
        const line = this._svgNode('path', { d: data, fill: 'none', stroke: route.key === selected ? '#b5452f' : '#636d67',
          'stroke-width': route.key === selected ? '4' : '2', 'vector-effect': 'non-scaling-stroke', 'data-route-id': route.key,
          'data-selected': String(route.key === selected) }, group);
        this._svgNode('title', {}, line).textContent = `${order}. ${route.title} · ${output.distanceKm.toFixed(0)} km（估算）`;
        line.addEventListener('click', e => { e.stopPropagation(); this._drawExperimentRoutes(route.key); });
        if (route.labelAt) {
          const [x, y] = this.projector.toScreen(...route.labelAt);
          this._svgNode('text', { x, y, 'font-size': 8, fill: '#5d554c', class: 'experiment-route-caption' }, group).textContent = `${order}. ${route.title}`;
        }
        const points = [route.segments[0][0], route.segments.at(-1).at(-1)];
        points.forEach(point => { const [cx, cy] = this.projector.toScreen(...point); this._svgNode('circle', { cx, cy, r: '2', fill: '#b5452f' }, group); });
      }
    }
    _fitExperimentRoutes() {
      const points = this._experimentEngine.getRoutes().filter(route => this._experimentRun.outputs.some(r => r.routeId === route.key && r.applicable))
        .flatMap(route => route.segments.flat().map(point => this.projector.toScreen(...point)));
      if (!points.length) return;
      const minX = Math.min(...points.map(p => p[0])), maxX = Math.max(...points.map(p => p[0]));
      const minY = Math.min(...points.map(p => p[1])), maxY = Math.max(...points.map(p => p[1]));
      const box = this.svg.getBoundingClientRect(), desktop = root.innerWidth > 900;
      const usable = Math.max(120, box.width - (desktop ? 460 : 0));
      const w = Math.max(300, (maxX - minX + 80) * box.width / usable);
      const h = w * box.height / Math.max(1, box.width);
      const target = { x: minX - 40, y: (minY + maxY) / 2 - h * (desktop ? 0.5 : 0.28), w, h, zoom: 1000 / w };
      this._cancelCameraAnimation(); this.camera = target; this._applyCamera(true);
      for (const label of document.querySelectorAll('#grp-experiment-routes .experiment-route-caption')) label.setAttribute('font-size', w / Math.max(1, box.width) * 11);
      for (const point of document.querySelectorAll('#grp-experiment-routes circle')) point.setAttribute('r', w / Math.max(1, box.width) * 3);
    }
  }
  const exported = { createEngine, compareRuns, haversine, routeDistance, restoreRuns, reportHtml, InputError, EXPERIMENT_ID, ROUTE_IDS, STORAGE_KEY };
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
  if (!root) return;
  root.AtlasExperiments = exported;
  const install = Controller => Controller._extendPrototype(AtlasExperimentsMixin);
  if (root.HistoricalAtlasController) install(root.HistoricalAtlasController); else (root.__ATLAS_MIXINS = root.__ATLAS_MIXINS || []).push(install);
  root.addEventListener('DOMContentLoaded', () => {
    if (!root.atlasApp || !root.atlasAPI) return;
    root.atlasApp._initExperiments();
    root.atlasAPI.runExperiment = request => root.atlasApp.runExperiment(request);
    root.atlasAPI.listExperiments = async () => (await root.atlasApp._getExperimentEngine()).listExperiments();
    root.atlasAPI.getExperiment = async id => (await root.atlasApp._getExperimentEngine()).getExperiment(id);
    root.atlasAPI.compareRuns = compareRuns;
  });
})(typeof window === 'undefined' ? null : window);
