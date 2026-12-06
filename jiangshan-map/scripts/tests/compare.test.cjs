'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createMcpRuntime, handleJsonRpcRequest, executeMcpTool } = require('../mcp_server');
const { resolveYear, normalizeState, summarize, ComparisonSession, toQuery, fromQuery } = require('../../js/atlas_compare');
const runtime = createMcpRuntime();
const { ctrl } = runtime;
const input = { yearA: -221, yearB: -60 };
const shape = { type: 'Polygon', coordinates: [[[100, 30], [110, 30], [110, 35], [100, 30]]] };
const polity = (title, featureId) => ({ title, role: 'main', shape, ...(featureId ? { featureId } : {}) });
const side = (key, polities) => ({ dynasty: { key }, snapshot: { polities } });

test('year resolution reuses the controller across every supported year and phase boundary', () => {
  for (let year = ctrl.minYear; year <= ctrl.maxYear; year++) {
    if (!year) continue;
    const result = resolveYear(ctrl, year);
    assert.equal(result.dynasty, ctrl.dynasties[ctrl._findDynastyIndex(year)]);
    assert.equal(result.snapshotKey, ctrl._resolveSnapKey(result.dynasty, year));
  }
  assert.equal(resolveYear(ctrl, -221).dynasty.key, 'qin');
  assert.equal(resolveYear(ctrl, -60).dynasty.key, 'xihan');
  for (const year of [0, -404, ctrl.maxYear + 1, NaN, Infinity, '741', 2.5, null]) assert.throws(() => resolveYear(ctrl, year));
});

test('state validates numeric limits, modes, missing prefectures and layer types', () => {
  assert.equal(normalizeState(ctrl, input).mode, 'swipe');
  for (const invalid of [{ mode: 'script' }, { splitRatio: 0.01 }, { opacityA: NaN }, { opacityB: 2 },
    { layers: { prefectures: true } }, { layers: { polities: 'true' } }, { layers: { arbitrary: true } }, { layers: { toString: true } }]) {
    assert.throws(() => normalizeState(ctrl, { ...input, ...invalid }));
  }
});

test('actual Qin/Han pair uses existing snapshots and preserves legacy API results', async () => {
  const session = new ComparisonSession(ctrl);
  const pair = await session.compare(input);
  assert.equal(pair.a.snapshot, ctrl.snapshots[pair.a.snapshotKey]);
  assert.equal(pair.b.snapshot, ctrl.snapshots[pair.b.snapshotKey]);
  assert.equal(pair.result.dynastyA, '秦');
  assert.equal(pair.result.dynastyB, '西汉');
  assert(pair.result.limitations.some(x => x.includes('示意性')));
  assert.equal(pair.result.features.filter(x => x.confidence === 'high').length, 0);
  assert.equal(executeMcpTool(runtime, 'inspect_place', { year: 819, place: '蓝关' }).polity, '唐');
  assert(executeMcpTool(runtime, 'search_atlas', { query: '赤壁' }).results.length > 0);
  assert(executeMcpTool(runtime, 'inspect_person', { person: '苏轼' }).person);
});

test('concurrent identical snapshot loads share one pending promise', async () => {
  const snapshot = { polities: [polity('秦')] };
  let calls = 0;
  const app = Object.create(ctrl);
  app.snapshots = new Proxy({}, { get: () => snapshot });
  app._fetchSnapshot = async () => { calls++; return snapshot; };
  const session = new ComparisonSession(app);
  await Promise.all([session.compare(input), session.compare(input)]);
  assert.equal(calls, 2, 'one load for each of the two distinct keys');
  await session.compare(input);
  assert.equal(calls, 2, 'cached pair does not load again');
});

test('latest request wins, including when old requests fail or comparison closes', async () => {
  const pending = new Map();
  const app = Object.create(ctrl);
  app._fetchSnapshot = key => new Promise((resolve, reject) => pending.set(key, { resolve, reject }));
  const session = new ComparisonSession(app);
  const old = session.compare(input);
  await Promise.resolve();
  const latest = session.compare({ yearA: 741, yearB: 907 });
  await Promise.resolve();
  for (const year of [741, 907]) { const k = resolveYear(ctrl, year).snapshotKey; pending.get(k).resolve(ctrl.snapshots[k]); }
  assert.equal((await latest).result.yearA, 741);
  for (const year of [-221, -60]) pending.get(resolveYear(ctrl, year).snapshotKey).reject(new Error('old request failed'));
  assert.equal(await old, null);
  const waiting = session.compare({ yearA: 618, yearB: 960 });
  await Promise.resolve(); session.cancel();
  for (const year of [618, 960]) { const k = resolveYear(ctrl, year).snapshotKey; pending.get(k).resolve(ctrl.snapshots[k]); }
  assert.equal(await waiting, null);
});

test('a newer invalid selection invalidates an older pending comparison', async () => {
  let release;
  const app = Object.create(ctrl);
  app._fetchSnapshot = () => new Promise(resolve => { release = () => resolve({ polities: [polity('秦')] }); });
  const session = new ComparisonSession(app);
  const old = session.compare({ yearA: -221, yearB: -221 });
  await Promise.resolve();
  await assert.rejects(session.compare({ yearA: 0, yearB: 741 }));
  release(); assert.equal(await old, null);
});

