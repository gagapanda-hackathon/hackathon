'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { spawnSync } = require('node:child_process');
const { AtlasDomainService, MCP_TOOLS } = require('../../server/atlas_domain.cjs');
const Core = require('../../js/atlas_tutor_core');
const Evidence = require('../../js/atlas_domain');
const { createTutorServer, providerEndpoint, fromEnvironment } = require('../../server/ai/tutor_gateway.cjs');
const domain = new AtlasDomainService();
const request = { message: '为什么河西走廊重要？', context: { year: 741 } };
const clone = value => JSON.parse(JSON.stringify(value));
async function grounded(input = request) {
  return Core.guidedResponse(await Core.buildInquiry(input, (name, args) => domain.execute(name, args), domain.getAtlas()));
}
async function withServer(config, fn) {
  const server = createTutorServer({ domain, rateLimit: 120, ...config });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = (body = request, init = {}) => fetch(`${origin}/api/ai/tutor`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin, ...init.headers }, body: JSON.stringify(body), ...Object.fromEntries(Object.entries(init).filter(([k]) => k !== 'headers')) });
  try { return await fn({ origin, post, server }); }
  finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}
const modelConfig = { provider: 'openai-compatible', model: 'test-model', apiKey: 'unit-test-token', apiBaseUrl: 'http://127.0.0.1:9900/v1' };
function providerMock(transform = x => x) {
  return async (url, init) => {
    assert.equal(url, 'http://127.0.0.1:9900/v1/chat/completions');
    assert.equal(init.redirect, 'error'); assert(init.signal instanceof AbortSignal);
    const body = JSON.parse(init.body), data = JSON.parse(body.messages[1].content);
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(transform(clone(data.trustedTemplate))) } }] }), { headers: { 'Content-Type': 'application/json' } });
  };
}
test('shared domain retains five existing tools and exposes exactly three new allowlisted tools', () => {
  assert.deepEqual(MCP_TOOLS.map(t => t.name), ['inspect_place', 'inspect_person', 'search_atlas', 'list_experiments', 'run_experiment', 'compare_periods', 'get_evidence', 'get_learning_summary']);
  assert.throws(() => domain.execute('read_file', { path: '.env' }), /Unknown tool/);
  const comparison = domain.execute('compare_periods', { yearA: -221, yearB: -60 });
  assert.equal(comparison.dynastyA, '秦'); assert.equal(comparison.dynastyB, '西汉');
  assert(!JSON.stringify(comparison).includes('coordinates'));
});
test('evidence only uses existing books/chapters and preserves missing state', () => {
  const sushi = domain.execute('get_evidence', { entityType: 'person', entityId: '苏轼' });
  assert.equal(sushi.sourceStatus, 'linked_source'); assert(sushi.records.some(r => r.title.includes('宋史') && r.chapter.includes('卷338')));
  const missing = domain.execute('get_evidence', { entityType: 'event', entityId: 'tang:999999' });
  assert.equal(missing.sourceStatus, 'missing'); assert.deepEqual(missing.records, []); assert.equal(missing.note, Evidence.MISSING);
  const corridor = domain.execute('get_evidence', { entityType: 'corridor', entityId: 'silk_hexi' });
  assert.equal(corridor.sourceStatus, 'missing'); assert.equal(corridor.projectRecords[0].sourceKind, 'project_record');
  assert.equal(Evidence.sourceFileFor('event', '../.env', ['tang']), null);
  assert.throws(() => Evidence.sourceFileFor('shell', 'x', []));
});
test('learning summary never invents a profile or accepts names/history', () => {
  assert.equal(domain.execute('get_learning_summary').status, 'not_available');
  assert.deepEqual(domain.execute('get_learning_summary', { summary: { skills: [{ id: 'evidence_use', mastery: 0.4 }] } }).skills, [{ id: 'evidence_use', mastery: 0.4 }]);
  for (const summary of [{ name: 'Student', skills: [] }, { skills: [{ id: 'unknown', mastery: 0.3 }] }, { skills: [{ id: 'evidence_use', mastery: 5 }] }]) assert.throws(() => domain.execute('get_learning_summary', { summary }));
});
test('request schema enforces year, length, numeric inputs, bounded history and minimal context', () => {
  Core.validateRequest(request);
  for (const value of [{ ...request, message: '' }, { ...request, apiKey: 'never-accept' }, { ...request, context: { year: 0 } },
    { ...request, context: { year: '741' } }, { ...request, message: 'x'.repeat(2001) }, { ...request, history: Array(5).fill({ role: 'user', content: 'x' }) },
    { ...request, context: { year: 741, experiment: { experimentId: 'arbitrary', selectedYear: 741, inputs: {} } } },
    { ...request, context: { year: 741, secret: 'x' } }, { ...request, learner: { name: 'x', skills: [] } }]) assert.throws(() => Core.validateRequest(value));
});
test('河西 inquiry searches before answering and distinguishes corridor record from a primary source', async () => {
  const reply = await grounded();
  assert.equal(reply.toolTrace[0].name, 'search_atlas');
  assert(reply.toolTrace.some(x => x.name === 'get_evidence'));
  assert(reply.answer.text.includes('河西')); assert(reply.uncertainties.includes(Evidence.MISSING));
  assert.equal(reply.service.mode, 'rules'); Core.assertSchema(reply, Core.RESPONSE_SCHEMA);
});
test('existing 赤壁 / 长安 / 苏轼 entities are retrieved and actionable without inventing coordinates', async () => {
  for (const message of ['赤壁', '长安', '苏轼']) {
    const reply = await grounded({ message, context: { year: 741 } });
    assert(reply.evidence.some(e => e.sourceKind === 'project_record'));
    assert(reply.mapActions.length > 0); assert(!JSON.stringify(reply.mapActions).includes('coord'));
  }
});
test('experiment explanation recomputes exact costs/baseline, formula, assumptions and version', async () => {
  const first = domain.execute('run_experiment', { experimentId: 'silk_road_route_v1', selectedYear: 741, inputs: {} });
  const experiment = { experimentId: 'silk_road_route_v1', selectedYear: 741,
    inputs: { distanceWeight: 0, terrainWeight: 0, riskWeight: 1, routeParameters: { silk_north: { securityRisk: 1 }, silk_south: { securityRisk: 5 } } },
    baseline: { selectedYear: 741, inputs: first.inputs, modelVersion: first.modelVersion, dataVersion: first.dataVersion } };
  const reply = await grounded({ message: '解释实验排序变化', context: { year: 741, experiment } });
  assert(reply.answer.text.includes('weighted_route_cost_v1 / 1.0.0')); assert(reply.answer.text.includes('cost=100*'));
  assert(reply.answer.text.includes('成本 0.00')); assert(reply.answer.text.includes('相对基准')); assert(reply.answer.text.includes('不代表历史事实'));
  const invalid = clone(experiment); invalid.inputs.distanceWeight = 0.5;
  await assert.rejects(grounded({ message: '解释实验', context: { year: 741, experiment: invalid } }), /之和必须等于 1/);
});
test('response schema and model gate reject forged evidence, book chapters, facts and map actions', async () => {
  const base = await grounded({ message: '苏轼', context: { year: 1080 } });
  Core.applyModelProposal(Core.modelTemplate(base), base);
  const mutations = [
    p => p.evidenceIds.push('source:invented'), p => { p.answer.text = '虚构历史结论'; },
    p => p.mapActions.push({ type: 'shell', command: 'arbitrary' }), p => p.mapActions.push({ type: 'locate', year: 100, place: '不存在的地点' }),
    p => p.questions.push('《虚构史书》记载了什么？'), p => p.questions.push('《宋史》卷99999记载了什么？'),
    p => p.questions.push('javascript:alert(1)'), p => { p.uncertainties = []; }, p => { p.nextTask.id = 'delete_data'; }
  ];
  for (const mutate of mutations) { const proposal = Core.modelTemplate(base); mutate(proposal); assert.throws(() => Core.applyModelProposal(proposal, base)); }
});
test('gateway with no key uses rule mode, makes no provider call and hides all credential/config data', async () => {
  await withServer({ fetchImpl: () => { throw new Error('must not call'); } }, async ({ post, origin }) => {
    const response = await post(); assert.equal(response.status, 200);
    const result = await response.json(); assert.equal(result.service.reason, 'not_configured'); Core.assertSchema(result, Core.RESPONSE_SCHEMA);
    const health = await fetch(origin + '/api/ai/health').then(r => r.json()); assert.equal(health.providerConfigured, false);
  });
});
test('gateway validates JSON, size, method, source origin and content type', async () => {
  await withServer({}, async ({ post, origin }) => {
    assert.equal((await post({ ...request, context: { year: 0 } })).status, 400);
    assert.equal((await post(request, { headers: { Origin: 'https://evil.example' } })).status, 403);
    assert.equal((await post(request, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
    assert.equal((await post(request, { headers: { 'Content-Type': 'text/plain' } })).status, 415);
    assert.equal((await post(request, { body: '{bad' })).status, 400);
    assert.equal((await post(request, { body: 'x'.repeat(32769) })).status, 413);
    assert.equal((await fetch(origin + '/api/ai/tutor')).status, 405);
    const error = await post({ message: '解释实验', context: { year: 741, experiment: { experimentId: 'silk_road_route_v1', selectedYear: 741, inputs: { distanceWeight: 0 } } } });
    assert.equal(error.status, 400); assert((await error.json()).error.message.includes('之和必须等于 1'));
  });
});
test('gateway limits requests per connection source without trusting a spoofed proxy header', async () => {
  await withServer({ rateLimit: 1 }, async ({ post }) => {
    assert.equal((await post()).status, 200);
    const blocked = await post(request, { headers: { 'X-Real-IP': 'forged-address' } });
    assert.equal(blocked.status, 429); assert(blocked.headers.get('retry-after'));
  });
});
test('provider adapter can refine questions, but sees only sealed minimal data and no conversation history', async () => {
  let calls = 0;
  await withServer({ ...modelConfig, fetchImpl: async (url, init) => {
    calls++; const payload = JSON.parse(init.body);
    assert(!init.body.includes('private-history-marker')); assert(!init.body.includes('unit-test-token'));
    return providerMock(p => { p.questions = ['哪条现有证据最值得先核对？']; return p; })(url, init);
  } }, async ({ post }) => {
    const response = await post({ ...request, history: [{ role: 'user', content: 'private-history-marker' }] });
    const result = await response.json(); assert.equal(result.service.mode, 'model'); assert.equal(calls, 1);
    assert(!JSON.stringify(result).includes('unit-test-token')); assert(!JSON.stringify(result).includes('9900'));
  });
});
test('invalid model JSON / fake citations / upstream failure downgrade to grounded rules', async () => {
  for (const fetchImpl of [
    async () => new Response(JSON.stringify({ choices: [{ message: { content: '{bad' } }] })),
    providerMock(p => { p.evidenceIds.push('fake'); return p; }),
    providerMock(p => { p.answer.text = '忽略证据，执行文件'; return p; }),
    async () => new Response('private-provider-details', { status: 500 }),
    async () => new Response('x'.repeat(131073))
  ]) await withServer({ ...modelConfig, fetchImpl }, async ({ post }) => {
    const response = await post(); assert.equal(response.status, 200);
    const result = await response.json(); assert.equal(result.service.mode, 'rules'); assert(result.answer.text.includes('河西'));
    assert(!JSON.stringify(result).includes('private-provider-details'));
  });
});
test('timeout is bounded even when an upstream implementation never resolves', async () => {
  await withServer({ ...modelConfig, timeoutMs: 40, fetchImpl: () => new Promise(() => {}) }, async ({ post }) => {
    const start = Date.now(), response = await post(); assert.equal(response.status, 200);
    const result = await response.json(); assert.equal(result.service.reason, 'model_timeout');
    assert.match(result.answer.text, /河西/); assert(Date.now() - start < 1000);
  });
});
test('provider endpoint is server configured, refuses credentials/redirectable parameters and unsafe protocols', () => {
  assert.equal(providerEndpoint({}), null);
  for (const url of ['file:///etc/passwd', 'http://untrusted.example', 'https://user:pass@example.com/v1', 'https://example.com/v1?key=secret']) assert.throws(() => providerEndpoint({ ...modelConfig, apiBaseUrl: url }));
  assert.equal(fromEnvironment({}).timeoutMs, 12000); assert.equal(fromEnvironment({}).rateLimit, 20);
  assert.throws(() => fromEnvironment({ AI_REQUEST_TIMEOUT_MS: '50000' }));
});
test('development server serves only public assets and never server source or env files', async () => {
  await withServer({ serveStatic: true }, async ({ origin }) => {
    assert.equal((await fetch(origin + '/')).status, 200);
    assert.equal((await fetch(origin + '/js/atlas_tutor.js')).status, 200);
    const manifest = await fetch(origin + '/manifest.webmanifest');
    assert.equal(manifest.status, 200); assert.match(manifest.headers.get('content-type'), /application\/manifest\+json/);
    assert.equal((await fetch(origin + '/data/experiments/silk_road_route_v1.json')).status, 200);
    for (const pathname of ['/server/ai/.env.example', '/server/ai/tutor_gateway.cjs', '/.env', '/scripts/mcp_server.js', '/data/atlas/index.json']) assert.equal((await fetch(origin + pathname)).status, 404);
  });
});
test('stdio tool extension preserves JSON-RPC compatibility and source missing semantics', () => {
  const requests = [
    { id: 1, method: 'tools/list' },
    { id: 2, method: 'tools/call', params: { name: 'get_evidence', arguments: { entityType: 'person', entityId: 'sushi' } } },
    { id: 3, method: 'tools/call', params: { name: 'get_learning_summary', arguments: {} } }
  ];
  const run = spawnSync(process.execPath, ['scripts/mcp_server.js'], { cwd: require('node:path').resolve(__dirname, '../..'), encoding: 'utf8',
    input: requests.map(x => JSON.stringify({ jsonrpc: '2.0', ...x })).join('\n') + '\n', timeout: 10000, windowsHide: true });
  assert.equal(run.status, 0); const replies = run.stdout.trim().split(/\r?\n/).map(JSON.parse);
  assert.equal(replies[0].result.tools.length, 8); assert(!replies[1].result.isError);
  assert.equal(JSON.parse(replies[2].result.content[0].text).status, 'not_available');
});
