'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Chat = require('../../js/atlas_tutor_chat');
const source = { id: 'E1', kind: 'evidence', title: '脱脱等《宋史》', url: 'https://zh.wikisource.org/wiki/%E5%AE%8B%E5%8F%B2' };
test('an in-memory archive round-trips two sessions and three messages through export and import', async () => {
  const store = Chat.createMemoryStore();
  const first = Chat.newId(), second = Chat.newId();
  await store.append(first, { role: 'user', content: '把地图移到 741 年的长安' });
  await store.append(first, { role: 'assistant', content: '已定位到长安。', sources: [source], evidenceIds: ['place:长安:741'] });
  await store.append(second, { role: 'user', content: '苏轼为什么被贬黄州？' });
  assert.equal((await store.list()).length, 2);
  const archive = await store.exportAll();
  assert.equal(archive.version, 1);
  assert.equal(archive.sessions.length, 2);
  assert.equal(archive.sessions.flatMap(session => session.messages).length, 3);
  assert.equal(archive.sessions[0].messages[1].sources[0].id, 'E1');
  const copy = Chat.createMemoryStore();
  assert.equal(await copy.importAll(JSON.parse(JSON.stringify(archive))), 2);
  assert.deepEqual(await copy.exportAll(), archive);
  await copy.clear(first);
  assert.equal((await copy.load(first)).messages.length, 0);
  assert.equal((await copy.list()).length, 2, 'clearing a session keeps the session itself');
  await copy.remove(second);
  assert.equal((await copy.list()).length, 1);
});
test('an invalid import throws before touching existing sessions', async () => {
  const store = Chat.createMemoryStore();
  const id = Chat.newId();
  await store.append(id, { role: 'user', content: '保留这一条' });
  const before = await store.exportAll();
  await assert.rejects(store.importAll({ version: 2 }), /版本不受支持/);
  await assert.rejects(store.importAll({ version: 1, sessions: [{ id: 'bad id', title: 'x', createdAt: 1, updatedAt: 1, messages: [] }] }), /会话编号无效/);
  await assert.rejects(store.importAll({ version: 1, sessions: [{ id, title: 'x', createdAt: 1, updatedAt: 1, messages: [
    { id: 'm1', role: 'user', content: 'x'.repeat(5001), sources: [], createdAt: 1 }] }] }), /正文过长/);
  await assert.rejects(store.importAll({ version: 1, sessions: [{ id, title: 'x', createdAt: 1, updatedAt: 1, messages: [
    { id: 'm1', role: 'user', content: 'x', sources: [], createdAt: 1, html: '<script>' }] }] }), /未知字段/);
  assert.deepEqual(await store.exportAll(), before);
  assert.equal((await store.load(id)).messages.length, 1);
});
test('a denied IndexedDB falls back to a working store that reports itself as non-persistent', async () => {
  const store = await Chat.createStore({ indexedDB: { open() { throw new Error('denied'); } } });
  assert.equal(store.persistent, false);
  assert.deepEqual(await store.list(), []);
  const id = Chat.newId();
  await store.append(id, { role: 'user', content: '隐私模式下也能用' });
  assert.equal((await store.load(id)).messages[0].content, '隐私模式下也能用');
  const slow = await Chat.createStore({ indexedDB: { open: () => ({}) }, openTimeoutMs: 10 });
  assert.equal(slow.persistent, false);
  const absent = await Chat.createStore({});
  assert.equal(absent.persistent, false);
});
test('session titles follow the first user message and can be renamed', async () => {
  const store = Chat.createMemoryStore();
  const id = Chat.newId();
  await store.append(id, { role: 'user', content: '  为什么河西走廊重要？  ' });
  assert.equal((await store.list())[0].title, '为什么河西走廊重要？');
  await store.rename(id, '河西专题');
  assert.equal((await store.list())[0].title, '河西专题');
  await store.rename(id, '   ');
  assert.equal((await store.list())[0].title, '河西专题');
});
