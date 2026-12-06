'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { withBrowser } = require('./browser_session.cjs');
const ROOT = path.resolve(__dirname, '../..'), servers = [];
let sourceCalls = 0;
const fixture = { query: { search: [{ ns: 0, title: '联网联调条目', snippet: '<span class="searchmatch">课堂</span>联调资料，不作为历史结论。' }] } };
async function host(root, online = true) {
  const { createTutorServer } = require(path.join(root, 'server/ai/tutor_gateway.cjs'));
  const server = createTutorServer({ serveStatic: true, rateLimit: 120,
    fetchImpl: () => { throw new Error('A model must not be called in this acceptance run.'); },
    researchFetchImpl: async () => { sourceCalls++; if (!online) throw new Error('simulated-network-failure'); return new Response(JSON.stringify(fixture)); } });
  server.listen(0, '127.0.0.1'); await once(server, 'listening'); servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
}
async function main() {
  fs.mkdirSync(path.join(ROOT, 'docs/verification'), { recursive: true });
  const online = await host(ROOT), offline = await host(ROOT, false);
  const academicRoot = path.join(ROOT, '_academic');
  const academic = fs.existsSync(path.join(academicRoot, 'academic-build.json')) ? await host(academicRoot) : null;
  const report = { modelUsed: false, networkSources: 'controlled fixtures; live connectivity checked separately' };
  await withBrowser(async ({ cdp, evaluate, until, navigate, screenshot, errors }) => {
    await navigate(online);
    const reply = await evaluate("atlasAPI.askTutor({message:'《闻官军收河南河北》中青春是什么意思？',context:{year:763}})");
    assert.match(reply.answer.text, /春光/); assert.equal(reply.service.mode, 'rules'); assert.equal(reply.research.status, 'ok');
    assert.equal(await evaluate('document.getElementById("tutor-online").checked'), true);
    assert.equal(await evaluate('document.querySelectorAll(".tutor-research .tutor-evidence-card a").length'), 2);
    assert.equal(await evaluate('document.querySelector(".tutor-research a").protocol'), 'https:');
    assert.match(await evaluate('document.getElementById("tutor-status").textContent'), /无需连接模型/);
    await screenshot('tutor-research-desktop.png');
    await evaluate('document.querySelector(".tutor-research button").click()');
    await until('atlasApp._tutorLastReply?.research?.query === "联网联调条目"');
    const before = sourceCalls;
    await evaluate('document.getElementById("tutor-online").click()');
    const local = await evaluate("atlasAPI.askTutor({message:'《念奴娇·赤壁怀古》人道是是什么意思？',context:{year:1082}})");
    assert.match(local.answer.text, /相传/); assert.equal(sourceCalls, before);
    const followUp = await evaluate("atlasAPI.askTutor({message:'答案'})");
    assert.match(followUp.answer.text, /解析：/); assert.match(followUp.answer.text, /人道是/);
    assert.match(await evaluate('document.getElementById("tutor-context-heading").textContent'), /1082/);
    await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, mobile: true, deviceScaleFactor: 1 });
    const mobile = await evaluate(`(()=>{const p=document.getElementById('tutor-panel').getBoundingClientRect(),s=document.getElementById('tutor-send').getBoundingClientRect();return {body:document.body.scrollWidth,width:innerWidth,panelRight:p.right,sendBottom:s.bottom,panelBottom:p.bottom,logHeight:document.getElementById('tutor-log').getBoundingClientRect().height};})()`);
    assert(mobile.body <= mobile.width && mobile.panelRight <= mobile.width && mobile.sendBottom <= mobile.panelBottom && mobile.logHeight >= 75);
    await screenshot('tutor-research-mobile.png');
    await cdp('Emulation.setDeviceMetricsOverride', { width: 812, height: 375, mobile: true, deviceScaleFactor: 1 });
    await evaluate('document.getElementById("tutor-send").scrollIntoView({block:"nearest"})');
    const landscape = await evaluate(`(()=>{const s=document.getElementById('tutor-send').getBoundingClientRect();return {body:document.body.scrollWidth,width:innerWidth,sendBottom:s.bottom,height:innerHeight};})()`);
    assert(landscape.body <= landscape.width && landscape.sendBottom <= landscape.height);
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, mobile: false, deviceScaleFactor: 1 });
    await navigate(offline);
    const missingNetwork = await evaluate("atlasAPI.askTutor({message:'《闻官军收河南河北》中青春是什么意思？',context:{year:763}})");
    assert.equal(missingNetwork.research.status, 'unavailable'); assert.match(missingNetwork.answer.text, /春光/);
    assert.match(await evaluate('document.getElementById("tutor-status").textContent'), /联网来源暂不可用/);
    assert.equal(await evaluate('document.querySelectorAll(".tutor-research .tutor-evidence-card a").length'), 0);
    await screenshot('tutor-research-network-unavailable.png');
    // Static hosting: no gateway, the browser calls the same fixed public API contract.
    await cdp('Network.setBlockedURLs', { urls: ['*/api/ai/tutor', '*://fonts.googleapis.com/*', '*://fonts.gstatic.com/*'] });
    await evaluate(`window.__researchCalls = 0;window.__realTutorFetch = window.fetch;window.fetch = async (input, init) => {
      const url = new URL(input, location.href);
      if (['zh.wikipedia.org','zh.wikisource.org'].includes(url.hostname)) { window.__researchCalls++; return new Response(${JSON.stringify(JSON.stringify(fixture))}); }
      return window.__realTutorFetch(input, init);
    };`);
    const staticReply = await evaluate("atlasAPI.askTutor({message:'联网联调条目',context:{year:741}})");
    assert.equal(staticReply.service.reason, 'network_unavailable'); assert.equal(staticReply.research.status, 'ok');
    assert.equal(await evaluate('window.__researchCalls'), 2);
    const staticLocal = await evaluate("atlasAPI.askTutor({message:'《闻官军收河南河北》中青春是什么意思？',context:{year:763},research:{enabled:false}})");
    assert.match(staticLocal.answer.text, /春光/); assert.equal(await evaluate('window.__researchCalls'), 2);
    const race = await evaluate(`(async()=>{const a=atlasAPI.askTutor({message:'苏轼',context:{year:1080},research:{enabled:false}});const b=atlasAPI.askTutor({message:'《念奴娇·赤壁怀古》人道是是什么意思？',context:{year:1082},research:{enabled:false}});await Promise.all([a,b]);return atlasApp._tutorLastReply.answer.text;})()`);
    assert.match(race, /相传/);
    await cdp('Network.setBlockedURLs', { urls: ['*://fonts.googleapis.com/*', '*://fonts.gstatic.com/*'] });
    if (academic) {
      await navigate(academic);
      assert.equal(await evaluate('window.ATLAS_DATASET_PROFILE.distribution'), 'local-academic');
      const academicReply = await evaluate("atlasAPI.askTutor({message:'《念奴娇·赤壁怀古》人道是是什么意思？',context:{year:1082}})");
      assert.equal(academicReply.research.status, 'ok'); assert.match(academicReply.answer.text, /相传/);
      await screenshot('academic-tutor-research.png');
    }
    assert.deepEqual(errors, []);
    Object.assign(report, { noModelAnswers: 'PASS', onlineSourceCardsAndExplore: 'PASS', localToggle: 'PASS',
      networkFailureAnswers: 'PASS', staticBrowserLookup: 'PASS', noGatewayPoetry: 'PASS', lessonFollowUp: 'PASS', latestRequestWins: 'PASS',
      academic: academic ? 'PASS' : 'NOT_RUN', mobile, landscape, uncaughtErrors: errors });
  });
  fs.writeFileSync(path.join(ROOT, 'docs/verification/browser-tutor-research.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  for (const server of servers) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});
