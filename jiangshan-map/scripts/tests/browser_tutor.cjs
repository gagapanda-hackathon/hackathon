'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { createTutorServer } = require('../../server/ai/tutor_gateway.cjs');
const { AtlasDomainService } = require('../../server/atlas_domain.cjs');
const { withBrowser } = require('./browser_session.cjs');
const domain = new AtlasDomainService(), servers = [];
async function host(options = {}) {
  const server = createTutorServer({ domain, serveStatic: true, rateLimit: 120, researchEnabled: false, ...options });
  servers.push(server); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}
async function main() {
  fs.mkdirSync(path.resolve(__dirname, '../../docs/verification'), { recursive: true });
  const rulesOrigin = await host();
  let providerCalls = 0;
  const mockConfig = { provider: 'openai-compatible', model: 'mock-teaching-model', apiKey: 'browser-fixture-server-only', apiBaseUrl: 'http://127.0.0.1:9900/v1' };
  const modelOrigin = await host({ ...mockConfig, fetchImpl: async (url, init) => {
    providerCalls++;
    const { trustedTemplate } = JSON.parse(JSON.parse(init.body).messages[1].content);
    trustedTemplate.questions = ['哪条已有证据可以先核对？'];
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(trustedTemplate) } }] }));
  } });
  const badOrigin = await host({ ...mockConfig, fetchImpl: async () => new Response(JSON.stringify({ choices: [{ message: { content: '{bad' } }] })) });
  const report = {};
  await withBrowser(async ({ cdp, evaluate, navigate, until, screenshot, errors, requests }) => {
    await navigate(rulesOrigin);
    assert.equal(await evaluate('Boolean(window.AtlasTutorCore)'), false, 'heavy tutor modules must remain lazy');
    await evaluate("document.getElementById('act-tutor').click()");
    await until('Boolean(window.AtlasTutorUIReady)');
    assert.equal(await evaluate("document.getElementById('tutor-panel').hidden"), false);
    await evaluate("document.getElementById('tutor-message').value='苏轼';document.getElementById('tutor-form').requestSubmit()");
    await until("Boolean(atlasApp._tutorLastReply?.evidence.some(e=>e.chapter?.includes('卷338')))");
    const hex = await evaluate("atlasAPI.askTutor({message:'为什么河西走廊重要？',context:{year:741}})");
    assert.equal(hex.service.mode, 'rules'); assert.equal(hex.service.reason, 'not_configured');
    assert.equal(hex.toolTrace[0].name, 'search_atlas'); assert(hex.uncertainties.includes('当前资料未提供可核验出处'));
    await screenshot('tutor-hexi-desktop.png');
    const person = await evaluate("atlasAPI.askTutor({message:'苏轼',context:{year:1080}})");
    assert(person.evidence.some(e => e.title.includes('宋史') && e.chapter?.includes('卷338')));
    await evaluate("[...document.querySelectorAll('.tutor-answer details')].filter(d=>d.textContent.includes('宋史')).forEach(d=>d.open=true)");
    await screenshot('tutor-evidence-desktop.png');
    const place = await evaluate("atlasAPI.askTutor({message:'长安',context:{year:741}})");
    assert(place.mapActions.some(a => a.type === 'locate' && a.place === '长安'));
    const unsafe = await evaluate("atlasApp._applyTutorAction({type:'shell',code:'window.__unsafeTutorAction=true'}).then(()=>false).catch(()=>true)");
    assert(unsafe); assert.equal(await evaluate('Boolean(window.__unsafeTutorAction)'), false);
    const action = await evaluate("atlasApp._tutorLastReply.mapActions.find(a=>a.type==='locate')");
    await evaluate(`atlasApp._applyTutorAction(${JSON.stringify(action)})`);
    assert.equal(await evaluate("document.getElementById('tutor-panel').hidden"), true);
    assert.equal(await evaluate('atlasApp.year'), 741);
    await evaluate("atlasAPI.runExperiment({experimentId:'silk_road_route_v1',selectedYear:741,inputs:{distanceWeight:0,terrainWeight:0,riskWeight:1,routeParameters:{silk_north:{securityRisk:1},silk_south:{securityRisk:5}}}})");
    await evaluate("atlasApp._experimentRun.reflection='do-not-upload-reflection';atlasApp._openTutor()");
    const explanation = await evaluate("atlasAPI.askTutor({message:'解释实验排序'})");
    assert(explanation.answer.text.includes('weighted_route_cost_v1 / 1.0.0')); assert(explanation.answer.text.includes('成本 0.00'));
    assert(explanation.answer.text.includes('不代表历史事实')); assert(explanation.toolTrace.some(t => t.name === 'run_experiment'));
    const sent = requests.filter(r => r.url.endsWith('/api/ai/tutor')).at(-1);
    assert(sent && !sent.postData.includes('do-not-upload-reflection')); assert(!sent.postData.includes('"outputs"'));
    await screenshot('tutor-experiment-desktop.png');
    await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, mobile: true, deviceScaleFactor: 1 });
    await screenshot('tutor-mobile.png');
    const mobile = await evaluate(`(()=>{const r=document.getElementById('tutor-panel').getBoundingClientRect(),s=document.getElementById('tutor-send').getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,body:document.body.scrollWidth,sendBottom:s.bottom,sendTop:s.top,experimentHidden:getComputedStyle(document.getElementById('experiment-panel')).visibility};})()`);
    assert(mobile.left >= 0 && mobile.right <= mobile.width && mobile.body <= mobile.width); assert.equal(mobile.experimentHidden, 'hidden');
    assert(mobile.sendBottom <= mobile.bottom && mobile.sendTop >= mobile.top, 'mobile send/clear actions must not be clipped');
    await evaluate('atlasApp._closeTutor()');
    assert.equal(await evaluate("document.getElementById('experiment-panel').hidden"), false);
    assert.equal(await evaluate("getComputedStyle(document.getElementById('experiment-panel')).visibility"), 'visible');
    // Simulate a missing HTTP gateway while retaining the static public assets.
    await cdp('Network.setBlockedURLs', { urls: ['*/api/ai/tutor', '*://fonts.googleapis.com/*', '*://fonts.gstatic.com/*'] });
    const offline = await evaluate("atlasAPI.askTutor({message:'苏轼',context:{year:1080},research:{enabled:false}})");
    assert.equal(offline.service.reason, 'network_unavailable'); assert(offline.evidence.some(e => e.chapter?.includes('卷338')));
    const offlineHex = await evaluate("atlasAPI.askTutor({message:'为什么河西走廊重要？',context:{year:741},research:{enabled:false}})");
    assert(offlineHex.answer.text.includes('河西')); assert(offlineHex.uncertainties.includes('当前资料未提供可核验出处'));
    await screenshot('tutor-local-fallback.png');
    const races = await evaluate(`(async()=>{const a=atlasAPI.askTutor({message:'苏轼',context:{year:1080},research:{enabled:false}});const b=atlasAPI.askTutor({message:'长安',context:{year:741},research:{enabled:false}});
      await Promise.all([a,b]);return atlasApp._tutorLastReply.answer.text;})()`);
    assert(races.includes('长安'));
    await evaluate("document.getElementById('tutor-clear').click()");
    assert.equal(await evaluate("document.getElementById('tutor-log').children.length"), 0);
    assert.equal(await evaluate("localStorage.getItem('AI_API_KEY')"), null);
    await evaluate('atlasApp._closeTutor()');
    await evaluate('atlasAPI.comparePeriods({yearA:-221,yearB:-60})');
    assert.equal(await evaluate("document.getElementById('compare-panel').hidden"), false);
    await evaluate("atlasAPI.runExperiment({experimentId:'silk_road_route_v1',selectedYear:741,inputs:{}})");
    assert.equal(await evaluate('atlasApp._experimentRun.selectedYear'), 741);
    await cdp('Network.setBlockedURLs', { urls: ['*://fonts.googleapis.com/*', '*://fonts.gstatic.com/*'] });
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, mobile: false, deviceScaleFactor: 1 });
    await navigate(modelOrigin);
    const model = await evaluate("atlasAPI.askTutor({message:'苏轼',context:{year:1080}})");
    assert.equal(model.service.mode, 'model'); assert.equal(model.questions[0], '哪条已有证据可以先核对？'); assert(providerCalls > 0);
    assert.equal(await evaluate("document.documentElement.outerHTML.includes('browser-fixture-server-only')"), false);
    await screenshot('tutor-mock-model.png');
    await navigate(badOrigin);
    const invalid = await evaluate("atlasAPI.askTutor({message:'苏轼',context:{year:1080}})");
    assert.equal(invalid.service.reason, 'response_invalid'); assert(invalid.evidence.some(e => e.chapter?.includes('卷338')));
    assert.deepEqual(errors, [], 'no uncaught browser exceptions');
    Object.assign(report, { scenarios: { C: 'PASS: retrieves Hexi/place/person records and source/missing cards before guiding',
      D: 'PASS: recomputes and explains exact experiment values, formula and version', E: 'PASS: absent/invalid AI gateway falls back; comparison and experiments remain usable' },
      lazyLoaded: true, realModelProviderTested: false, providerAdapterWithMock: true, mobile, latestRequestWins: true,
      minimalContext: true, noBrowserCredentials: true, guardedMapActions: true, uncaughtErrors: errors,
      screenshots: ['tutor-hexi-desktop.png', 'tutor-evidence-desktop.png', 'tutor-experiment-desktop.png', 'tutor-mobile.png', 'tutor-local-fallback.png', 'tutor-mock-model.png'] });
  });
  fs.writeFileSync(path.resolve(__dirname, '../../docs/verification/browser-tutor.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  for (const server of servers) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});
