'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { AtlasDomainService, MCP_TOOLS } = require('../../server/atlas_domain.cjs');
const Core = require('../../js/atlas_tutor_core');
const Chat = require('../../js/atlas_tutor_chat');
const domain = new AtlasDomainService();
const request = { message: '为什么河西走廊重要？', context: { year: 741 } };
async function grounded(input = request) {
  return Core.guidedResponse(await Core.buildInquiry(input, (name, args) => domain.execute(name, args), domain.getAtlas()));
}
test('locate_place is a declared tool that returns a schema-valid map action without moving the camera', () => {
  const tool = MCP_TOOLS.find(entry => entry.name === 'locate_place');
  // Either a place plus a year, or a period on its own: both are valid requests.
  assert(tool && Object.keys(tool.inputSchema.properties).includes('period'));
  assert(Core.ACTION_TOOLS.includes('locate_place'));
  const resolved = domain.execute('locate_place', { year: 741, place: '长安' });
  assert.equal(resolved.place, '长安'); assert.equal(resolved.year, 741); assert(Array.isArray(resolved.coord));
  assert.deepEqual(Core.assertSchema(resolved.action, Core.ACTION_SCHEMA), { type: 'locate', year: 741, place: '长安' });
  const period = domain.execute('locate_place', { period: '清朝' });
  assert.equal(period.dynasty, '清'); assert(period.year >= 1644 && period.year <= 1912);
  assert.deepEqual(Core.assertSchema(period.action, Core.ACTION_SCHEMA), { type: 'period', year: period.year, period: '清' });
  assert.throws(() => domain.execute('locate_place', { period: '汉' }), /对应多个时期/);
  assert.throws(() => domain.execute('locate_place', { period: '火星王朝' }), /未能识别时期/);
  assert.throws(() => domain.execute('locate_place', { year: 741, place: '不存在的地点' }), /Could not resolve/);
  assert.throws(() => domain.execute('locate_place', { year: 0, place: '长安' }), /非 0 整数年份/);
  assert.throws(() => domain.execute('locate_place', {}), /地名或时期/);
});
test('unknown, null-returning and non-locating tools stay outside the map action pipeline', async () => {
  const reply = await grounded();
  for (const action of reply.mapActions) Core.assertSchema(action, Core.ACTION_SCHEMA);
  assert(Core.mergeActions(reply.mapActions, [{ type: 'locate', year: 741, place: '长安' }]).length <= 3);
  const filtered = Core.mergeActions([{ type: 'shell', command: 'rm -rf /' }], [{ type: 'locate', year: 741, place: '长安' }]);
  assert.deepEqual(filtered, [{ type: 'locate', year: 741, place: '长安' }]);
  const deduped = Core.mergeActions([{ type: 'locate', year: 741, place: '长安' }], [{ place: '长安', year: 741, type: 'locate' }, { type: 'locate', year: 742, place: '长安' }]);
  assert.equal(deduped.length, 2);
});
test('sources are numbered per evidence order and append web results after the evidence set', async () => {
  const base = await grounded();
  assert.equal(base.sources.length, base.evidence.length);
  base.sources.forEach((source, index) => { assert.equal(source.id, `E${index + 1}`); assert.equal(source.kind, 'evidence'); });
  const research = { query: '河西走廊', status: 'ok', cached: false, searchedAt: null, note: '',
    results: [{ title: '联网条目', excerpt: '摘录', source: '维基百科', url: 'https://zh.wikipedia.org/wiki/Test' }] };
  const merged = Core.withResearch(base, research);
  assert.deepEqual(merged.sources.slice(base.evidence.length).map(source => [source.id, source.kind]), [['W1', 'web']]);
  assert.equal(merged.service.mode, 'rules'); assert.equal(merged.identity, 'history-teacher');
});
test('planHistory keeps the newest messages inside both the item and character budget', () => {
  const messages = Array.from({ length: 25 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: `第${index}条` }));
  const planned = Core.planHistory(messages);
  assert.equal(planned.truncated, true); assert(planned.history.length <= 20);
  assert.equal(planned.dropped, 25 - planned.history.length);
  assert.equal(planned.history.at(-1).content, '第24条');
  assert.equal(Core.planHistory(messages, { maxItems: 4 }).history.length, 4);
  const long = Core.planHistory([{ role: 'user', content: '字'.repeat(9000) }]);
  assert.equal(Array.from(long.history[0].content).length, 4000);
  const budget = Core.planHistory(Array.from({ length: 10 }, () => ({ role: 'user', content: 'x'.repeat(4000) })));
  assert(budget.history.reduce((total, entry) => total + entry.content.length, 0) <= 24000);
  const surrogate = Core.planHistory([{ role: 'user', content: '🙂'.repeat(3) }], { itemMax: 2 });
  assert.equal(surrogate.history[0].content, '🙂🙂');
});
test('request schema accepts known identities and streaming/map switches but rejects unknown ones', () => {
  Core.validateRequest({ ...request, identity: { id: 'poetry-teacher' } });
  Core.validateRequest({ ...request, stream: true, map: { autoApply: true }, sessionId: 's-abcd1234', context: { year: 741, reuseHistory: true } });
  for (const value of [{ identity: { id: 'nobody' } }, { identity: {} }, { stream: 'yes' }, { map: { autoApply: 'yes' } },
    { sessionId: 'bad id!' }, { sessionId: 'short' }, { context: { year: 741, reuseHistory: 'yes' } }]) {
    assert.throws(() => Core.validateRequest({ ...request, ...value }));
  }
});
test('model turns may add claims but leave the sealed evidence, research and tool trace untouched', async () => {
  const base = await grounded();
  const meta = { sources: Core.buildSources(base.evidence, null), identity: 'poetry-teacher', rounds: 2, mode: 'agentic', request };
  const proposal = Core.modelTemplate(base);
  proposal.questions = ['先核对哪一条出处？'];
  const reply = Core.applyModelProposal(proposal, base, meta);
  assert.deepEqual(reply.evidence, base.evidence); assert.deepEqual(reply.toolTrace, base.toolTrace);
  assert.equal(reply.identity, 'poetry-teacher'); assert.equal(reply.service.mode, 'agentic'); assert.equal(reply.service.rounds, 2);
  assert.deepEqual(reply.questions, ['先核对哪一条出处？']);
});
test('archive validation rejects oversized or unknown fields before any write', async () => {
  const store = Chat.createMemoryStore();
  await store.append('s-abcdefgh', { role: 'user', content: '第一问' });
  const before = await store.exportAll();
  assert.throws(() => Chat.validateArchive({ version: 1, sessions: [], extra: true }), /不接受字段/);
  assert.throws(() => Chat.validateArchive({ version: 1, sessions: Array.from({ length: 201 }, () => ({})) }), /会话数量/);
  await assert.rejects(store.importAll({ version: 1, sessions: [{ id: 's-abcdefgh', title: 'x', createdAt: 1, updatedAt: 1,
    messages: [{ id: 'm1', role: 'user', content: 'x'.repeat(4001), sources: [], createdAt: 1 }] }] }), /正文过长/);
  assert.equal((await store.exportAll()).sessions.length, before.sessions.length);
});
