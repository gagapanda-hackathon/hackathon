(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AtlasPoetryCore = api;
})(globalThis, function () {
  'use strict';

  const MAX_TEXT = 1800;
  const MAX_LINES = 40;
  const KINDS = ['地点', '想象路线', '行迹', '用典', '地点对照', '待核'];
  const field = (value, limit = 500) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
  const list = (value, limit) => Array.isArray(value) ? value.slice(0, limit) : [];
  const yearOf = value => typeof value === 'number' && Number.isInteger(value) &&
    value >= -403 && value <= new Date().getFullYear() ? value : null;
  const sourceUrl = value => {
    try {
      const url = new URL(field(value, 2048));
      return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
    } catch (_) { return ''; }
  };

  function poem(input = {}) {
    if (!input || typeof input.text !== 'string') throw new Error('请粘贴古诗词原文。');
    const text = input.text.replace(/\r\n?/g, '\n').trim();
    if (text.length > MAX_TEXT) throw new Error('原文最多 1800 字，可分段分析长篇作品。');
    if (!/\p{Script=Han}/u.test(text)) throw new Error('请输入包含中文的古诗词原文。');
    const lines = text.split(/(?<=[。！？；!?;])|\n/u).map((line, index) => ({
      id: index + 1, text: line.trim()
    })).filter(line => line.text);
    if (lines.length > MAX_LINES) throw new Error('每次最多分析 40 句，请分段粘贴。');
    return {
      title: field(input.title, 100), author: field(input.author, 60),
      era: field(input.era, 50), year: yearOf(input.year),
      source: sourceUrl(input.source), text, lines
    };
  }

  function evidence(document, value, requireQuote = true) {
    const quote = field(value?.quote, MAX_TEXT);
    if (!quote && !requireQuote) return { line: null, quote: '' };
    const match = document.lines.find(line => line.id === value?.line && quote && line.text.includes(quote));
    return match ? { line: match.id, quote } : null;
  }

  function lesson(input, analysis = {}, mode = 'draft') {
    const document = poem(input);
    const trusted = ['template', 'reviewed'].includes(mode);
    const verified = value => trusted && value === 'record' ? 'record' : 'pending';
    const reading = new Map();
    for (const row of list(analysis?.reading, MAX_LINES)) {
      if (!row) continue;
      const line = document.lines.find(item => item.id === row.line);
      if (!line || reading.has(line.id)) continue;
      const quote = evidence(document, row);
      if (quote) reading.set(line.id, {
        ...quote, meaning: field(row.meaning), note: field(row.note)
      });
    }
    const points = value => list(value, 12).flatMap(row => {
      const proof = evidence(document, row);
      const text = field(row?.text);
      return proof && text ? [{ ...proof, text }] : [];
    });
    const landmarks = list(analysis?.landmarks, 16).flatMap(row => {
      const name = field(row?.name, 50);
      const place = field(row?.place, 50);
      const proof = evidence(document, row, !trusted);
      if (!name || !place || !proof || /[,，\n]/.test(place)) return [];
      return [{
        ...proof, name, place, year: yearOf(row.year),
        kind: KINDS.includes(row.kind) ? row.kind : '待核',
        detail: field(row.detail), status: verified(row.status)
      }];
    }).filter((row, index, all) => all.findIndex(item =>
      item.place === row.place && item.year === row.year && item.line === row.line) === index);
    const questions = list(analysis?.questions, 8).flatMap(item => {
      const prompt = field(item?.prompt);
      const choices = list(item?.choices, 8).map(choice => field(choice, 160));
      if (!prompt || choices.length < 2 || choices.some(choice => !choice) ||
          new Set(choices).size !== choices.length) return [];
      const kind = item.kind === 'order' ? 'order' : 'choice';
      const answer = kind === 'order' ? list(item.answer, 8) : [item.answer];
      if (answer.length !== (kind === 'order' ? choices.length : 1) ||
          new Set(answer).size !== answer.length ||
          answer.some(index => !Number.isInteger(index) || index < 0 || index >= choices.length)) return [];
      const proof = evidence(document, item, !trusted);
      return proof ? [{
        ...proof, kind, prompt, choices, answer: kind === 'order' ? answer : answer[0],
        hint: field(item.hint), explanation: field(item.explanation)
      }] : [];
    });
    const sources = trusted ? list(analysis?.sources, 12).flatMap(item => {
      const label = field(item?.label, 160);
      const url = sourceUrl(item?.url);
      return label && url ? [{ label, url }] : [];
    }) : [];
    return {
      version: 1, mode, poem: document, analysis: {
        summary: field(analysis?.summary, 900), reading: [...reading.values()],
        imagery: points(analysis?.imagery), background: points(analysis?.background), landmarks,
        questions, sources, route: trusted && analysis?.route === true
      }
    };
  }

  function atlasCatalogue(lore, dynasties) {
    const settlements = Array.isArray(dynasties) ? dynasties.flatMap(dynasty => dynasty.settlements || []) : [];
    const places = (lore?.PLACE_GAZETTEER || []).map(entry => ({
      name: entry.name, aliases: entry.aliases || []
    }));
    const known = new Set(places.map(entry => entry.name));
    for (const entry of settlements) {
      if (!entry.ancient || known.has(entry.ancient)) continue;
      known.add(entry.ancient);
      places.push({ name: entry.ancient });
    }
    return places;
  }

  function catalogueIndex(gazetteer) {
    return list(gazetteer, 4000).flatMap(entry =>
      [entry.name, ...list(entry.aliases, 30)].flatMap(alias =>
        typeof alias === 'string' && alias.length >= 2 ? [{ alias, place: entry.name }] : [])
    ).sort((a, b) => b.alias.length - a.alias.length);
  }

  function localDraft(input, gazetteer = []) {
    const document = poem(input);
    const index = catalogueIndex(gazetteer);
    const landmarks = [];
    const imagery = [];
    const imageWords = ['明月', '月光', '夕阳', '春风', '秋风', '白云', '孤帆', '落花', '流水', '飞雪', '江水', '故乡', '长江', '黄河'];
    for (const line of document.lines) {
      const occupied = new Set();
      for (const { alias, place } of index) {
        const start = line.text.indexOf(alias);
        if (start < 0 || [...alias].some((_, i) => occupied.has(start + i))) continue;
        for (let i = 0; i < alias.length; i++) occupied.add(start + i);
        landmarks.push({
          line: line.id, quote: alias, name: alias, place, year: document.year, kind: '待核',
          detail: '原文与地名录字面匹配。请结合上下文判断是否指此地。'
        });
      }
      for (const quote of imageWords.filter(word => line.text.includes(word))) {
        imagery.push({ line: line.id, quote, text: '观察「' + quote + '」前后的修饰语和动作，想想它怎样参与写景或抒情。' });
      }
    }
    const question = landmarks[0] || { line: document.lines[0].id, quote: document.lines[0].text };
    return lesson(document, {
      summary: '从原句找意象、动作和地点，再用上下文解释它们之间的关系。',
      reading: document.lines.map(line => ({ line: line.id, quote: line.text })),
      imagery, landmarks, questions: [{
        ...question, prompt: question.name ? '哪一项可以作为定位「' + question.name + '」的原文线索？' :
          '以下哪一项能作为分析作品的直接依据？',
        choices: [question.quote, '只按作者的生平猜测', '只凭地图上的标记'], answer: 0,
        hint: '找出作品中直接出现的词语。',
        explanation: question.name ? '原文能证明该词出现，地点身份还需结合上下文和出处核对。' :
          '直接引用作品中的字句，再据此说明自己的读法。'
      }]
    }, 'clues');
  }

  function withModel(input, response, gazetteer) {
    const baseline = localDraft(input, gazetteer);
    const draft = lesson(input, response);
    if (!draft.analysis.summary || draft.analysis.reading.length !== draft.poem.lines.length ||
        draft.analysis.reading.some(row => !row.meaning) || !draft.analysis.questions.length) return null;
    const knownPlaces = new Set(catalogueIndex(gazetteer).map(entry => entry.alias));
    const recognized = draft.analysis.landmarks.filter(row => knownPlaces.has(row.place));
    draft.analysis.landmarks = [...recognized, ...baseline.analysis.landmarks]
      .filter((row, index, all) => all.findIndex(other => other.quote === row.quote && other.line === row.line &&
        other.place === row.place) === index).slice(0, 16);
    return draft;
  }

  function isCorrect(question, selection) {
    if (question.kind === 'choice') return selection === question.answer;
    return Array.isArray(selection) && selection.length === question.answer.length &&
      selection.every((value, index) => value === question.answer[index]);
  }

  return { MAX_TEXT, KINDS, poem, lesson, localDraft, withModel, atlasCatalogue, yearOf, isCorrect };
});
