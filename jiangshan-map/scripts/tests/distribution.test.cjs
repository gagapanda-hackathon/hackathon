'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { assertPublicDistribution } = require('../check_distribution.cjs');
const { buildAcademic, defaultAcademicSource } = require('../build_local_academic.cjs');
const { stageStatic } = require('../stage_static.cjs');
const { assertLocalBinding } = require('../../server/ai/tutor_gateway.cjs');
const Compare = require('../../js/atlas_compare');
const { AtlasDomainService } = require('../../server/atlas_domain.cjs');
const ROOT = path.resolve(__dirname, '../..');
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jiangshan-distribution-'));
test('public geometry and matching sources satisfy the publication check', () => {
  assert.equal(assertPublicDistribution(ROOT).distribution, 'public');
});
test('renaming a private runtime public cannot bypass the geometry check', () => {
  const root = temp(); fs.mkdirSync(path.join(root, 'data')); fs.mkdirSync(path.join(root, 'js'));
  fs.copyFileSync(path.join(ROOT, 'data/dataset-profile.json'), path.join(root, 'data/dataset-profile.json'));
  fs.writeFileSync(path.join(root, 'js/atlas_snapshots.js'), 'window.ATLAS_SNAPSHOTS={s_test:{prefectures:[{title:"restricted"}]}};');
  assert.throws(() => assertPublicDistribution(root), /historical prefecture geometry found/);
});
test('local academic gateway accepts only loopback hosts', () => {
  for (const host of ['127.0.0.1', '::1', 'localhost']) assert.doesNotThrow(() => assertLocalBinding({ distribution: 'local-academic' }, host));
  for (const host of ['0.0.0.0', '::', '192.168.1.2']) assert.throws(() => assertLocalBinding({ distribution: 'local-academic' }, host));
});
test('an empty runtime cannot pass as the public distribution', () => {
  const root = temp(); fs.mkdirSync(path.join(root, 'data')); fs.mkdirSync(path.join(root, 'js'));
  fs.copyFileSync(path.join(ROOT, 'data/dataset-profile.json'), path.join(root, 'data/dataset-profile.json'));
  fs.writeFileSync(path.join(root, 'js/atlas_snapshots.js'), 'window.ATLAS_SNAPSHOTS={};');
  assert.throws(() => assertPublicDistribution(root), /incomplete/);
});
test('prefecture comparison remains disabled publicly and is explicit in the academic profile', () => {
  const publicDomain = new AtlasDomainService();
  const input = { yearA: 1080, yearB: 1094, layers: { prefectures: true } };
  assert.throws(() => Compare.normalizeState(publicDomain.runtime.ctrl, input), /缺少郡州府/);
  const local = Object.create(publicDomain.runtime.ctrl); local.datasetProfile = { historicalPrefectures: 'provided' };
  assert.equal(Compare.normalizeState(local, input).layers.prefectures, true);
  assert(Compare.limitationsFor(local).some(s => s.includes('不得再分发')));
});
test('academic build combines real source geometry with shared APIs and is rejected by the public packager', {
  skip: !fs.existsSync(path.join(defaultAcademicSource(), 'data/atlas/prefecture_baseline.json')) && 'Academic input is local and is not redistributed in public CI'
}, () => {
  const outDir = path.join(temp(), 'academic'), report = buildAcademic({ outDir });
  assert.equal(report.distribution, 'local-academic'); assert.equal(report.sourceFeatures, 3702); assert(report.sourceLayers > 0);
  const profile = JSON.parse(fs.readFileSync(path.join(outDir, 'data/dataset-profile.json')));
  assert.equal(profile.historicalPrefectures, 'provided'); assert.equal(profile.redistributionAllowed, false);
  assert(fs.readFileSync(path.join(outDir, 'index.html'), 'utf8').includes('id="academic-edition"'));
  const { AtlasDomainService: AcademicDomain } = require(path.join(outDir, 'server/atlas_domain.cjs'));
  const local = new AcademicDomain();
  assert(local.execute('inspect_place', { year: 1080, place: '黄州' }).prefectures.some(p => (typeof p === 'string' ? p : p.title || p.name).includes('黄州')));
  assert(local.execute('get_evidence', { entityType: 'person', entityId: 'sushi' }).records.some(e => e.chapter?.includes('卷338')));
  assert(local.execute('compare_periods', { yearA: 1080, yearB: 1094 }).limitations.some(s => s.includes('不得再分发')));
  assert.throws(() => assertPublicDistribution(outDir), /not the public distribution/);
  const forbidden = path.join(temp(), 'public-site');
  assert.throws(() => stageStatic({ root: outDir, outDir: forbidden }), /not the public distribution/);
  assert(!fs.existsSync(forbidden));
  assert(!fs.existsSync(path.join(outDir, 'server/ai/.env')));
  const bundles = fs.readdirSync(path.join(outDir, 'js')).filter(name => name.endsWith('.js'))
    .map(name => fs.readFileSync(path.join(outDir, 'js', name), 'utf8')).join('\n');
  assert(!bundles.includes('api.deepseek.com')); assert(!bundles.includes('jiangshan.tutor.key.v1'));
  assert(fs.existsSync(path.join(outDir, 'data/ai/identities.json')));
  const start = spawnSync(process.execPath, ['server/ai/tutor_gateway.cjs', '--serve-static'], { cwd: outDir,
    env: { ...process.env, AI_HOST: '0.0.0.0' }, encoding: 'utf8', windowsHide: true, timeout: 10000 });
  assert.equal(start.status, 1);
});
