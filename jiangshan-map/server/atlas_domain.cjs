#!/usr/bin/env node
/**
 * Zero-Dependency Model Context Protocol (MCP) Server for Jiangshan Historical Atlas (江山时序)
 *
 * Shared read-only domain runtime for MCP and the optional Tutor Gateway.
 * Exposes the original 3 query tools plus experiment, comparison, evidence and minimal learning-summary tools:
 *   1. `inspect_place`  — Query historical polity, prefecture, 2,400-year lore & deep-link URL for (year, place)
 *   2. `inspect_person` — Query a historical figure or monarch's spatio-temporal chronicle & deep-link URL
 *   3. `search_atlas`   — Quick search across cities, passes, landmarks, figures, eras, and events
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { CONTROLLER_SCRIPTS } = require('../scripts/sync_version');
const { createEngine } = require('../js/atlas_experiments');
const silkRoadDefinition = require('../data/experiments/silk_road_route_v1.json');
const Evidence = require('../js/atlas_domain');
const Compare = require('../js/atlas_compare');

const ROOT = path.resolve(__dirname, '..');
const JS_DIR = path.join(ROOT, 'js');

function createMcpRuntime() {
  const datasetProfile = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/dataset-profile.json'), 'utf8'));
  const sandbox = {
    window: {},
    addEventListener: () => {},
    document: {
      addEventListener: () => {},
      getElementById: () => null,
      querySelectorAll: () => [],
      documentElement: { lang: 'zh-CN' },
    },
    localStorage: { getItem: () => null, setItem: () => {} },
    history: { replaceState: () => {} },
    location: {
      origin: 'https://example.com',
      pathname: '/jiangshan-map/',
      search: '',
      hash: '',
    },
    navigator: { language: 'zh-CN' },
    performance: { now: () => 0 },
    requestAnimationFrame: () => {},
    URLSearchParams,
    setTimeout,
    clearTimeout,
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);

  for (const file of [
    'china_geo_data.js',
    'atlas_boot.js',
    'atlas_snapshots.js',
    'map_data.js',
    'lore_core.js',
    'lore_detail.js',
    'event_pinyin.js',
    'i18n_dict.js',
    'zh_hant.js',
    ...CONTROLLER_SCRIPTS.map((rel) => path.basename(rel)),
  ]) {
    const code = fs.readFileSync(path.join(JS_DIR, file), 'utf8');
    vm.runInContext(code, sandbox, { filename: file });
  }

  const ControllerClass = sandbox.HistoricalAtlasController;
  const dynasties = sandbox.DYNASTY_DATA;
  const ctrl = Object.create(ControllerClass.prototype);
  Object.assign(ctrl, {
    datasetProfile,
    dynasties,
    provinces: sandbox.PROVINCE_OUTLINES || [],
    corridors: sandbox.CORRIDOR_DATA || [],
    snapshots: sandbox.ATLAS_SNAPSHOTS || {},
    enLocale: sandbox.EN_LOCALE || { dict: {} },
    locale: 'zh',
    year: -403,
    dynastyIdx: 0,
    minYear: dynasties[0].fromYear,
    maxYear: dynasties[dynasties.length - 1].toYear,
    camera: { x: 0, y: 0, w: 1000, h: 700, zoom: 1 },
    projector: new sandbox.MercatorProjector(1000, 700, {
      west: 66,
      east: 142,
      south: 14,
      north: 55,
    }),
    _fullSnapshotsLoaded: true,
    _loreDetailLoaded: true,
    snapshotCache: {},
    searchIndex: null,
  });
  ctrl._hydrateSnapshots();
  return { ctrl, sandbox };
}

const MCP_TOOLS = [
  {
    name: 'inspect_place',
    description:
      'Query the historical and administrative context of a Chinese city, poem landmark, strategic pass, battlefield, or multi-stop route on the Jiangshan Historical Atlas (403 BCE – 2026 CE). Returns the reigning monarch/era, controlling regime (polity), macro-region (dao/lu/province), prefecture (jun/zhou/fu), modern province/city, 2,400-year city/pass lore, and a shareable deep-link URL.',
    inputSchema: {
      type: 'object',
      properties: {
        year: {
          type: ['integer', 'string'],
          description:
            'Historical year (-403 to 2026, negative for BCE, no year 0) or comma-separated years for multi-year trajectories (e.g. "1079,1080,1094,1097").',
        },
        place: {
          type: 'string',
          description:
            'Canonical ancient/modern place name in Chinese, English, or Pinyin (e.g. "长安", "蓝关", "浔阳", "Chang\'an"), comma-separated route stops (e.g. "剑外,巴峡,巫峡,襄阳,洛阳"), or semicolon-separated converging routes (e.g. "许昌,江陵,赤壁;柴桑,樊口,赤壁").',
        },
        lang: {
          type: 'string',
          enum: ['zh', 'zh-tw', 'en'],
          description: 'Response and deep-link UI language (default: "zh").',
        },
      },
      required: ['year', 'place'],
    },
  },
  {
    name: 'inspect_person',
    description:
      'Query the spatio-temporal life & poetry chronicle (点人溯事) of a single Chinese historical figure/monarch, or compare 2–4 figures for shared encounters & parallel lives (同途相逢 / 时空平行对照) on the Jiangshan Historical Atlas. Returns biographical summary, chronological geocoded stops, shared encounter events, and a shareable deep-link URL.',
    inputSchema: {
      type: 'object',
      properties: {
        person: {
          type: 'string',
          description:
            'Single figure or comma-separated figures (2–4) in Chinese, English, or Pinyin (e.g. "sushi", "苏轼", "libai,dufu", "libai,dufu,gaoshi", "caocao,liubei,sunquan", "zhugeliang,simayi").',
        },
        stop: {
          type: 'integer',
          description: 'Optional 0-based stop index to focus on a specific life event.',
        },
        lang: {
          type: 'string',
          enum: ['zh', 'zh-tw', 'en'],
          description: 'Response and deep-link UI language (default: "zh").',
        },
      },
      required: ['person'],
    },
  },
  {
    name: 'search_atlas',
    description:
      'Search the Jiangshan Historical Atlas across 1,753 ancient cities, 185 poetic/battlefield landmarks, 20 strategic mountain passes, 125+ historical figures, 351 imperial eras, and 473 chronological milestones.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description:
            'Search keyword in Chinese, English, or Pinyin (e.g. "长安", "安史之乱", "赤壁", "贞观", "苏轼").',
        },
        limit: {
          type: 'integer',
          description: 'Maximum number of results to return (default: 8, max: 20).',
        },
        lang: {
          type: 'string',
          enum: ['zh', 'zh-tw', 'en'],
          description: 'Response language (default: "zh").',
        },
      },
      required: ['query'],
    },
  },
];

function normalizeLang(lang) {
  const raw = String(lang || 'zh').toLowerCase().trim();
  if (raw === 'en') return 'en';
  if (/^(zh-tw|zh_tw|tw|hk|zh-hk|zh-hant|hant)$/.test(raw)) return 'zh-tw';
  return 'zh';
}

MCP_TOOLS.push(
  { name: 'list_experiments', description: 'List deterministic teaching experiments and data-pending topics.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'run_experiment', description: 'Run the reproducible Silk Road route cost model. Simulation is not historical fact.', inputSchema: {
    type: 'object', properties: { experimentId: { type: 'string', enum: ['silk_road_route_v1'] },
      selectedYear: { type: 'integer', minimum: -121, maximum: 1400, not: { const: 0 } }, inputs: {
        type: 'object', additionalProperties: false, properties: {
          ...Object.fromEntries(Object.entries(silkRoadDefinition.inputs).map(([key, spec]) => [key, { type: 'number', minimum: spec.min, maximum: spec.max, default: spec.default }])),
          routeParameters: { type: 'object', additionalProperties: false, properties: Object.fromEntries(['silk_hexi', 'silk_north', 'silk_south'].map(id => [id, {
            type: 'object', additionalProperties: false, properties: { terrainDifficulty: { type: 'number', minimum: 1, maximum: 5 }, securityRisk: { type: 'number', minimum: 1, maximum: 5 } }
          }])) }
        }
      }, baseline: { type: 'object' } },
    required: ['experimentId', 'selectedYear', 'inputs'], additionalProperties: false } }
);

function executeMcpTool(runtime, name, args = {}) {
  const { ctrl } = runtime;
  ctrl.locale = normalizeLang(args.lang);
  if (name === 'compare_periods') {
    const state = Compare.normalizeState(ctrl, args);
    const a = Compare.resolveYear(ctrl, state.yearA), b = Compare.resolveYear(ctrl, state.yearB);
    a.snapshot = ctrl.snapshots[a.snapshotKey]; b.snapshot = ctrl.snapshots[b.snapshotKey];
    if (!a.snapshot || !b.snapshot) throw new Error('当前资料缺少所选时期的快照。');
    const lineage = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/compare/feature_lineage.json'), 'utf8'));
    return { yearA: a.year, yearB: b.year, dynastyA: a.dynasty.title, dynastyB: b.dynasty.title,
      snapshotKeyA: a.snapshotKey, snapshotKeyB: b.snapshotKey, features: Compare.summarize(a, b, lineage.entities || []),
      limitations: [...Compare.limitationsFor(ctrl), '仅返回对比摘要，不返回几何文件。'] };
  }
  if (name === 'get_learning_summary') return Evidence.learningSummary(args.summary);
  if (name === 'get_evidence') {
    let { entityType, entityId } = args;
    if (!Evidence.ENTITY_TYPES.includes(entityType) || typeof entityId !== 'string' || !entityId || entityId.length > 120) throw new Error('证据实体参数无效。');
    if (entityId.startsWith(`${entityType}:`)) entityId = entityId.slice(entityType.length + 1);
    const projects = [];
    if (entityType === 'person') {
      const person = ctrl.inspect({ person: entityId }).person;
      if (person) {
        entityId = person.key;
        const profile = runtime.sandbox.ATLAS_LORE_DATA.PERSON_PROFILES.find(p => p.key === entityId);
        if (profile) projects.push(Evidence.projectRecord('person', entityId, profile.zh, profile.descZh || profile.courtesyZh));
      }
    } else if (entityType === 'place') {
      if (!Number.isInteger(args.year) || args.year === 0 || args.year < ctrl.minYear || args.year > ctrl.maxYear) throw new Error('地点证据须提供受支持的非 0 整数年份。');
      const place = ctrl.inspect({ year: args.year, place: entityId });
      if (place.coord) projects.push(Evidence.projectRecord('place', `${place.resolvedName}:${args.year}`, place.resolvedName,
        [place.dynasty?.title, place.polity, place.modern, place.lore?.desc].filter(Boolean).join('；'), args.year));
    } else if (entityType === 'corridor') {
      const route = ctrl.corridors.find(c => c.key === entityId);
      if (route) projects.push(Evidence.projectRecord('corridor', route.key, route.title, `${route.summary}；适用年份 ${route.span?.join(' 至 ')}`));
    } else if (entityType === 'event') {
      const event = runtime.sandbox.ATLAS_LORE_DATA.PLACE_LANDMARK_EVENTS.find(e => e.id === entityId);
      if (event) projects.push(Evidence.projectRecord('event', event.id, event.zh, `${event.site}；${event.zh}`, event.year));
    }
    const file = Evidence.sourceFileFor(entityType, entityId, ctrl.dynasties.map(d => d.key));
    if (!runtime.evidenceCache) runtime.evidenceCache = new Map();
    const read = key => {
      if (!runtime.evidenceCache.has(key)) runtime.evidenceCache.set(key, JSON.parse(fs.readFileSync(path.join(ROOT, 'data/sources', `${key}.json`), 'utf8')));
      return runtime.evidenceCache.get(key);
    };
    return Evidence.evidenceBundle(entityType, entityId, read('works'), file ? read(file) : {}, projects);
  }
  if (name === 'list_experiments' || name === 'run_experiment') {
    if (!runtime.experimentEngine) runtime.experimentEngine = createEngine([silkRoadDefinition], ctrl.corridors);
    return name === 'list_experiments' ? runtime.experimentEngine.listExperiments() : runtime.experimentEngine.runExperiment(args);
  }

  if (name === 'locate_place') {
    const when = args.year ?? args.period;
    if (!String(args.place || '').trim() && when === undefined) throw new Error('定位须提供地名或时期。');
    // Period mode: "清朝" moves the timeline to that dynasty's latest supported year, no place needed.
    if (!String(args.place || '').trim()) {
      const bare = value => String(value || '').trim().replace(/[朝年代时期]+$/u, '');
      const wanted = bare(args.period), raw = String(args.period || '').trim();
      const names = row => [row.key, row.title, ...(row.aliases || [])].filter(alias => typeof alias === 'string' && alias);
      const exact = ctrl.dynasties.filter(row => names(row).some(name => name === raw));
      const same = ctrl.dynasties.filter(row => names(row).some(name => bare(name) === wanted && wanted));
      // "宋" is ambiguous (北宋/南宋) and "汉" is (西汉/东汉): ask rather than guess a period.
      const fuzzy = wanted ? ctrl.dynasties.filter(row => names(row).some(name => name.includes(wanted))) : [];
      const pool = exact.length ? exact : same.length ? same : fuzzy;
      if (!pool.length) throw new Error(`未能识别时期「${raw}」；可用：${ctrl.dynasties.map(row => row.title).join('、')}。`);
      if (pool.length > 1) throw new Error(`「${raw}」对应多个时期：${pool.map(row => row.title).join('、')}；请指定其中一个。`);
      const dynasty = pool[0];
      const year = Math.max(dynasty.fromYear, Math.min(dynasty.toYear, dynasty.focusYear ?? dynasty.toYear));
      return { year, period: dynasty.title, place: null, coord: null,
        dynasty: dynasty.title, polity: null, modern: null,
        action: { type: 'period', year, period: dynasty.title } };
    }
    if (!Number.isInteger(args.year) || args.year === 0 || args.year < ctrl.minYear || args.year > ctrl.maxYear) throw new Error('定位须提供受支持的非 0 整数年份。');
    const res = ctrl.inspect({ year: args.year, place: String(args.place || '').trim() });
    if (!res.coord || !res.resolvedName) throw new Error(`Could not resolve place "${args.place}" in the atlas gazetteer.`);
    return { year: args.year, place: res.resolvedName, coord: res.coord, dynasty: res.dynasty?.title || null,
      polity: res.polity || null, modern: res.modern || null,
      action: { type: 'locate', year: args.year, place: res.resolvedName } };
  }

  if (name === 'inspect_place') {
    if (args.year === undefined || args.year === null || args.year === '') {
      throw new Error('Missing required parameter: year');
    }
    if (!args.place || !String(args.place).trim()) {
      throw new Error('Missing required parameter: place');
    }
    const res = ctrl.inspect({
      year: args.year,
      place: String(args.place).trim(),
    });
    if (!res.coord && (!res.route || !res.route.length)) {
      throw new Error(
        `Could not resolve place "${args.place}" in the atlas gazetteer. Try a canonical ancient or modern city/landmark name.`
      );
    }
    return res;
  }

  if (name === 'inspect_person') {
    if (!args.person || !String(args.person).trim()) {
      throw new Error('Missing required parameter: person');
    }
    const res = ctrl.inspect({
      person: String(args.person).trim(),
      stop: typeof args.stop === 'number' ? args.stop : undefined,
    });
    if (!res.person) {
      throw new Error(
        `Could not resolve historical figure "${args.person}". Try a canonical name or key such as "sushi", "苏轼", "李白", "诸葛亮", or a monarch title.`
      );
    }
    return res;
  }

  if (name === 'search_atlas') {
    if (!args.query || !String(args.query).trim()) {
      throw new Error('Missing required parameter: query');
    }
    const maxHits = Math.max(1, Math.min(20, Number(args.limit) || 8));
    const hits = ctrl._queryQuickSearch(String(args.query).trim()).slice(0, maxHits);
    return {
      query: String(args.query).trim(),
      locale: ctrl.locale,
      count: hits.length,
      results: hits.map((h) => ({
        kind: h.kind,
        titleZh: h.titleZh,
        titleEn: h.titleEn,
        subZh: h.subZh || '',
        subEn: h.subEn || '',
        year: h.year !== undefined ? h.year : h.dynasty ? h.dynasty.focusYear : undefined,
        dynasty: h.dynasty ? h.dynasty.key : undefined,
        personKey: h.personKey || undefined,
        coord: h.coord || undefined,
      })),
    };
  }

  throw new Error(`Unknown tool: ${name}`);
}


class AtlasDomainService {
  constructor(runtime = createMcpRuntime()) { this.runtime = runtime; }
  execute(name, args = {}) { return executeMcpTool(this.runtime, name, args); }
  getCatalogue() { return this.runtime.sandbox.ATLAS_LORE_DATA; }
  getAtlas() { return { dynasties: this.runtime.ctrl.dynasties, corridors: this.runtime.ctrl.corridors, lore: this.getCatalogue(), datasetProfile: this.runtime.ctrl.datasetProfile }; }
}
MCP_TOOLS.push(
  { name: 'compare_periods', description: 'Compare two supported years using existing resolution rules; returns summary, never geometry.', inputSchema: { type: 'object', properties: {
    yearA: { type: 'integer' }, yearB: { type: 'integer' }, mode: { type: 'string', enum: ['split', 'swipe', 'overlay'] }
  }, required: ['yearA', 'yearB'], additionalProperties: false } },
  { name: 'get_evidence', description: 'Look up existing source records. Missing references remain missing.', inputSchema: { type: 'object', properties: {
    entityType: { type: 'string', enum: Evidence.ENTITY_TYPES }, entityId: { type: 'string', maxLength: 120 }, year: { type: 'integer' }
  }, required: ['entityType', 'entityId'], additionalProperties: false } },
  { name: 'get_learning_summary', description: 'Return only an explicitly provided minimal skills summary; no profile is stored.', inputSchema: { type: 'object', properties: {
    summary: { type: 'object', properties: { skills: { type: 'array', maxItems: 6, items: { type: 'object', properties: {
      id: { type: 'string', enum: Evidence.SKILLS }, mastery: { type: 'number', minimum: 0, maximum: 1 }
    }, required: ['id', 'mastery'], additionalProperties: false } } }, required: ['skills'], additionalProperties: false }
  }, additionalProperties: false } },
  { name: 'locate_place', description: 'Move the atlas. With place+year: pan to that place in that year. With only period (e.g. "清朝", "唐朝"): move the timeline to that dynasty. Does not move the camera by itself; returns a validated map action.', inputSchema: { type: 'object', properties: {
    year: { type: 'integer', minimum: -403, maximum: 2027 }, place: { type: 'string', maxLength: 80 },
    period: { type: 'string', maxLength: 40, description: 'Dynasty or era name such as 清朝, 唐, 明朝 when no place is given.' } }, additionalProperties: false } }
);
module.exports = { MCP_TOOLS, createMcpRuntime, executeMcpTool, AtlasDomainService };

