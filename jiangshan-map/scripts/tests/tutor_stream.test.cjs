'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const Core = require('../../js/atlas_tutor_core');
const Stream = require('../../js/atlas_tutor_stream');
const { AtlasDomainService } = require('../../server/atlas_domain.cjs');
const { createTutorServer } = require('../../server/ai/tutor_gateway.cjs');
const { answerChunks } = require('../../server/ai/agent_turn.cjs');
const domain = new AtlasDomainService();
const request = { message: '把地图移到 741 年的长安', context: { year: 741 } };
const providerConfig = { provider: 'openai-compatible', model: 'fixture', apiKey: 'fixture-key', apiBaseUrl: 'http://127.0.0.1:9900/v1' };
function body(chunks) {
  return new ReadableStream({ start(controller) {
    for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(chunk)}\n\n`));
    controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
    controller.close();
  } });
}
async function host(options) {
  const server = createTutorServer({ domain, rateLimit: 120, researchEnabled: false, ...options });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}
async function close(server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
async function streamEvents(base) {
  const response = await fetch(`${base}/api/ai/tutor/stream`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify(request) });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/event-stream/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  return Stream.parseSse(await response.text());
}
test('stream sends status, then sources, then live answer deltas, then exactly one schema-valid final', async () => {
  const prose = '先看地图上的长安，再核对《资治通鉴》。长安在 741 年属关内道。';
  const { server, base } = await host({ ...providerConfig, timeoutMs: 8000, firstTokenMs: 2000, fetchImpl: async () => {
    return new Response(body([{ choices: [{ delta: { content: prose.slice(0, 12) } }] }, { choices: [{ delta: { content: prose.slice(12) } }] }]),
      { headers: { 'Content-Type': 'text/event-stream' } });
  } });
  try {
    const events = await streamEvents(base);
    const names = events.map(event => event.event);
    assert.equal(names[0], 'status');
    assert.equal(names.at(-1), 'final');
    assert.equal(names.filter(name => name === 'final').length, 1);
    const firstDelta = names.indexOf('delta');
    assert(firstDelta > 0);
    const leading = names.slice(0, firstDelta);
    assert(leading.filter(name => name === 'source').length >= 1);
    assert(!names.slice(firstDelta).includes('source'));
    assert(leading.includes('status'));
    const final = Core.assertSchema(events.at(-1).data, Core.RESPONSE_SCHEMA);
    assert.equal(final.service.mode, 'model');
    assert.equal(final.service.reason, 'ready');
    const deltas = events.filter(event => event.event === 'delta').map(event => event.data.text);
    assert(deltas.length >= 2, 'prose is streamed sentence by sentence');
    assert.equal(deltas.join(''), final.answer.text);
    assert.equal(final.answer.text, prose);
    for (const source of events.filter(event => event.event === 'source')) {
      assert(source.data.id && ['evidence', 'web'].includes(source.data.kind));
    }
  } finally { await close(server); }
});
test('the model prose is used as written; a fabricated sentence is hidden, not the whole answer', async () => {
  const reply = text => new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), { headers: { 'Content-Type': 'application/json' } });
  const free = '先读《资治通鉴》，再对照地图观察 741 年的长安。';
  const model = await host({ ...providerConfig, timeoutMs: 8000, fetchImpl: async () => reply(free) });
  try {
    const events = await streamEvents(model.base);
    const final = events.at(-1).data;
    assert.equal(final.service.mode, 'model');
    assert.equal(final.answer.text, free, 'the model prose is used as written');
    assert(final.questions.length > 0, 'follow-up questions come from the sealed template');
    assert(final.uncertainties.length >= 1, 'uncertainty notes are kept');
    assert(!events.some(event => event.event === 'error'));
  } finally { await close(model.server); }

  const mixed = '长安在 741 年属关内道。此事发生于 1234 年。建议先看地形。';
  const partial = await host({ ...providerConfig, timeoutMs: 8000, fetchImpl: async () => reply(mixed) });
  try {
    const events = await streamEvents(partial.base);
    const final = events.at(-1).data;
    assert.equal(final.service.mode, 'model');
    assert(!final.answer.text.includes('1234'), 'the fabricated sentence never reaches the learner');
    assert.match(final.answer.text, /关内道/); assert.match(final.answer.text, /地形/);
    assert(final.uncertainties.some(note => note.includes('已隐藏')), 'the omission is disclosed');
  } finally { await close(partial.server); }

  const fabricated = await host({ ...providerConfig, timeoutMs: 8000, fetchImpl: async () => reply('此事发生于 1234 年。') });
  try {
    const events = await streamEvents(fabricated.base);
    // Nothing verifiable survived, so the turn fails explicitly — it never falls back to a rule answer.
    const failed = events.find(event => event.event === 'error');
    assert(failed && failed.data.code === 'ungrounded');
    assert.equal(events.filter(event => event.event === 'final').length, 0);
    assert(!events.some(event => event.event === 'delta' && event.data.text.includes('1234')));
  } finally { await close(fabricated.server); }
});
test('a failing provider degrades inside the stream and releases the concurrency slot', async () => {
  const { server, base } = await host({ ...providerConfig, timeoutMs: 5000, fetchImpl: async () => new Response('private-provider-detail', { status: 500 }) });
  try {
    const events = await streamEvents(base);
    const failed = events.find(event => event.event === 'error');
    assert(failed && failed.data.code === 'provider_unavailable');
    assert(!JSON.stringify(failed.data).includes('private-provider-detail'));
    assert.equal(events.filter(event => event.event === 'final').length, 0, 'no answer is substituted');
    // The slot is released even though the turn failed: the next request is refused for setup, not for capacity.
    for (let attempt = 0; attempt < 4; attempt++) {
      const response = await fetch(`${base}/api/ai/tutor`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify(request) });
      assert.notEqual(response.status, 429, 'a closed stream must return its slot');
    }
  } finally { await close(server); }
});
test('the streaming endpoint refuses with a setup error when no provider is configured', async () => {
  const { server, base } = await host({});
  try {
    const events = await streamEvents(base);
    const failed = events.find(event => event.event === 'error');
    assert(failed && failed.data.code === 'not_configured');
    assert.match(failed.data.message, /尚未配置模型/);
    assert.equal(events.filter(event => event.event === 'final').length, 0);
  } finally { await close(server); }
});
test('browser-side parser and reducer rebuild the answer without trusting partial JSON', () => {
  const text = 'event: status\ndata: {"phase":"tools"}\n\nevent: source\ndata: {"id":"E1","kind":"evidence","title":"宋史","url":null}\n\n' +
    'event: delta\ndata: {"text":"甲\\n"}\n\nevent: delta\ndata: {"text":"乙"}\n\n: ping\n\nevent: final\ndata: {"answer":{"text":"甲\\n乙"},"sources":[]}\n\n';
  const events = Stream.parseSse(text.replace(/\n/g, '\r\n'));
  assert.deepEqual(events.map(event => event.event), ['status', 'source', 'delta', 'delta', 'final']);
  const parser = Stream.createParser();
  const reducer = Stream.createReducer();
  const halves = ['event: delta\ndata: {"text":"甲"}\n\nev', 'ent: delta\ndata: {"text":"乙"}\n\n'];
  for (const half of halves) for (const event of parser.push(half)) reducer.push(event);
  assert.equal(reducer.state.text, '甲乙');
  reducer.push({ event: 'source', data: { id: 'E1', kind: 'evidence', title: '宋史', url: null } });
  reducer.push({ event: 'source', data: { id: 'E1', kind: 'evidence', title: '宋史', url: null } });
  reducer.push({ event: 'source', data: { id: 'W1', kind: 'web', title: '条目', url: 'https://example.com' } });
  assert.deepEqual(reducer.state.sources.map(source => source.id), ['E1', 'W1']);
  reducer.push({ event: 'error', data: { code: 'provider_unavailable', message: 'x', fallback: 'local_rules' } });
  assert.equal(reducer.state.error.code, 'provider_unavailable');
  reducer.push({ event: 'final', data: { answer: { text: '完整正文' }, sources: [{ id: 'E2', kind: 'evidence', title: 'T', url: null }] } });
  assert.equal(reducer.state.text, '完整正文'); assert.deepEqual(reducer.state.sources.map(source => source.id), ['E2']);
});
