/* Tutor protocol, retrieval plan and grounded response builder. No DOM or secrets. GPL-3.0. */
(function (root) {
  'use strict';
  const Domain = typeof module !== 'undefined' && module.exports ? require('./atlas_domain') : root.AtlasDomain;
  const TOOLS = ['search_atlas', 'inspect_place', 'inspect_person', 'compare_periods', 'list_experiments', 'run_experiment', 'get_evidence', 'get_learning_summary'];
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
    context: object({ year, place: string(80), compare: { anyOf: [compare, { type: 'null' }] }, experiment: { anyOf: [experiment, { type: 'null' }] } }, ['year']),
    learner, history: { type: 'array', maxItems: 4, items: object({ role: { enum: ['user', 'assistant'] }, content: string(500) }, ['role', 'content']) }
  }, ['message', 'context']);
  const ACTION_SCHEMA = { anyOf: [
    object({ type: { const: 'locate' }, year, place: { ...string(80), minLength: 1 } }, ['type', 'year', 'place']),
    object({ type: { const: 'openPerson' }, person: { ...string(80), minLength: 1 } }, ['type', 'person']),
    object({ type: { const: 'comparePeriods' }, yearA: year, yearB: year, mode: { enum: ['split', 'swipe', 'overlay'] } }, ['type', 'yearA', 'yearB', 'mode']),
    object({ type: { const: 'runExperiment' }, ...experiment.properties }, ['type', ...experiment.required])
  ] };
  const evidence = object({ evidenceId: string(4096), entityType: { enum: Domain.ENTITY_TYPES }, entityId: string(250), title: string(500), chapter: { anyOf: [string(1500), { type: 'null' }] },
    sourceKind: { enum: ['project_record', 'primary_text', 'secondary_reference'] }, coverage: { enum: ['direct', 'contextual'] },
    sourceStatus: { enum: ['structured_record', 'linked_source'] }, confidenceNote: string(500), description: string(1000), note: string(500), year: { anyOf: [year, { type: 'null' }] },
    url: { anyOf: [string(1800), { type: 'null' }] }
  }, ['evidenceId', 'entityType', 'entityId', 'title', 'chapter', 'sourceKind', 'coverage', 'sourceStatus', 'confidenceNote', 'url']);
  const common = {
    answer: object({ text: string(10000), mode: { enum: ['guided', 'hint', 'explanation', 'feedback'] } }, ['text', 'mode']),
    questions: { type: 'array', maxItems: 3, items: string(240) }, mapActions: { type: 'array', maxItems: 3, items: ACTION_SCHEMA },
    uncertainties: { type: 'array', maxItems: 12, items: string(500) }, nextTask: object({ id: { enum: TASKS }, title: string(120) }, ['id', 'title'])
  };
  const RESPONSE_SCHEMA = object({ ...common, evidence: { type: 'array', maxItems: 10, items: evidence },
    service: object({ mode: { enum: ['rules', 'model'] }, reason: string(80) }, ['mode', 'reason']),
    toolTrace: { type: 'array', maxItems: 20, items: object({ name: { enum: TOOLS }, status: { enum: ['ok', 'missing', 'error'] } }, ['name', 'status']) }
  }, [...Object.keys(common), 'evidence', 'service', 'toolTrace']);
  const MODEL_SCHEMA = object({ ...common, evidenceIds: { type: 'array', maxItems: 10, items: string(4096) } }, [...Object.keys(common), 'evidenceIds']);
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
    if (Array.isArray(value)) {
      if (schema.maxItems !== undefined && value.length > schema.maxItems) fail('列表过长');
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
  function catalogueQuery(message, atlas, place) {
    const lower = message.toLowerCase();
    const person = (atlas.lore.PERSON_PROFILES || []).filter(p => !p.isStory).find(p => [p.zh, p.key, ...(p.aliases || [])].some(name => typeof name === 'string' && name.length >= 2 && lower.includes(name.toLowerCase())));
    if (person) return { kind: 'person', name: person.zh, id: person.key };
    if (/河西走廊|河西道|丝路|丝绸之路|天山南路|昆仑北路/.test(message)) return { kind: 'corridor', name: '河西', id: /天山/.test(message) ? 'silk_north' : /昆仑/.test(message) ? 'silk_south' : 'silk_hexi' };
    const names = new Set(atlas.dynasties.flatMap(d => (d.settlements || []).map(s => s.ancient)));
    for (const p of atlas.lore.PLACE_GAZETTEER || []) for (const name of [p.zh, p.name, ...(Array.isArray(p.aliases) ? p.aliases : [])]) if (typeof name === 'string') names.add(name);
    const name = [...names].filter(n => n && n.length >= 2 && message.includes(n)).sort((a, b) => b.length - a.length)[0];
    return { kind: 'place', name: name || place || message.slice(0, 80) };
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
    if (context.experiment && /实验|排序|权重|成本|变量|解释|证据|提示|反馈/.test(request.message)) {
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
        if (data.place) addEvidence(await call('get_evidence', { entityType: 'place', entityId: query.name, year: context.year }));
        const event = (atlas.lore.PLACE_LANDMARK_EVENTS || []).find(e => e.zh?.startsWith(query.name) && e.id);
        if (event) addEvidence(await call('get_evidence', { entityType: 'event', entityId: event.id }));
      }
    }
    if (request.learner) data.learner = await call('get_learning_summary', { summary: request.learner });
    if (!evidence.length && !uncertainties.includes(Domain.MISSING)) uncertainties.push(Domain.MISSING);
    uncertainties.push(atlas.datasetProfile?.historicalPrefectures === 'provided'
      ? '历史边界为示意性复原；郡州府图层仅限本地学术非商用，不得再分发；引用关联不代表已重新核对原文。'
      : '历史边界为示意性复原；部分郡州府源数据缺失，引用关联不代表已重新核对原文。');
    return { request, intent, data, evidence, uncertainties, trace };
  }
  function guidedResponse(inquiry, reason = 'not_configured') {
    const { intent, data, evidence, request } = inquiry;
    let text = '', questions = [], actions = [], task = 'evidence_check';
    if (intent === 'experiment' && data.experiment) {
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
    } else {
      const projects = evidence.filter(e => e.sourceKind === 'project_record');
      text = projects.length ? projects.map(e => `项目记录 · ${e.title}${e.year ? `（${e.year} 年）` : ''}：${e.description || ''}`).join('\n') : '当前查询未获得足以形成历史结论的项目记录。请先选择地图地点、人物、时期或运行实验。';
      if (evidence.some(e => e.sourceStatus === 'linked_source')) text += '\n已找到项目关联书目与卷次，请从下方证据卡核对原文。';
      else text += `\n${Domain.MISSING}。`;
      questions = ['先在地图上观察地点与周围地形、路线的关系，你发现了什么？', '项目记录能支持哪些结论，哪些仍需要原始史料？'];
      if (data.place?.coord && data.place.resolvedName) actions.push({ type: 'locate', year: request.context.year, place: data.place.resolvedName });
      if (data.person?.person?.key) actions.push({ type: 'openPerson', person: data.person.person.key });
    }
    const response = { answer: { text, mode: intent === 'experiment' ? 'explanation' : 'guided' }, evidence,
      questions, mapActions: actions, uncertainties: inquiry.uncertainties, nextTask: { id: task, title: task === 'route_reflection' ? '用变量贡献和证据解释一次排序变化' : task === 'compare_periods' ? '记录一处变化并查证其依据' : '核对项目记录与原始出处' },
      service: { mode: 'rules', reason }, toolTrace: inquiry.trace };
    return assertSchema(response, RESPONSE_SCHEMA);
  }
  function modelTemplate(grounded) {
    const { answer, questions, mapActions, uncertainties, nextTask } = grounded;
    return JSON.parse(JSON.stringify({ answer, evidenceIds: grounded.evidence.map(e => e.evidenceId), questions, mapActions, uncertainties, nextTask }));
  }
  function applyModelProposal(proposal, grounded) {
    assertSchema(proposal, MODEL_SCHEMA);
    // Historical prose, citations, experiment numbers and uncertainty are sealed domain output.
    // The model can adapt follow-up questions/tasks, not author uncheckable history or new actions.
    if (canonical(proposal.answer) !== canonical(grounded.answer) || canonical(proposal.uncertainties) !== canonical(grounded.uncertainties)) throw new ProtocolError('模型修改了不可核验的事实或不确定性字段');
    const expected = grounded.evidence.map(e => e.evidenceId).sort();
    if (canonical([...proposal.evidenceIds].sort()) !== canonical(expected)) throw new ProtocolError('模型引用不在本轮证据集合中');
    for (const action of proposal.mapActions) if (!grounded.mapActions.some(a => canonical(a) === canonical(action))) throw new ProtocolError('地图动作并非工具检索结果');
    const allowedTitles = grounded.evidence.map(e => e.title).join(' ');
    const allowedChapters = grounded.evidence.map(e => e.chapter || '').join(' ');
    for (const content of [...proposal.questions, proposal.nextTask.title]) {
      for (const match of content.matchAll(/《([^》]+)》/g)) if (!allowedTitles.includes(match[1])) throw new ProtocolError('追问含未经检索的书目');
      for (const match of content.matchAll(/卷[零〇一二三四五六七八九十百千\d上下中]+/g)) if (!allowedChapters.includes(match[0])) throw new ProtocolError('追问含未经检索的卷次');
      if (/https?:|javascript:|<script/i.test(content)) throw new ProtocolError('追问含非教学指令或链接');
    }
    return assertSchema({ ...grounded, questions: proposal.questions, nextTask: proposal.nextTask,
      mapActions: proposal.mapActions, service: { mode: 'model', reason: 'ready' } }, RESPONSE_SCHEMA);
  }
  const exported = { TOOLS, REQUEST_SCHEMA, RESPONSE_SCHEMA, MODEL_SCHEMA, ACTION_SCHEMA, ProtocolError,
    assertSchema, validateRequest, buildInquiry, guidedResponse, modelTemplate, applyModelProposal, canonical };
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
  if (root) root.AtlasTutorCore = exported;
})(typeof window === 'undefined' ? null : window);
