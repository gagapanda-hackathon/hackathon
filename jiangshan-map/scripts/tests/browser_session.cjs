'use strict';
// Shared zero-dependency CDP helper for locally hosted acceptance pages.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
async function withBrowser(work) {
  const browser = process.argv[2] || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jiangshan-tutor-browser-'));
  const child = spawn(browser, ['--headless=new', '--disable-gpu', '--disable-background-networking', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  let socket, id = 0; const waiting = new Map(), errors = [], requests = [];
  const call = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const n = ++id, timer = setTimeout(() => { waiting.delete(n); reject(new Error(`CDP timeout: ${method}`)); }, 15000);
    waiting.set(n, { resolve, reject, timer }); socket.send(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  try {
    const endpoint = await new Promise((resolve, reject) => {
      let log = ''; const timer = setTimeout(() => reject(new Error('Browser start timed out')), 15000);
      child.on('error', error => { clearTimeout(timer); reject(error); });
      child.stderr.on('data', chunk => { log += chunk; const match = log.match(/DevTools listening on (ws:\/\/\S+)/); if (match) { clearTimeout(timer); resolve(match[1]); } });
    });
    socket = new WebSocket(endpoint); await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    socket.onmessage = event => {
      const message = JSON.parse(event.data);
      if (waiting.has(message.id)) {
        const item = waiting.get(message.id); waiting.delete(message.id); clearTimeout(item.timer);
        if (message.error) item.reject(new Error(JSON.stringify(message.error))); else item.resolve(message.result);
      }
      if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
      if (message.method === 'Network.requestWillBeSent') requests.push(message.params.request);
    };
    await call('Browser.setDownloadBehavior', { behavior: 'deny' });
    const target = await call('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await call('Target.attachToTarget', { targetId: target.targetId, flatten: true });
    const cdp = (method, params) => call(method, params, sessionId);
    await cdp('Runtime.enable'); await cdp('Page.enable'); await cdp('Network.enable');
    await cdp('Network.setBlockedURLs', { urls: ['*://fonts.googleapis.com/*', '*://fonts.gstatic.com/*', '*://stats.deanchen.me/*'] });
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, mobile: false, deviceScaleFactor: 1 });
    const evaluate = async expression => {
      const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    };
    const until = async expression => {
      const start = Date.now();
      while (Date.now() - start < 15000) { if (await evaluate(expression)) return; await new Promise(resolve => setTimeout(resolve, 80)); }
      throw new Error(`Condition timed out: ${expression}`);
    };
    const navigate = async url => { await cdp('Page.navigate', { url }); await until('Boolean(window.atlasAPI?.askTutor)'); };
    const screenshot = async filename => {
      const image = await cdp('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.resolve(__dirname, '../../docs/verification', filename), Buffer.from(image.data, 'base64'));
    };
    await work({ cdp, evaluate, until, navigate, screenshot, errors, requests });
  } finally {
    if (socket?.readyState === 1) { try { await call('Browser.close'); } catch (_) {} socket.close(); }
    child.kill(); for (const item of waiting.values()) { clearTimeout(item.timer); item.reject(new Error('Browser closed')); }
  }
}
module.exports = { withBrowser };
