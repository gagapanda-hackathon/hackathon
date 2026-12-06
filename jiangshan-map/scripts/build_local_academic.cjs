#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { stageStatic } = require('./stage_static.cjs');
const { buildOutputs, loadSources } = require('./build_atlas');
const { syncIndexHtmlAssetHashes } = require('./sync_version');
const ROOT = path.resolve(__dirname, '..');
function copyTree(from, to) {
  const stat = fs.lstatSync(from);
  if (stat.isSymbolicLink()) throw new Error('Academic build does not follow symbolic links.');
  if (stat.isDirectory()) {
    fs.mkdirSync(to, { recursive: true });
    for (const name of fs.readdirSync(from)) {
      if (name.startsWith('.') || name === 'node_modules' || name === '__pycache__') continue;
      copyTree(path.join(from, name), path.join(to, name));
    }
  } else if (stat.isFile()) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); }
}
function defaultAcademicSource() {
  const candidates = [
    path.resolve(ROOT, '../hackathon-main/jiangshan-map'),
    path.resolve(ROOT, '../../hackathon-main/jiangshan-map'),
    path.resolve(ROOT, '../../.integration-work/academic-before-final-build')
  ];
  return candidates.find(candidate => fs.existsSync(path.join(candidate, 'data', 'atlas', 'prefecture_baseline.json')))
    || candidates[0];
}

function buildAcademic({ source = defaultAcademicSource(), outDir = path.join(ROOT, '_academic'), root = ROOT } = {}) {
  if (!fs.existsSync(source)) throw new Error('找不到完整学术数据；可用 --source 指定完整输入目录，或用 scripts/start_local.cjs --public 启动公开版。');
  source = fs.realpathSync(source); outDir = path.resolve(outDir); root = fs.realpathSync(root);
  if (source === root || outDir === source || source.startsWith(outDir + path.sep) || outDir.startsWith(source + path.sep)) throw new Error('Academic input must remain separate from source and output.');
  const { doc } = loadSources(source);
  const sourceLayers = Object.values(doc.snapshots).filter(s => s && !Array.isArray(s) && (s.prefectures || []).length).length;
  if (!sourceLayers) throw new Error('Provided academic source has no prefecture geometry.');
  const baseline = path.join(source, 'data/atlas/prefecture_baseline.json');
  if (!fs.existsSync(baseline)) throw new Error('Academic geometry baseline is missing.');
  // Stage the verified public application first; only generated geometry is replaced afterwards.
  stageStatic({ root, outDir });
  // The public direct-provider bridge carries a third-party endpoint and a browser key; it never ships in the academic build.
  copyTree(path.join(root, 'assets'), path.join(outDir, 'assets'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ name: 'jiangshan-local-academic', private: true, type: 'commonjs' }) + '\n');
  copyTree(path.join(root, 'scripts'), path.join(outDir, 'scripts'));
  for (const rel of ['README.md', 'README_ZH.md', 'README_ZH_HANT.md', 'README_JA.md', 'CONTRIBUTING.md', 'CONTRIBUTING_ZH.md', 'skills/jiangshan-atlas']) copyTree(path.join(root, rel), path.join(outDir, rel));
  for (const rel of ['server/app.cjs', 'server/poetry.cjs', 'server/atlas_domain.cjs', 'server/ai/tutor_gateway.cjs',
    'server/ai/agent_turn.cjs', 'server/ai/sse.cjs', 'server/ai/system_blocks.cjs',
    'server/ai/providers/openai_compatible.cjs', 'server/ai/providers/anthropic_messages.cjs']) copyTree(path.join(root, rel), path.join(outDir, rel));
  copyTree(path.join(root, 'data/dataset-profile.json'), path.join(outDir, 'data/dataset-profile.json'));
  const profile = { id: 'local-academic-user-data', distribution: 'local-academic', redistributionAllowed: false,
    modernProvinces: 'provided', historicalPrefectures: 'provided',
    reason: 'User-provided CHGIS/Hartwell-derived layer; local academic non-commercial use only. Do not redistribute.' };
  fs.writeFileSync(path.join(outDir, 'data/dataset-profile.json'), JSON.stringify(profile, null, 2) + '\n');
  for (const [rel, value] of Object.entries(buildOutputs(source))) {
    const target = path.join(outDir, rel); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, value);
  }
  fs.copyFileSync(baseline, path.join(outDir, 'data/atlas/prefecture_baseline.json'));
  fs.copyFileSync(path.join(source, 'data/atlas/README.md'), path.join(outDir, 'data/atlas/README.md'));
  let html = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
  html = html.replace(/(<script id="atlas-distribution-profile">)[\s\S]*?(<\/script>)/,
    `$1window.ATLAS_DATASET_PROFILE = ${JSON.stringify(profile)};$2`);
  html = html.replace('<head>', '<head>\n<meta name="robots" content="noindex,nofollow">');
  const academicHash = createHash('sha256').update(fs.readFileSync(path.join(root, 'js/atlas_academic.js'))).digest('hex').slice(0, 8);
  html = html.replace('</head>', `<script defer src="js/atlas_academic.js?v=${academicHash}"></script>\n</head>`);
  html = html.replace('id="txt-seal">江山时序</span>', 'id="txt-seal">江山时序</span><span id="academic-edition" role="note" aria-label="本地学术版，仅限学术非商用，不得再分发" style="font-size:12px;white-space:nowrap;margin-left:6px;color:#7b4934"><span class="academic-long">本地学术版</span><span class="academic-short" aria-hidden="true">学术版</span></span>');
  if (!html.includes('window.ATLAS_DATASET_PROFILE = {"id":"local-academic-user-data"')) throw new Error('Academic profile injection failed.');
  fs.writeFileSync(path.join(outDir, 'index.html'), html);
  fs.appendFileSync(path.join(outDir, 'UPSTREAM.md'), '\n本产物为本地学术版，包含用户提供的郡州府边界；仅限学术非商用，不得再分发。\n');
  syncIndexHtmlAssetHashes(outDir);
  const manifestPath = path.join(outDir, 'static-build.json'), manifest = JSON.parse(fs.readFileSync(manifestPath));
  manifest.distribution = 'local-academic'; manifest.redistributionAllowed = false;
  for (const entry of manifest.files) {
    const bytes = fs.readFileSync(path.join(outDir, entry.path)); entry.bytes = bytes.length;
    entry.sha256 = createHash('sha256').update(bytes).digest('hex');
  }
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  const result = { distribution: profile.distribution, redistributionAllowed: false, sourceLayers, sourceFeatures: doc.features.length,
    sourceIndexSha256: createHash('sha256').update(fs.readFileSync(path.join(source, 'data/atlas/index.json'))).digest('hex'),
    baselineSha256: createHash('sha256').update(fs.readFileSync(baseline)).digest('hex'),
    appFingerprint: require('./local_app.cjs').appFingerprint(root), version: require(path.join(root, 'app-release.json')).version, outDir };
  fs.writeFileSync(path.join(outDir, 'academic-build.json'), JSON.stringify(result, null, 2) + '\n');
  return result;
}
if (require.main === module) {
  try {
    const at = process.argv.indexOf('--source');
    const out = process.argv.indexOf('--out'), options = {};
    if (at >= 0) options.source = process.argv[at + 1];
    if (out >= 0) options.outDir = path.resolve(process.argv[out + 1]);
    console.log(JSON.stringify(buildAcademic(options), null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { buildAcademic, defaultAcademicSource };
