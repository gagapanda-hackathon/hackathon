'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const Core = require('../../js/atlas_tutor_core');
const Research = require('../../js/atlas_tutor_research');
const { AtlasDomainService } = require('../../server/atlas_domain.cjs');
const { createTutorServer } = require('../../server/ai/tutor_gateway.cjs');
const domain = new AtlasDomainService();
const input = { message: '《闻官军收河南河北》中青春是什么意思？', context: { year: 763 } };
const response = rows => new Response(JSON.stringify({ query: { search: rows } }), { headers: { 'Content-Type': 'application/json' } });
const fixture = () => response([{ title: '联网联调条目', ns: 0, snippet: '<span class="searchmatch">联调</span>资料，用于验证检索流程，不作为历史结论。' }]);
async function local(request = input) {
  return Core.guidedResponse(await Core.buildInquiry(request, (name, args) => domain.execute(name, args), domain.getAtlas()));
}
async function host(config, work) {
  const server = createTutorServer({ domain, rateLimit: 120, ...config });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = body => fetch(base + '/api/ai/tutor', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify(body) });
  try { await work(post, base); } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}
test('no-model poetry answers use the existing lesson, explain the selected word and preserve imagined routes', async () => {
  const reply = await local();
  assert.match(reply.answer.text, /青春.*春光/s); assert(!reply.answer.text.includes('故垒'));
  assert(reply.evidence.some(e => e.entityType === 'poem' && e.url.includes('wikisource')));
  const route = await local({ ...input, message: '《闻官军收河南河北》的归程是什么？' });
  assert.match(route.answer.text, /想象路线/); assert(route.mapActions.some(a => a.year === 763));
  const sushi = await local({ ...input, message: '《念奴娇·赤壁怀古》人道是是什么意思？' });
  assert.match(sushi.answer.text, /相传/); assert(sushi.mapActions.some(a => a.year === 208));
  assert(sushi.mapActions.some(a => a.year === 1082));
  const exercise = await local({ ...input, message: '《念奴娇·赤壁怀古》给我一道练习题' });
  assert.match(exercise.answer.text, /哪三个字/); assert(!exercise.answer.text.includes('解析：'));
  const family = await local({ ...input, message: '妻子是什么意思？' }); assert.match(family.answer.text, /妻子和儿女/);
  const libation = await local({ ...input, message: '酹是什么意思？' }); assert.match(libation.answer.text, /将酒洒地或洒水/);
});
test('local biographies and event search provide actual project records instead of a generic hint', async () => {
  const bio = await local({ message: '苏轼为什么被贬黄州？', context: { year: 1080 } });
  assert.match(bio.answer.text, /1079 年.*乌台诗案/s); assert.match(bio.answer.text, /1080 年.*黄州/s);
  const event = await local({ message: '安史之乱发生在哪一年？', context: { year: 755 } });
  assert.match(event.answer.text, /755/); assert(event.evidence.length > 0);
  const missing = await local({ message: '毫无记录的虚构知识条目', context: { year: 741 } });
  assert.match(missing.answer.text, /未获得足以/);
});
test('search uses fixed HTTPS providers, minimal keywords and bounded plain excerpts without credentials', async () => {
  assert.equal(Research.queryFor({ message: '继续查证：联网联调条目' }), '联网联调条目');
  assert.equal(Research.queryFor({ message: '《地理探索》是什么？' }), '地理探索');
  const calls = [];
  const client = Research.createClient({ fetchImpl: async (url, init) => { calls.push({ url, init }); return fixture(); } });
  const result = await client.search(Research.queryFor({ ...input, history: [{ role: 'user', content: 'private-history' }] }));
  assert.equal(result.status, 'ok'); assert.equal(calls.length, 2);
  for (const call of calls) {
    const url = new URL(call.url);
    assert(Research.SOURCES.some(s => url.hostname === s.host)); assert.equal(url.protocol, 'https:');
    assert.equal(url.searchParams.get('srsearch'), '闻官军收河南河北');
    assert.equal(call.init.redirect, 'error'); assert.equal(call.init.credentials, 'omit');
    assert(!JSON.stringify(call).includes('private-history')); assert(!call.init.headers.Authorization);
  }
  assert(result.results.every(r => !r.excerpt.includes('<span') && Research.safeSourceUrl(r.url)));
  Core.assertSchema(Core.withResearch(await local(), result), Core.RESPONSE_SCHEMA);
  assert.equal(Research.safeSourceUrl('javascript:alert(1)'), null);
  assert.equal(Research.safeSourceUrl('https://zh.wikipedia.org.evil.example/wiki/Test'), null);
  assert.equal(Research.safeSourceUrl('https://zh.wikipedia.org:8888/wiki/Test'), null);
});
test('successful queries cache for five minutes; failed searches can be retried immediately', async () => {
  let calls = 0, time = 0;
  const client = Research.createClient({ now: () => time, fetchImpl: async () => { calls++; return fixture(); } });
  const first = await client.search('联调'); assert.equal(first.cached, false);
  const cached = await client.search('联调'); assert.equal(cached.cached, true); assert.equal(calls, 2);
  time = 300001; await client.search('联调'); assert.equal(calls, 4);
  let failures = 0;
  const broken = Research.createClient({ fetchImpl: async () => { failures++; throw new Error('unreachable'); } });
  assert.equal((await broken.search('重试')).status, 'unavailable'); await broken.search('重试'); assert.equal(failures, 4);
});
test('unreachable, empty, malformed, oversized and hanging responses are bounded and do not fabricate sources', async () => {
  for (const fetchImpl of [async () => { throw new Error('private-error'); }, async () => new Response('{'),
    async () => new Response('x'.repeat(65537)), async () => new Response('', { status: 302 }), () => new Promise(() => {})]) {
    const started = Date.now();
    const found = await Research.createClient({ fetchImpl, timeoutMs: 25 }).search('无结果');
    assert.equal(found.status, 'unavailable'); assert.deepEqual(found.results, []); assert(Date.now() - started < 1000);
    assert(!JSON.stringify(found).includes('private-error'));
  }
  assert.equal((await Research.createClient({ fetchImpl: async () => response([]) }).search('空检索')).status, 'empty');
  let called = false;
  const client = Research.createClient({ fetchImpl: async () => { called = true; return fixture(); } });
  const controller = new AbortController(); controller.abort();
  await client.search('已取消', { signal: controller.signal }); assert.equal(called, false);
});
test('online sources are fetched for the turn, and a model failure is reported instead of answered locally', async () => {
  // Without a provider the turn is refused, but the request is still validated the same way.
  await host({ researchFetchImpl: fixture }, async post => {
    const response = await post({ ...input, research: { enabled: true } });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error.message, /尚未配置模型/);
  });
  // A provider that cannot be reached surfaces as an error; the key never leaks.
  await host({ provider: 'openai-compatible', model: 'fixture', apiKey: 'fixture-only', apiBaseUrl: 'http://127.0.0.1:9900/v1',
    researchFetchImpl: fixture, fetchImpl: async () => { throw new Error('model-unavailable'); } }, async post => {
    const response = await post({ ...input, research: { enabled: true } });
    assert.equal(response.status, 400);
    const body = await response.json();
    assert.match(body.error.message, /模型服务暂不可用|超时/);
    assert(!JSON.stringify(body).includes('fixture-only'));
  });
  await host({ provider: 'openai-compatible', model: 'fixture', apiKey: 'fixture-only', apiBaseUrl: 'http://127.0.0.1:9900/v1',
    timeoutMs: 230, researchFetchImpl: fixture, fetchImpl: () => new Promise(() => {}) }, async post => {
    const response = await post({ ...input, research: { enabled: true } });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error.message, /超时/);
  });
});
test('an offline source lookup does not break the turn, and research can be switched off', async () => {
  let calls = 0;
  await host({ researchFetchImpl: async () => { calls++; throw new Error('offline'); } }, async post => {
    // The source lookup is attempted (once per source) and the turn still fails for the missing model, not for the network.
    const response = await post({ ...input, research: { enabled: true } });
    assert.equal(response.status, 400);
    assert.equal(calls, 2);
    await post({ ...input, research: { enabled: false } }); assert.equal(calls, 2);
  });
  await host({ researchEnabled: false, researchFetchImpl: () => { throw new Error('must not call'); } }, async (post, base) => {
    assert.equal((await post({ ...input, research: { enabled: true } })).status, 400);
    const health = await fetch(base + '/api/ai/health').then(r => r.json()); assert.equal(health.researchAvailable, false);
  });
});
