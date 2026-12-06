/* Shared learning workspace: lazy modules and latest-intent routing. GPL-3.0. */
(function () {
  'use strict';
  const get = id => document.getElementById(id), pending = new Map();
  let intent = 0;
  const definitions = {
    lessons: [['assets/poetry/core.js', 'vTutorPoetryCore', 'AtlasPoetryCore'], ['assets/poetry/templates.js', 'vTutorPoetry', 'AtlasPoetryTemplates']],
    tutor: [['js/atlas_domain.js', 'vTutorDomain', 'AtlasDomain'], ['js/atlas_tutor_core.js', 'vTutorCore', 'AtlasTutorCore'], ['js/atlas_tutor.js', 'vTutor', 'AtlasTutorUIReady']],
    compare: [['js/atlas_compare.js', 'vCompare', 'AtlasCompare']],
    poetry: [['assets/poetry/panel.css', 'vPoetryCss', null], ['assets/poetry/panel.js', 'vPoetryPanel', 'AtlasPoetryUI']],
    learning: [['css/learning.css', 'vLearningCss', null], ['js/atlas_learning.js', 'vLearning', 'AtlasLearning']]
  };
  function load([file, key, globalName]) {
    const css = file.endsWith('.css'), styleId = key === 'vPoetryCss' ? 'poetry-style' : 'learning-style';
    if (css ? get(styleId)?.sheet : window[globalName]) return Promise.resolve();
    if (!pending.has(file)) pending.set(file, new Promise((resolve, reject) => {
      const script = document.createElement(css ? 'link' : 'script'), hash = get('atlas-app-script').dataset[key];
      if (css) { script.id = styleId; script.rel = 'stylesheet'; }
      script[css ? 'href' : 'src'] = `${file}${hash ? '?v=' + hash : ''}`;
      const fail = () => { pending.delete(file); script.remove(); reject(new Error('学习模块加载失败，请重试并检查本地服务。')); };
      script.onload = () => css || window[globalName] ? resolve() : fail();
      script.onerror = fail; document.head.appendChild(script);
    }));
    return pending.get(file);
  }
  async function ensure(feature) {
    if (!definitions[feature]) throw new Error('未提供此学习模块。');
    if (feature === 'poetry') {
      await ensure('lessons');
    }
    for (const file of definitions[feature]) await load(file);
    if (handlers[feature]) get(`act-${feature}`).removeEventListener('click', handlers[feature]);
    if (feature === 'tutor') get('tutor-close').removeEventListener('click', closeTutor);
    if (feature === 'compare') get('compare-close').removeEventListener('click', closeCompareLoading);
  }
  function activate(feature) {
    const token = ++intent;
    const app = window.atlasApp;
    if (app) app._workspaceModeToken = (app._workspaceModeToken || 0) + 1;
    if (feature !== 'compare' && !get('compare-panel').hidden && !app?._comparePair) {
      if (app?._comparison) app.closeComparison();
      else { get('compare-panel').hidden = true; get('act-compare').setAttribute('aria-expanded', 'false'); }
    }
    if (feature !== 'poetry') window.AtlasPoetryUI?.close({ focus: false });
    if (feature !== 'learning') window.AtlasLearning?.close({ focus: false });
    get('viewport-frame').classList.toggle('has-learning-open', feature === 'learning');
    if (feature !== 'tutor' && !get('tutor-panel').hidden) {
      if (window.AtlasTutorUIReady) window.atlasApp._closeTutor(); else closeTutor(false);
    }
    get('viewport-frame').classList.toggle('has-poetry-open', feature === 'poetry');
    get('workspace-status').textContent = '';
    return token;
  }
  async function run(feature, action) {
    const token = activate(feature), trigger = get(`act-${feature}`);
    trigger?.setAttribute('aria-busy', 'true');
    try {
      await ensure(feature);
      if (token !== intent) return null;
      return await action();
    } catch (error) {
      if (token === intent) {
        get('tutor-status').textContent = error.message; get('workspace-status').textContent = `${error.message} 再点一次入口可重试。`;
        if (feature === 'learning' && !window.AtlasLearning) get('viewport-frame').classList.remove('has-learning-open');
      }
      throw error;
    } finally { trigger?.removeAttribute('aria-busy'); }
  }
  function closeTutor(cancel = true) {
    if (cancel) ++intent;
    get('tutor-panel').hidden = true; get('viewport-frame').classList.remove('has-tutor-open');
    get('act-tutor').setAttribute('aria-expanded', 'false');
  }
  function closeCompareLoading() {
    ++intent; get('compare-panel').hidden = true; get('act-compare').setAttribute('aria-expanded', 'false');
  }
  const handlers = {
    tutor: () => {
      get('tutor-panel').hidden = false; get('tutor-status').textContent = '正在加载导师模块…';
      void run('tutor', () => window.atlasApp._openTutor()).catch(() => {});
    },
    compare: () => {
      if (!get('compare-panel').hidden) { closeCompareLoading(); return; }
      get('compare-panel').hidden = false; get('act-compare').setAttribute('aria-expanded', 'true');
      get('compare-status').textContent = '正在加载对比模块…';
      void run('compare', () => window.atlasApp.openComparison()).catch(() => {});
    },
    poetry: () => void run('poetry', () => window.AtlasPoetryUI.open()).catch(() => {}),
    learning: () => void run('learning', () => window.AtlasLearning.open()).catch(() => {})
  };
  window.AtlasWorkspace = { ensure, activate,
    practice: kind => run('learning', () => window.AtlasLearning.openTask(kind)),
    recordPractice: task => ensure('learning').then(() => window.AtlasLearning.recordTask(task)) };
  window.addEventListener('DOMContentLoaded', () => {
    if (!window.atlasAPI) return;
    for (const [name, handler] of Object.entries(handlers)) get(`act-${name}`).addEventListener('click', handler);
    get('tutor-close').addEventListener('click', closeTutor);
    get('compare-close').addEventListener('click', closeCompareLoading);
    window.atlasAPI.askTutor = input => run('tutor', () => window.atlasApp.askTutor(input));
    window.atlasAPI.comparePeriods = input => run('compare', () => window.atlasApp.comparePeriods(input));
    window.atlasAPI.openPoetry = options => run('poetry', () => window.AtlasPoetryUI.open(options));
    window.atlasAPI.openLearning = () => run('learning', () => window.AtlasLearning.open());
    window.atlasAPI.getLearningSummary = () => ensure('learning').then(() => window.AtlasLearning.summary());
    const params = new URLSearchParams(location.search);
    if (params.has('poetry')) void window.atlasAPI.openPoetry({ template: params.get('poetry') }).catch(() => {});
    else if (params.get('compare') === '1') void run('compare', () => {
      const state = window.AtlasCompare.fromQuery(window.atlasApp, location.search);
      return state ? window.atlasApp.comparePeriods(state) : null;
    }).catch(() => {});
  });
})();
