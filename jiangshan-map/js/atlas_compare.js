/* 江山时序 2.0 — A/B comparison; GPL-3.0, original map engine retained. */
(function (root) {
  'use strict';
  const MODES = ['split', 'swipe', 'overlay'];
  const LAYERS = { polities: true, regions: true, prefectures: false, modernProvinces: false, hydro: true,
    corridors: true, settlements: false, milestones: false };
  const LIMITATIONS = [
    '示意性历史边界，并非测绘成果；未计算精确面积差。',
    '当前历史源数据未提供 CHGIS/Hartwell 郡州府边界；现代省界只作位置参照。',
    '同名与形状相似不代表跨时期实体相同；未审核匹配标为待考。'
  ];

  function resolveYear(app, year) {
    if (!Number.isInteger(year) || year === 0) throw new Error('年份须为整数，且不存在公元 0 年。');
    if (year < app.minYear || year > app.maxYear) throw new Error(`年份须在 ${app.minYear} 至 ${app.maxYear} 之间。`);
    const dynasty = app.dynasties[app._findDynastyIndex(year)];
    return { year, dynasty, snapshotKey: app._resolveSnapKey(dynasty, year) };
  }

  function profile(app) { return app.datasetProfile || root.ATLAS_DATASET_PROFILE || {}; }
  function limitationsFor(app) {
    const values = [...LIMITATIONS];
    if (profile(app).historicalPrefectures === 'provided') values[1] = '郡州府仅限本地学术非商用，不得再分发。';
    return values;
  }
  function normalizeState(app, input) {
    if (!input || typeof input !== 'object') throw new Error('缺少对比参数。');
    resolveYear(app, input.yearA);
    resolveYear(app, input.yearB);
    const s = { enabled: true, mode: 'swipe', splitRatio: 0.5, opacityA: 0.55, opacityB: 0.85, ...input };
    s.enabled = true;
    if (!MODES.includes(s.mode)) throw new Error('对比模式须为 split、swipe 或 overlay。');
    for (const [key, min, max] of [['splitRatio', 0.1, 0.9], ['opacityA', 0, 1], ['opacityB', 0, 1]]) {
      if (!Number.isFinite(s[key]) || s[key] < min || s[key] > max) throw new Error(`${key} 须在 ${min} 至 ${max} 之间。`);
    }
    s.layers = { ...LAYERS, ...input.layers };
    for (const [key, value] of Object.entries(s.layers)) {
      if (!Object.hasOwn(LAYERS, key) || typeof value !== 'boolean') throw new Error('图层参数无效。');
    }
    if (s.layers.prefectures && profile(app).historicalPrefectures !== 'provided') throw new Error('当前副本缺少郡州府边界，无法开启该图层。');
    return s;
  }

  // Match only curated bindings. Names without a stable ID remain uncertain across dynasties.
  function summarize(a, b, entities = []) {
    function rows(side) {
      return (side.snapshot.polities || []).filter(p => p.role !== 'neighbor').map(p => {
        const entity = entities.find(e => e.reviewStatus === 'reviewed' && (e.bindings || []).some(
          x => x.dynastyKey === side.dynasty.key && x.title === p.title && x.role === p.role));
        return { p, key: entity ? entity.featureId : p.featureId || `${p.title}|${p.role || ''}`,
          stable: Boolean(entity || p.featureId), label: p.title };
      });
    }
    const left = rows(a), right = rows(b), used = new Set(), out = [];
    for (const x of left) {
      const matches = right.filter(y => x.key === y.key);
      const ambiguous = matches.length > 1 || left.filter(y => x.key === y.key).length > 1;
      const y = matches.length === 1 ? matches[0] : null;
      if (y) used.add(y);
      const stable = y && x.stable && y.stable && !ambiguous;
      const samePeriod = a.dynasty.key === b.dynasty.key;
      const reliable = !ambiguous && (x.stable || samePeriod);
      out.push({ featureId: x.stable ? x.key : null, labelA: x.label, labelB: y ? y.label : null,
        status: !y ? (reliable ? 'removed' : 'uncertain') :
          stable || (samePeriod && reliable) ?
            (x.label !== y.label || JSON.stringify(x.p.shape) !== JSON.stringify(y.p.shape) ? 'changed' : 'unchanged') : 'uncertain',
        confidence: stable ? 'high' : reliable ? 'medium' : 'low', visualDiffAvailable: true });
    }
    for (const y of right.filter(x => !used.has(x))) {
      out.push({ featureId: y.stable ? y.key : null, labelA: null, labelB: y.label,
        status: y.stable || a.dynasty.key === b.dynasty.key ? 'added' : 'uncertain',
        confidence: y.stable ? 'high' : 'low', visualDiffAvailable: true });
    }
    return out;
  }

  class ComparisonSession {
    constructor(app) { this.app = app; this.sequence = 0; this.pending = new Map(); this.entities = []; }
    cancel() { this.sequence++; }
    async load(key) {
      if (!this.pending.has(key)) {
        const promise = Promise.resolve().then(() => this.app._fetchSnapshot(key)).then(snapshot => {
          // The legacy loader returns an empty placeholder on failure. Never present it as a map.
          if (!snapshot || !this.app.snapshots[key] || !Array.isArray(snapshot.polities) ||
              (!snapshot.polities.some(p => p.shape && p.role !== 'neighbor') &&
               !(key === 's_prc' && this.app.provinces?.length && snapshot.regions?.some(p => p.shape)))) {
            throw new Error(`快照 ${key} 缺少可用疆域数据；请检查网络或此副本的数据范围。`);
          }
          return snapshot;
        }).catch(e => { this.pending.delete(key); throw e; });
        this.pending.set(key, promise);
      }
      return this.pending.get(key);
    }
    async compare(input) {
      const sequence = ++this.sequence;
      const state = normalizeState(this.app, input);
      const a = resolveYear(this.app, state.yearA), b = resolveYear(this.app, state.yearB);
      try {
        [a.snapshot, b.snapshot] = await Promise.all([this.load(a.snapshotKey), this.load(b.snapshotKey), this.loadEntities?.()]);
      } catch (error) {
        if (sequence !== this.sequence) return null;
        throw error;
      }
      if (sequence !== this.sequence) return null;
      const limitations = limitationsFor(this.app);
      if ([a, b].some(side => side.snapshotKey === 's_prc' && !side.snapshot.polities.length)) limitations.push('现代年份仅显示所提供的省界参照；未提供独立疆域轮廓，不据此计算历史边界变化。');
      return { state, a, b, result: { yearA: a.year, yearB: b.year,
        dynastyA: a.dynasty.title, dynastyB: b.dynasty.title,
        snapshotKeyA: a.snapshotKey, snapshotKeyB: b.snapshotKey,
        features: summarize(a, b, this.entities), limitations } };
    }
  }

  function toQuery(state, base) {
    const url = new URL(base);
    url.searchParams.set('compare', '1');
    for (const key of ['yearA', 'yearB', 'mode', 'splitRatio', 'opacityA', 'opacityB']) url.searchParams.set(key, state[key]);
    url.searchParams.set('compareLayers', Object.keys(LAYERS).filter(k => state.layers[k]).join(','));
    return url.href;
  }
  function fromQuery(app, search) {
    const q = new URLSearchParams(search);
    if (q.get('compare') !== '1') return null;
    const s = { yearA: Number(q.get('yearA')), yearB: Number(q.get('yearB')) };
    if (q.has('mode')) s.mode = q.get('mode');
    for (const k of ['splitRatio', 'opacityA', 'opacityB']) if (q.has(k)) s[k] = Number(q.get(k));
    if (q.has('compareLayers')) {
      const keys = q.get('compareLayers').split(',').filter(Boolean);
      if (keys.some(k => !Object.hasOwn(LAYERS, k))) throw new Error('分享链接包含未知图层。');
      s.layers = Object.fromEntries(Object.keys(LAYERS).map(k => [k, keys.includes(k)]));
    }
    return normalizeState(app, s);
  }

  function svg(tag, attrs, parent) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
    if (parent) parent.appendChild(node);
    return node;
  }
  function text(tag, content, parent) {
    const node = document.createElement(tag); node.textContent = content;
    if (parent) parent.appendChild(node);
    return node;
  }
  function download(content, type, filename) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  class AtlasCompareMixin {
    _initCompare() {
      if (this._comparison) return;
      this._comparison = new ComparisonSession(this);
      const panel = document.getElementById('compare-panel');
      if (!panel) return;
      const get = id => document.getElementById(id);
      if (profile(this).historicalPrefectures === 'provided') {
        get('compare-layer-prefectures').disabled = false;
        get('compare-layer-prefectures').parentElement.lastChild.textContent = '郡州府（本地学术）';
        const note = [...panel.querySelectorAll('.compare-note')].find(n => n.textContent.includes('CHGIS/Hartwell'));
        if (note) note.textContent = limitationsFor(this)[1];
      }
      const form = get('compare-form');
      get('compare-practice').addEventListener('click', () => { void window.AtlasWorkspace.practice('compare').catch(() => {}); });
      get('act-compare').addEventListener('click', () => {
        if (!panel.hidden) { this.closeComparison(); return; }
        this.openComparison().catch(() => {});
      });
      get('compare-close').addEventListener('click', () => this.closeComparison());
      form.addEventListener('submit', event => {
        event.preventDefault();
        this.comparePeriods({ ...this._compareState, yearA: Number(get('compare-year-a').value),
          yearB: Number(get('compare-year-b').value) }).catch(() => {});
      });
      for (const [id, key] of [['compare-mode', 'mode'], ['compare-ratio', 'splitRatio'],
        ['compare-opacity-a', 'opacityA'], ['compare-opacity-b', 'opacityB']]) {
        get(id).addEventListener('input', () => {
          if (!this._compareState) return;
          this._compareState[key] = key === 'mode' ? get(id).value : Number(get(id).value);
          this._syncCompareViewport();
        });
      }
      for (const key of Object.keys(LAYERS)) {
        const checkbox = get(`compare-layer-${key}`);
        checkbox.addEventListener('change', () => {
          if (!this._compareState) return;
          this._compareState.layers[key] = checkbox.checked;
          this._syncCompareViewport();
        });
      }
      get('compare-reset').addEventListener('click', () => this.resetCamera());
      get('compare-share').addEventListener('click', async () => {
        if (!this._comparePair) return;
        const link = toQuery(this._compareState, location.href);
        get('compare-link').hidden = false; get('compare-link').value = link;
        get('compare-link').focus(); get('compare-link').select();
        try { await navigator.clipboard.writeText(link); this._compareStatus('分享链接已复制。'); }
        catch (_) { this._compareStatus('复制下方链接即可恢复对比状态。'); }
      });
      get('compare-export').addEventListener('click', () => {
        if (this._comparePair) download(JSON.stringify({ state: this._compareState, ...this._comparePair.result }, null, 2),
          'application/json', 'jiangshan-comparison.json');
      });
      get('compare-png').addEventListener('click', () => this._exportComparisonPng().catch(error => this._compareStatus(error.message)));
      get('compare-jump').addEventListener('click', () => {
        const year = this._compareSelectedYear;
        this.closeComparison();
        if (year !== undefined) this.jumpToYear(year);
      });
      panel.addEventListener('keydown', event => {
        event.stopPropagation();
        if (event.key === 'Escape') { event.preventDefault(); this.closeComparison(); }
      });
      const divider = get('compare-divider');
      const ratio = value => {
        if (!this._compareState) return;
        this._compareState.splitRatio = Math.max(0.1, Math.min(0.9, value));
        this._syncCompareViewport();
      };
      divider.addEventListener('keydown', event => {
        event.stopPropagation();
        const keys = { ArrowLeft: -0.02, ArrowRight: 0.02, PageDown: -0.1, PageUp: 0.1 };
        if (keys[event.key] !== undefined) { event.preventDefault(); ratio(this._compareState.splitRatio + keys[event.key]); }
        if (event.key === 'Home' || event.key === 'End') { event.preventDefault(); ratio(event.key === 'Home' ? 0.1 : 0.9); }
      });
      divider.addEventListener('pointerdown', event => { event.preventDefault(); divider.setPointerCapture(event.pointerId); });
      divider.addEventListener('pointermove', event => {
        if (!divider.hasPointerCapture(event.pointerId)) return;
        const rect = this.svg.getBoundingClientRect(); ratio((event.clientX - rect.left) / rect.width);
      });
      divider.addEventListener('pointerup', event => {
        if (divider.hasPointerCapture(event.pointerId)) divider.releasePointerCapture(event.pointerId);
      });
      // Explicit missing-data notice in the original layers menu as well as the new panel.
      if (!this.provinces.length) {
        for (const id of ['chk-provinces', 'chk-prov-names']) { const c = get(id); if (c) { c.checked = false; c.disabled = true; } }
        const notice = text('p', '现代省界数据未提供；此副本未打包该数据。', get('layers-popover'));
        notice.className = 'compare-data-notice';
      }
      // Reuse the controller's committed viewport, also when resized/reset via existing UI.
      this._compareObserver = new MutationObserver(() => this._syncCompareViewport());
      this._compareObserver.observe(this.svg, { attributes: true, attributeFilter: ['viewBox'] });
      this._compareResize = new ResizeObserver(() => this._syncCompareViewport());
      this._compareResize.observe(this.svg);
      this._comparison.loadEntities = async () => {
        if (!this._compareLineagePromise) this._compareLineagePromise = fetch('data/compare/feature_lineage.json')
          .then(response => { if (!response.ok) throw new Error('lineage unavailable'); return response.json(); })
          .then(data => { this._comparison.entities = Array.isArray(data.entities) ? data.entities : []; })
          .catch(() => { this._comparison.entities = []; });
        return this._compareLineagePromise;
      };
      try { const state = !root.AtlasWorkspace && fromQuery(this, location.search); if (state) this.comparePeriods(state).catch(() => {}); }
      catch (error) { panel.hidden = false; this._compareStatus(error.message); }
    }

    _compareStatus(message) { document.getElementById('compare-status').textContent = message; }

    openComparison() {
      const current = resolveYear(this, this.year);
      const next = (current.dynasty.phases || []).map(p => p.until).find(y => y > this.year && y <= this.maxYear) ||
        this.dynasties.find(d => d.fromYear > this.year)?.fromYear || this.year;
      return this.comparePeriods({ yearA: this.year, yearB: next });
    }

    async comparePeriods(input) {
      root.AtlasWorkspace?.activate('compare');
      this._initCompare();
      const modeToken = this._workspaceModeToken = (this._workspaceModeToken || 0) + 1;
      if (this._closeExperimentLab && !document.getElementById('experiment-panel').hidden) this._closeExperimentLab();
      const panel = document.getElementById('compare-panel');
      if (!this._compareSavedCamera) this._compareSavedCamera = { ...this.camera };
      if (this.playing) this.stopAutoplay();
      panel.hidden = false;
      document.getElementById('act-compare').setAttribute('aria-expanded', 'true');
      document.getElementById('compare-jump').hidden = true;
      this._comparePair = null;
      this._compareReady(false);
      document.getElementById('compare-summary').replaceChildren();
      panel.setAttribute('aria-busy', 'true');
      this._compareStatus('正在加载 A / B 快照…');
      try {
        const pair = await this._comparison.compare(input);
        if (!pair || modeToken !== this._workspaceModeToken) return null;
        this._compareState = pair.state; this._comparePair = pair;
        this._renderComparison(pair);
        this._fillCompareControls();
        this.svg.classList.add('atlas-comparing');
        document.getElementById('workspace-body').classList.add('has-atlas-comparison');
        const labels = document.getElementById('compare-map-labels'); labels.hidden = false;
        labels.textContent = `A · ${pair.a.dynasty.title} ${pair.a.year} 年　/　B · ${pair.b.dynasty.title} ${pair.b.year} 年`;
        this._syncCompareViewport();
        this._compareReady(true);
        this._compareStatus(`${pair.a.dynasty.title} ${pair.a.year} 年 ↔ ${pair.b.dynasty.title} ${pair.b.year} 年。${LIMITATIONS[0]}${pair.result.limitations.find(x => x.startsWith('现代年份')) || ''}`);
        panel.setAttribute('aria-busy', 'false');
        return pair.result;
      } catch (error) {
        this._compareStatus(error.message);
        panel.setAttribute('aria-busy', 'false');
        throw error;
      }
    }

    _compareReady(ready) {
      for (const id of ['compare-share', 'compare-export', 'compare-practice', 'compare-png', 'compare-mode', 'compare-ratio',
        'compare-opacity-a', 'compare-opacity-b']) document.getElementById(id).disabled = !ready;
      const divider = document.getElementById('compare-divider'); divider.hidden = !ready;
      if (!ready) {
        this.svg.classList.remove('atlas-comparing');
        document.getElementById('workspace-body').classList.remove('has-atlas-comparison');
        document.getElementById('compare-map-labels').hidden = true;
        for (const id of ['grp-compare-a', 'grp-compare-b']) { const group = document.getElementById(id); if (group) group.remove(); }
      }
    }

    _fillCompareControls() {
      const s = this._compareState, get = id => document.getElementById(id);
      for (const [id, key] of [['compare-year-a', 'yearA'], ['compare-year-b', 'yearB'], ['compare-mode', 'mode'],
        ['compare-ratio', 'splitRatio'], ['compare-opacity-a', 'opacityA'], ['compare-opacity-b', 'opacityB']]) get(id).value = s[key];
      for (const key of Object.keys(LAYERS)) get(`compare-layer-${key}`).checked = s.layers[key];
      get('compare-period-a').textContent = `A · ${this._comparePair.a.dynasty.title}`;
      get('compare-period-b').textContent = `B · ${this._comparePair.b.dynasty.title}`;
    }

    _renderComparison(pair) {
      const defs = this.svg.querySelector('defs'), rig = document.getElementById('camera-rig');
      for (const side of ['a', 'b']) {
        document.getElementById(`compare-clip-${side}`)?.remove();
        const clip = svg('clipPath', { id: `compare-clip-${side}`, clipPathUnits: 'userSpaceOnUse' }, defs);
        svg('rect', {}, clip);
        const group = svg('g', { id: `grp-compare-${side}`, 'data-snapshot': pair[side].snapshotKey }, rig);
        this._drawCompareSide(group, pair[side]);
      }
      const names = { added: '新增', removed: '消失', changed: '形态或名称变化', unchanged: '形态未变', uncertain: '实体关系待考' };
      const list = document.getElementById('compare-summary'); list.replaceChildren();
      for (const feature of pair.result.features) {
        text('li', `${feature.labelA || '—'} → ${feature.labelB || '—'}：${names[feature.status]}（${feature.confidence}）`, list);
      }
    }

    _drawCompareSide(parent, side) {
      const groups = {};
      for (const key of Object.keys(LAYERS)) groups[key] = svg('g', { 'data-compare-layer': key }, parent);
      const select = (node, label) => {
        svg('title', {}, node).textContent = `${side.year} 年 · ${label}`;
        node.addEventListener('click', event => {
          event.stopPropagation(); this._compareSelectedYear = side.year;
          this._compareStatus(`${side.dynasty.title} ${side.year} 年 · ${label}。当前资料未提供可核验出处；${LIMITATIONS[0]}`);
          document.getElementById('compare-jump').hidden = false;
        });
      };
      for (const p of side.snapshot.polities || []) {
        if (!p.shape || p.role === 'neighbor') continue;
        const node = svg('path', { d: this.projector.shapeToSvgPath(p.shape), fill: p.tint || side.dynasty.tint,
          stroke: p.tint || side.dynasty.tint, 'fill-opacity': 0.24, class: 'compare-polity',
          'data-title': p.title, 'vector-effect': 'non-scaling-stroke' }, groups.polities);
        select(node, p.title);
        if (p.anchor) {
          const [x, y] = this.projector.toScreen(...p.anchor);
          svg('text', { x, y, class: 'compare-caption', 'text-anchor': 'middle' }, groups.polities).textContent = p.title;
        }
      }
      for (const r of side.snapshot.regions || []) if (r.shape) {
        svg('path', { d: this.projector.shapeToSvgPath(r.shape), fill: 'none', stroke: '#6f6556',
          'stroke-width': 0.65, 'vector-effect': 'non-scaling-stroke' }, groups.regions);
      }
      // A tiny read-only adapter renders each year's existing hydro data into its own group.
      for (const prefecture of side.snapshot.prefectures || []) if (prefecture.shape) {
        svg('path', { d: this.projector.shapeToSvgPath(prefecture.shape), fill: 'none', stroke: '#8c604b',
          'stroke-width': 0.55, 'vector-effect': 'non-scaling-stroke', 'data-title': prefecture.title }, groups.prefectures);
      }
      const hydroAdapter = Object.create(this);
      for (const province of this.provinces || []) if (province.rings?.length) {
        svg('path', { d: this.projector.multiRingsToSvgPath(province.rings), fill: 'none', stroke: '#8c8174',
          'stroke-width': 0.6, 'stroke-dasharray': '3 3', 'vector-effect': 'non-scaling-stroke' }, groups.modernProvinces);
      }
      Object.assign(hydroAdapter, { year: side.year, grpRivers: groups.hydro, grpPaleoSea: null });
      hydroAdapter._buildTerrainRivers();
      const linePath = segments => segments.map(line => line.map((coord, i) => {
        const [x, y] = this.projector.toScreen(...coord); return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
      }).join('')).join('');
      for (const c of this.corridors || []) {
        if (c.span && (side.year < c.span[0] || side.year > c.span[1])) continue;
        const node = svg('path', { d: linePath(c.segments || []), fill: 'none', stroke: '#9c5937',
          'stroke-dasharray': '4 3', 'vector-effect': 'non-scaling-stroke' }, groups.corridors);
        select(node, this.corridorTitle(c));
      }
      for (const s of side.dynasty.settlements || []) {
        if ((s.appear !== undefined && side.year < s.appear) || (s.vanish !== undefined && side.year >= s.vanish)) continue;
        const [cx, cy] = this.projector.toScreen(...s.coord);
        const node = svg('circle', { cx, cy, r: 2, fill: '#5d554c', 'data-compare-point': 'city' }, groups.settlements);
        select(node, s.ancient);
      }
      // Only selected-year milestones are shown, not every event in the dynasty.
      for (const m of side.dynasty.milestones || []) if (m.year === side.year && m.coord) {
        const [cx, cy] = this.projector.toScreen(...m.coord);
        const node = svg('circle', { cx, cy, r: 3, fill: '#b5452f', 'data-compare-point': 'event' }, groups.milestones);
        select(node, m.headline);
      }
    }

    _syncCompareViewport() {
      const s = this._compareState;
      if (!s || !this._comparePair || !this.svg.classList.contains('atlas-comparing')) return;
      const cam = this.camera, ratio = s.mode === 'split' ? 0.5 : s.splitRatio;
      const viewport = this.svg.getBoundingClientRect();
      const screenWidth = viewport.width || 1000;
      // SVG can letterbox after a panel/layout resize. Clip at actual screen coordinates.
      const matrix = this.svg.getScreenCTM();
      const screenToMap = (x, y) => {
        if (!matrix) return { x: cam.x, y: cam.y };
        const point = this.svg.createSVGPoint(); point.x = x; point.y = y;
        return point.matrixTransform(matrix.inverse());
      };
      const origin = screenToMap(viewport.left, viewport.top);
      const end = screenToMap(viewport.right, viewport.bottom);
      const cut = origin.x + (end.x - origin.x) * ratio;
      for (const side of ['a', 'b']) {
        const group = document.getElementById(`grp-compare-${side}`);
        if (!group) continue;
        group.setAttribute('opacity', s.mode === 'overlay' ? (side === 'a' ? s.opacityA : s.opacityB) : 1);
        if (s.mode === 'overlay') group.removeAttribute('clip-path');
        else group.setAttribute('clip-path', `url(#compare-clip-${side})`);
        const rect = document.querySelector(`#compare-clip-${side} rect`);
        const x = side === 'a' ? origin.x : cut;
        const w = side === 'a' ? cut - origin.x : end.x - cut;
        for (const [k, v] of Object.entries({ x, y: origin.y, width: w, height: end.y - origin.y })) rect.setAttribute(k, v);
        for (const node of group.querySelectorAll('[data-compare-layer]')) node.style.display = s.layers[node.dataset.compareLayer] ? '' : 'none';
        for (const node of group.querySelectorAll('text')) node.style.fontSize = `${cam.w / screenWidth * 12}px`;
        for (const node of group.querySelectorAll('[data-compare-point]')) node.setAttribute('r', cam.w / screenWidth * (node.dataset.comparePoint === 'city' ? 3 : 5));
      }
      const divider = document.getElementById('compare-divider');
      divider.hidden = s.mode !== 'swipe';
      divider.style.left = `${ratio * 100}%`;
      divider.setAttribute('aria-valuenow', Math.round(ratio * 100));
      document.getElementById('compare-ratio').value = s.splitRatio;
      document.getElementById('compare-ratio-value').textContent = `${Math.round(s.splitRatio * 100)}%`;
      document.getElementById('compare-swipe-controls').hidden = s.mode !== 'swipe';
      document.getElementById('compare-overlay-controls').hidden = s.mode !== 'overlay';
    }

    closeComparison() {
      this._comparison.cancel(); this._comparePair = null;
      if (this._compareState) this._compareState.enabled = false;
      this._compareReady(false);
      for (const side of ['a', 'b']) document.getElementById(`compare-clip-${side}`)?.remove();
      document.getElementById('compare-panel').hidden = true;
      const button = document.getElementById('act-compare'); button.setAttribute('aria-expanded', 'false'); button.focus();
      if (this._compareSavedCamera) { this.camera = this._compareSavedCamera; this._compareSavedCamera = null; this._applyCamera(true); }
      // Remove only comparison parameters; retain existing place/person/year deep links.
      const url = new URL(location.href);
      for (const key of ['compare', 'yearA', 'yearB', 'mode', 'splitRatio', 'opacityA', 'opacityB', 'compareLayers']) url.searchParams.delete(key);
      if (url.href !== location.href) history.replaceState(null, '', url.href);
    }

    async _exportComparisonPng() {
      if (!this._comparePair) return;
      const { yearA, yearB } = this._compareState;
      const { dynastyA, dynastyB } = this._comparePair.result;
      const clone = this.svg.cloneNode(true);
      clone.querySelectorAll('image, script, foreignObject').forEach(n => n.remove());
      // Export the two authored groups and definitions; the full terrain uses external bitmap assets.
      for (const node of Array.from(clone.querySelector('#camera-rig').children)) {
        if (!['grp-compare-a', 'grp-compare-b'].includes(node.id)) node.remove();
      }
      clone.querySelector('#ocean-bg')?.setAttribute('fill', '#f3eee4');
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      clone.setAttribute('width', '1400'); clone.setAttribute('height', '900');
      const defsStyle = svg('style', {}, clone.querySelector('defs'));
      defsStyle.textContent = '.hydro-river{fill:none;stroke:#748f97;stroke-width:1}.hydro-river-casing{fill:none;stroke:#f3eee4;stroke-width:2}.hydro-lake{fill:#d6e0de}.compare-caption{fill:#2b2622}.compare-polity{stroke-width:1}';
      const source = new XMLSerializer().serializeToString(clone);
      const image = new Image();
      const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml' }));
      try {
        await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = () => reject(new Error('图片导出失败，请使用 JSON 对比说明。')); image.src = url; });
        const canvas = document.createElement('canvas'); canvas.width = 1400; canvas.height = 980;
        const ctx = canvas.getContext('2d'); ctx.fillStyle = '#f3eee4'; ctx.fillRect(0, 0, 1400, 980);
        ctx.drawImage(image, 0, 0, 1400, 900); ctx.fillStyle = '#2b2622'; ctx.font = '20px sans-serif';
        ctx.fillText(`${dynastyA} ${yearA} ↔ ${dynastyB} ${yearB}`, 24, 930);
        ctx.fillText(LIMITATIONS[0], 24, 960);
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw new Error('PNG 编码失败。');
        download(blob, 'image/png', 'jiangshan-comparison.png');
      } finally { URL.revokeObjectURL(url); }
    }
  }

  const api = { resolveYear, normalizeState, summarize, ComparisonSession, toQuery, fromQuery, LIMITATIONS, limitationsFor };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (!root) return;
  root.AtlasCompare = api;
  const install = Controller => Controller._extendPrototype(AtlasCompareMixin);
  if (root.HistoricalAtlasController) install(root.HistoricalAtlasController);
  else (root.__ATLAS_MIXINS = root.__ATLAS_MIXINS || []).push(install);
  const boot = () => {
    if (!root.atlasApp || !root.atlasAPI) return;
    if (root.ATLAS_COMPARE_ENABLED === false) { document.getElementById('act-compare').hidden = true; return; }
    root.atlasApp._initCompare();
    root.atlasAPI.comparePeriods = opts => root.atlasApp.comparePeriods(opts);
  };
  if (document.readyState === 'loading') root.addEventListener('DOMContentLoaded', boot); else boot();
})(typeof window === 'undefined' ? null : window);
