'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createPoetryServer } = require('../../server/poetry.cjs');
const { withBrowser } = require('./browser_session.cjs');

async function main() {
  const server = createPoetryServer({ config: null, tutorConfig: {} });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  try {
    await withBrowser(async ({ evaluate, navigate, until, cdp, errors }) => {
      const click = expression => evaluate(expression + '.click()');
      await navigate(origin + '/?poetry=dufu');
      await until('document.querySelector("#atlas-poetry h3")?.innerText === "闻官军收河南河北"');
      assert.equal(await evaluate('document.querySelector("#act-poetry").parentElement.className'), 'control-strip');
      assert.equal(await evaluate('Boolean(document.querySelector("#act-tutor"))'), true);
      assert.equal(await evaluate('getComputedStyle(document.querySelector("#atlas-poetry input[type=file]")).display'), 'none');
      await click('document.querySelector(".po-verse")');
      assert.match(await evaluate('document.querySelector("#po-line-help").innerText'), /捷报|收复蓟北/);
      await click('document.querySelector("[data-view=class]:is(button)")');
      assert.equal(await evaluate('document.querySelector(".po-question [data-part=check]").disabled'), true);
      assert.equal(await evaluate('Boolean(document.querySelector(".po-correct"))'), false);
      for (const i of [0, 1, 2, 3]) await click('document.querySelector(".po-question [data-part=choice-' + i + ']")');
      await click('document.querySelector(".po-question [data-part=check]")');
      assert.equal(await evaluate('Boolean(document.querySelector(".po-retry"))'), true);
      for (const i of [0, 1, 2, 3, 3, 2, 0, 1]) await click('document.querySelector(".po-question [data-part=choice-' + i + ']")');
      await click('document.querySelector(".po-question [data-part=check]")');
      assert.equal(await evaluate('Boolean(document.querySelector(".po-correct"))'), true);
      await click('[...document.querySelectorAll(".po-question button")].find(e => e.textContent === "在主地图揭晓路线")');
      await until('atlasApp.year === 763 && document.querySelector(".po-status").textContent.includes("展开路线")');
      assert.ok(await evaluate('document.querySelectorAll("#atlas-svg path").length > 100'));
      await click('document.querySelector("[data-view=present]:is(button)")');
      assert.equal(await evaluate('getComputedStyle(document.querySelector(".po-templates")).display'), 'none');
      await click('[...document.querySelectorAll(".po-present-controls button")].find(e => e.textContent === "下一站")');
      await until('document.querySelector(".po-status").textContent.includes("巴峡")');

      await click('document.querySelector("[data-view=read]:is(button)")');
      await click('[...document.querySelectorAll("#atlas-poetry button")].find(e => e.textContent === "苏轼 · 赤壁")');
      await click('document.querySelectorAll(".po-place > button[aria-pressed]")[1]');
      await until('atlasApp.year === 208 && document.querySelector(".po-status").textContent.includes("定位至")');
      await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, mobile: true, deviceScaleFactor: 1 });
      await click('document.querySelectorAll(".po-place > button[aria-pressed]")[0]');
      await until('atlasApp.year === 1082 && document.querySelector("#atlas-poetry").hidden');
      await click('document.querySelector("#act-poetry")');
      assert.equal(await evaluate('document.querySelector("#atlas-poetry").hidden'), false);
      assert.ok(await evaluate('document.querySelector("#atlas-poetry").getBoundingClientRect().right <= innerWidth'));

      await evaluate("document.querySelector('.po-input').open = true");
      await evaluate("document.querySelector('.po-input textarea').value = '故人西辞黄鹤楼，烟花三月下扬州。'");
      await evaluate("document.querySelector('.po-input input[name=year]').value = ''");
      await evaluate("document.querySelector('.po-input input[name=title]').value = '送孟浩然之广陵'");
      await evaluate("document.querySelector('.po-input form').requestSubmit()");
      await until('document.querySelector(".po-status").textContent.includes("本地线索模式")');
      assert.match(await evaluate('document.querySelector(".po-place").innerText'), /黄鹤楼.*年代待核/s);
      await click('document.querySelector("[data-view=teach]:is(button)")');
      await evaluate("(() => { const area = document.querySelector('.po-body textarea'); area.value = '送别与目送。'; area.dispatchEvent(new Event('input')); })()");
      await click('[...document.querySelectorAll(".po-body button")].find(e => e.textContent === "保存校订")');
      await until('document.querySelector(".po-status").textContent.includes("已保存")');
      await navigate(origin + '/?poetry=1');
      await until('document.querySelector(".po-mode")?.textContent === "已校订课例"');
      assert.match(await evaluate('document.querySelector(".po-body").innerText'), /送别与目送/);
      await evaluate("(() => { const file = document.querySelector('#atlas-poetry input[type=file]'); const dt = new DataTransfer(); dt.items.add(new File([localStorage.getItem('jiangshan.poetry.lesson.v1')], 'lesson.json')); file.files = dt.files; file.dispatchEvent(new Event('change')); })()");
      await until('document.querySelector(".po-status").textContent.includes("已导入")');
      assert.match(await evaluate('document.querySelector(".po-body").innerText'), /送别与目送/);
      await evaluate("(() => { const file = document.querySelector('#atlas-poetry input[type=file]'); const dt = new DataTransfer(); dt.items.add(new File(['{'], 'invalid.json')); file.files = dt.files; file.dispatchEvent(new Event('change')); })()");
      await until('document.querySelector(".po-status").textContent.includes("格式有误")');
      assert.deepEqual(errors, []);
      console.log('诗词地图浏览器验收通过（桌面、投屏、手机视口）');
    });
  } finally { server.close(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
