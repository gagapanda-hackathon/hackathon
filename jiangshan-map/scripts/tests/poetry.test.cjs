'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const Core = require('../../assets/poetry/core.js');
const templates = require('../../assets/poetry/templates.js');
const { addPoetry, createPoetryServer, modelSettings } = require('../../server/poetry.cjs');

const sample = { title: '静夜思', text: '床前明月光，疑是地上霜。\n举头望明月，低头思故乡。' };
const valid = {
  summary: '月光引出思乡。',
  reading: [
    { line: 1, quote: '明月光', meaning: '床前洒着月光，像地上的霜。' },
    { line: 2, quote: '低头思故乡', meaning: '抬头望月，低头思念家乡。' }
  ],
  landmarks: [{ line: 1, quote: '不存在的原文', name: '假地名', place: '假地名', year: 700 }],
  sources: [{ label: '未核对来源', url: 'https://example.com/' }],
  questions: [{ line: 2, quote: '低头思故乡', prompt: '哪一句直接写思乡？',
    choices: ['低头思故乡', '疑是地上霜'], answer: 0 }]
};

test('模板保留逐句证据、地图关系和练习', () => {
  for (const lesson of Object.values(templates)) {
    assert.equal(lesson.poem.lines.length, lesson.analysis.reading.length);
    assert.ok(lesson.analysis.sources.length);
    assert.ok(lesson.analysis.landmarks.every(row => row.status === 'record'));
  }
  const sequence = templates.dufu.analysis.questions[0];
  assert.equal(Core.isCorrect(sequence, [3, 2, 0, 1]), true);
  assert.equal(Core.isCorrect(sequence, [0, 2, 3, 1]), false);
  assert.equal(templates.sushi.analysis.landmarks[1].year, 208);
});

test('任意作品支持简繁与无地点，证据须逐字来自原文', () => {
  const chinese = Core.poem({ text: '床前明月光。\r\n\r\n低頭思故鄉。' });
  assert.equal(chinese.lines.length, 2);
  assert.match(chinese.lines[1].text, /故鄉/);
  assert.throws(() => Core.poem({ text: 'hello' }), /中文/);
  assert.throws(() => Core.poem({ text: '江'.repeat(1801) }), /1800/);
  const output = Core.withModel(sample, valid, []);
  assert.deepEqual(output.analysis.landmarks, []);
  assert.deepEqual(output.analysis.sources, []);
  const catalogue = [{ name: '扬州', aliases: ['广陵'] }];
  const falsePlace = { line: 1, quote: '明月光', name: '明月', place: '明月', year: 700 };
  assert.deepEqual(Core.withModel(sample, { ...valid, landmarks: [falsePlace] }, catalogue).analysis.landmarks, []);
  assert.equal(Core.localDraft({ text: '三月下扬州。' }, catalogue).analysis.landmarks[0].place, '扬州');
  assert.equal(Core.withModel(sample, { ...valid, reading: valid.reading.slice(0, 1) }, []), null);
  assert.equal(Core.withModel(sample, { ...valid, questions: [{ ...valid.questions[0], answer: 5 }] }, []), null);
  const local = Core.localDraft({ text: '孤帆远影碧空尽。故人西辞黄鹤楼。' },
    [{ name: '黄鹤楼', aliases: ['黄鹤'] }]);
  assert.equal(local.analysis.landmarks[0].place, '黄鹤楼');
  assert.equal(local.analysis.landmarks[0].year, null);
  assert.equal(local.analysis.landmarks.length, 1);
  assert.deepEqual(Core.localDraft(sample).analysis.landmarks, []);
  assert.ok(Core.localDraft(sample).analysis.questions.length > 0);
});

test('接入幂等且模型地址来自服务端设置', () => {
  const original = '<html><body>地图</body></html>';
  const injected = addPoetry(original);
  assert.match(injected, /地图/);
  assert.equal(addPoetry(injected), injected);
  assert.throws(() => modelSettings({ POETRY_MODEL: 'demo', POETRY_BASE_URL: 'http://example.com' }));
  assert.equal(modelSettings({ POETRY_MODEL: 'demo' }).url, 'http://127.0.0.1:11434/api/chat');
});

test('模型分析端点保留现有地图与导师处理器并验证响应', async t => {
  let output = valid;
  const server = createPoetryServer({
    config: { url: 'http://127.0.0.1/test', model: 'fixture', ollama: true, timeout: 1000 },
    tutorConfig: {},
    fetchImpl: async (_url, options) => {
      const data = JSON.parse(options.body);
      assert.equal(data.model, 'fixture');
      return Response.json({ message: { content: JSON.stringify(output) } });
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const analyze = origin => fetch(base + '/api/poetry', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(origin && { origin }) },
    body: JSON.stringify(sample)
  });
  assert.match(await (await fetch(base)).text(), /js\/atlas_workspace_boot\.js/);
  assert.equal((await fetch(base + '/api/ai/health')).status, 200);
  assert.equal((await analyze('https://example.com')).status, 403);
  const response = await analyze();
  assert.equal(response.status, 200);
  assert.equal((await response.json()).analysis.reading.length, 2);
  output = {};
  assert.equal((await analyze()).status, 502);
});
