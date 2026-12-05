/* Tiny lazy entry: opening the optional tutor must not inflate map first paint. */
(function () {
  'use strict';
  let pending = null, generation = 0;
  function load(file, hashKey, globalName) {
    if (window[globalName]) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const hash = document.getElementById('atlas-app-script').dataset[hashKey];
      script.src = `js/${file}.js${hash ? '?v=' + hash : ''}`;
      script.onload = resolve;
      script.onerror = () => { script.remove(); reject(new Error('导师模块加载失败，请检查静态服务后重试。')); };
      document.head.appendChild(script);
    });
  }
  async function ensure() {
    if (!pending) pending = load('atlas_domain', 'vTutorDomain', 'AtlasDomain')
      .then(() => load('atlas_tutor_core', 'vTutorCore', 'AtlasTutorCore'))
      .then(() => load('atlas_tutor', 'vTutor', 'AtlasTutorUIReady'))
      .then(() => {
        document.getElementById('act-tutor').removeEventListener('click', open);
        document.getElementById('tutor-close').removeEventListener('click', close);
      }).catch(error => { pending = null; throw error; });
    return pending;
  }
  function close() {
    generation++; document.getElementById('tutor-panel').hidden = true;
    document.getElementById('viewport-frame').classList.remove('has-tutor-open');
    document.getElementById('act-tutor').setAttribute('aria-expanded', 'false');
  }
  async function open() {
    const token = ++generation;
    document.getElementById('tutor-panel').hidden = false;
    document.getElementById('viewport-frame').classList.add('has-tutor-open');
    document.getElementById('tutor-status').textContent = '正在加载导师模块…';
    document.getElementById('act-tutor').setAttribute('aria-expanded', 'true');
    try { await ensure(); if (token === generation) window.atlasApp._openTutor(); }
    catch (error) { if (token === generation) document.getElementById('tutor-status').textContent = error.message; }
  }
  window.addEventListener('DOMContentLoaded', () => {
    if (!window.atlasAPI) return;
    document.getElementById('act-tutor').addEventListener('click', open);
    document.getElementById('tutor-close').addEventListener('click', close);
    window.atlasAPI.askTutor = async input => { const token = ++generation; await ensure(); return token === generation ? window.atlasApp.askTutor(input) : null; };
  });
})();
