/* Anonymous local practice records and explicit feedback. GPL-3.0. */
(function (root) {
  'use strict';
  const KEY = 'jiangshan.learning.v1';
  const LABELS = { period_recognition: '历史时期辨析', place_location: '地理定位', spatial_reasoning: '时空关系',
    evidence_use: '证据使用', variable_reasoning: '变量推理', argumentation: '论证表达' };
  const IDS = Object.keys(LABELS), KINDS = ['compare', 'experiment', 'tutor', 'poetry'];
  const NAMES = { compare: '时空对比', experiment: '丝路实验', tutor: '导师查证', poetry: '诗词练习' };
  const copy = value => JSON.parse(JSON.stringify(value));
  function initial() {
    return { schemaVersion: 1, learnerKey: 'local-anonymous', skills: Object.fromEntries(IDS.map(id => [id,
      { mastery: null, attempts: 0, scoreTotal: 0 }])), totalTasks: 0, recentTasks: [], updatedAt: null };
  }
  function validate(value) {
    const fail = () => { throw new Error('学习记录格式无效。'); };
    if (!value || value.schemaVersion !== 1 || value.learnerKey !== 'local-anonymous' ||
      Object.keys(value).sort().join() !== 'learnerKey,recentTasks,schemaVersion,skills,totalTasks,updatedAt' ||
      !value.skills || Object.keys(value.skills).sort().join() !== IDS.slice().sort().join() ||
      !Number.isSafeInteger(value.totalTasks) || value.totalTasks < 0 || value.totalTasks > 1000000 ||
      !Array.isArray(value.recentTasks) || value.recentTasks.length > 30 || value.totalTasks < value.recentTasks.length ||
      !(value.updatedAt === null || typeof value.updatedAt === 'string' && value.updatedAt.length <= 40 && Number.isFinite(Date.parse(value.updatedAt)))) fail();
    for (const id of IDS) {
      const s = value.skills[id];
      if (!s || Object.keys(s).sort().join() !== 'attempts,mastery,scoreTotal' || !Number.isSafeInteger(s.attempts) ||
        s.attempts < 0 || s.attempts > value.totalTasks || !Number.isFinite(s.scoreTotal) || s.scoreTotal < 0 || s.scoreTotal > s.attempts ||
        (s.attempts === 0 ? s.mastery !== null : !Number.isFinite(s.mastery) || Math.abs(s.mastery - (2 + s.scoreTotal) / (4 + s.attempts)) > 1e-9)) fail();
    }
    const seen = new Set();
    for (const task of value.recentTasks) {
      if (!task || Object.keys(task).sort().join() !== 'id,kind,score,skills,time' || !/^[a-zA-Z0-9:_-]{1,96}$/.test(task.id) ||
        seen.has(task.id) || !KINDS.includes(task.kind) || !Number.isFinite(task.score) || task.score < 0 || task.score > 1 ||
        !Array.isArray(task.skills) || !task.skills.length || task.skills.length > 6 || new Set(task.skills).size !== task.skills.length ||
        task.skills.some(id => !IDS.includes(id)) || typeof task.time !== 'string' || task.time.length > 40 || !Number.isFinite(Date.parse(task.time))) fail();
      seen.add(task.id);
    }
    return copy(value);
  }
  function createStore({ storage = null, now = () => new Date().toISOString() } = {}) {
    let state = initial(), status = storage ? 'persisted' : 'memory';
    function reload() {
      if (!storage) return;
      try {
        const raw = storage.getItem(KEY);
        if (raw && raw.length > 98304) throw new Error('oversized');
        state = raw ? validate(JSON.parse(raw)) : initial();
      } catch (_) { state = initial(); status = 'recovered'; }
    }
    reload();
    return {
      get: () => copy(state), status: () => status, reload,
      record(task) {
        if (!task || Object.keys(task).some(k => !['id', 'kind', 'results'].includes(k)) ||
          !/^[a-zA-Z0-9:_-]{1,96}$/.test(task.id) || !KINDS.includes(task.kind) || !Array.isArray(task.results) || !task.results.length || task.results.length > 12) throw new Error('练习记录无效。');
        for (const r of task.results) if (!r || Object.keys(r).sort().join() !== 'score,skill' || !IDS.includes(r.skill) || !Number.isFinite(r.score) || r.score < 0 || r.score > 1) throw new Error('练习分数无效。');
        if (status === 'persisted') reload();
        if (state.recentTasks.some(t => t.id === task.id)) return { recorded: false, persisted: status === 'persisted' };
        if (state.totalTasks >= 1000000) throw new Error('请先导出并清空已有学习记录。');
        const next = copy(state), skills = [...new Set(task.results.map(r => r.skill))], time = now();
        for (const id of skills) {
          const rows = task.results.filter(r => r.skill === id), s = next.skills[id];
          s.attempts++; s.scoreTotal += rows.reduce((sum, r) => sum + r.score, 0) / rows.length;
          s.mastery = (2 + s.scoreTotal) / (4 + s.attempts);
        }
        next.totalTasks++; next.updatedAt = time;
        next.recentTasks.push({ id: task.id, kind: task.kind, skills, score: task.results.reduce((sum, r) => sum + r.score, 0) / task.results.length, time });
        next.recentTasks = next.recentTasks.slice(-30); state = validate(next);
        try { if (!storage) throw new Error('no storage'); storage.setItem(KEY, JSON.stringify(state)); status = 'persisted'; }
        catch (_) { status = 'memory'; }
        return { recorded: true, persisted: status === 'persisted' };
      },
      clear() { try { storage?.removeItem(KEY); status = storage ? 'persisted' : 'memory'; } catch (_) { status = 'clear-failed'; } state = initial(); return copy(state); },
      summary() { return { skills: IDS.filter(id => state.skills[id].attempts > 0).map(id => ({ id, mastery: state.skills[id].mastery })) }; }
    };
  }
  const question = (prompt, choices, answer, skills, explanation) => ({ prompt, choices, answer, skills, explanation });
  function taskSpec(kind) {
    const q = {
      compare: [question('开始比较两幅历史地图时，首先核对什么？', ['两侧年份和各自对应的历史时期', '只看颜色，忽略年份'], 0, ['period_recognition'], '同一名称在不同年代可能指向不同实体，先核对两侧年份与时期。'),
        question('这份示意性边界对比支持哪种结论？', ['可以直接报告精确面积增减', '可以描述变化线索，精确边界仍需查证'], 1, ['spatial_reasoning', 'evidence_use'], '当前图层用于观察变化线索，不能据此给出测绘级面积结论。')],
      experiment: [question('检验安全风险对排序的影响，应怎样操作？', ['同时改变全部权重', '保持其他条件不变，再比较风险变量及成本贡献'], 1, ['variable_reasoning'], '单独改变变量并对照同版本基准，才能解释这次模型变化。'),
        question('怎样解释三条丝路廊道的成本排序？', ['结合参数、贡献与假设，并说明路线起终点不同', '把排名直接当成史实中的最佳出行建议'], 0, ['argumentation', 'evidence_use'], '廊道起终点不同，难度与风险为教学假设；解释应回到参数和模型输出。')],
      tutor: [question('用古地名定位前，哪一步更稳妥？', ['同名就视为同一地点', '核对年份、实体和古今名称后再定位'], 1, ['place_location'], '同名和相近位置不证明是同一历史实体，要结合年份与已有资料查证。'),
        question('项目已关联一本书和卷次，意味着什么？', ['可沿引用核对原文，尚不等于每个结论已验证', '导师回答中的全部结论都已证实'], 0, ['evidence_use', 'argumentation'], '来源关联提供查证入口；资料不足处仍应保留不确定性。')]
    };
    if (!q[kind]) throw new Error('没有对应的探究方法练习。');
    return copy(q[kind]);
  }
  function assess(kind, answers) {
    const spec = taskSpec(kind);
    if (!Array.isArray(answers) || answers.length !== spec.length || answers.some((a, i) => !Number.isInteger(a) || a < 0 || a >= spec[i].choices.length)) throw new Error('请完成每道题的选择。');
    return spec.flatMap((q, i) => q.skills.map(skill => ({ skill, score: answers[i] === q.answer ? 1 : 0 })));
  }
  function recommend(state) {
    const ordered = IDS.slice().sort((a, b) => (state.skills[a].attempts ? state.skills[a].mastery : -1) - (state.skills[b].attempts ? state.skills[b].mastery : -1));
    const id = ordered[0], kind = ['period_recognition', 'spatial_reasoning'].includes(id) ? 'compare' : id === 'variable_reasoning' ? 'experiment' : 'tutor';
    return { skill: id, kind, title: `继续练习${LABELS[id]}：${NAMES[kind]}` };
  }
  const api = { KEY, IDS, LABELS, initial, validate, createStore, taskSpec, assess, recommend };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (!root) return;
  let storage; try { storage = root.localStorage; } catch (_) {}
  const store = createStore({ storage }), get = id => document.getElementById(id);
  function el(tag, text, parent) { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; if (parent) parent.appendChild(n); return n; }
  function button(text, parent, action) { const b = el('button', text, parent); b.type = 'button'; b.addEventListener('click', action); return b; }
  function render() {
    const state = store.get(), body = get('learning-body'); body.replaceChildren();
    el('p', `已完成 ${state.totalTasks} 次练习。仅保存在此浏览器；不保存原文、回答、姓名或位置。`, body);
    el('p', store.status() === 'clear-failed' ? '本页记录已清空，但浏览器拒绝删除已存记录；请在浏览器站点设置中清除。' : store.status() === 'memory' ? '浏览器未允许保存，本次记录仅在当前页面保留，可导出。' : store.status() === 'recovered' ? '原学习记录无法读取，已恢复为空记录；其他模块记录保留。' : '练习表现按渐进规则更新，不代表能力测评。', body).setAttribute('role', 'status');
    const list = el('ul', undefined, body); list.className = 'learning-skills';
    for (const id of IDS) {
      const row = el('li', undefined, list), s = state.skills[id]; el('strong', LABELS[id], row);
      el('span', s.attempts ? `${Math.round(s.mastery * 100)}% · ${s.attempts} 次` : '尚无记录', row);
      if (s.attempts) { const meter = el('progress', undefined, row); meter.max = 1; meter.value = s.mastery; meter.setAttribute('aria-label', LABELS[id] + '练习表现'); }
    }
    const recommendation = recommend(state);
    button(recommendation.title, body, () => openTask(recommendation.kind));
    const details = el('details', undefined, body); el('summary', '分数如何计算', details);
    el('p', '每个技能使用 (已得分 + 2) ÷ (练习次数 + 4)。一次答错只带来有限变化；未练习的技能不显示分数。诗词记录本轮每题首次作答，探究练习记录整组首次提交。', details);
    const history = el('details', undefined, body); el('summary', '最近 30 次练习', history);
    const rows = el('ol', undefined, history);
    for (const item of state.recentTasks.slice().reverse()) el('li', `${NAMES[item.kind]} · ${Math.round(item.score * 100)}% · ${new Date(item.time).toLocaleString()}`, rows);
  }
  function show() {
    root.AtlasWorkspace?.activate('learning'); get('learning-panel').hidden = false;
    get('viewport-frame').classList.add('has-learning-open'); get('act-learning').setAttribute('aria-expanded', 'true'); render(); get('learning-title').focus();
  }
  function close({ focus = true } = {}) {
    get('learning-panel').hidden = true; get('viewport-frame').classList.remove('has-learning-open');
    get('act-learning').setAttribute('aria-expanded', 'false'); if (focus) get('act-learning').focus();
  }
  function openTask(kind) {
    const spec = taskSpec(kind); show(); const body = get('learning-body');
    const form = el('form', undefined, body); form.id = 'learning-task';
    el('h3', NAMES[kind] + ' · 探究方法练习', form); el('p', '选择更有依据的做法。提交后记录本组练习表现，可对照解释复盘。', form);
    for (const [i, q] of spec.entries()) {
      const field = el('fieldset', undefined, form); el('legend', q.prompt, field);
      for (const [j, choice] of q.choices.entries()) {
        const label = el('label', undefined, field), input = el('input', undefined, label);
        input.type = 'radio'; input.name = `learning-q-${i}`; input.value = String(j); input.required = true; el('span', choice, label);
      }
    }
    const submit = el('button', '提交并记录', form); submit.type = 'submit'; submit.id = 'learning-submit';
    const id = root.crypto?.randomUUID?.() || `practice-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    form.addEventListener('submit', e => {
      e.preventDefault(); if (submit.disabled) return;
      const answers = spec.map((_, i) => Number(form.elements[`learning-q-${i}`].value));
      const result = api.recordTask({ id, kind, results: assess(kind, answers) }); submit.disabled = true; submit.textContent = '本组已记录';
      const feedback = el('div', undefined, form); feedback.id = 'learning-feedback'; feedback.setAttribute('role', 'status');
      spec.forEach((q, i) => el('p', `${answers[i] === q.answer ? '判断正确' : '可以这样改进'}：${q.explanation}`, feedback));
      el('p', result.persisted ? '已保存本机学习记录。' : '本次仅在内存保留，可导出记录。', feedback);
      button('查看更新后的学习记录', feedback, show);
      feedback.tabIndex = -1; feedback.focus();
    });
    form.scrollIntoView({ block: 'start' });
    form.querySelector('input').focus({ preventScroll: true });
  }
  api.recordTask = task => { const result = store.record(task); if (!get('learning-panel').hidden && !get('learning-task')) render(); return result; };
  api.getState = () => store.get(); api.summary = () => store.summary(); api.open = show; api.close = close; api.openTask = openTask;
  root.AtlasLearning = api;
  get('learning-close').addEventListener('click', () => close());
  get('act-learning').addEventListener('click', () => get('learning-panel').hidden ? show() : close());
  get('learning-panel').addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  get('learning-export').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(store.get(), null, 2)], { type: 'application/json' }));
    const a = el('a'); a.href = url; a.download = 'jiangshan-learning.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  get('learning-clear').addEventListener('click', () => { get('learning-clear-confirm').hidden = false; get('learning-clear-yes').focus(); });
  get('learning-clear-no').addEventListener('click', () => { get('learning-clear-confirm').hidden = true; get('learning-clear').focus(); });
  get('learning-clear-yes').addEventListener('click', () => { store.clear(); get('learning-clear-confirm').hidden = true; render(); get('learning-clear').focus(); });
  root.addEventListener('storage', e => { if (e.key === KEY || e.key === null) { store.reload(); if (!get('learning-panel').hidden && !get('learning-task')) render(); } });
})(typeof window === 'undefined' ? null : window);
