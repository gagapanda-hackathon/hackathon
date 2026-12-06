'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { once } = require('node:events');
const { stageStatic } = require('../stage_static.cjs');
const { withBrowser } = require('./browser_session.cjs');
async function main() {
  const outDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jiangshan-staged-browser-')), 'site');
  const manifest = stageStatic({ outDir, requireTopics: true });
  const prefix = '/hackathon/';
  const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };
  const server = http.createServer((req, res) => {
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch (_) { res.writeHead(400); res.end(); return; }
    if (!pathname.startsWith(prefix)) { res.writeHead(404); res.end(); return; }
    const rel = pathname.slice(prefix.length) || 'index.html', file = path.resolve(outDir, rel);
    if (!file.startsWith(outDir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    await withBrowser(async ({ evaluate, navigate, screenshot, errors }) => {
      await navigate(origin + prefix);
      const comparison = await evaluate('atlasAPI.comparePeriods({yearA:-221,yearB:-60,mode:"swipe"})');
      assert(comparison);
      assert.equal(await evaluate("document.getElementById('compare-panel').hidden"), false);
      const experiment = await evaluate("atlasAPI.runExperiment({experimentId:'silk_road_route_v1',selectedYear:741,inputs:{}})");
      assert.equal(experiment.selectedYear, 741); assert.equal(experiment.outputs.length, 3);
      const explanation = await evaluate("atlasAPI.askTutor({message:'解释实验排序',research:{enabled:false}})");
      assert.equal(explanation.service.mode, 'rules'); assert(explanation.answer.text.includes('weighted_route_cost_v1'));
      const evidence = await evaluate("atlasAPI.askTutor({message:'苏轼',context:{year:1080},research:{enabled:false}})");
      assert(evidence.evidence.some(item => item.title.includes('宋史') && item.chapter?.includes('卷338')));
      await evaluate('atlasAPI.openLearning()');
      assert.equal(await evaluate("document.getElementById('learning-panel').hidden"), false);
      assert.equal(await evaluate("Boolean(document.getElementById('learning-style').sheet)"), true);
      assert.deepEqual(await evaluate('atlasAPI.getLearningSummary()'), { skills: [] });
      for (const rel of ['server/ai/.env.example', 'server/ai/tutor_gateway.cjs', '.env', 'data/atlas/index.json']) assert.equal((await fetch(origin + prefix + rel)).status, 404);
      assert.equal((await fetch(origin + prefix + 'topics/ming.html')).status, 200);
      assert.deepEqual(errors, []);
      await screenshot('integration-staged-desktop.png');
      const report = { publicFiles: manifest.files.length, subpath: prefix, comparison: 'PASS', experiments: 'PASS',
        tutorRulesAndEvidence: 'PASS', learningLazyAssets: 'PASS', serverAndCredentialsExcluded: true, uncaughtErrors: errors, realProviderTested: false };
      fs.writeFileSync(path.resolve(__dirname, '../../docs/verification/browser-staged.json'), JSON.stringify(report, null, 2));
      console.log(JSON.stringify(report, null, 2));
    });
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
