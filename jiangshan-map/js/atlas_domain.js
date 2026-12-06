/* Evidence contracts shared by browser fallback and server tools. GPL-3.0. */
(function (root) {
  'use strict';
  const ENTITY_TYPES = ['place', 'person', 'event', 'milestone', 'journey', 'corridor', 'poem'];
  const SKILLS = ['period_recognition', 'place_location', 'spatial_reasoning', 'evidence_use', 'variable_reasoning', 'argumentation'];
  const MISSING = '当前资料未提供可核验出处';
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  function sourceFileFor(type, id, dynastyKeys) {
    if (!ENTITY_TYPES.includes(type) || typeof id !== 'string' || id.length > 120) throw new Error('证据实体类型或 ID 无效。');
    if (type === 'person') return 'persons';
    if (type === 'journey') return 'journeys';
    if (type === 'milestone' || type === 'event') {
      const key = id.split(':')[0];
      return dynastyKeys.includes(key) ? key : null;
    }
    return null;
  }
  function safeUrl(raw) {
    if (typeof raw !== 'string' || raw.length > 1800) return null;
    try { const url = new URL(raw); return ['http:', 'https:'].includes(url.protocol) ? url.href : null; }
    catch (_) { return null; }
  }
  function projectRecord(type, id, title, description, year = null) {
    return { evidenceId: `atlas:${type}:${encodeURIComponent(id)}`, entityType: type, entityId: id,
      title: String(title).slice(0, 180), chapter: null, sourceKind: 'project_record', coverage: 'contextual',
      sourceStatus: 'structured_record', description: String(description || '').slice(0, 1000), year,
      confidenceNote: `项目结构化记录，不等同原始史料；${MISSING}。`, url: null };
  }
  function evidenceBundle(type, id, works, records, projects = []) {
    if (!ENTITY_TYPES.includes(type) || typeof id !== 'string') throw new Error('证据实体参数无效。');
    const key = `${type}:${id}`;
    const refs = own(records || {}, key) && Array.isArray(records[key]) ? records[key] : [];
    const linked = refs.flatMap(ref => {
      if (!ref || typeof ref.w !== 'string' || !own(works || {}, ref.w) || typeof ref.loc !== 'string') return [];
      const work = works[ref.w];
      return [{ evidenceId: `source:${key}:${ref.w}:${encodeURIComponent(ref.loc)}`, entityType: type, entityId: id,
        title: String(work.zh || work.en || ref.w), chapter: ref.loc,
        sourceKind: work.kind === 'primary' ? 'primary_text' : 'secondary_reference', coverage: 'direct',
        sourceStatus: 'linked_source', confidenceNote: '项目已关联此书目与卷次；尚未重新核对原文。',
        note: typeof ref.note === 'string' ? ref.note.slice(0, 500) : '', url: safeUrl(ref.url || work.url) }];
    });
    return { entityType: type, entityId: id, sourceStatus: linked.length ? 'linked_source' : 'missing',
      records: linked, projectRecords: projects, note: linked.length ? '引用可追溯至项目来源文件，具体解释仍需核对原文。' : MISSING };
  }
  function learningSummary(input) {
    if (input === undefined || input === null) return { status: 'not_available', skills: [], note: '尚无学习画像；不推断掌握度。' };
    if (!input || typeof input !== 'object' || Array.isArray(input) || !Array.isArray(input.skills) || input.skills.length > SKILLS.length ||
        Object.keys(input).some(key => key !== 'skills')) throw new Error('只接受最小化技能摘要。');
    const seen = new Set();
    const skills = input.skills.map(skill => {
      if (!skill || Object.keys(skill).some(k => !['id', 'mastery'].includes(k)) || !SKILLS.includes(skill.id) || seen.has(skill.id) ||
          typeof skill.mastery !== 'number' || !Number.isFinite(skill.mastery) || skill.mastery < 0 || skill.mastery > 1) throw new Error('技能摘要无效。');
      seen.add(skill.id); return { id: skill.id, mastery: skill.mastery };
    });
    return { status: 'provided', skills, note: '仅使用本次明确提供的技能摘要；服务端不保存学习画像。' };
  }
  const exported = { ENTITY_TYPES, SKILLS, MISSING, sourceFileFor, safeUrl, projectRecord, evidenceBundle, learningSummary };
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
  if (root) root.AtlasDomain = exported;
})(typeof window === 'undefined' ? null : window);
