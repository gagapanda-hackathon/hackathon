'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createMcpRuntime, executeMcpTool, handleJsonRpcRequest } = require('../mcp_server');
const { createEngine, haversine, routeDistance, restoreRuns, reportHtml, STORAGE_KEY } = require('../../js/atlas_experiments');
const definition = require('../../data/experiments/silk_road_route_v1.json');
const runtime = createMcpRuntime();
const corridors = runtime.ctrl.corridors;
const engine = createEngine([definition], corridors);
const request = { experimentId: definition.id, selectedYear: 741, inputs: {} };
const clone = x => JSON.parse(JSON.stringify(x));

test('Haversine has known equatorial, identical-point and antipodal distances', () => {
  assert(Math.abs(haversine([0, 0], [1, 0]) - 111.19508) < 0.001);
  assert.equal(haversine([100, 30], [100, 30]), 0);
  assert(Math.abs(haversine([0, 0], [180, 0]) - 20015.11444) < 0.01);
  assert.throws(() => haversine([181, 0], [1, 0]));
});
test('route length sums within segments and never invents links between disconnected parts', () => {
  const d = routeDistance([[[0, 0], [1, 0]], [[90, 0], [91, 0]]]);
  assert(Math.abs(d - 222.39016) < 0.001);
  assert.throws(() => routeDistance([])); assert.throws(() => routeDistance([[[1, 1], [1, 1]]]));
});
test('validity spans are inclusive and exclude inapplicable candidates from normalization/ranking', () => {
  for (const [year, count] of [[-121, 1], [-100, 2], [-60, 3], [1000, 3], [1001, 2], [1400, 2]]) {
    const run = engine.runExperiment({ ...request, selectedYear: year });
    assert.equal(run.outputs.filter(x => x.applicable).length, count);
    for (const row of run.outputs.filter(x => !x.applicable)) { assert.equal(row.cost, null); assert.equal(row.rank, null); }
  }
  assert.equal(engine.runExperiment({ ...request, selectedYear: -121, inputs: { distanceWeight: 1, terrainWeight: 0, riskWeight: 0 } }).outputs.find(x => x.applicable).cost, 100);
});
test('all model numbers and years are validated without coercing strings, null or NaN', () => {
  for (const selectedYear of [-122, 1401, 0, 1.5, '741', null, NaN, Infinity]) assert.throws(() => engine.runExperiment({ ...request, selectedYear }));
  for (const inputs of [null, [], { distanceWeight: 0.1 }, { riskWeight: -1 }, { terrainDifficulty: 0 }, { securityRisk: 6 },
    { distanceWeight: '0.5' }, { terrainDifficulty: null }, { riskWeight: NaN }, { toString: 1 },
    { routeParameters: { arbitrary: {} } }, { routeParameters: { silk_hexi: { securityRisk: Infinity } } },
    { routeParameters: { silk_hexi: null } }]) assert.throws(() => engine.runExperiment({ ...request, inputs }));
});
test('empty candidate sets and non-whitelisted experiments never produce simulated geometry', () => {
  assert.throws(() => createEngine([definition], []).runExperiment(request), /没有适用/);
  for (const experimentId of ['yellow_river_flood', '../scripts', 'arbitrary']) assert.throws(() => engine.runExperiment({ ...request, experimentId }), /白名单/);
  assert.equal(engine.listExperiments().find(x => x.id === 'yellow_river_flood').status, 'data_pending');
});
test('same model/data/input is reproducible and costs equal the sum of contributions', () => {
  const a = engine.runExperiment(request), b = engine.runExperiment(request);
  assert.deepEqual(a, b);
  for (const row of a.outputs) {
    assert.equal(row.cost, Object.values(row.contributions).reduce((n, x) => n + x, 0));
    assert(row.cost >= 0 && row.cost <= 100);
  }
  assert(a.assumptions.some(s => s.includes('起终点不同')));
  assert(a.disclaimer.includes('不代表历史事实'));
  assert.equal(a.evidence.sourceStatus, 'project_record');
});
test('changing route-specific risks changes ranking with an exact explanation in contributions', () => {
  const inputs = { distanceWeight: 0, terrainWeight: 0, riskWeight: 1,
    routeParameters: { silk_hexi: { securityRisk: 3 }, silk_north: { securityRisk: 1 }, silk_south: { securityRisk: 5 } } };
  const a = engine.runExperiment({ ...request, inputs });
  assert.equal(a.outputs.find(x => x.rank === 1).routeId, 'silk_north');
  inputs.routeParameters.silk_north.securityRisk = 5; inputs.routeParameters.silk_south.securityRisk = 1;
  const b = engine.runExperiment({ ...request, inputs, baseline: a });
  assert.equal(b.outputs.find(x => x.rank === 1).routeId, 'silk_south');
  assert.equal(b.baselineDelta.find(x => x.routeId === 'silk_south').costDelta, -100);
  assert.deepEqual(engine.runExperiment({ ...request, inputs: b.inputs, baseline: b.baseline }), b);
});
test('baseline comparisons require the same year, model and data version', () => {
  const base = engine.runExperiment(request);
  assert.throws(() => engine.runExperiment({ ...request, selectedYear: 1001, baseline: base }), /相同实验/);
  const routes = clone(corridors); routes.find(r => r.key === 'silk_hexi').segments[0][1][0] += 0.1;
  const changed = createEngine([definition], routes);
  assert.throws(() => changed.runExperiment({ ...request, baseline: base }), /版本/);
});
test('corrupt/oversized/unavailable local storage recovers; output is recalculated rather than trusted', () => {
  for (const value of ['{bad', '{}', 'x'.repeat(1000001)]) assert.deepEqual(restoreRuns({ getItem: () => value }, engine), []);
  assert.deepEqual(restoreRuns({ getItem: () => { throw new Error('blocked'); } }, engine), []);
  const run = { ...engine.runExperiment(request), runId: 'local', createdAt: '2026-12-05', reflection: '教学反思' };
  run.outputs[0].cost = 9999;
  const restored = restoreRuns({ getItem: key => { assert.equal(key, STORAGE_KEY); return JSON.stringify({ schemaVersion: 1, runs: [run] }); } }, engine);
  assert.equal(restored.length, 1); assert.notEqual(restored[0].outputs[0].cost, 9999);
  assert.equal(restored[0].reflection, '教学反思');
});
test('standalone printable report escapes reflection and includes model, formula, inputs and provenance', () => {
  const run = { ...engine.runExperiment(request), reflection: '<script>alert(1)</script>' };
  const html = reportHtml(run);
  assert(!html.includes('<script>')); assert(html.includes('&lt;script&gt;')); assert(html.includes('weighted_route_cost_v1'));
  assert(html.includes('当前资料未提供可核验出处')); assert(html.includes('distanceWeight'));
});
test('MCP uses the exact shared model and rejects invalid input in a structured tool error', () => {
  assert.deepEqual(executeMcpTool(runtime, 'run_experiment', request), engine.runExperiment(request));
  assert.equal(executeMcpTool(runtime, 'list_experiments').length, 2);
  const invalid = handleJsonRpcRequest(runtime, { id: 3, method: 'tools/call', params: { name: 'run_experiment', arguments: { ...request, inputs: { distanceWeight: 0.1 } } } });
  assert.equal(invalid.result.isError, true); assert(invalid.result.content[0].text.includes('之和必须等于 1'));
});
test('model calculation meets the 100ms teaching budget on this host', () => {
  const start = performance.now();
  for (let i = 0; i < 100; i++) engine.runExperiment(request);
  const average = (performance.now() - start) / 100;
  assert(average < 100, `average ${average} ms`);
  console.log(`experiment model average: ${average.toFixed(3)} ms (100 runs)`);
});
