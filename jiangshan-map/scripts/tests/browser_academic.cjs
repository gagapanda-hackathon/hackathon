'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { withBrowser } = require('./browser_session.cjs');
const { assertPublicDistribution } = require('../check_distribution.cjs');
const ROOT = path.resolve(__dirname, '../..'), academic = path.join(ROOT, '_academic');
async function main() {
  if (!fs.existsSync(path.join(academic, 'academic-build.json'))) throw new Error('Run node scripts/build_local_academic.cjs first.');
  const { createTutorServer } = require(path.join(academic, 'server/ai/tutor_gateway.cjs'));
  const server = createTutorServer({ serveStatic: true, rateLimit: 120, researchEnabled: false });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try {
    await withBrowser(async ({ evaluate, navigate, screenshot, cdp, errors }) => {
      await navigate(`http://127.0.0.1:${server.address().port}`);
      assert.equal(await evaluate('window.ATLAS_DATASET_PROFILE.distribution'), 'local-academic');
      assert((await evaluate("document.getElementById('academic-edition').textContent")).includes('学术'));
      await evaluate("atlasAPI.locate({year:1080,place:'黄州'})");
      const place = await evaluate("atlasAPI.inspect({year:1080,place:'黄州'})");
      assert(place.prefectures.some(p => String(typeof p === 'string' ? p : p.title || p.name).includes('黄州')));
      const comparison = await evaluate("atlasAPI.comparePeriods({yearA:1080,yearB:1094,layers:{prefectures:true}})");
      assert(comparison.limitations.some(s => s.includes('不得再分发')));
      const paths = await evaluate(`({a:document.querySelectorAll('#grp-compare-a [data-compare-layer="prefectures"] path').length,b:document.querySelectorAll('#grp-compare-b [data-compare-layer="prefectures"] path').length,disabled:document.getElementById('compare-layer-prefectures').disabled})`);
      assert(paths.a > 0 && paths.b > 0 && !paths.disabled);
      await screenshot('academic-comparison-desktop.png');
      await evaluate("document.getElementById('compare-layer-prefectures').click()");
      assert.equal(await evaluate("getComputedStyle(document.querySelector('#grp-compare-a [data-compare-layer=\"prefectures\"]')).display"), 'none');
      await evaluate("atlasAPI.runExperiment({experimentId:'silk_road_route_v1',selectedYear:741,inputs:{}})");
      const explanation = await evaluate("atlasAPI.askTutor({message:'解释实验排序'})");
      assert(explanation.answer.text.includes('weighted_route_cost_v1'));
      assert(explanation.uncertainties.some(s => s.includes('不得再分发')));
      const evidence = await evaluate("atlasAPI.askTutor({message:'苏轼',context:{year:1080}})");
      assert(evidence.evidence.some(s => s.chapter?.includes('卷338')));
      await screenshot('academic-tutor-desktop.png');
      await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, mobile: true, deviceScaleFactor: 1 });
      const mobile = await evaluate(`(()=>{const p=document.getElementById('tutor-panel').getBoundingClientRect(),s=document.getElementById('tutor-send').getBoundingClientRect(),l=document.getElementById('academic-edition').getBoundingClientRect();return {width:innerWidth,body:document.body.scrollWidth,panelRight:p.right,sendBottom:s.bottom,panelBottom:p.bottom,labelRight:l.right};})()`);
      assert(mobile.body <= mobile.width && mobile.panelRight <= mobile.width && mobile.sendBottom <= mobile.panelBottom && mobile.labelRight <= mobile.width);
      await screenshot('academic-mobile.png');
      assert.throws(() => assertPublicDistribution(academic), /not the public distribution/);
      assert.deepEqual(errors, []);
      const report = { distribution: 'local-academic', placeLookup: 'PASS: 黄州所属郡州府', prefectureComparison: paths,
        experimentsAndTutor: 'PASS', evidence: 'PASS: 宋史卷338', publicPackagerRefused: true, mobile, uncaughtErrors: errors, realProviderTested: false };
      fs.writeFileSync(path.join(ROOT, 'docs/verification/browser-academic.json'), JSON.stringify(report, null, 2));
      console.log(JSON.stringify(report, null, 2));
    });
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
