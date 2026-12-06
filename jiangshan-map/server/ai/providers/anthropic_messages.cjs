'use strict';
// Transport-only Anthropic Messages client (streaming SSE). Provider-side search tools stay optional.
const MAX_BYTES = 262144, MAX_CONTENT = 24000;
function endpoint(config) {
  if (config.provider !== 'anthropic-messages' || !config.model || !config.apiKey || !config.apiBaseUrl) return null;
  const base = new URL(config.apiBaseUrl);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
  if (base.username || base.password || base.search || base.hash || (base.protocol !== 'https:' && !(base.protocol === 'http:' && loopback))) throw new Error('模型服务地址须为 HTTPS，或本机 HTTP 测试地址。');
  return new URL(`${base.href.replace(/\/+$/, '')}${/\/anthropic$/.test(base.pathname.replace(/\/+$/, '')) ? '' : '/anthropic'}/v1/messages`).href;
}
function headers(config) {
  return { 'x-api-key': config.apiKey, Authorization: `Bearer ${config.apiKey}`, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' };
}
function toolsFor({ tools, serverSearch }) {
  const list = [];
  if (serverSearch) list.push({ type: 'deepseek_web_search' }, { type: 'deepseek_read_url' });
  for (const tool of tools || []) {
    const fn = tool?.function || tool;
    if (fn?.name) list.push({ name: fn.name, description: fn.description || '', input_schema: fn.parameters || { type: 'object', properties: {} } });
  }
  return list;
}
function payload({ config, messages, tools, maxTokens, stream }) {
  const system = messages.filter(message => message.role === 'system').map(message => message.content).join('\n\n');
  const rest = messages.filter(message => message.role !== 'system').map(message => ({ role: message.role === 'assistant' ? 'assistant' : 'user', content: String(message.content ?? '') }));
  const list = toolsFor({ tools, serverSearch: config.serverSearch });
  const body = { model: config.model, max_tokens: maxTokens || 4096, messages: rest.length ? rest : [{ role: 'user', content: '' }], stream: Boolean(stream) };
  if (system) body.system = system;
  if (list.length) body.tools = list;
  return body;
}
function sourceOf(raw) {
  const url = typeof raw?.url === 'string' && /^https?:\/\//i.test(raw.url) ? raw.url : null;
  const title = String(raw?.title || raw?.url || '').slice(0, 160) || '联网来源';
  return { kind: 'web', title, url };
}
async function* sseLines(body) {
  const reader = body.getReader(); const decoder = new TextDecoder(); let buffer = '';
  try {
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let cut;
      while ((cut = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, cut); buffer = buffer.slice(cut + 1);
        if (line.startsWith('data:')) yield line.slice(5).trim();
      }
    }
    const rest = buffer.trim();
    if (rest.startsWith('data:')) yield rest.slice(5).trim();
  } finally { await reader.cancel().catch(() => {}); }
}
async function chatStream({ config, fetchImpl, signal, messages, tools, maxTokens, onDelta, onSource }) {
  const url = endpoint(config);
  if (!url) throw new Error('provider_unavailable');
  const response = await fetchImpl(url, { method: 'POST', redirect: 'error', signal, headers: headers(config),
    body: JSON.stringify(payload({ config, messages, tools, maxTokens, stream: true })) });
  if (!response.ok || !response.body) throw new Error('provider_unavailable');
  if (!String(response.headers.get('content-type') || '').includes('text/event-stream')) {
    const envelope = await response.json().catch(() => null);
    const blocks = Array.isArray(envelope?.content) ? envelope.content : [];
    const text = blocks.filter(block => block?.type === 'text').map(block => String(block.text || '')).join('');
    const toolCalls = blocks.filter(block => block?.type === 'tool_use').slice(0, 8)
      .map(block => ({ id: String(block.id || ''), name: String(block.name || ''), args: block.input && typeof block.input === 'object' ? block.input : {} }));
    if (!text && !toolCalls.length) throw new Error('response_invalid');
    if (text.length > MAX_CONTENT) throw new Error('response_invalid');
    if (typeof onDelta === 'function' && text) onDelta(text);
    return { content: text, toolCalls };
  }
  let content = '', total = 0;
  const blocks = new Map();
  for await (const data of sseLines(response.body)) {
    total += data.length; if (total > MAX_BYTES) throw new Error('response_too_large');
    if (!data || data === '[DONE]') continue;
    let event;
    try { event = JSON.parse(data); } catch (_) { continue; }
    if (event.type === 'content_block_start') {
      const block = event.content_block || {};
      if (block.type === 'tool_use') blocks.set(event.index, { id: block.id || '', name: block.name || '', json: '' });
      if (block.type === 'server_tool_use' && typeof onSource === 'function') onSource({ kind: 'web', title: `${block.name || '联网检索'}`, url: null });
      if ((block.type === 'web_search_tool_result' || block.type === 'web_fetch_tool_result') && typeof onSource === 'function') {
        for (const row of block.content || block.results || []) onSource(sourceOf(row));
      }
    }
    if (event.type === 'content_block_delta') {
      const delta = event.delta || {};
      if (delta.type === 'text_delta' && typeof delta.text === 'string' && delta.text) {
        content += delta.text;
        if (content.length > MAX_CONTENT) throw new Error('response_invalid');
        if (typeof onDelta === 'function') onDelta(delta.text);
      }
      if (delta.type === 'input_json_delta' && blocks.has(event.index)) blocks.get(event.index).json += delta.partial_json || '';
    }
    if (event.type === 'error') throw new Error('provider_unavailable');
  }
  const toolCalls = [...blocks.values()].filter(block => block.name).slice(0, 8).map(block => {
    let args = {};
    try { const parsed = JSON.parse(block.json || '{}'); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) args = parsed; } catch (_) {}
    return { id: block.id, name: block.name, args };
  });
  if (!content && !toolCalls.length) throw new Error('response_invalid');
  return { content, toolCalls };
}
async function chat(options) { return chatStream({ ...options, onDelta: undefined, onSource: options.onSource }); }
module.exports = { endpoint, chat, chatStream, MAX_BYTES, MAX_CONTENT };
