'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createAppServer } = require('../../server/app.cjs');
const { createPoetryServer, modelSettings } = require('../../server/poetry.cjs');
const { stageStatic } = require('../stage_static.cjs');
const { defaultAcademicSource } = require('../build_local_academic.cjs');
const { appFingerprint, ensureAcademic } = require('../local_app.cjs');
const ROOT = path.resolve(__dirname, '../..');
async function hosted(server, work) {
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try { await work(`http://127.0.0.1:${server.address().port}`); }
  finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}
test('one application serves every feature, public version metadata, tutor and poetry endpoints without a model', async () => {
  await hosted(createAppServer({ poetryConfig: null, serveStatic: true, researchEnabled: false }), async base => {
    const html = await fetch(base).then(r => r.text());
    for (const id of ['act-compare', 'act-experiments', 'act-tutor', 'act-poetry']) assert.equal(html.split(`id="${id}"`).length - 1, 1);
    assert.match(html, /atlas_workspace_boot/); assert(!/<script[^>]+src="js\/atlas_compare/.test(html));
    const health = await fetch(base + '/api/app/health').then(r => r.json());
    assert.deepEqual(health.features, ['map', 'compare', 'experiments', 'tutor', 'poetry', 'learning']); assert.equal(health.version, '2.2.0');
    assert.equal((await fetch(base + '/api/poetry').then(r => r.json())).configured, false);
    assert.equal((await fetch(base + '/api/ai/health')).status, 200);
    // The tutor is API-only: without a configured model it refuses with a setup error instead of answering from rules.
    const refused = await fetch(base + '/api/ai/tutor', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '青春是什么意思？', context: { year: 763 }, research: { enabled: false } }) });
    assert.equal(refused.status, 400);
    assert.match((await refused.json()).error.message, /尚未配置模型/);
    assert.equal((await fetch(base + '/app-release.json')).status, 200);
    assert.equal((await fetch(base + '/server/ai/.env')).status, 404);
  });
});
test('API-only deployment does not require a static home page or expose static server sources', async () => {
  const shared = modelSettings({ AI_PROVIDER: 'openai-compatible', AI_MODEL: 'fixture-shared', AI_API_KEY: 'fixture-key', AI_API_BASE_URL: 'http://127.0.0.1:9900/v1' });
  assert.equal(shared.url, 'http://127.0.0.1:9900/v1/chat/completions'); assert.equal(shared.model, 'fixture-shared');
  assert.equal(shared.ollama, false); assert.equal(modelSettings({ AI_MODEL: 'incomplete' }), null);
  await hosted(createAppServer({ poetryConfig: null, serveStatic: false }), async base => {
    assert.equal((await fetch(base)).status, 404);
    assert.equal((await fetch(base + '/api/app/health')).status, 200);
    assert.equal((await fetch(base + '/api/poetry')).status, 200);
    assert.equal((await fetch(base + '/server/app.cjs')).status, 404);
  });
});
test('poetry model timeout is bounded even when the supplier ignores cancellation', async () => {
  await hosted(createPoetryServer({ config: { url: 'http://127.0.0.1/fixture', model: 'fixture', ollama: true, timeout: 40 },
    tutorConfig: { researchEnabled: false }, fetchImpl: () => new Promise(() => {}) }), async base => {
    const started = Date.now();
    const response = await fetch(base + '/api/poetry', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '联调原文', text: '床前明月光，疑是地上霜。' }) });
    assert.equal(response.status, 504); assert(Date.now() - started < 1000);
  });
});
function smallRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jiangshan-local-app-contract-'));
  fs.writeFileSync(path.join(root, 'index.html'), 'fixture'); fs.writeFileSync(path.join(root, 'app-release.json'), '{}');
  for (const rel of ['assets', 'css', 'js', 'server', 'scripts', 'data/experiments', 'data/compare', 'data/sources']) fs.mkdirSync(path.join(root, rel), { recursive: true });
  fs.writeFileSync(path.join(root, 'data/dataset-profile.json'), '{}');
  return root;
}
test('application stamps detect actual code changes while unknown local directories remain untouched', () => {
  const root = smallRoot(), before = appFingerprint(root);
  fs.writeFileSync(path.join(root, 'js', 'fixture.js'), '// fixture change'); assert.notEqual(appFingerprint(root), before);
  const academic = path.join(root, '_academic'); fs.mkdirSync(academic); fs.writeFileSync(path.join(academic, 'keep.txt'), 'user file');
  assert.throws(() => ensureAcademic({ root }), /不是已识别/); assert.equal(fs.readFileSync(path.join(academic, 'keep.txt'), 'utf8'), 'user file');
});
test('academic application refresh backs up old output, preserves data and local configuration, then becomes a no-op', {
  skip: !fs.existsSync(path.join(defaultAcademicSource(), 'data/atlas/prefecture_baseline.json')) && 'Restricted academic source is not distributed in public CI'
}, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jiangshan-local-app-update-'));
  stageStatic({ outDir: root });
  fs.copyFileSync(path.join(ROOT, 'data/dataset-profile.json'), path.join(root, 'data/dataset-profile.json'));
  for (const rel of ['server', 'scripts', 'skills']) fs.cpSync(path.join(ROOT, rel), path.join(root, rel), { recursive: true,
    filter: file => !file.split(path.sep).some(n => n === 'node_modules' || n === '__pycache__' || n.startsWith('.env')) });
  for (const file of ['README.md', 'README_ZH.md', 'README_ZH_HANT.md', 'README_JA.md', 'CONTRIBUTING.md', 'CONTRIBUTING_ZH.md']) fs.copyFileSync(path.join(ROOT, file), path.join(root, file));
  const first = ensureAcademic({ root }); assert.equal(first.updated, true);
  assert.equal(ensureAcademic({ root }).updated, false);
  const source = path.join(first.outDir, 'data/atlas/index.json'), bytes = fs.readFileSync(source);
  const config = path.join(first.outDir, 'server/ai/.env'); fs.writeFileSync(config, 'FIXTURE_CONFIG=preserved\n');
  fs.appendFileSync(path.join(root, 'css/tutor.css'), '\n/* test code refresh */\n');
  const next = ensureAcademic({ root }); assert.equal(next.updated, true); assert(next.backup);
  assert(fs.existsSync(path.join(next.backup, 'academic-build.json')));
  assert.deepEqual(fs.readFileSync(source), bytes); assert.equal(fs.readFileSync(config, 'utf8'), 'FIXTURE_CONFIG=preserved\n');
  assert(fs.existsSync(path.join(next.outDir, 'server/app.cjs'))); assert.equal(ensureAcademic({ root }).updated, false);
});
