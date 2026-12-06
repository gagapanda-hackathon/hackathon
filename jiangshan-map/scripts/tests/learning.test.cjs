'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Learning = require('../../js/atlas_learning');
const Core = require('../../js/atlas_tutor_core');
const Domain = require('../../js/atlas_domain');
function storage() { const map = new Map(); return { map, getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) }; }
const task = (id, score = 1) => ({ id, kind: 'poetry', results: [{ skill: 'evidence_use', score }] });
test('unpractised skills are unknown, and no identity or invented scores enter the summary', () => {
  const store = Learning.createStore();
  assert.equal(store.get().learnerKey, 'local-anonymous');
  assert(Learning.IDS.every(id => store.get().skills[id].mastery === null));
  assert.deepEqual(store.summary(), { skills: [] });
});
test('gradual update improves with practice and one wrong response has limited impact', () => {
  const store = Learning.createStore();
  store.record(task('wrong-first', 0)); assert.equal(store.get().skills.evidence_use.mastery, 0.4);
  for (let i = 0; i < 20; i++) store.record(task(`correct-${i}`));
  const before = store.get().skills.evidence_use.mastery;
  store.record(task('wrong-after-practice', 0));
  assert(before > 0.8); assert(before - store.get().skills.evidence_use.mastery < 0.1);
});
test('one completed task updates each assessed skill once using its mean score', () => {
  const store = Learning.createStore();
  store.record({ id: 'check', kind: 'compare', results: [{ skill: 'evidence_use', score: 1 }, { skill: 'evidence_use', score: 0 }, { skill: 'period_recognition', score: 1 }] });
  assert.equal(store.get().totalTasks, 1); assert.equal(store.get().skills.evidence_use.attempts, 1);
  assert.equal(store.get().skills.evidence_use.mastery, 0.5);
  assert.equal(store.get().skills.period_recognition.mastery, 0.6);
});
test('duplicate submission remains idempotent across saving and reloading', () => {
  const disk = storage(), a = Learning.createStore({ storage: disk }); a.record(task('same'));
  const b = Learning.createStore({ storage: disk }); assert.equal(b.record(task('same', 0)).recorded, false);
  assert.equal(b.get().totalTasks, 1); assert.equal(b.get().skills.evidence_use.mastery, 0.6);
});
test('invalid scores, unknown skills, oversized IDs and extra data never change records', () => {
  const store = Learning.createStore();
  for (const value of [task('a', NaN), task('b', 2), task('c', '1'), { ...task('d'), name: 'do-not-store' },
    { ...task('e'), results: [{ skill: 'made-up', score: 1 }] }, task('x'.repeat(97)), { ...task('f'), results: [] }]) assert.throws(() => store.record(value));
  assert.equal(store.get().totalTasks, 0);
});
test('corrupt or oversized records recover without deleting other module data', () => {
  for (const raw of ['{bad', 'x'.repeat(98305), JSON.stringify({ ...Learning.initial(), schemaVersion: 99 }), JSON.stringify({ ...Learning.initial(), name: 'private' })]) {
    const disk = storage(); disk.setItem(Learning.KEY, raw); disk.setItem('poetry', 'retain');
    const store = Learning.createStore({ storage: disk }); assert.equal(store.status(), 'recovered'); assert.equal(store.get().totalTasks, 0);
    assert.equal(disk.getItem('poetry'), 'retain');
  }
});
test('unavailable storage retains the current practice in memory', () => {
  const disk = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  const store = Learning.createStore({ storage: disk });
  assert.equal(store.record(task('first')).persisted, false); store.record(task('second'));
  assert.equal(store.get().totalTasks, 2); assert.equal(store.status(), 'memory');
  assert.doesNotThrow(() => store.clear()); assert.equal(store.get().totalTasks, 0);
});
test('save, restore and clear affect only the learning storage key', () => {
  const disk = storage(); disk.setItem('experiment', 'keep'); const store = Learning.createStore({ storage: disk });
  store.record(task('saved')); const restored = Learning.createStore({ storage: disk });
  assert.deepEqual(restored.get(), store.get()); restored.clear();
  assert.equal(disk.getItem(Learning.KEY), null); assert.equal(disk.getItem('experiment'), 'keep');
  assert.equal(Learning.createStore({ storage: disk }).get().totalTasks, 0);
});
test('history is bounded while aggregate practice counts remain correct', () => {
  const store = Learning.createStore(); for (let i = 0; i < 50; i++) store.record(task(`task-${i}`));
  assert.equal(store.get().recentTasks.length, 30); assert.equal(store.get().recentTasks[0].id, 'task-20');
  assert.equal(store.get().skills.evidence_use.attempts, 50); assert.equal(store.get().totalTasks, 50);
  assert.equal(Learning.validate(store.get()).totalTasks, 50);
});
test('failed deletion clears the page state and explicitly reports that stored data was retained', () => {
  const disk = storage(), store = Learning.createStore({ storage: disk }); store.record(task('retained'));
  disk.removeItem = () => { throw new Error('denied'); }; store.clear();
  assert.equal(store.get().totalTasks, 0); assert.equal(store.status(), 'clear-failed');
  assert(disk.getItem(Learning.KEY).includes('retained'));
});
test('method checks assess period, spatial, evidence, variable, place and explanation skills', () => {
  const store = Learning.createStore();
  for (const kind of ['compare', 'experiment', 'tutor']) {
    const spec = Learning.taskSpec(kind); store.record({ id: kind, kind, results: Learning.assess(kind, spec.map(q => q.answer)) });
    assert.throws(() => Learning.assess(kind, []));
  }
  assert(Learning.IDS.every(id => store.get().skills[id].attempts > 0));
  assert.equal(store.summary().skills.length, 6);
});
test('only six allowed skill identifiers and numeric scores leave the local summary', () => {
  const store = Learning.createStore(); store.record(task('local-only-event'));
  const summary = store.summary(); assert.equal(summary.skills.length, 1);
  assert.deepEqual(Object.keys(summary.skills[0]).sort(), ['id', 'mastery']);
  assert(!JSON.stringify(summary).includes('local-only-event')); assert(!JSON.stringify(summary).includes('recentTasks'));
  assert.equal(Domain.learningSummary(summary).status, 'provided');
});
test('tutor uses an explicitly supplied weak skill for the next task without changing facts', () => {
  const base = { intent: 'facts', request: { message: '查证', context: { year: 741 } }, data: {}, evidence: [], trace: [], uncertainties: [] };
  const original = Core.guidedResponse(base);
  const personalized = Core.guidedResponse({ ...base, data: { learner: Domain.learningSummary({ skills: [{ id: 'place_location', mastery: 0.4 }] }) } });
  assert.deepEqual(personalized.answer, original.answer); assert.equal(personalized.nextTask.id, 'inspect_place');
  assert(personalized.nextTask.title.includes('古今名称'));
});