test('missing data and legacy empty placeholders produce explicit errors, with retry', async () => {
  const app = Object.create(ctrl);
  let fail = true;
  app._fetchSnapshot = async key => fail ? { polities: [] } : ctrl.snapshots[key];
  const session = new ComparisonSession(app);
  await assert.rejects(session.compare(input), /缺少可用疆域数据/);
  fail = false;
  assert.equal((await session.compare(input)).result.yearA, -221);
  assert.equal((await new ComparisonSession(ctrl).compare({ yearA: 2026, yearB: 741 })).result.yearA, 2026);
});

test('summary never infers continuity from an unreviewed same-name match', () => {
  const a = side('xihan', [polity('汉')]), b = side('donghan', [polity('汉')]);
  assert.equal(summarize(a, b)[0].status, 'uncertain');
  assert.equal(summarize(a, b)[0].confidence, 'low');
  const binding = { featureId: 'test:polity', reviewStatus: 'needs_review', bindings: [
    { dynastyKey: 'xihan', title: '汉', role: 'main' }, { dynastyKey: 'donghan', title: '汉', role: 'main' }] };
  assert.equal(summarize(a, b, [binding])[0].status, 'uncertain');
  const renamed = side('xihan', [polity('新名称', 'test:stable')]);
  const old = side('xihan', [polity('旧名称', 'test:stable')]);
  assert.equal(summarize(old, renamed)[0].status, 'changed');
  assert.equal(summarize(old, renamed)[0].confidence, 'high');
  binding.reviewStatus = 'reviewed';
  assert.equal(summarize(a, b, [binding])[0].status, 'unchanged');
  assert.equal(summarize(side('qin', [polity('秦')]), side('qin', []))[0].status, 'removed');
  assert.equal(summarize(side('qin', [polity('秦'), polity('秦')]), side('qin', [polity('秦')]))[0].status, 'uncertain');
});

test('deep links round-trip all presentation state without losing existing place links', () => {
  const state = normalizeState(ctrl, { ...input, mode: 'overlay', splitRatio: 0.7, opacityA: 0.3,
    layers: { settlements: true, corridors: false } });
  const url = new URL(toQuery(state, 'http://localhost:8000/?year=819&place=蓝关'));
  assert.equal(url.searchParams.get('place'), '蓝关');
  assert.deepEqual(fromQuery(ctrl, url.search), state);
  assert.equal(fromQuery(ctrl, '?year=819'), null);
  assert.throws(() => fromQuery(ctrl, '?compare=1&yearA=0&yearB=220'));
  assert.throws(() => fromQuery(ctrl, '?compare=1&yearA=-221&yearB=220&compareLayers=script'));
});

test('explicit dataset profile validates omitted geometry instead of manufacturing it', () => {
  const profile = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../data/dataset-profile.json')));
  assert.equal(profile.modernProvinces, 'provided');
  assert.equal(profile.historicalPrefectures, 'omitted');
  assert.equal(runtime.sandbox.PROVINCE_OUTLINES.length, 35);
  for (const [key, snap] of Object.entries(ctrl.snapshots)) if (key !== 's_prc' && snap && !Array.isArray(snap)) assert.equal((snap.prefectures || []).length, 0);
});

test('original MCP initialize/tools/list contracts still expose all three read-only tools', () => {
  const init = handleJsonRpcRequest(runtime, { id: 1, method: 'initialize' });
  assert.equal(init.result.serverInfo.name, 'jiangshan-atlas-mcp');
  const list = handleJsonRpcRequest(runtime, { id: 2, method: 'tools/list' });
  assert.deepEqual(list.result.tools.slice(0, 3).map(t => t.name), ['inspect_place', 'inspect_person', 'search_atlas']);
  assert.deepEqual(list.result.tools.slice(3).map(t => t.name), ['list_experiments', 'run_experiment', 'compare_periods', 'get_evidence', 'get_learning_summary', 'locate_place']);
});

test('all 224 snapshots load after modern province integration', async () => {
  const session = new ComparisonSession(ctrl);
  const keys = Object.keys(ctrl.snapshots).filter(k => k !== 'neighbors');
  assert.equal(Object.keys(ctrl.snapshots).filter(k => k !== 'neighbors').length, 224);
  assert.equal(keys.length, 224);
  for (const key of keys) {
    const snapshot = await session.load(key);
    assert(snapshot.polities.some(p => p.shape && p.role !== 'neighbor') || (key === 's_prc' && snapshot.regions.length >= 34), key);
  }
});

test('actual stdio MCP process responds to initialize/list and the three original tools', () => {
  const messages = [
    { id: 1, method: 'initialize' }, { id: 2, method: 'tools/list' },
    { id: 3, method: 'tools/call', params: { name: 'inspect_place', arguments: { year: 819, place: '蓝关' } } },
    { id: 4, method: 'tools/call', params: { name: 'inspect_person', arguments: { person: '苏轼' } } },
    { id: 5, method: 'tools/call', params: { name: 'search_atlas', arguments: { query: '赤壁' } } },
  ];
  const run = spawnSync(process.execPath, [path.resolve(__dirname, '../mcp_server.js')], {
    input: messages.map(x => JSON.stringify({ jsonrpc: '2.0', ...x })).join('\n') + '\n', encoding: 'utf8', timeout: 10000, windowsHide: true,
  });
  assert.equal(run.status, 0, run.stderr);
  const replies = run.stdout.trim().split(/\r?\n/).map(x => JSON.parse(x));
  assert.equal(replies.length, 5);
  for (const response of replies) { assert(response.result); assert(!response.error); assert(!response.result.isError); }
});
