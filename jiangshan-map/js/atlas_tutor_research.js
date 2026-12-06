/* Bounded public-source search shared by the gateway and static browser. GPL-3.0. */
(function (root) {
  'use strict';
  const SOURCES = [
    { host: 'zh.wikipedia.org', name: '维基百科' },
    { host: 'zh.wikisource.org', name: '维基文库' }
  ];
  function plain(value, limit = 400) {
    return String(value || '').replace(/<[^>]*>/g, '').replace(/&#(x[\da-f]+|\d+);/gi, (all, n) => {
      const code = n[0].toLowerCase() === 'x' ? parseInt(n.slice(1), 16) : Number(n);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }).replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, key) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' })[key])
      .replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit);
  }
  function queryFor(request) {
    const quoted = request.message.match(/《([^》]{2,70})》/);
    const followUp = request.message.match(/^继续查证[：:]\s*(.{1,160})$/);
    let raw = (followUp ? followUp[1] : quoted ? quoted[1] : request.message)
      .replace(/https?:\/\/\S+|\S+@\S+|\b(?:sk|key)-[\w-]+/gi, '');
    if (!quoted && !followUp) raw = raw.replace(/请问|请帮我|帮我|给我|介绍一下|讲解一下|解释一下|查一下|讲一讲|在线探索|联网查证|在线|联网|搜索|检索|探索|为什么|为何|如何|怎么|是什么意思|是什么|是谁|有哪些|有什么|发生在哪一年|发生在|哪一年|什么时候|的创作背景|的写作背景|的原因|的重要性|被贬/g, ' ');
    return raw.replace(/[^\p{L}\p{N}\s·-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  }
  function safeSourceUrl(raw) {
    try {
      const url = new URL(raw);
      return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
        SOURCES.some(s => s.host === url.hostname) && /^\/(wiki|zh-hans|zh-hant)\//.test(url.pathname) ? url.href : null;
    } catch (_) { return null; }
  }
  function searchLinks(query) {
    return [...SOURCES.map(s => ({ title: `在${s.name}继续检索`, url: `https://${s.host}/w/index.php?search=${encodeURIComponent(query)}` })),
      { title: '在必应探索更多来源', url: `https://www.bing.com/search?q=${encodeURIComponent(query)}` }];
  }
  function bundle(query, status, results = [], searchedAt = null, cached = false) {
    const note = status === 'ok' ? '联网返回的资料摘录，可能与问题仅部分相关；请打开来源核对上下文。' :
      status === 'empty' ? '本轮联网检索没有找到相关条目，可换用作品名、人物名或事件名。' :
      status === 'disabled' ? '本次只查询本地资料。' : '联网来源暂时无法访问，已保留本地回答；也可打开下方搜索链接。';
    return { query, status, results, searchedAt, cached, note };
  }
  async function readJson(response, signal) {
    if (!response.ok || Number(response.headers.get('content-length') || 0) > 65536) throw new Error('search_unavailable');
    const reader = response.body.getReader(), decoder = new TextDecoder(); let size = 0, text = '';
    try {
      while (true) {
        if (signal.aborted) throw new Error('search_cancelled');
        const { done, value } = await reader.read(); if (done) break;
        size += value.byteLength; if (size > 65536) throw new Error('search_response_too_large');
        text += decoder.decode(value, { stream: true });
      }
      return JSON.parse(text + decoder.decode());
    } finally { await reader.cancel().catch(() => {}); }
  }
  function createClient({ fetchImpl = (...args) => fetch(...args), timeoutMs = 3500, enabled = true, now = () => Date.now() } = {}) {
    const cache = new Map();
    async function search(query, { signal } = {}) {
      query = plain(query, 80);
      if (!enabled || !query) return bundle(query, 'disabled');
      if (signal?.aborted) return bundle(query, 'unavailable');
      const hit = cache.get(query);
      if (hit && hit.until > now()) return { ...hit.value, cached: true };
      const controller = new AbortController(), abort = () => controller.abort();
      const timer = setTimeout(abort, Math.min(4000, Math.max(20, timeoutMs)));
      signal?.addEventListener('abort', abort, { once: true });
      const stopped = new Promise((_, reject) => controller.signal.addEventListener('abort', () => reject(new Error('search_timeout')), { once: true }));
      try {
        const jobs = SOURCES.map(async source => {
          const url = new URL(`https://${source.host}/w/api.php`);
          url.search = new URLSearchParams({ action: 'query', list: 'search', srsearch: query, srlimit: '2',
            srnamespace: '0', srprop: 'snippet', format: 'json', formatversion: '2', origin: '*' }).toString();
          const work = (async () => {
            const response = await fetchImpl(url.href, { signal: controller.signal, redirect: 'error', credentials: 'omit',
              headers: { Accept: 'application/json' } });
            const data = await readJson(response, controller.signal);
            if (data.error || !Array.isArray(data.query?.search)) throw new Error('search_protocol');
            return data.query.search.slice(0, 2).flatMap(row => {
              const title = plain(row.title, 160), excerpt = plain(row.snippet);
              if (!title || !excerpt || row.ns !== undefined && row.ns !== 0) return [];
              return [{ title, excerpt, source: source.name, url: `https://${source.host}/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}` }];
            });
          })();
          return Promise.race([work, stopped]);
        });
        const responses = await Promise.allSettled(jobs);
        const results = responses.flatMap(r => r.status === 'fulfilled' ? r.value : []).slice(0, 3);
        const status = results.length ? 'ok' : responses.some(r => r.status === 'fulfilled') ? 'empty' : 'unavailable';
        const value = bundle(query, status, results, new Date(now()).toISOString());
        if (!signal?.aborted && status !== 'unavailable') {
          for (const [key, entry] of cache) if (entry.until <= now()) cache.delete(key);
          if (cache.size >= 64) cache.delete(cache.keys().next().value);
          cache.set(query, { until: now() + 300000, value });
        }
        return value;
      } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
    }
    return { search };
  }
  const api = { SOURCES, queryFor, safeSourceUrl, searchLinks, bundle, createClient };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.AtlasTutorResearch = api;
})(typeof window === 'undefined' ? null : window);
