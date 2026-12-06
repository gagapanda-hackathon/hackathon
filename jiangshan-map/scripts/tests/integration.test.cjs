'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { stageStatic } = require('../stage_static.cjs');
const { auditPrefectures, omittedLayerStatus, compareWithBaseline } = require('../audit_prefectures');
const ROOT = path.resolve(__dirname, '../..');
const temporary = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jiangshan-integration-'));
test('staged site includes all three features and source evidence, while excluding server and editable atlas data', () => {
  const outDir = path.join(temporary(), 'site');
  const manifest = stageStatic({ outDir });
  const files = new Set(manifest.files.map(file => file.path));
  for (const rel of ['js/atlas_compare.js', 'js/atlas_experiments.js', 'js/atlas_tutor_boot.js', 'js/atlas_tutor.js',
    'js/atlas_tutor_core.js', 'js/atlas_domain.js', 'js/atlas_tutor_research.js',
    'assets/poetry/core.js', 'assets/poetry/templates.js', 'data/experiments/silk_road_route_v1.json',
    'data/compare/feature_lineage.json', 'data/sources/works.json', 'data/sources/persons.json', 'LICENSE']) assert(files.has(rel), rel);
  assert(![...files].some(rel => /^(server|scripts|workers|docs|data\/atlas)\//.test(rel) || rel.split('/').some(name => name.startsWith('.env'))));
  assert(!fs.existsSync(path.join(outDir, 'server/ai/.env.example')));
  for (const file of manifest.files) assert.equal(createHash('sha256').update(fs.readFileSync(path.join(outDir, file.path))).digest('hex'), file.sha256);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(outDir, 'static-build.json'))), manifest);
});
test('stager refuses existing contents and output paths that could modify source files', () => {
  const outDir = temporary(); fs.writeFileSync(path.join(outDir, 'keep.txt'), 'keep');
  assert.throws(() => stageStatic({ outDir }), /must be empty/);
  assert.equal(fs.readFileSync(path.join(outDir, 'keep.txt'), 'utf8'), 'keep');
  for (const target of [ROOT, path.dirname(ROOT), path.join(ROOT, 'js/new-site')]) assert.throws(() => stageStatic({ outDir: target }), /separate empty directory/);
});
test('missing public runtime dependencies fail the build before an output is written', () => {
  const root = temporary(), outDir = path.join(root, '_site');
  for (const rel of ['index.html', 'app-release.json', 'manifest.webmanifest', 'robots.txt', 'sitemap.xml', 'llms.txt', 'LICENSE', 'UPSTREAM.md']) fs.writeFileSync(path.join(root, rel), 'fixture');
  for (const dir of ['assets', 'css', 'js', 'geojson', 'topics', 'data/sources', 'data/experiments', 'data/compare', 'data/ai']) fs.mkdirSync(path.join(root, dir), { recursive: true });
  assert.throws(() => stageStatic({ root, outDir }), /Required runtime file is missing/);
  assert(!fs.existsSync(outDir));
});
test('supplied reference baseline remains intact but cannot imply available historical geometry', () => {
  const report = auditPrefectures(ROOT), status = omittedLayerStatus(report, ROOT);
  assert.equal(status.status, 'NOT_AVAILABLE'); assert.equal(status.geometrySnapshots, 0); assert(status.referenceEntries > 200);
  const index = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/atlas/index.json')));
  const baseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/atlas/reference/prefecture_baseline.json')));
  assert(Object.keys(baseline).every(key => index.order.includes(key)));
  assert.throws(() => omittedLayerStatus([{ key: 's_qin', overlap: 0, outside: 0 }], ROOT), /source geometry exists/);
});
test('omitted-layer check rejects altered reference counts and untrusted reference paths', () => {
  const root = temporary(), profileDir = path.join(root, 'data'); fs.mkdirSync(path.join(root, 'data/atlas/reference'), { recursive: true });
  const profile = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/dataset-profile.json')));
  const target = path.join(root, profile.referencePrefectureBaseline.path);
  fs.copyFileSync(path.join(ROOT, profile.referencePrefectureBaseline.path), target);
  const writeProfile = () => fs.writeFileSync(path.join(profileDir, 'dataset-profile.json'), JSON.stringify(profile));
  writeProfile(); fs.appendFileSync(target, '\n');
  assert.throws(() => omittedLayerStatus([], root), /checksum mismatch/);
  profile.referencePrefectureBaseline.path = '../../private.json'; writeProfile();
  assert.throws(() => omittedLayerStatus([], root), /scope or path/);
});
test('omitted geometry baseline cannot be rewritten to empty counts; real layers retain their original ratchet', () => {
  const file = path.join(ROOT, 'data/atlas/reference/prefecture_baseline.json'), before = fs.readFileSync(file);
  const run = spawnSync(process.execPath, ['scripts/audit_prefectures.js', '--update'], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  assert.equal(run.status, 1); assert.match(run.stderr, /Reference counts remain unchanged/);
  assert.deepEqual(fs.readFileSync(file), before);
  assert.deepEqual(compareWithBaseline([{ key: 's_qin', overlap: 1, outside: 0 }], { s_qin: { overlap: 0, outside: 0 } }).worse, ['s_qin: overlap 0 → 1']);
});
