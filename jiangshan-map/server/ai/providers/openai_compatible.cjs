'use strict';
// Transport-only OpenAI-compatible chat client. No tutor protocol logic lives here.
const MAX_BYTES = 131072, STREAM_MAX_BYTES = 2097152, MAX_CONTENT = 24000, DEFAULT_MAX_TOKENS = 4096;
function endpoint(config) {
  if (config.provider !== 'openai-compatible' || !config.model || !config.apiKey || !config.apiBaseUrl) return null;
  const base = new URL(config.apiBaseUrl);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
  if (base.username || base.password || base.search || base.hash || (base.protocol !== 'https:' && !(base.protocol === 'http:' && loopback))) throw new Error('模型服务地址须为 HTTPS，或本机 HTTP 测试地址。');
  const raw = base.href.replace(/\/+$/, ''), basePath = base.pathname.replace(/\/+$/, '');
  if (/\/chat\/completions$/.test(basePath)) return raw;
  // A bare host (`https://api.deepseek.com`) means the usual /v1 API root; an explicit path is kept as given.
  return new URL(`${raw}${basePath ? '' : '/v1'}/chat/completions`).href;
}
function headers(config) { return { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' }; }
function payload({ config, messages, tools, maxTokens, stream, json }) {
  const body = { model: config.model, messages, max_tokens: maxTokens || DEFAULT_MAX_TOKENS };
  if (stream) body.stream = true; else if (json !== false) body.response_format = { type: 'json_object' };
  if (Array.isArray(tools) && tools.length) { body.tools = tools; body.tool_choice = 'auto'; }
  return body;
}
// The provider's own error code and status are what make a failed test actionable; the key never appears in a response body.
async function providerError(response) {
  let text = '';
  try { text = (await response.text()).slice(0, 400); } catch (_) {}
  let code = '';
  try { const parsed = JSON.parse(text); code = String(parsed?.error?.code || parsed?.error?.type || parsed?.code || parsed?.error?.message || ''); } catch (_) {}
  const error = new Error(`provider_http_${response.status}`);
  error.status = response.status;
  error.detail = { status: response.status, code: String(code).slice(0, 80), text: text.replace(/\s+/g, ' ').slice(0, 160) };
  return error;
}
async function limitedJson(response, signal) {
  if (!response.ok) throw await providerError(response);
  if (Number(response.headers.get('content-length') || 0) > MAX_BYTES) throw new Error('provider_unavailable');
  const reader = response.body.getReader(); let total = 0; const parts = [];
  try {
    while (true) {
      if (signal?.aborted) throw new Error('timeout');
      const { value, done } = await reader.read(); if (done) break;
      total += value.byteLength; if (total > MAX_BYTES) throw new Error('response_too_large'); parts.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  } finally { await reader.cancel().catch(() => {}); }
}
function parseArguments(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return {};
  try { const parsed = JSON.parse(raw); return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}; }
  catch (_) { return {}; }
}
function normalizeToolCalls(list) {
  if (!Array.isArray(list)) return [];
  return list.filter(call => call && call.function && typeof call.function.name === 'string').slice(0, 8)
    .map(call => ({ id: String(call.id || '').slice(0, 80), name: call.function.name.slice(0, 64), args: parseArguments(call.function.arguments) }));
}
function envelopeReply(envelope, allowEmpty = false) {
  const message = envelope?.choices?.[0]?.message || {};
  const content = typeof message.content === 'string' ? message.content : '';
  const toolCalls = normalizeToolCalls(message.tool_calls);
  if (!allowEmpty && !content && !toolCalls.length) throw new Error('response_invalid');
  if (content.length > MAX_CONTENT) throw new Error('response_invalid');
  return { content, toolCalls };
}
const sleep = (ms, signal) => new Promise((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  if (signal) signal.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('timeout')); }, { once: true });
});
// One retry with backoff for transient transport problems; a real 4xx is returned to the caller unchanged.
async function send(fetchImpl, url, init, signal) {
  for (let attempt = 0; ; attempt++) {
    let response;
    try { response = await fetchImpl(url, init); }
    catch (error) {
      if (attempt >= 1 || signal?.aborted) throw error;
      await sleep(700, signal);
      continue;
    }
    if ((response.status === 429 || response.status >= 500) && attempt < 1) { await sleep(900, signal); continue; }
    return response;
  }
}
async function chat({ config, fetchImpl, signal, messages, tools, maxTokens, json, allowEmpty }) {
  const url = endpoint(config);
  if (!url) throw new Error('provider_unavailable');
  const response = await send(fetchImpl, url, { method: 'POST', redirect: 'error', signal, headers: headers(config),
    body: JSON.stringify(payload({ config, messages, tools, maxTokens, stream: false, json })) }, signal);
  return envelopeReply(await limitedJson(response, signal), allowEmpty);
}
async function* sseData(body) {
  const reader = body.getReader(); const decoder = new TextDecoder(); let buffer = '';
  try {
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let cut;
      while ((cut = buffer.indexOf('\n\n')) >= 0) {
        const raw = buffer.slice(0, cut); buffer = buffer.slice(cut + 2);
        const data = raw.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('\n');
        if (data) yield data;
      }
    }
    const rest = buffer.trim();
    if (rest.startsWith('data:')) { const data = rest.slice(5).trim(); if (data) yield data; }
  } finally { await reader.cancel().catch(() => {}); }
}
async function chatStream({ config, fetchImpl, signal, messages, tools, maxTokens, onDelta, onActivity }) {
  const url = endpoint(config);
  if (!url) throw new Error('provider_unavailable');
  const response = await send(fetchImpl, url, { method: 'POST', redirect: 'error', signal, headers: headers(config),
    body: JSON.stringify(payload({ config, messages, tools, maxTokens, stream: true })) }, signal);
  if (!response.ok) throw await providerError(response);
  if (!response.body) throw new Error('provider_unavailable');
  // A supplier may ignore stream:true; accept a plain JSON envelope instead of failing the turn.
  if (!String(response.headers.get('content-type') || '').includes('text/event-stream')) {
    const reply = envelopeReply(await limitedJson(response, signal));
    if (typeof onDelta === 'function' && reply.content) onDelta(reply.content);
    return reply;
  }
  let content = '', raw = 0;
  const calls = new Map();
  for await (const data of sseData(response.body)) {
    // Reasoning models stream far more raw text than the answer; bound the transport, not the answer, generously.
    raw += data.length; if (raw > STREAM_MAX_BYTES) throw new Error('response_too_large');
    if (data === '[DONE]') break;
    let event;
    try { event = JSON.parse(data); } catch (_) { throw new Error('response_invalid'); }
    const delta = event.choices?.[0]?.delta || {};
    if (typeof delta.content === 'string' && delta.content) {
      content += delta.content;
      if (content.length > MAX_CONTENT) throw new Error('response_invalid');
      if (typeof onActivity === 'function') onActivity();
      if (typeof onDelta === 'function') onDelta(delta.content);
    } else if (typeof delta.reasoning_content === 'string' || typeof delta.reasoning === 'string') {
      // Chain-of-thought stays out of the answer, but it proves the stream is alive.
      if (typeof onActivity === 'function') onActivity();
    }
    for (const part of delta.tool_calls || []) {
      const index = Number.isInteger(part.index) ? part.index : 0;
      const slot = calls.get(index) || { id: '', name: '', arguments: '' };
      if (part.id) slot.id = String(part.id).slice(0, 80);
      if (part.function?.name) slot.name = String(part.function.name).slice(0, 64);
      if (typeof part.function?.arguments === 'string') slot.arguments += part.function.arguments;
      calls.set(index, slot);
    }
  }
  const toolCalls = [...calls.values()].filter(call => call.name).slice(0, 8)
    .map(call => ({ id: call.id, name: call.name, args: parseArguments(call.arguments) }));
  if (!content && !toolCalls.length) throw new Error('response_invalid');
  return { content, toolCalls };
}
module.exports = { endpoint, chat, chatStream, providerError, MAX_BYTES, MAX_CONTENT };
