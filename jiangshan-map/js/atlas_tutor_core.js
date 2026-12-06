/* Tutor protocol, retrieval plan and grounded response builder. No DOM or secrets. GPL-3.0. */
(function (root) {
  'use strict';
  const Domain = typeof module !== 'undefined' && module.exports ? require('./atlas_domain') : root.AtlasDomain;
  const lessons = typeof module !== 'undefined' && module.exports ? require('../assets/poetry/templates') : null;
  const TOOLS = ['search_atlas', 'inspect_place', 'inspect_person', 'compare_periods', 'list_experiments', 'run_experiment', 'get_evidence', 'get_learning_summary', 'locate_place'];
  const ACTION_TOOLS = ['locate_place'];
  const IDENTITY_IDS = ['history-teacher', 'poetry-teacher'];
  const MAX_ROUNDS = 4;
  const TASKS = ['inspect_place', 'compare_periods', 'route_reflection', 'evidence_check'];
  const object = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
  const string = maxLength => ({ type: 'string', maxLength });
  const year = { type: 'integer', minimum: -403, maximum: 2027, not: { const: 0 } };
  const routeScenario = object({ terrainDifficulty: { type: 'number', minimum: 1, maximum: 5 }, securityRisk: { type: 'number', minimum: 1, maximum: 5 } });
  const inputs = object({
    distanceWeight: { type: 'number', minimum: 0, maximum: 1 }, terrainWeight: { type: 'number', minimum: 0, maximum: 1 }, riskWeight: { type: 'number', minimum: 0, maximum: 1 },
    terrainDifficulty: { type: 'number', minimum: 1, maximum: 5 }, securityRisk: { type: 'number', minimum: 1, maximum: 5 },
    routeParameters: object({ silk_hexi: routeScenario, silk_north: routeScenario, silk_south: routeScenario })
  });
  const baseline = object({ experimentId: { const: 'silk_road_route_v1' }, modelVersion: string(40), dataVersion: string(80), selectedYear: year, inputs }, ['inputs']);
  const experiment = object({ experimentId: { const: 'silk_road_route_v1' }, selectedYear: year, inputs, baseline }, ['experimentId', 'selectedYear', 'inputs']);
  const compare = object({ yearA: year, yearB: year, mode: { enum: ['split', 'swipe', 'overlay'] } }, ['yearA', 'yearB']);
  const learner = object({ skills: { type: 'array', maxItems: 6, items: object({ id: { enum: Domain.SKILLS }, mastery: { type: 'number', minimum: 0, maximum: 1 } }, ['id', 'mastery']) } }, ['skills']);
  const REQUEST_SCHEMA = object({ message: { ...string(2000), minLength: 1 },
    context: object({ year, place: string(80), compare: { anyOf: [compare, { type: 'null' }] }, experiment: { anyOf: [experiment, { type: 'null' }] },
      reuseHistory: { type: 'boolean' } }, ['year']),
    research: object({ enabled: { type: 'boolean' } }, ['enabled']),
    learner, history: { type: 'array', maxItems: 20, items: object({ role: { enum: ['user', 'assistant'] }, content: string(4000) }, ['role', 'content']) },
    sessionId: { type: 'string', maxLength: 64, pattern: '^[a-zA-Z0-9_-]{8,64}$' },
    identity: object({ id: { enum: IDENTITY_IDS } }, ['id']),
    stream: { type: 'boolean' },
    map: object({ autoApply: { type: 'boolean' } }, ['autoApply'])
  }, ['message', 'context']);
  const ACTION_SCHEMA = { anyOf: [
    object({ type: { const: 'locate' }, year, place: { ...string(80), minLength: 1 } }, ['type', 'year', 'place']),
    object({ type: { const: 'period' }, year, period: { ...string(40), minLength: 1 } }, ['type', 'year', 'period']),
    object({ type: { const: 'openPerson' }, person: { ...string(80), minLength: 1 } }, ['type', 'person']),
    object({ type: { const: 'comparePeriods' }, yearA: year, yearB: year, mode: { enum: ['split', 'swipe', 'overlay'] } }, ['type', 'yearA', 'yearB', 'mode']),
    object({ type: { const: 'runExperiment' }, ...experiment.properties }, ['type', ...experiment.required])
  ] };
  const evidence = object({ evidenceId: string(4096), entityType: { enum: Domain.ENTITY_TYPES }, entityId: string(250), title: string(500), chapter: { anyOf: [string(1500), { type: 'null' }] },
    sourceKind: { enum: ['project_record', 'primary_text', 'secondary_reference'] }, coverage: { enum: ['direct', 'contextual'] },
    sourceStatus: { enum: ['structured_record', 'linked_source'] }, confidenceNote: string(500), description: string(1000), note: string(500), year: { anyOf: [year, { type: 'null' }] },
    url: { anyOf: [string(1800), { type: 'null' }] }
  }, ['evidenceId', 'entityType', 'entityId', 'title', 'chapter', 'sourceKind', 'coverage', 'sourceStatus', 'confidenceNote', 'url']);
  const SOURCE_SCHEMA = object({ id: { type: 'string', maxLength: 20 }, kind: { enum: ['evidence', 'web'] },
    title: string(160), url: { anyOf: [string(1800), { type: 'null' }] } }, ['id', 'kind', 'title', 'url']);
  const REASONS = ['ready', 'not_configured', 'provider_unavailable', 'response_invalid', 'ungrounded', 'model_timeout',
    'budget_exhausted', 'injection', 'network_unavailable', 'timeout'];
  const common = {
    answer: object({ text: string(10000), mode: { enum: ['guided', 'hint', 'explanation', 'feedback'] } }, ['text', 'mode']),
    questions: { type: 'array', maxItems: 3, items: string(240) }, mapActions: { type: 'array', maxItems: 3, items: ACTION_SCHEMA },
    uncertainties: { type: 'array', maxItems: 12, items: string(500) }, nextTask: object({ id: { enum: TASKS }, title: string(120) }, ['id', 'title']),
    sources: { type: 'array', maxItems: 16, items: SOURCE_SCHEMA }, identity: string(40)
  };
  const RESEARCH_SCHEMA = object({ query: string(80), status: { enum: ['ok', 'empty', 'unavailable', 'disabled'] },
    results: { type: 'array', maxItems: 3, items: object({ title: string(160), excerpt: string(400),
      source: { enum: ['维基百科', '维基文库'] }, url: string(1800) }, ['title', 'excerpt', 'source', 'url']) },
    searchedAt: { anyOf: [string(40), { type: 'null' }] }, cached: { type: 'boolean' }, note: string(240)
  }, ['query', 'status', 'results', 'searchedAt', 'cached', 'note']);
  const RESPONSE_SCHEMA = object({ ...common, evidence: { type: 'array', maxItems: 10, items: evidence },
    research: RESEARCH_SCHEMA,
    service: object({ mode: { enum: ['rules', 'model', 'agentic'] }, reason: { enum: REASONS },
      identity: string(40), rounds: { type: 'integer', minimum: 0, maximum: 8 } }, ['mode', 'reason', 'identity', 'rounds']),
    toolTrace: { type: 'array', maxItems: 20, items: object({ name: { enum: TOOLS }, status: { enum: ['ok', 'missing', 'error'] } }, ['name', 'status']) }
  }, [...Object.keys(common), 'evidence', 'service', 'toolTrace']);
  const CLAIM = object({ text: string(600),
    cite: { type: 'array', minItems: 1, maxItems: 3, items: { type: 'string', maxLength: 4, pattern: '^(E|W)[0-9]{1,2}$' } } }, ['text', 'cite']);
  const TURN_SCHEMA = object({
    answer: object({ text: string(10000), mode: { enum: ['guided', 'hint', 'explanation', 'feedback'] } }, ['text', 'mode']),
    claims: { type: 'array', minItems: 1, maxItems: 20, items: CLAIM },
    questions: { type: 'array', maxItems: 3, items: string(240) },
    nextTask: object({ id: { enum: TASKS }, title: string(120) }, ['id', 'title']),
    uncertainties: { type: 'array', maxItems: 12, items: string(500) }
  }, ['answer', 'claims', 'questions', 'nextTask', 'uncertainties']);
  class ProtocolError extends Error { constructor(message) { super(message); this.name = 'TutorProtocolError'; } }
  // Deliberately small JSON Schema subset. Schemas are fixed application code, never supplied by a caller.
  function assertSchema(value, schema, path = '$') {
    const fail = detail => { throw new ProtocolError(`${path}: ${detail}`); };
    if (schema.anyOf) {
      if (!schema.anyOf.some(option => { try { assertSchema(value, option, path); return true; } catch (_) { return false; } })) fail('不符合允许的数据结构');
      return value;
    }
    if (schema.not && value === schema.not.const) fail('不允许该值');
    if ('const' in schema && value !== schema.const) fail('不在允许值中');
    if (schema.enum && !schema.enum.includes(value)) fail('不在白名单中');
    if (schema.type) {
      const valid = schema.type === 'null' ? value === null : schema.type === 'array' ? Array.isArray(value) :
        schema.type === 'object' ? value !== null && typeof value === 'object' && !Array.isArray(value) :
        schema.type === 'integer' ? Number.isInteger(value) : schema.type === 'number' ? typeof value === 'number' && Number.isFinite(value) : typeof value === schema.type;
      if (!valid) fail(`须为 ${schema.type}`);
    }
    if (typeof value === 'number' && ((schema.minimum !== undefined && value < schema.minimum) || (schema.maximum !== undefined && value > schema.maximum))) fail('数值超出范围');
    if (typeof value === 'string' && ((schema.minLength !== undefined && value.trim().length < schema.minLength) || (schema.maxLength !== undefined && value.length > schema.maxLength))) fail('文字长度无效');
    if (typeof value === 'string' && schema.pattern && !new RegExp(schema.pattern).test(value)) fail('格式无效');
    if (Array.isArray(value)) {
      if (schema.maxItems !== undefined && value.length > schema.maxItems) fail('列表过长');
      if (schema.minItems !== undefined && value.length < schema.minItems) fail('列表过短');
      if (schema.items) value.forEach((entry, i) => assertSchema(entry, schema.items, `${path}[${i}]`));
    } else if (schema.type === 'object') {
      for (const key of schema.required || []) if (!Object.hasOwn(value, key)) fail(`缺少 ${key}`);
      for (const key of Object.keys(value)) {
        if (!Object.hasOwn(schema.properties || {}, key)) { if (schema.additionalProperties === false) fail(`不接受字段 ${key}`); }
        else assertSchema(value[key], schema.properties[key], `${path}.${key}`);
      }
    }
    return value;
  }
  function validateRequest(input) { assertSchema(input, REQUEST_SCHEMA); if (input.learner) Domain.learningSummary(input.learner); return input; }
  const canonical = value => JSON.stringify(value, (key, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(k => [k, x[k]])) : x);
  const compact = value => String(value || '').replace(/[^\p{L}\p{N}]/gu, '');
  const wordQuestion = message => /什么意思|是什么意思|指什么|词义|怎么理解|含义|解释/.test(message);
  const definedWord = (row, message) => wordQuestion(message) && [...row.note.matchAll(/[「“]([^」”]{1,12})[」”]/g)]
    .some(match => compact(message).includes(compact(match[1])));
  function findLesson(message) {
    const text = compact(message);
    return Object.entries(lessons || root?.AtlasPoetryTemplates || {}).find(([, lesson]) => {
      if (text.includes(compact(lesson.poem.title)) || lesson.poem.title.split('·').some(t => t.length >= 3 && text.includes(compact(t)))) return true;
      return lesson.poem.lines.some(line => line.text.split(/[，。！？；]/).some(part => part.length >= 4 && text.includes(part))) ||
        lesson.analysis.reading.some(row => row.quote.length >= 2 && text.includes(compact(row.quote)) || definedWord(row, message)) ||
        lesson.analysis.imagery.some(row => row.quote.length >= 2 && text.includes(compact(row.quote)));
    });
  }
  function catalogueQuery(message, atlas, place) {
    const lower = message.toLowerCase();
    const person = (atlas.lore.PERSON_PROFILES || []).filter(p => !p.isStory).find(p => [p.zh, p.key, ...(p.aliases || [])].some(name => typeof name === 'string' && name.length >= 2 && lower.includes(name.toLowerCase())));
    if (person) return { kind: 'person', name: person.zh, id: person.key };
    if (/河西走廊|河西道|丝路|丝绸之路|天山南路|昆仑北路/.test(message)) return { kind: 'corridor', name: '河西', id: /天山/.test(message) ? 'silk_north' : /昆仑/.test(message) ? 'silk_south' : 'silk_hexi' };
    const names = new Set(atlas.dynasties.flatMap(d => (d.settlements || []).map(s => s.ancient)));
    for (const p of atlas.lore.PLACE_GAZETTEER || []) for (const name of [p.zh, p.name, ...(Array.isArray(p.aliases) ? p.aliases : [])]) if (typeof name === 'string') names.add(name);
    const name = [...names].filter(n => n && n.length >= 2 && message.includes(n)).sort((a, b) => b.length - a.length)[0];
    const keyword = message.replace(/请问|请帮我|介绍一下|发生在|开始于|结束于|什么时候|哪一年|为什么|是什么|怎么理解|[？?。，]/g, '').trim();
    return { kind: 'place', name: name || place || keyword.slice(0, 80) };
  }
  async function buildInquiry(input, executor, atlas) {
    const request = validateRequest(input), context = request.context;
    const trace = [], evidence = [], data = {}, uncertainties = [];
    const call = async (name, args) => {
      if (!TOOLS.includes(name)) throw new ProtocolError('工具不在白名单中');
      try {
        const output = await executor(name, args);
        trace.push({ name, status: output?.sourceStatus === 'missing' ? 'missing' : 'ok' });
        return output;
      } catch (error) {
        trace.push({ name, status: 'error' });
        if (name === 'run_experiment') throw new ProtocolError(error.name === 'ExperimentInputError' ? error.message : '实验参数未能通过校验。');
        return null;
      }
    };
    const addEvidence = bundle => {
      if (!bundle) return;
      for (const record of [...(bundle.records || []), ...(bundle.projectRecords || [])]) if (!evidence.some(e => e.evidenceId === record.evidenceId) && evidence.length < 10) evidence.push(record);
      if (bundle.sourceStatus === 'missing' && !uncertainties.includes(Domain.MISSING)) uncertainties.push(Domain.MISSING);
    };
    let intent = 'facts';
    // A greeting is answered as a greeting: no catalogue lookup, no evidence card, no failed resolution.
    if (isGreeting(request.message)) {
      intent = 'greeting';
      return { request, intent, data, evidence, uncertainties, trace };
    }
    // "把时间线移到清朝" carries no place: resolve the period and emit a timeline action instead of a place lookup.
    if (!context.place && asksToMove(request.message) && PERIOD_NAME.test(request.message)) {
      const wanted = (request.message.match(PERIOD_NAME) || [])[0];
      if (wanted) {
        intent = 'period';
        try { data.period = await call('locate_place', { period: wanted }); }
        catch (error) { data.periodError = error.message; }
        return { request, intent, data, evidence, uncertainties, trace };
      }
    }
    const lesson = findLesson(request.message);
    if (lesson) {
      intent = 'poetry'; data.lessonId = lesson[0]; data.lesson = lesson[1];
      const poem = data.lesson.poem;
      await call('search_atlas', { query: poem.author, limit: 3 });
      evidence.push({ ...Domain.projectRecord('poem', data.lessonId, poem.title, data.lesson.analysis.summary, poem.year),
        url: poem.source, confidenceNote: '已有教学课例，释义属于教学解读；链接可核对原文与异本，尚未在本轮重新核验。' });
      data.lessonActions = [];
      for (const landmark of data.lesson.analysis.landmarks.slice(0, 3)) {
        const place = await call('inspect_place', { year: landmark.year, place: landmark.place });
        if (place?.coord && place.resolvedName) data.lessonActions.push({ type: 'locate', year: landmark.year, place: place.resolvedName });
      }
    } else if (context.experiment && /实验|排序|权重|成本|变量|解释|证据|提示|反馈/.test(request.message)) {
      intent = 'experiment';
      await call('list_experiments', {});
      data.experiment = await call('run_experiment', context.experiment);
      for (const id of ['silk_hexi', 'silk_north', 'silk_south']) addEvidence(await call('get_evidence', { entityType: 'corridor', entityId: id }));
      if (!data.experiment) uncertainties.push('实验参数未通过模型校验；请先在实验室运行有效情景。');
    } else if (context.compare && /比较|对比|变化|提示/.test(request.message)) {
      intent = 'compare'; data.compare = await call('compare_periods', context.compare);
    } else {
      const query = catalogueQuery(request.message, atlas, context.place);
      data.query = query; data.search = await call('search_atlas', { query: query.name, limit: 5 });
      if (query.kind === 'person') {
        data.person = await call('inspect_person', { person: query.id });
        addEvidence(await call('get_evidence', { entityType: 'person', entityId: query.id }));
      } else if (query.kind === 'corridor') {
        addEvidence(await call('get_evidence', { entityType: 'corridor', entityId: query.id }));
        const route = atlas.corridors.find(c => c.key === query.id);
        const city = atlas.dynasties.flatMap(d => d.settlements || []).find(s => s.ancient === '敦煌' && route?.summary.includes('敦煌'));
        if (city) data.place = await call('inspect_place', { year: context.year, place: city.ancient });
      } else {
        data.place = await call('inspect_place', { year: context.year, place: query.name });
        if (data.place?.coord) addEvidence(await call('get_evidence', { entityType: 'place', entityId: query.name, year: context.year }));
        const event = (atlas.lore.PLACE_LANDMARK_EVENTS || []).find(e => e.zh?.startsWith(query.name) && e.id);
        if (event) addEvidence(await call('get_evidence', { entityType: 'event', entityId: event.id }));
        if (!evidence.length) for (const hit of (data.search?.results || []).slice(0, 3)) {
          evidence.push(Domain.projectRecord('event', `search:${query.name}:${evidence.length}`, hit.titleZh,
            hit.subZh || '', Number.isInteger(hit.year) && hit.year !== 0 ? hit.year : null));
        }
      }
    }
    if (request.learner) data.learner = await call('get_learning_summary', { summary: request.learner });
    if (!evidence.length && !uncertainties.includes(Domain.MISSING)) uncertainties.push(Domain.MISSING);
    uncertainties.push(atlas.datasetProfile?.historicalPrefectures === 'provided'
      ? '历史边界为示意性复原；郡州府图层仅限本地学术非商用，不得再分发；引用关联不代表已重新核对原文。'
      : '历史边界为示意性复原；部分郡州府源数据缺失，引用关联不代表已重新核对原文。');
    return { request, intent, data, evidence, uncertainties, trace };
  }
  function poetryAnswer(lesson, message) {
    const { poem, analysis } = lesson, text = compact(message);
    const selected = analysis.reading.filter(row => {
      const line = poem.lines.find(l => l.id === row.line);
      return text.includes(compact(row.quote)) || definedWord(row, message) || line?.text.split(/[，。！？；]/).some(part => part.length >= 4 && text.includes(part)) ||
        analysis.imagery.some(point => point.line === row.line && point.quote.length >= 2 && text.includes(compact(point.quote)));
    });
    const prefix = `教学课例 · ${poem.author}《${poem.title}》（${poem.year} 年）\n`;
    if (/原文|全文|背诵|朗读/.test(message)) return prefix + poem.text;
    if (/练习|题目|出题|考我|答案|解析/.test(message)) return prefix + analysis.questions.map((q, i) =>
      `${i + 1}. ${q.prompt}\n${q.choices.map((c, n) => `${n + 1}）${c}`).join('；')}\n${/答案|解析/.test(message) ? '解析：' + q.explanation : '提示：' + q.hint}`).join('\n\n');
    if (/背景|创作|写作|何时|哪年/.test(message)) return prefix + analysis.background.map(p => p.text).join('\n');
    if (/路线|归程|地名|地点|哪里|何处|地图/.test(message)) return prefix + analysis.landmarks.map(p => `${p.name} · ${p.year} 年 · ${p.kind}：${p.detail}`).join('\n');
    if (/修辞|意象|情感|主旨|表达|思想/.test(message) && !selected.length) return prefix + analysis.summary + '\n' + analysis.imagery.map(p => `「${p.quote}」：${p.text}`).join('\n');
    return prefix + (selected.length ? '' : analysis.summary + '\n') + (selected.length ? selected : analysis.reading).map(row => {
      const line = poem.lines.find(l => l.id === row.line);
      return `原句：${line?.text || row.quote}\n释义：${row.meaning}\n点拨：${row.note}`;
    }).join('\n\n');
  }
  function guidedResponse(inquiry, reason = 'not_configured', identity) {
    const teachingIdentity = identity || 'history-teacher';
    const { intent, data, evidence, request } = inquiry;
    let text = '', questions = [], actions = [], task = 'evidence_check';
    if (intent === 'greeting') {
      // Answer the greeting itself, then offer concrete starts; the map context stays untouched.
      const where = request.context.place ? `${request.context.year} 年 · ${request.context.place}` : `${request.context.year} 年`;
      text = `你好，我是历史地理探究导师。当前地图停在${where}，可以直接问一个人物、一个地点、一段时期，或者让我把地图移到某地某年。`;
      questions = ['苏轼为什么被贬黄州？', '把地图移到 741 年的长安', '《闻官军收河南河北》中青春是什么意思？'];
      task = 'evidence_check';
    } else if (intent === 'period') {
      const found = data.period;
      if (found?.action) {
        text = `时间线已移到 ${found.period}（${found.year} 年）。`;
        actions.push(found.action);
      } else text = data.periodError || '未能确定要移动到哪个时期。';
      questions = [`${found?.period || '这个时期'}的都城在哪里？`, `${found?.period || '这个时期'}与相邻时期有哪些变化？`, '把地图移到 741 年的长安'];
    } else if (intent === 'poetry') {
      text = poetryAnswer(data.lesson, request.message); actions = data.lessonActions;
      const title = `《${data.lesson.poem.title}》`;
      questions = [`${title}的创作背景是什么？`, `${title}的诗中地点有什么区别？`, `${title}给我一道练习题`];
    } else if (intent === 'experiment' && data.experiment) {
      const run = data.experiment;
      text = `模型模拟，不代表历史事实。\n模型 ${run.model} / ${run.modelVersion}；年份 ${run.selectedYear}；数据 ${run.dataVersion}。\n本次权重：距离 ${run.inputs.distanceWeight}、地形 ${run.inputs.terrainWeight}、安全 ${run.inputs.riskWeight}。\n`;
      text += run.outputs.map(r => `${r.title}：${r.applicable ? `排名 ${r.rank}，成本 ${r.cost.toFixed(2)}（距离 ${r.contributions.distance.toFixed(2)}、地形 ${r.contributions.terrain.toFixed(2)}、安全 ${r.contributions.risk.toFixed(2)}）` : r.status}`).join('\n');
      if (run.baselineDelta.length) text += '\n相对基准的成本差：' + run.baselineDelta.map(d => `${run.outputs.find(r => r.routeId === d.routeId).title} ${d.costDelta >= 0 ? '+' : ''}${d.costDelta.toFixed(2)}`).join('；');
      text += `\n公式：${run.formula}\n难度和风险是学习者的教学假设。路线起终点不同、部分串联，不能把排序当作同起终点的真实路线优劣。`;
      questions = ['比较各变量的成本贡献，哪项变化最大？', '保持其他条件不变，改变安全风险会怎样？', '模型尚缺少哪些可核验史料和变量？']; task = 'route_reflection';
      actions.push({ type: 'runExperiment', ...request.context.experiment });
    } else if (intent === 'compare' && data.compare) {
      const c = data.compare, uncertain = c.features.filter(f => f.status === 'uncertain').length;
      text = `正在比较 ${c.dynastyA} ${c.yearA} 年与 ${c.dynastyB} ${c.yearB} 年。\n快照：${c.snapshotKeyA} / ${c.snapshotKeyB}。${uncertain} 项实体关系待考。\n${c.limitations.join(' ')}`;
      questions = ['你观察到哪些轮廓或名称变化？', '同名政权是否必然是同一实体？', '哪些变化需要进一步查证？']; task = 'compare_periods';
      actions.push({ type: 'comparePeriods', ...request.context.compare, mode: request.context.compare.mode || 'swipe' });
    } else if (/^(?:你好|您好|hi|hello|在吗|早上好|下午好|晚上好)[\s!！。,.，?？~～]*$/i.test(String(request.message || '').trim())) {
      text = '你好，我是历史地理探究导师。可以问一个地点、人物、时期，或直接说“把地图移到 741 年的长安”。资料不足时我会说明，并给出可以核对的出处。';
      questions = ['苏轼为什么被贬黄州？', '《闻官军收河南河北》中青春是什么意思？', '把地图移到 741 年的长安'];
    } else {
      const projects = evidence.filter(e => e.sourceKind === 'project_record');
      text = projects.length ? projects.map(e => `项目记录 · ${e.title}${e.year ? `（${e.year} 年）` : ''}：${e.description || ''}`).join('\n') : '当前查询未获得足以形成历史结论的项目记录。请先选择地图地点、人物、时期或运行实验。';
      if (data.person?.person?.events?.length) {
        const events = data.person.person.events;
        const years = [...request.message.matchAll(/(?<!\d)(\d{3,4})\s*年?/g)].map(m => Number(m[1]));
        const wanted = events.filter(e => years.includes(e.year) || e.site && request.message.includes(e.site));
        const causal = /为什么|为何|原因/.test(request.message);
        const relevant = wanted.length ? events.filter(e => wanted.includes(e) || causal && wanted.some(w => w.index - 1 === e.index)) :
          /贬|乌台/.test(request.message) ? events.filter(e => /贬|乌台/.test(e.text)) : events;
        text += '\n\n相关生平记录：\n' + relevant.slice(0, 6).map(e => `${e.year} 年 · ${e.site}：${e.text}`).join('\n');
      }
      if (evidence.some(e => e.sourceStatus === 'linked_source')) text += '\n已找到项目关联书目与卷次，请从下方证据卡核对原文。';
      else text += `\n${Domain.MISSING}。`;
      questions = ['先在地图上观察地点与周围地形、路线的关系，你发现了什么？', '项目记录能支持哪些结论，哪些仍需要原始史料？'];
      if (data.place?.coord && data.place.resolvedName) {
        // The year the learner typed wins over the current map year: "把地图移到 741 年的长安".
        const asked = [...String(request.message).matchAll(/(?<!\d)(\d{1,4})\s*年/g)].map(match => Number(match[1]))
          .filter(value => Number.isInteger(value) && value !== 0 && value >= -403 && value <= 2027);
        actions.push({ type: 'locate', year: asked[0] ?? request.context.year, place: data.place.resolvedName });
      }
      if (data.person?.person?.key) actions.push({ type: 'openPerson', person: data.person.person.key });
    }
    const response = { answer: { text, mode: intent === 'experiment' ? 'explanation' : 'guided' }, evidence,
      questions, mapActions: actions, uncertainties: inquiry.uncertainties, nextTask: { id: task, title: task === 'route_reflection' ? '用变量贡献和证据解释一次排序变化' : task === 'compare_periods' ? '记录一处变化并查证其依据' : '核对项目记录与原始出处' },
      sources: buildSources(evidence, null), identity: teachingIdentity,
      service: { mode: 'rules', reason, identity: teachingIdentity, rounds: 0 }, toolTrace: inquiry.trace };
    if (data.learner?.status === 'provided' && data.learner.skills.length && !data.experiment) {
      const weakest = data.learner.skills.slice().sort((a, b) => a.mastery - b.mastery)[0].id;
      const tasks = {
        period_recognition: ['compare_periods', '核对两个年份与对应时期，再解释一处变化'],
        spatial_reasoning: ['compare_periods', '对照两侧地图，描述一处空间关系并说明限制'],
        place_location: ['inspect_place', '核对年份和古今名称，再定位一个地点'],
        evidence_use: ['evidence_check', '沿一条已有引用核对原文，标记仍缺失的证据'],
        variable_reasoning: ['route_reflection', '保持其他条件不变，解释一次变量变化'],
        argumentation: ['evidence_check', '用观察、依据和不确定性组织一段解释']
      };
      if (tasks[weakest]) response.nextTask = { id: tasks[weakest][0], title: tasks[weakest][1] };
    }
    return assertSchema(response, RESPONSE_SCHEMA);
  }
  function buildSources(evidence, research) {
    const sources = [];
    for (const record of (evidence || []).slice(0, 10)) sources.push({ id: `E${sources.length + 1}`, kind: 'evidence',
      title: String(record?.title || '').slice(0, 160), url: typeof record?.url === 'string' ? record.url : null });
    const results = research && Array.isArray(research.results) ? research.results.slice(0, 3) : [];
    results.forEach((result, index) => sources.push({ id: `W${index + 1}`, kind: 'web',
      title: String(result?.title || '').slice(0, 160), url: typeof result?.url === 'string' ? result.url : null }));
    return sources;
  }
  function withResearch(grounded, research) {
    assertSchema(research, RESEARCH_SCHEMA);
    let answer = grounded.answer, uncertainties = grounded.uncertainties;
    if (research.results.length) {
      const lead = answer.text.startsWith('当前查询未获得') ? '本地资料尚未覆盖这个问题，以下是本次联网检索得到的相关资料。' : answer.text;
      answer = { ...answer, text: (lead + '\n\n联网资料摘录：\n' + research.results.map((r, i) => `[${i + 1}] ${r.source} · ${r.title}\n${r.excerpt}`).join('\n\n')).slice(0, 10000) };
      uncertainties = uncertainties.map(note => note === Domain.MISSING ? `项目原始史料关联：${Domain.MISSING}；联网摘要单独列示。` : note);
    }
    return assertSchema({ ...grounded, answer, uncertainties, research, identity: grounded.identity || 'history-teacher',
      sources: buildSources(grounded.evidence, research), service: { ...grounded.service, mode: 'rules', identity: grounded.identity || 'history-teacher' } }, RESPONSE_SCHEMA);
  }
  const numberTokens = text => [...String(text || '').matchAll(/\d+(?:\.\d+)?/g)].map(match => match[0]);
  const normalizeNumber = value => { const parsed = Number(value); return Number.isFinite(parsed) ? String(Math.abs(parsed)) : null; };
  function collectNumbers(value, into) {
    if (!value || typeof value !== 'object') return into;
    for (const child of Object.values(value)) {
      if (typeof child === 'number' && Number.isFinite(child)) into.add(normalizeNumber(child));
      else if (child && typeof child === 'object') collectNumbers(child, into);
    }
    return into;
  }
  // Only numbers that already exist in sealed domain output, evidence years or the request context may appear in prose.
  function allowedNumbers(grounded, request, extra) {
    const allowed = new Set();
    for (const token of numberTokens(grounded?.answer?.text)) allowed.add(normalizeNumber(token));
    for (const record of grounded?.evidence || []) if (Number.isFinite(record?.year)) allowed.add(normalizeNumber(record.year));
    for (const token of numberTokens(JSON.stringify(request?.context || {}))) allowed.add(normalizeNumber(token));
    // Tool results were produced by this server for this turn, so their numbers (coordinates, years, costs) are verified.
    for (const token of numberTokens(typeof extra === 'string' ? extra : JSON.stringify(extra || ''))) allowed.add(normalizeNumber(token));
    allowed.delete(null);
    return allowed;
  }
  // Model-first validation: the model writes the prose, so only fabrication is fatal.
  // Claims are an annotation layer and are repaired; uncertainty notes are unioned so none can be lost.
  // Shared fabrication gates: numbers, 《book titles》, 卷 chapters and links must already exist in this turn's data.
  function gateContext(grounded, request, extra) {
    const sealed = String(grounded.answer?.text || '');
    return {
      sealed,
      allowed: allowedNumbers(grounded, request, extra),
      allowedTitles: [sealed, ...(grounded.sources || []).map(source => source.title), ...(grounded.evidence || []).map(record => record.title || '')].join(' '),
      allowedChapters: [sealed, ...(grounded.evidence || []).map(record => record.chapter || ''), ...(grounded.sources || []).map(source => source.title)].join(' '),
      // URLs are never authored: a model may repeat one that this turn already carries, nothing else.
      allowedUrls: [sealed, ...(grounded.sources || []).map(source => source.url || ''), ...(grounded.evidence || []).map(record => record.url || '')].join(' ')
    };
  }
  function gateText(text, context) {
    const value = String(text || '');
    if (/javascript:|<script/i.test(value)) throw new ProtocolError('正文含非教学指令');
    for (const match of value.matchAll(/https?:\/\/[^\s）)」"，,。；;]+/g)) {
      if (!context.allowedUrls.includes(match[0].replace(/[.。]$/, ''))) throw new ProtocolError('正文含未经检索的链接');
    }
    for (const match of value.matchAll(/《([^》]+)》/g)) if (!context.allowedTitles.includes(match[1])) throw new ProtocolError('正文含未经检索的书目');
    for (const match of value.matchAll(/卷[零〇一二三四五六七八九十百千\d上下中]+/g)) if (!context.allowedChapters.includes(match[0])) throw new ProtocolError('正文含未经检索的卷次');
    // Years inside 《book titles》, 卷 numbers, list markers and source ids are checked elsewhere, not by the number gate.
    const prose = value.replace(/《[^》]*》/g, '').replace(/卷[零〇一二三四五六七八九十百千\d上下中]+/g, '卷')
      .replace(/(^|\n)\s*\d{1,2}[.)、]\s/g, '$1')
      .replace(/\b[EW]\d{1,2}\b/g, ' ');
    for (const match of prose.matchAll(/\d+(?:\.\d+)?/g)) {
      const token = match[0];
      if (context.allowed.has(normalizeNumber(token))) continue;
      // 1–31 without a decimal point are counts, ranks and list positions; years, coordinates and costs are not.
      if (!token.includes('.') && Math.abs(Number(token)) <= 31) continue;
      const around = prose.slice(Math.max(0, match.index - 10), match.index + token.length + 10).replace(/\s+/g, ' ');
      throw new ProtocolError(`正文含未核实的数字：${token}（${around}）`);
    }
    return value;
  }
  function finalizeProse(prose, grounded, meta) {
    if (!meta || !meta.request || !meta.mode) throw new ProtocolError('缺少本轮上下文');
    const text = String(prose || '').slice(0, 10000);
    if (!text.trim()) throw new ProtocolError('模型正文为空');
    const sources = meta.sources || buildSources(grounded.evidence, grounded.research);
    const identity = meta.identity || grounded.identity || 'history-teacher';
    gateText(text, gateContext({ ...grounded, sources }, meta.request, meta.extraNumbers));
    return assertSchema({ ...grounded, answer: { text, mode: grounded.answer?.mode || 'guided' },
      questions: grounded.questions, nextTask: grounded.nextTask, uncertainties: grounded.uncertainties, sources, identity,
      service: { mode: meta.mode, reason: 'ready', identity, rounds: meta.rounds || 0 } }, RESPONSE_SCHEMA);
  }
  function validateGrounding(turn, grounded, meta) {
    if (!meta || !meta.request || !meta.mode) throw new ProtocolError('缺少本轮上下文');
    if (!turn || typeof turn !== 'object' || Array.isArray(turn)) throw new ProtocolError('模型未返回 JSON 对象');
    const sources = meta.sources || buildSources(grounded.evidence, grounded.research);
    const identity = meta.identity || grounded.identity || 'history-teacher';
    const byId = new Map(sources.map(source => [source.id, source]));
    const answer = turn.answer && typeof turn.answer === 'object' ? turn.answer : {};
    const text = typeof answer.text === 'string' ? answer.text.slice(0, 10000) : '';
    if (!text.trim()) throw new ProtocolError('模型正文为空');
    const mode = ['guided', 'hint', 'explanation', 'feedback'].includes(answer.mode) ? answer.mode : (grounded.answer?.mode || 'guided');
    gateText(text, gateContext({ ...grounded, sources }, meta.request, meta.extraNumbers));
    const claims = [];
    for (const claim of Array.isArray(turn.claims) ? turn.claims : []) {
      if (!claim || typeof claim.text !== 'string') continue;
      const claimText = claim.text.trim().slice(0, 600);
      if (!claimText || !text.includes(claimText)) continue;
      if (claims.some(row => row.text === claimText)) continue;
      const cite = (Array.isArray(claim.cite) ? claim.cite : [])
        .filter(id => typeof id === 'string' && byId.has(id) && id.startsWith('E') === (byId.get(id).kind === 'evidence')).slice(0, 3);
      if (!cite.length) continue;
      claims.push({ text: claimText, cite });
    }
    if (!claims.length) claims.push(...deriveClaims(text, sources));
    const uncertainties = [...(grounded.uncertainties || [])];
    for (const note of Array.isArray(turn.uncertainties) ? turn.uncertainties : []) {
      const value = String(note).slice(0, 500);
      if (value && !uncertainties.includes(value)) uncertainties.push(value);
    }
    if (uncertainties.length > 12) uncertainties.length = 12;
    const questions = (Array.isArray(turn.questions) ? turn.questions : []).map(value => String(value).slice(0, 240).trim()).filter(Boolean).slice(0, 3);
    const task = turn.nextTask || {};
    const taskId = TASKS.includes(task.id) ? task.id : task.id === undefined ? grounded.nextTask?.id : null;
    if (!taskId) throw new ProtocolError('学习任务不在允许范围内');
    const nextTask = { id: taskId, title: String(task.title || grounded.nextTask?.title || taskId).slice(0, 120) };
    return assertSchema({ ...grounded, answer: { text, mode }, questions, nextTask,
      uncertainties, sources, identity,
      service: { mode: meta.mode, reason: 'ready', identity, rounds: meta.rounds || 0 } }, RESPONSE_SCHEMA);
  }
  function deriveClaims(text, sources) {
    const evidenceIds = sources.filter(source => source.kind === 'evidence').map(source => source.id);
    const fallback = evidenceIds[0] || sources[0]?.id || null;
    if (!fallback) return [];
    return claimLines(text).slice(0, 20).map(line => ({ text: line, cite: [fallback] }));
  }
  function claimLines(text) {
    const lines = [];
    for (const raw of String(text || '').split('\n')) {
      const line = raw.trim();
      if (!line) continue;
      for (let at = 0; at < line.length; at += 600) lines.push(line.slice(at, at + 600));
    }
    return lines;
  }
  function modelTemplate(grounded) {
    const evidence = grounded.evidence || [];
    const claims = claimLines(grounded.answer.text).slice(0, 20).map(line => {
      const hit = evidence.findIndex(record => record.title && line.includes(record.title));
      return { text: line, cite: [`E${(hit >= 0 ? hit : 0) + 1}`] };
    });
    if (!claims.length) claims.push({ text: String(grounded.answer.text || '').slice(0, 600), cite: ['E1'] });
    return JSON.parse(JSON.stringify({ answer: grounded.answer, claims, questions: grounded.questions,
      nextTask: grounded.nextTask, uncertainties: grounded.uncertainties }));
  }
  function applyModelProposal(proposal, grounded, meta) {
    return validateGrounding(proposal, grounded, meta);
  }
  function planHistory(messages, { maxItems = 20, itemMax = 4000, charBudget = 24000 } = {}) {
    const list = Array.isArray(messages) ? messages : [];
    const history = [];
    let used = 0;
    for (let index = list.length - 1; index >= 0; index--) {
      const entry = list[index] || {};
      const content = Array.from(String(entry.content ?? ''));
      const text = content.length > itemMax ? content.slice(0, itemMax).join('') : content.join('');
      if (history.length >= maxItems || used + text.length > charBudget) break;
      history.unshift({ role: entry.role === 'assistant' ? 'assistant' : 'user', content: text });
      used += text.length;
    }
    return { history, truncated: history.length < list.length, dropped: list.length - history.length };
  }
  function mergeActions(base, extra) {
    const merged = [];
    for (const action of [...(base || []), ...(extra || [])]) {
      try { assertSchema(action, ACTION_SCHEMA); } catch (_) { continue; }
      if (merged.some(candidate => canonical(candidate) === canonical(action))) continue;
      if (merged.length >= 3) break;
      merged.push(action);
    }
    return merged;
  }
  const GREETING = /^(?:你好|您好|hi|hello|hey|在吗|早上好|下午好|晚上好|哈喽|嗨)[\s!！。,.，?？~～、]*$/i;
  function isGreeting(message) { return GREETING.test(String(message || '').trim()); }
  // Timeline-only requests: a move verb plus a dynasty name, with no place to resolve.
  const MOVE_VERB = /时间线|时间轴|定位|移到|移动到|跳到|切到|转到|切换|回到|看看|查看|展示|去/;
  const PERIOD_NAME = /(?:战国|秦朝?|西汉|东汉|三国|西晋|东晋十六国|东晋|南北朝|隋朝?|唐朝?|五代十国|五代|北宋|南宋|宋朝?|元朝?|明朝?|清朝?|中华民国|民国|中华人民共和国|新中国)/;
  // Only a move verb + dynasty counts: "唐朝为什么衰落" is a question about 唐, not a request to move the timeline.
  const asksToMove = message => MOVE_VERB.test(message) && !/为什么|为何|原因|怎么样|如何|是什么|什么|谁|哪|多少/.test(message);

  // A model may wrap its prose in the JSON template it was shown. The learner never sees that wrapper.
  function unwrapModelText(raw) {
    let value = String(raw || '').trim();
    const fence = value.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i);
    if (fence) value = fence[1].trim();
    if (!value.startsWith('{')) return { text: value, json: false };
    let parsed;
    try { parsed = JSON.parse(value); } catch (_) { return { text: value, json: false }; }
    if (!parsed || typeof parsed !== 'object') return { text: value, json: false };
    const direct = typeof parsed.answer === 'string' ? parsed.answer : parsed.answer?.text;
    if (typeof direct === 'string') return { text: direct.trim(), json: true };
    const alt = typeof parsed.text === 'string' ? parsed.text : parsed.content;
    if (typeof alt === 'string') return { text: alt.trim(), json: true };
    return { text: value, json: true };
  }
  const exported = { TOOLS, ACTION_TOOLS, IDENTITY_IDS, MAX_ROUNDS, REQUEST_SCHEMA, RESPONSE_SCHEMA, TURN_SCHEMA, CLAIM,
    ACTION_SCHEMA, ProtocolError, RESEARCH_SCHEMA, assertSchema, validateRequest, buildInquiry, guidedResponse, withResearch,
    modelTemplate, applyModelProposal, validateGrounding, finalizeProse, gateText, gateContext, allowedNumbers,
    deriveClaims, planHistory, buildSources, mergeActions, canonical, isGreeting, unwrapModelText };
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
  if (root) root.AtlasTutorCore = exported;
})(typeof window === 'undefined' ? null : window);
