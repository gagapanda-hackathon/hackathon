'use strict';
// Generates an honest regression record: known data gaps are never labeled PASS.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '../..');
const checks = [
  ['build', ['scripts/build_atlas.js', '--check']],
  ['sources', ['scripts/audit_sources.js', '--check']],
  ['hashes', ['scripts/sync_version.js', '--check']],
  ['feedback-worker', ['workers/feedback/test.js']],
  ['stats-worker', ['workers/stats/test.js']],
  ['comparison-and-experiments', ['--test', 'scripts/tests/compare.test.cjs', 'scripts/tests/experiments.test.cjs']],
  ['core', ['scripts/validate_atlas.js', '--fast', '--suite=core']],
  ['api', ['scripts/validate_atlas.js', '--fast', '--suite=api']],
  ['trace', ['scripts/validate_atlas.js', '--fast', '--suite=trace']],
  ['cartography', ['scripts/validate_atlas.js', '--fast', '--suite=cartography']],
  ['ui', ['scripts/validate_atlas.js', '--fast', '--suite=ui']],
];
const known = {
  api: /Expected _syncTracedPrefecture to mark containing prefecture \(黄州\) with .is-traced/,
  trace: /Expected Qing row at Jingzhou not to show misleading 100 km neighbor 宜昌府/,
  ui: /search must consolidate cross-dynasty 齐郡 rows into 1 entry/,
};
function runRegression({ extraChecks = [], reportFile = 'regression-2.json' } = {}) {
  const results = [];
  for (const [name, args] of [...checks, ...extraChecks]) {
    const start = performance.now();
    const run = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', timeout: 60000, windowsHide: true });
    const output = (run.stdout || '') + (run.stderr || '');
    const status = run.status === 0 ? 'PASS' : known[name]?.test(output) ? 'KNOWN_DATA_GAP' : 'FAIL';
    results.push({ name, command: `node ${args.join(' ')}`, exitCode: run.status, status, elapsedMs: performance.now() - start, output });
    console.log(`${name}: ${status} (exit ${run.status})`);
  }
  const report = { node: process.version, platform: process.platform, checks: results,
    warning: 'KNOWN_DATA_GAP is an unresolved upstream assertion requiring omitted historical-prefecture geometry; modern provinces are now provided. It is not a passing full regression. No suite was skipped or rewritten to fabricate geometry.' };
  fs.mkdirSync(path.join(ROOT, 'docs/verification'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'docs/verification', reportFile), JSON.stringify(report, null, 2));
  if (results.some(r => r.status === 'FAIL')) process.exitCode = 1;
  console.log('Full upstream regression remains incomplete while KNOWN_DATA_GAP entries exist.');
  return report;
}
if (require.main === module) runRegression();
module.exports = { runRegression };
