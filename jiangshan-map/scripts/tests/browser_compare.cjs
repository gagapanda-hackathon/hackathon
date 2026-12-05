'use strict';
// Zero-dependency browser acceptance via Chromium's DevTools protocol.
// Usage: node scripts/tests/browser_compare.cjs [absolute/chrome/or/msedge.exe]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const os = require('node:os');
const { spawn } = require('node:child_process');
const ROOT = path.resolve(__dirname, '../..');
const browser = process.argv[2] || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const outputDir = path.join(ROOT, 'docs', 'verification');
const tempProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'jiangshan-browser-'));
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  let file;
  try { file = path.resolve(ROOT, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname)); }
  catch (_) { res.writeHead(400).end(); return; }
  if (!file.startsWith(ROOT + path.sep) && file !== ROOT) { res.writeHead(403).end(); return; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) { res.writeHead(404).end(); return; }
  res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});
let child, socket, nextId = 0;
const inflight = new Map(), errors = [];
function call(method, params = {}, sessionId) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { inflight.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 15000);
    inflight.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
}
async function main() {
  fs.mkdirSync(outputDir, { recursive: true });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  child = spawn(browser, ['--headless=new', '--disable-gpu', '--disable-background-networking', '--no-first-run',
    '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${tempProfile}`, 'about:blank'],
  { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  const endpoint = await new Promise((resolve, reject) => {
    let log = '';
    const timer = setTimeout(() => reject(new Error('Browser did not expose DevTools')), 15000);
    child.on('error', reject);
    child.stderr.on('data', chunk => { log += chunk; const m = log.match(/DevTools listening on (ws:\/\/\S+)/); if (m) { clearTimeout(timer); resolve(m[1]); } });
  });
  socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.id && inflight.has(message.id)) {
      const item = inflight.get(message.id); inflight.delete(message.id); clearTimeout(item.timer);
      if (message.error) item.reject(new Error(JSON.stringify(message.error))); else item.resolve(message.result);
    }
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
  };
  await call('Browser.setDownloadBehavior', { behavior: 'deny' });
  const target = await call('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await call('Target.attachToTarget', { targetId: target.targetId, flatten: true });
  const cdp = (method, params) => call(method, params, sessionId);
  await cdp('Runtime.enable'); await cdp('Page.enable'); await cdp('Network.enable');
  await cdp('Network.setBlockedURLs', { urls: ['*://fonts.googleapis.com/*', '*://fonts.gstatic.com/*', '*://stats.deanchen.me/*'] });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  const evaluate = async expression => {
    const result = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  async function until(expression) {
    const start = Date.now();
    while (Date.now() - start < 15000) {
      if (await evaluate(expression)) return;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error('Page condition timed out: ' + expression);
  }
  const screenshot = async filename => {
    const result = await cdp('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(outputDir, filename), Buffer.from(result.data, 'base64'));
  };
  await cdp('Page.navigate', { url: `${origin}/` });
  await until('Boolean(window.atlasAPI?.comparePeriods)');
  await screenshot('baseline-desktop.png');
  const baseline = await evaluate(`({ provinceDisabled: document.getElementById('chk-provinces').disabled,
    oldApi: ['locate','resolvePlace','inspect','openPerson','search'].every(k=>typeof atlasAPI[k]==='function'),
    bodyWidth: document.body.scrollWidth, windowWidth: innerWidth })`);
  assert.equal(baseline.provinceDisabled, false); assert(baseline.oldApi);
  const oldApiSmoke = await evaluate(`(async()=>{const place=await atlasAPI.inspect({year:819,place:'蓝关'});
    const person=await atlasAPI.inspect({person:'苏轼'});const hits=await atlasAPI.search('赤壁');
    return {place:place.polity,person:person.person?.key,hits:hits.length};})()`);
  assert.equal(oldApiSmoke.place, '唐'); assert.equal(oldApiSmoke.person, 'sushi'); assert(oldApiSmoke.hits > 0);
  const panelFeedbackMs = await evaluate(`(()=>{const start=performance.now();document.getElementById('act-compare').click();
    return !document.getElementById('compare-panel').hidden ? performance.now()-start : null;})()`);
  assert(panelFeedbackMs !== null && panelFeedbackMs < 200);
  await until('Boolean(window.atlasApp?._comparePair)');
  await evaluate('atlasApp.closeComparison()');
  const initialCamera = await evaluate('JSON.stringify(atlasApp.camera)');
  const result = await evaluate(`(async()=>{const start=performance.now();const result=await atlasAPI.comparePeriods({yearA:-221,yearB:-60,mode:'swipe'});
    return {result,elapsed:performance.now()-start,paths:[...document.querySelectorAll('#grp-compare-a,#grp-compare-b')].map(g=>g.querySelectorAll('path').length)};})()`);
  assert.equal(result.result.dynastyA, '秦'); assert.equal(result.result.dynastyB, '西汉');
  assert(result.paths.every(n => n > 0));
  const initialCut = await evaluate("document.querySelector('#compare-clip-a rect').getAttribute('width')");
  const mapYear = await evaluate('atlasApp.year');
  await evaluate("document.getElementById('compare-divider').focus()");
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  assert.equal(await evaluate('atlasApp._compareState.splitRatio'), 0.52);
  assert.equal(await evaluate('atlasApp.year'), mapYear, 'divider arrows must not trigger timeline shortcuts');
  assert.notEqual(await evaluate("document.querySelector('#compare-clip-a rect').getAttribute('width')"), initialCut);
  await evaluate("atlasApp.camera.x+=50;atlasApp.camera.w*=0.8;atlasApp._applyCamera(true)");
  await until(`(()=>{const svg=atlasApp.svg,box=svg.getBoundingClientRect(),clip=document.querySelector('#compare-clip-a rect');
    const p=svg.createSVGPoint();p.x=Number(clip.getAttribute('x'))+Number(clip.getAttribute('width'));p.y=0;
    return Math.abs(p.matrixTransform(svg.getScreenCTM()).x-(box.left+box.width*atlasApp._compareState.splitRatio))<1;})()`);
  for (const mode of ['split', 'overlay', 'swipe']) {
    await evaluate(`document.getElementById('compare-mode').value='${mode}';document.getElementById('compare-mode').dispatchEvent(new Event('input'))`);
    const state = await evaluate(`({a:document.getElementById('grp-compare-a').getAttribute('clip-path'),
      b:document.getElementById('grp-compare-b').getAttribute('opacity'),dividerHidden:document.getElementById('compare-divider').hidden})`);
    if (mode === 'overlay') { assert.equal(state.a, null); assert.equal(state.b, '0.85'); }
    else assert.equal(state.a, 'url(#compare-clip-a)');
    await screenshot(`compare-${mode}-desktop.png`);
  }
  const cached = await evaluate(`(async()=>{const start=performance.now();await atlasAPI.comparePeriods({yearA:-221,yearB:-60});return performance.now()-start;})()`);
  // Real pointer drag exercises the captured divider, not just its keyboard handler.
  const rect = await evaluate(`(()=>{const r=document.getElementById('compare-divider').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+40};})()`);
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x + 60, y: rect.y, button: 'left', buttons: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x + 60, y: rect.y, button: 'left', clickCount: 1 });
  assert(await evaluate('atlasApp._compareState.splitRatio > 0.5'));
  await evaluate("document.getElementById('compare-layer-hydro').click()");
  assert.equal(await evaluate("document.querySelector('#grp-compare-a [data-compare-layer=hydro]').style.display"), 'none');
  const shared = await evaluate("AtlasCompare.toQuery(atlasApp._compareState, location.href)");
  await cdp('Page.navigate', { url: shared });
  await until("Boolean(window.atlasApp?._comparePair) && document.getElementById('compare-panel').getAttribute('aria-busy')==='false'");
  assert.equal(await evaluate('atlasApp._compareState.layers.hydro'), false);
  const race = await evaluate(`(async()=>{const a=atlasAPI.comparePeriods({yearA:618,yearB:960});const b=atlasAPI.comparePeriods({yearA:-221,yearB:-60});await Promise.all([a,b]);return atlasApp._comparePair.result.yearA;})()`);
  assert.equal(race, -221);
  // Export is tested by intercepting the finished blob; no download permission is needed.
  await evaluate(`window.__exportBlob=null;window.__originalCreateURL=URL.createObjectURL;URL.createObjectURL=function(blob){if(blob.type==='image/png')window.__exportBlob=blob;return window.__originalCreateURL(blob);}`);
  await evaluate('atlasApp._exportComparisonPng()');
  const png = await evaluate(`(async()=>{if(!window.__exportBlob)return null;const img=await createImageBitmap(window.__exportBlob);
    const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
    return {width:img.width,height:img.height,size:window.__exportBlob.size,background:[...ctx.getImageData(5,5,1,1).data]};})()`);
  assert.equal(png.width, 1400); assert.equal(png.height, 980); assert(png.size > 10000);
  assert.deepEqual(png.background, [243, 238, 228, 255], 'export must use parchment instead of default black SVG fill');
  const exportedPng = await evaluate(`new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.readAsDataURL(window.__exportBlob);})`);
  fs.writeFileSync(path.join(outputDir, 'comparison-export.png'), Buffer.from(exportedPng, 'base64'));
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  await screenshot('compare-mobile.png');
  const mobile = await evaluate(`(()=>{const r=document.getElementById('compare-panel').getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,body:document.body.scrollWidth,mode:atlasApp._compareState.mode};})()`);
  assert(mobile.left >= 0 && mobile.right <= mobile.width);
  assert(mobile.body <= mobile.width, 'mobile should not horizontally overflow');
  await evaluate("document.getElementById('compare-panel').scrollTop=10000");
  const mobileActionsReachable = await evaluate(`(()=>{const p=document.getElementById('compare-panel').getBoundingClientRect(),
    b=document.getElementById('compare-share').getBoundingClientRect();return b.top>=p.top&&b.bottom<=p.bottom;})()`);
  assert(mobileActionsReachable, 'drawer scrolling must expose the share/export controls');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 812, height: 375, deviceScaleFactor: 1, mobile: true });
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await screenshot('compare-mobile-landscape.png');
  const landscape = await evaluate(`(()=>{const r=document.getElementById('compare-panel').getBoundingClientRect();return {top:r.top,bottom:r.bottom,height:innerHeight,body:document.body.scrollWidth,width:innerWidth};})()`);
  assert(landscape.top >= 0 && landscape.bottom <= landscape.height && landscape.body <= landscape.width);
  const error = await evaluate(`atlasAPI.comparePeriods({yearA:0,yearB:741}).catch(e=>e.message)`);
  assert(error.includes('公元 0 年'));
  assert.equal(await evaluate("document.getElementById('grp-compare-a') === null"), true);
  const missing = await evaluate(`(async()=>{const original=atlasApp._fetchSnapshot;atlasApp._comparison.pending.clear();
    atlasApp._fetchSnapshot=async()=>({polities:[]});try{return await atlasAPI.comparePeriods({yearA:-221,yearB:741}).catch(e=>e.message);}
    finally{atlasApp._fetchSnapshot=original;atlasApp._comparison.pending.clear();}})()`);
  assert(missing.includes('缺少可用疆域数据'));
  await evaluate('atlasApp.closeComparison()');
  assert.equal(await evaluate("document.getElementById('compare-panel').hidden"), true);
  // Compare on a clean desktop page so the camera restoration assertion has no resize dependency.
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.navigate', { url: `${origin}/` });
  await until('Boolean(window.atlasAPI?.comparePeriods)');
  const restored = await evaluate(`(async()=>{const before=JSON.stringify(atlasApp.camera);await atlasAPI.comparePeriods({yearA:-221,yearB:-60});atlasApp.camera.x+=30;atlasApp._applyCamera(true);atlasApp.closeComparison();return {before,after:JSON.stringify(atlasApp.camera)};})()`);
  assert.equal(restored.before, restored.after);
  // Sprint 2: actual browser/MCP-shared model, without an AI service.
  const experimentRequest = { experimentId: 'silk_road_route_v1', selectedYear: 741, inputs: {} };
  const firstExperiment = await evaluate(`atlasAPI.runExperiment(${JSON.stringify(experimentRequest)})`);
  assert.equal(firstExperiment.outputs.filter(r => r.applicable).length, 3);
  const mcp = require('../mcp_server');
  const expectedExperiment = mcp.executeMcpTool(mcp.createMcpRuntime(), 'run_experiment', experimentRequest);
  assert.deepEqual(firstExperiment, JSON.parse(JSON.stringify(expectedExperiment)), 'browser and MCP must return identical deterministic results');
  assert.equal(await evaluate("document.querySelectorAll('#grp-experiment-routes path[data-route-id]').length"), 3);
  const consistentPaths = await evaluate(`atlasApp._experimentEngine.getRoutes().every(route=>{
    const expected=route.segments.map(line=>line.map((point,i)=>{const [x,y]=atlasApp.projector.toScreen(...point);return (i?'L':'M')+x.toFixed(1)+' '+y.toFixed(1);}).join('')).join('');
    return document.querySelector('#grp-experiment-routes path[data-route-id='+route.key+']').getAttribute('d')===expected;})`);
  assert(consistentPaths, 'display paths must be the same corridor geometry used by the model');
  await screenshot('experiment-desktop.png');
  const changedRequest = { ...experimentRequest, inputs: { distanceWeight: 0, terrainWeight: 0, riskWeight: 1,
    routeParameters: { silk_hexi: { securityRisk: 3 }, silk_north: { securityRisk: 1 }, silk_south: { securityRisk: 5 } } }, baseline: firstExperiment };
  const changedExperiment = await evaluate(`atlasAPI.runExperiment(${JSON.stringify(changedRequest)})`);
  assert.equal(changedExperiment.outputs.find(r => r.rank === 1).routeId, 'silk_north');
  assert.equal(changedExperiment.baselineDelta.length, 3);
  await evaluate("document.getElementById('experiment-results').scrollIntoView({block:'start'})");
  await screenshot('experiment-results-desktop.png');
  const beforeInvalid = await evaluate('atlasApp._experimentRuns.length');
  await evaluate("document.getElementById('experiment-distanceWeight').value='0.5';document.getElementById('experiment-form').requestSubmit()");
  await until("document.getElementById('experiment-status').textContent.includes('之和必须等于 1')");
  assert.equal(await evaluate('atlasApp._experimentRuns.length'), beforeInvalid);
  assert.equal(await evaluate('document.activeElement.id'), 'experiment-status');
  await evaluate("document.getElementById('experiment-reflection').value='<script>alert(1)</script>：提高安全风险权重改变了排序。';document.getElementById('experiment-save-reflection').click()");
  await evaluate(`(()=>{const originalCreateURL=URL.createObjectURL;window.__reportBlob=null;URL.createObjectURL=function(blob){if(blob.type==='text/html')window.__reportBlob=blob;return originalCreateURL(blob);};document.getElementById('experiment-report').click();})()`);
  const exportedHtml = await evaluate('window.__reportBlob.text()');
  assert(exportedHtml.includes('模型模拟，不代表历史事实') && exportedHtml.includes('&lt;script&gt;') && !exportedHtml.includes('<script>'));
  await evaluate("document.getElementById('experiment-reflection').value='提高安全风险权重后，天山南路在此假设下成本较低。路线起终点不同，排序不能等同真实历史决策。';document.getElementById('experiment-report').click()");
  const sampleReport = await evaluate('window.__reportBlob.text()');
  fs.writeFileSync(path.join(outputDir, 'silk-road-report.html'), sampleReport);
  const raceExperiment = await evaluate(`(async()=>{const a=atlasAPI.runExperiment({experimentId:'silk_road_route_v1',selectedYear:741,inputs:{}});
    const b=atlasAPI.runExperiment({experimentId:'silk_road_route_v1',selectedYear:1001,inputs:{}});const result=await Promise.all([a,b]);return {old:result[0],year:atlasApp._experimentRun.selectedYear,paths:document.querySelectorAll('#grp-experiment-routes path[data-route-id]').length};})()`);
  assert.equal(raceExperiment.old, null); assert.equal(raceExperiment.year, 1001); assert.equal(raceExperiment.paths, 2);
  const runCount = await evaluate('atlasApp._experimentRuns.length');
  await evaluate('atlasAPI.comparePeriods({yearA:-221,yearB:-60})');
  assert.equal(await evaluate("document.getElementById('experiment-panel').hidden && !document.getElementById('grp-experiment-routes')"), true);
  await evaluate('atlasApp._openExperimentLab()');
  assert.equal(await evaluate("Number(document.getElementById('experiment-year').value)"), -60, 'comparison B year must carry into the lab');
  await evaluate(`atlasAPI.runExperiment(${JSON.stringify(experimentRequest)})`);
  assert.equal(await evaluate("document.getElementById('compare-panel').hidden && !document.getElementById('grp-compare-a')"), true);
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  await evaluate("document.getElementById('experiment-panel').scrollTop=0");
  await screenshot('experiment-mobile.png');
  const experimentMobile = await evaluate(`(()=>{const r=document.getElementById('experiment-panel').getBoundingClientRect();return {left:r.left,right:r.right,width:innerWidth,body:document.body.scrollWidth};})()`);
  assert(experimentMobile.left >= 0 && experimentMobile.right <= experimentMobile.width && experimentMobile.body <= experimentMobile.width);
  await evaluate("document.getElementById('experiment-results').scrollIntoView({block:'start'})");
  await screenshot('experiment-results-mobile.png');
  await cdp('Page.navigate', { url: `${origin}/` });
  await until('Boolean(window.atlasAPI?.runExperiment)');
  await evaluate('atlasAPI.listExperiments()');
  assert(await evaluate(`atlasApp._experimentRuns.length>=${runCount}`));
  await evaluate("atlasApp._openExperimentLab();localStorage.setItem('unrelated-test-preference','keep')");
  await until("!document.getElementById('experiment-panel').hidden");
  await evaluate("document.getElementById('experiment-clear').click()");
  assert.equal(await evaluate("localStorage.getItem('jiangshan_experiment_runs_v1')"), null);
  assert.equal(await evaluate("localStorage.getItem('unrelated-test-preference')"), 'keep');
  assert.equal(await evaluate('atlasApp._experimentRuns.length'), 0);
  const noStorage = await evaluate(`(async()=>{const original=Storage.prototype.setItem;Storage.prototype.setItem=function(){throw new Error('blocked');};
    try { await atlasAPI.runExperiment({experimentId:'silk_road_route_v1',selectedYear:741,inputs:{}});return document.getElementById('experiment-status').textContent; }
    finally{Storage.prototype.setItem=original;}})()`);
  assert(noStorage.includes('浏览器未允许保存'));
  const crossModeRace = await evaluate(`(async()=>{const pending=atlasAPI.runExperiment({experimentId:'silk_road_route_v1',selectedYear:741,inputs:{}});
    await atlasAPI.comparePeriods({yearA:-221,yearB:-60});await pending;return {comparison:!document.getElementById('compare-panel').hidden,lab:document.getElementById('experiment-panel').hidden};})()`);
  assert(crossModeRace.comparison && crossModeRace.lab, 'newer comparison must supersede a pending experiment');
  const experimentReport = { browserEqualsMcp: true, geometryConsistent: consistentPaths, applicableRoutes741: 3, applicableRoutes1001: 2,
    baselineDelta: changedExperiment.baselineDelta, mobile: experimentMobile, persistedAndCleared: true, blockedStorageHandled: true, latestRequestWins: true };
  assert.deepEqual(errors, [], 'browser must not report uncaught JavaScript exceptions');
  const report = { scenarios: { A: 'PASS: Qin/Han; split/swipe/overlay; pointer/keyboard; shared camera; restore; deep link; PNG',
    F: 'PASS: supplied modern provinces available; missing historical-prefecture layer disabled; simulated missing snapshot reports an error',
    B: 'PASS: Silk Road model repeatable in browser/MCP; weights, invalid inputs, periods, route overlay, reports and storage',
    E: 'PASS: comparison and experiments work with no AI service configured' },
    experimentReport,
    panelFeedbackMs, firstPairMs: result.elapsed, cachedPairMs: cached, mobile, mobileActionsReachable, landscape, png, oldApiSmoke, browserErrors: errors,
    screenshotFiles: ['baseline-desktop.png', 'compare-split-desktop.png', 'compare-overlay-desktop.png', 'compare-swipe-desktop.png', 'compare-mobile.png', 'experiment-desktop.png', 'experiment-results-desktop.png', 'experiment-mobile.png', 'experiment-results-mobile.png'],
    note: 'Headless desktop Chromium on Windows; external font/telemetry requests blocked. Not a physical mobile-device benchmark.' };
  fs.writeFileSync(path.join(outputDir, 'browser-compare.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (socket?.readyState === 1) {
    try { await call('Browser.close'); } catch (_) {}
    socket.close();
  }
  child?.kill(); server.closeAllConnections(); server.close();
  for (const pending of inflight.values()) { clearTimeout(pending.timer); pending.reject(new Error('Browser closed')); }
  // Chromium owns this generated profile until all child processes exit; retain it in OS temp.
});
