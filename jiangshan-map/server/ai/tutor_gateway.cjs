#!/usr/bin/env node
'use strict';
// Optional Node 20+ gateway. No model credentials or unrestricted tool execution reach the browser.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { AtlasDomainService } = require('../atlas_domain.cjs');
const Core = require('../../js/atlas_tutor_core');
const Research = require('../../js/atlas_tutor_research');
const Sse = require('./sse.cjs');
const { agentTurn } = require('./agent_turn.cjs');
const openaiCompatible = require('./providers/openai_compatible.cjs');
const anthropicMessages = require('./providers/anthropic_messages.cjs');
const ROOT = path.resolve(__dirname, '../..');
const PROVIDERS = { 'openai-compatible': openaiCompatible, 'anthropic-messages': anthropicMessages };
class HttpError extends Error {
  constructor(status, code, message) { super(message); Object.assign(this, { status, code }); }
}
function configuredNumber(value, fallback, min, max) {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) throw new Error('导师服务数值配置无效。');
  return parsed;
}
const SETTINGS_FILE = () => process.env.AI_SETTINGS_PATH || path.join(__dirname, 'model.json');
function readModelSettings(file = SETTINGS_FILE()) {
  try { const saved = JSON.parse(fs.readFileSync(file, 'utf8')); return saved && typeof saved === 'object' ? saved : null; }
  catch (_) { return null; }
}
function writeModelSettings(file, next) {
  if (next === null) { fs.rmSync(file, { force: true }); return null; }
  fs.writeFileSync(file, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
  return next;
}
function fromEnvironment(env = process.env) {
  const config = { host: env.AI_HOST || '127.0.0.1', port: configuredNumber(env.AI_PORT, 8787, 1, 65535),
    provider: env.AI_PROVIDER || 'openai-compatible', model: env.AI_MODEL || '', apiKey: env.AI_API_KEY || '', apiBaseUrl: env.AI_API_BASE_URL || '',
    timeoutMs: configuredNumber(env.AI_REQUEST_TIMEOUT_MS, 90000, 100, 180000),
    firstTokenMs: configuredNumber(env.AI_FIRST_TOKEN_TIMEOUT_MS, 15000, 100, 60000),
    maxRounds: configuredNumber(env.AI_MAX_TOOL_ROUNDS, 6, 1, 8),
    toolTimeoutMs: configuredNumber(env.AI_TOOL_TIMEOUT_MS, 3000, 200, 30000),
    serverSearch: env.AI_SERVER_SEARCH === '1',
    rateLimit: configuredNumber(env.AI_RATE_LIMIT_PER_MINUTE, 20, 1, 120),
    publicBaseUrl: env.ATLAS_PUBLIC_BASE_URL || '', trustProxy: env.AI_TRUST_PROXY === '1',
    researchEnabled: env.AI_WEB_SEARCH !== '0', researchTimeoutMs: configuredNumber(env.AI_WEB_TIMEOUT_MS, 3500, 100, 4000) };
  // Environment wins; a model saved from the panel fills whatever the environment leaves empty.
  const saved = readModelSettings();
  if (saved) {
    config.provider = env.AI_PROVIDER || saved.provider || config.provider;
    config.model = env.AI_MODEL || saved.model || '';
    config.apiBaseUrl = env.AI_API_BASE_URL || saved.apiBaseUrl || '';
    config.apiKey = env.AI_API_KEY || saved.apiKey || '';
  }
  return config;
}
function json(res, status, value, headers = {}) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(JSON.stringify(value));
}
async function readBody(req, maxBytes, signal) {
  if (Number(req.headers['content-length'] || 0) > maxBytes) { req.resume(); throw new HttpError(413, 'BODY_TOO_LARGE', '请求体过大。'); }
  return new Promise((resolve, reject) => {
    let size = 0, chunks = [], done = false;
    const finish = (error, body) => {
      if (done) return; done = true;
      req.off('data', data); req.off('end', end); req.off('aborted', aborted); req.off('error', aborted); signal.removeEventListener('abort', abort);
      if (error) { chunks = []; reject(error); } else resolve(body);
    };
    const abort = () => finish(new HttpError(504, 'TIMEOUT', '导师服务响应超时。'));
    const aborted = () => finish(new HttpError(400, 'REQUEST_ABORTED', '请求已取消。'));
    const data = chunk => {
      size += chunk.length;
      if (size > maxBytes) { finish(new HttpError(413, 'BODY_TOO_LARGE', '请求体过大。')); req.resume(); }
      else chunks.push(chunk);
    };
    const end = () => {
      try { finish(null, JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (_) { finish(new HttpError(400, 'INVALID_JSON', '请求须为有效 JSON。')); }
    };
    req.on('data', data); req.on('end', end); req.on('aborted', aborted); req.on('error', aborted);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
  });
}
function providerModule(config) { return PROVIDERS[config.provider] || null; }
// Kept as the public name of the outbound endpoint validator (transport lives in providers/).
function providerEndpoint(config) {
  const module = providerModule(config);
  return module ? module.endpoint(config) : null;
}
function createProvider(config, fetchImpl) {
  const module = providerModule(config);
  if (!module || !module.endpoint(config)) return null;
  return { chat: args => module.chat({ config, fetchImpl, ...args }),
    chatStream: module.chatStream ? args => module.chatStream({ config, fetchImpl, ...args }) : undefined };
}
async function testProvider(config, fetchImpl) {
  const module = providerModule(config);
  let url;
  try { url = module ? module.endpoint(config) : null; }
  catch (error) { return { ok: false, code: 'invalid_settings', message: error.message }; }
  if (!url) return { ok: false, code: 'not_configured', message: '尚未配置模型。' };
  const controller = new AbortController();
  const started = Date.now();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    // Reasoning models may spend a tiny token budget before emitting text, so the ping allows an empty reply.
    const reply = await module.chat({ config, fetchImpl, json: false, allowEmpty: true, signal: controller.signal, maxTokens: 64,
      messages: [{ role: 'system', content: '只回复 OK 两个字符，不要解释。' }, { role: 'user', content: '连通性测试：请回复 OK' }] });
    return { ok: true, model: config.model, latencyMs: Date.now() - started, sample: String(reply.content || '').slice(0, 40) };
  } catch (error) {
    const timedOut = controller.signal.aborted;
    const detail = error?.detail;
    const message = timedOut ? '模型测试超时（8 秒）。'
      : detail ? `HTTP ${detail.status}${detail.code ? ' · ' + detail.code : ''}${detail.text ? '：' + detail.text : ''}`.slice(0, 220)
        : '模型测试失败，请检查地址、密钥与模型名。';
    return { ok: false, code: timedOut ? 'model_timeout' : 'provider_unavailable', model: config.model, message };
  } finally { clearTimeout(timer); }
}
function staticAsset(req, res, rootDir, pathname) {
  if (!['GET', 'HEAD'].includes(req.method)) return false;
  if (pathname === '/') pathname = '/index.html';
  const allowed = ['/index.html', '/app-release.json', '/manifest.webmanifest', '/robots.txt', '/sitemap.xml', '/llms.txt'].includes(pathname) || /^\/(js|css|assets|topics|geojson)\//.test(pathname) || /^\/data\/(sources|experiments|compare|ai)\//.test(pathname);
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.xml': 'application/xml', '.txt': 'text/plain', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' };
  const target = path.resolve(rootDir, '.' + pathname);
  if (!allowed || !types[path.extname(target)] || !target.startsWith(rootDir + path.sep)) return false;
  try {
    const actual = fs.realpathSync(target);
    if (!actual.startsWith(rootDir + path.sep) || !fs.statSync(actual).isFile()) return false;
    res.writeHead(200, { 'Content-Type': `${types[path.extname(actual)]}; charset=utf-8`, 'X-Content-Type-Options': 'nosniff' });
    if (req.method === 'HEAD') res.end(); else { const stream = fs.createReadStream(actual); stream.on('error', () => res.destroy()); stream.pipe(res); }
    return true;
  } catch (_) { return false; }
}
function createTutorServer(options = {}) {
  const config = { provider: 'openai-compatible', model: '', apiKey: '', apiBaseUrl: '', timeoutMs: 120000, rateLimit: 20, publicBaseUrl: '',
    trustProxy: false, firstTokenMs: 15000, maxRounds: 6, toolTimeoutMs: 3000, serverSearch: false, ...options };
  const settingsPath = options.settingsPath || SETTINGS_FILE();
  let endpoint = providerEndpoint(config), fetchImpl = options.fetchImpl || fetch;
  let provider = endpoint ? createProvider(config, fetchImpl) : null;
  const research = Research.createClient({ enabled: config.researchEnabled !== false, timeoutMs: config.researchTimeoutMs,
    fetchImpl: (url, init) => (options.researchFetchImpl || fetch)(url, { ...init,
      headers: { ...init.headers, 'User-Agent': 'JiangshanAtlas/2.0 (educational source lookup; https://github.com/gagapanda/hackathon)' } }) });
  const allowedOrigin = config.publicBaseUrl ? new URL(config.publicBaseUrl).origin : null;
  const rates = new Map(); let active = 0, domain = options.domain || null;
  const precheck = (req, res) => {
    const origin = req.headers.origin;
    const ownOrigin = `http://${req.headers.host}`;
    if ((origin && origin !== (allowedOrigin || ownOrigin)) || req.headers['sec-fetch-site'] === 'cross-site') {
      json(res, 403, { error: { code: 'FORBIDDEN_ORIGIN', message: '请求来源不在允许范围。' } }); req.resume(); return null;
    }
    if (req.method === 'OPTIONS') { json(res, 204, null, { 'Access-Control-Allow-Origin': allowedOrigin || ownOrigin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' }); return null; }
    if (req.method !== 'POST') { json(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: '此接口仅接受 POST。' } }, { Allow: 'POST' }); return null; }
    if (String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase() !== 'application/json') { json(res, 415, { error: { code: 'JSON_REQUIRED', message: '请使用 application/json。' } }); req.resume(); return null; }
    const now = Date.now();
    for (const [key, slot] of rates) if (slot.until <= now) rates.delete(key);
    const ip = config.trustProxy ? String(req.headers['x-real-ip'] || req.socket.remoteAddress) : req.socket.remoteAddress;
    if (!rates.has(ip) && rates.size >= 1000) { json(res, 429, { error: { code: 'BUSY', message: '服务繁忙，请使用本地提示。' } }); req.resume(); return null; }
    const slot = rates.get(ip) || { count: 0, until: now + 60000 }; slot.count++; rates.set(ip, slot);
    if (slot.count > config.rateLimit || active >= 4) { json(res, 429, { error: { code: 'RATE_LIMITED', message: '请求过于频繁，请稍后重试或使用本地提示。' } }, { 'Retry-After': String(Math.max(1, Math.ceil((slot.until - now) / 1000))) }); req.resume(); return null; }
    active++;
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), config.timeoutMs);
    const cancel = () => { if (!res.writableEnded) controller.abort(); };
    res.on('close', cancel);
    return { controller, deadline, cancel };
  };
  const server = http.createServer(async (req, res) => {
    let url;
    try { url = new URL(req.url, 'http://localhost'); url.pathname = decodeURIComponent(url.pathname); }
    catch (_) { json(res, 400, { error: { code: 'INVALID_URL', message: '请求地址无效。' } }); return; }
    if (req.method === 'GET' && url.pathname === '/api/ai/health') { json(res, 200, { status: 'ok', mode: endpoint ? 'model' : 'rules',
      providerConfigured: Boolean(endpoint), provider: config.provider, model: config.model || '',
      apiBaseUrl: config.apiBaseUrl || '', streaming: true,
      researchAvailable: config.researchEnabled !== false, localAnswersAvailable: true }); return; }
    if (url.pathname === '/api/ai/settings/test') {
      const gate = precheck(req, res);
      if (!gate) return;
      try {
        if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) throw new HttpError(403, 'LOCAL_ONLY', '模型测试只允许在本机执行。');
        const body = await readBody(req, 4096, gate.controller.signal);
        const candidate = { provider: body?.provider === 'anthropic-messages' ? 'anthropic-messages' : 'openai-compatible',
          model: String(body?.model || config.model || '').trim().slice(0, 120),
          apiBaseUrl: String(body?.apiBaseUrl || config.apiBaseUrl || '').trim().slice(0, 300),
          apiKey: String(body?.apiKey || config.apiKey || '').trim().slice(0, 400) };
        json(res, 200, await testProvider(candidate, fetchImpl));
      } catch (error) {
        const status = error instanceof HttpError ? error.status : 400;
        json(res, status, { error: { code: error instanceof HttpError ? error.code : 'INVALID_SETTINGS', message: error.message } });
      } finally { clearTimeout(gate.deadline); res.off('close', gate.cancel); active--; }
      return;
    }
    if (url.pathname === '/api/ai/settings') {
      const gate = precheck(req, res);
      if (!gate) return;
      try {
        if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) throw new HttpError(403, 'LOCAL_ONLY', '模型配置只允许在本机保存。');
        const body = await readBody(req, 4096, gate.controller.signal);
        const previous = readModelSettings(settingsPath);
        const saved = body?.clear === true ? writeModelSettings(settingsPath, null) : (() => {
          const next = { provider: body?.provider === 'anthropic-messages' ? 'anthropic-messages' : 'openai-compatible',
            model: String(body?.model || '').trim().slice(0, 120),
            apiBaseUrl: String(body?.apiBaseUrl || previous?.apiBaseUrl || '').trim().slice(0, 300),
            apiKey: String(body?.apiKey || previous?.apiKey || '').trim().slice(0, 400) };
          if (!next.model || !next.apiBaseUrl || !next.apiKey) throw new HttpError(400, 'INVALID_SETTINGS', '请填写模型名、API 地址与密钥。');
          if (!providerEndpoint(next)) throw new HttpError(400, 'INVALID_SETTINGS', '模型服务地址须为 HTTPS，或本机 HTTP 测试地址。');
          return writeModelSettings(settingsPath, next);
        })();
        config.provider = saved ? saved.provider : config.provider;
        config.model = saved ? saved.model : '';
        config.apiBaseUrl = saved ? saved.apiBaseUrl : '';
        config.apiKey = saved ? saved.apiKey : '';
        endpoint = providerEndpoint(config);
        provider = endpoint ? createProvider(config, fetchImpl) : null;
        json(res, 200, { providerConfigured: Boolean(endpoint), provider: config.provider, model: config.model, apiBaseUrl: config.apiBaseUrl || '', streaming: true });
      } catch (error) {
        const status = error instanceof HttpError ? error.status : 400;
        json(res, status, { error: { code: error instanceof HttpError ? error.code : 'INVALID_SETTINGS', message: error.message } });
      } finally { clearTimeout(gate.deadline); res.off('close', gate.cancel); active--; }
      return;
    }
    const streaming = url.pathname === '/api/ai/tutor/stream';
    if (url.pathname !== '/api/ai/tutor' && !streaming) {
      if (options.serveStatic && staticAsset(req, res, ROOT, url.pathname)) return;
      json(res, 404, { error: { code: 'NOT_FOUND', message: '未提供该接口。' } }); return;
    }
    const gate = precheck(req, res);
    if (!gate) return;
    const { controller, deadline, cancel } = gate;
    try {
      const body = await readBody(req, options.maxBodyBytes || 131072, controller.signal);
      try { Core.validateRequest(body); } catch (error) { throw new HttpError(400, 'INVALID_INPUT', error.message); }
      if (!domain) domain = new AtlasDomainService();
      const identity = body.identity?.id || 'history-teacher';
      const budget = { signal: controller.signal, timeoutMs: config.timeoutMs, firstTokenMs: config.firstTokenMs,
        maxRounds: config.maxRounds, toolTimeoutMs: config.toolTimeoutMs };
      if (!streaming) {
        const { reply } = await agentTurn({ request: body, identity, config, domain, research, provider, emit: () => {}, budget });
        json(res, 200, reply);
        return;
      }
      Sse.openSse(res);
      const stopHeartbeat = Sse.heartbeat(res);
      try {
        const { reply } = await agentTurn({ request: body, identity, config, domain, research, provider,
          emit: (event, data) => Sse.send(res, event, data), budget });
        Sse.send(res, 'final', reply);
      } finally { Sse.endSse(res, stopHeartbeat); }
    } catch (error) {
      const status = error instanceof HttpError ? error.status : error instanceof Core.ProtocolError ? 400 : 500;
      const code = error instanceof HttpError ? error.code : error instanceof Core.ProtocolError ? 'INVALID_INPUT' : 'SERVICE_ERROR';
      const message = status === 500 ? '导师服务暂时不可用，请使用本地提示。' : error.message;
      if (res.headersSent) { Sse.send(res, 'error', { code, message, fallback: 'local_rules' }); Sse.endSse(res); }
      else json(res, status, { error: { code, message }, fallback: 'local_rules' });
    } finally { clearTimeout(deadline); res.off('close', cancel); active--; }
  });
  server.requestTimeout = config.timeoutMs + 5000;
  return server;
}
function assertLocalBinding(profile, host) {
  if (profile.distribution === 'local-academic' && !['127.0.0.1', '::1', 'localhost'].includes(host)) throw new Error('本地学术版仅允许本机访问。');
}
module.exports = { createTutorServer, fromEnvironment, providerEndpoint, assertLocalBinding };
if (require.main === module) {
  try {
    require('../app.cjs').start({ serveStatic: process.argv.includes('--serve-static') });
  } catch (_) { console.error('导师服务配置无效，请检查服务端环境变量。'); process.exitCode = 1; }
}
