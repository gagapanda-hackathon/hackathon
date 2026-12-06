'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const academic = process.argv.includes('--academic');
const appRoot = path.resolve(__dirname, academic ? '../../_academic' : '../..');
const { createAppServer } = require(path.join(appRoot, 'server/app.cjs'));
const { withBrowser } = require('./browser_session.cjs');
async function main() {
  const server = createAppServer({ poetryConfig: null, serveStatic: true, researchEnabled: false, rateLimit: 120 });
  server.listen(0, '127.0.0.1'); await once(server, 'listening'); const base = `http://127.0.0.1:${server.address().port}`;
  const report = { version: '2.2.0', distribution: academic ? 'local-academic' : 'public', realModelUsed: false };
  try {
    await withBrowser(async ({ evaluate, until, navigate, cdp, screenshot, errors, requests }) => {
      await navigate(base);
      assert.equal(await evaluate('Boolean(window.AtlasCompare || window.AtlasPoetryUI || window.AtlasTutorCore)'), false);
      assert.equal(await evaluate('document.querySelectorAll("#act-poetry").length'), 1);
      const initial = requests.map(r => r.url);
      assert(!initial.some(u => /\/(?:atlas_compare|atlas_tutor_core|panel)\.js/.test(u)));
      await evaluate('document.getElementById("act-poetry").click()');
      await until('Boolean(window.AtlasPoetryUI) && !document.getElementById("atlas-poetry").hidden');
      assert.equal(await evaluate('document.querySelector("#atlas-poetry h3").textContent'), '闻官军收河南河北');
      await evaluate('document.querySelector(".po-verse").click()');
      await evaluate('[...document.querySelectorAll("#atlas-poetry button")].find(b=>b.textContent==="询问导师").click()');
      await until('Boolean(atlasApp._tutorLastReply?.answer.text.includes("释义"))');
      assert.equal(await evaluate('document.getElementById("atlas-poetry").hidden'), true);
      assert.equal(await evaluate('document.getElementById("tutor-panel").hidden'), false);
      await evaluate('atlasAPI.openPoetry({template:"sushi"})');
      assert.equal(await evaluate('document.getElementById("tutor-panel").hidden'), true);
      await screenshot((academic ? 'academic-' : '') + 'unified-poetry-desktop.png');
      const comparison = await evaluate('atlasAPI.comparePeriods({yearA:-221,yearB:-60})'); assert(comparison);
      assert.equal(await evaluate('document.getElementById("atlas-poetry").hidden'), true);
      const experiment = await evaluate('atlasAPI.runExperiment({experimentId:"silk_road_route_v1",selectedYear:741,inputs:{}})'); assert.equal(experiment.outputs.length, 3);
      await evaluate('atlasAPI.openPoetry({template:"dufu"})');
      assert.equal(await evaluate('getComputedStyle(document.getElementById("experiment-panel")).visibility'), 'hidden');
      await evaluate('AtlasPoetryUI.close()');
      assert.equal(await evaluate('getComputedStyle(document.getElementById("experiment-panel")).visibility'), 'visible');
      await navigate(base + '/?poetry=sushi');
      await until('document.querySelector("#atlas-poetry h3")?.textContent === "念奴娇·赤壁怀古"');
      await navigate(base + '/?compare=1&yearA=-221&yearB=-60');
      await until('Boolean(atlasApp._comparePair)');
      assert.equal(await evaluate('document.getElementById("compare-panel").hidden'), false);
      // Cold module failure must be visible and retryable; it must not leave a stuck busy button.
      await navigate(base);
      await cdp('Network.setBlockedURLs', { urls: ['*/assets/poetry/panel.css*', '*://fonts.googleapis.com/*', '*://fonts.gstatic.com/*'] });
      await evaluate('document.getElementById("act-poetry").click()');
      await until('document.getElementById("workspace-status").textContent.includes("重试")');
      assert.equal(await evaluate('Boolean(window.AtlasPoetryUI)'), false);
      await cdp('Network.setBlockedURLs', { urls: ['*/assets/poetry/panel.js*', '*://fonts.googleapis.com/*', '*://fonts.gstatic.com/*'] });
      await evaluate('document.getElementById("act-poetry").click()');
      await until('document.getElementById("workspace-status").textContent.includes("重试")');
      assert.equal(await evaluate('document.getElementById("act-poetry").hasAttribute("aria-busy")'), false);
      await cdp('Network.setBlockedURLs', { urls: ['*://fonts.googleapis.com/*', '*://fonts.gstatic.com/*'] });
      await evaluate('document.getElementById("act-poetry").click()'); await until('Boolean(window.AtlasPoetryUI)');
      await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, mobile: true, deviceScaleFactor: 1 });
      await evaluate('atlasAPI.openPoetry({template:"sushi"})');
      const mobile = await evaluate('(()=>{const r=document.getElementById("atlas-poetry").getBoundingClientRect();return {body:document.body.scrollWidth,width:innerWidth,right:r.right,bottom:r.bottom,height:innerHeight,poetryEntryRight:document.getElementById("act-poetry").getBoundingClientRect().right};})()');
      assert(mobile.body <= mobile.width && mobile.right <= mobile.width && mobile.bottom <= mobile.height && mobile.poetryEntryRight <= mobile.width);
      await screenshot((academic ? 'academic-' : '') + 'unified-poetry-mobile.png');
      await navigate(base);
      const race = await evaluate('(async()=>{const a=atlasAPI.openPoetry({template:"dufu"});const b=atlasAPI.askTutor({message:"苏轼",context:{year:1080},research:{enabled:false}});await Promise.all([a,b]);return {poetryHidden:!document.getElementById("atlas-poetry")||document.getElementById("atlas-poetry").hidden,tutorHidden:document.getElementById("tutor-panel").hidden};})()');
      assert.equal(race.poetryHidden, true); assert.equal(race.tutorHidden, false);
      assert.deepEqual(errors, []);
      Object.assign(report, { allFeaturesSingleOrigin: 'PASS', lazyComparePoetryTutor: 'PASS', lessonToTutor: 'PASS',
        exclusiveOverlaysAndReturn: 'PASS', deepLinks: 'PASS', retryAfterModuleFailure: 'PASS', latestIntentWins: 'PASS', mobile, uncaughtErrors: errors });
    });
    fs.writeFileSync(path.resolve(__dirname, '../../docs/verification', academic ? 'browser-unified-academic.json' : 'browser-unified.json'), JSON.stringify(report, null, 2) + '\n'); console.log(JSON.stringify(report, null, 2));
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
