'use strict';
// Explicit live connectivity check: public keywords only, no model or credentials.
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { createTutorServer } = require('../../server/ai/tutor_gateway.cjs');
(async () => {
  const server = createTutorServer(); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const started = Date.now();
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/ai/tutor`, { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '苏轼为什么被贬黄州？', context: { year: 1080 }, research: { enabled: true } }) });
    if (!response.ok) throw new Error('gateway_unavailable');
    const answer = await response.json(), result = answer.research;
    const report = { status: result.status, query: result.query,
      sources: result.results.map(r => ({ title: r.title, source: r.source, url: r.url })),
      searchedAt: result.searchedAt, elapsedMs: Date.now() - started, serviceMode: answer.service.mode,
      biographyAnswered: /1079 年.*乌台诗案/s.test(answer.answer.text), modelUsed: answer.service.mode === 'model',
      environmentProxyEnabled: process.execArgv.includes('--use-env-proxy') || process.env.NODE_USE_ENV_PROXY === '1' };
    fs.writeFileSync(path.resolve(__dirname, '../../docs/verification/research-live.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2));
    if (result.status !== 'ok' || !report.biographyAnswered) process.exitCode = 1;
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error.name); process.exitCode = 1; });
