/* Incremental SSE decoding for the tutor panel. Pure functions; no DOM. GPL-3.0. */
(function (root) {
  'use strict';
  function parseBlock(block) {
    let name = 'message';
    const data = [];
    for (const raw of String(block || '').split('\n')) {
      const line = raw.replace(/\r$/, '');
      if (!line || line.startsWith(':')) continue;
      if (line.startsWith('event:')) name = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).trim());
    }
    if (!data.length) return null;
    const raw = data.join('\n');
    let value;
    try { value = JSON.parse(raw); } catch (_) { value = raw; }
    return { event: name, data: value };
  }
  const normalize = text => String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  function parseSse(text) {
    return normalize(text).split('\n\n').map(parseBlock).filter(Boolean);
  }
  function createParser() {
    let buffer = '';
    return {
      push(chunk) {
        buffer += normalize(chunk);
        const events = [];
        let cut;
        while ((cut = buffer.indexOf('\n\n')) >= 0) {
          const event = parseBlock(buffer.slice(0, cut));
          buffer = buffer.slice(cut + 2);
          if (event) events.push(event);
        }
        return events;
      },
      flush() {
        const rest = buffer;
        buffer = '';
        const event = rest.trim() ? parseBlock(rest) : null;
        return event ? [event] : [];
      }
    };
  }
  function createReducer() {
    const state = { text: '', sources: [], tools: [], maps: [], final: null, error: null };
    return {
      state,
      push(event) {
        const name = event && event.event, data = event && event.data;
        if (!name || data === undefined || data === null) return state;
        if (name === 'delta' && typeof data.text === 'string') state.text += data.text;
        else if (name === 'source' && data.id) { if (!state.sources.some(source => source.id === data.id)) state.sources.push(data); }
        else if (name === 'tool' && data.name) state.tools.push({ name: data.name, status: data.status });
        else if (name === 'map' && data.action) {
          const key = JSON.stringify(data.action);
          if (!state.maps.some(action => JSON.stringify(action) === key)) state.maps.push(data.action);
        } else if (name === 'final') {
          state.final = data;
          if (data.answer && typeof data.answer.text === 'string') state.text = data.answer.text;
          if (Array.isArray(data.sources)) state.sources = data.sources.slice();
        } else if (name === 'error') state.error = data;
        return state;
      }
    };
  }
  const exported = { parseSse, createParser, createReducer };
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
  if (root) root.AtlasTutorStream = exported;
})(typeof window === 'undefined' ? null : window);
