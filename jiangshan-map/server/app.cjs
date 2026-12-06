#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createPoetryServer, modelSettings } = require('./poetry.cjs');
const { fromEnvironment, assertLocalBinding } = require('./ai/tutor_gateway.cjs');
const release = require('../app-release.json');
const ROOT = path.resolve(__dirname, '..');
function createAppServer({ poetryConfig = modelSettings(), poetryFetchImpl = fetch, ...options } = {}) {
  const server = createPoetryServer({ config: poetryConfig, fetchImpl: poetryFetchImpl, tutorConfig: options });
  const handler = server.listeners('request')[0]; server.removeListener('request', handler);
  const profile = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/dataset-profile.json'), 'utf8'));
  server.on('request', async (req, res) => {
    if (req.method === 'GET' && req.url.split('?')[0] === '/api/app/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ status: 'ok', ...release, distribution: profile.distribution, poetryModelConfigured: Boolean(poetryConfig) }));
      return;
    }
    await handler(req, res);
  });
  return server;
}
function start({ serveStatic = true, port: overridePort, host: overrideHost } = {}) {
  const config = fromEnvironment(), profile = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/dataset-profile.json'), 'utf8'));
  config.host = overrideHost || config.host;
  if (overridePort !== undefined) config.port = overridePort;
  else if (profile.distribution === 'local-academic' && !process.env.AI_PORT) config.port = 8788;
  assertLocalBinding(profile, config.host);
  const server = createAppServer({ ...config, serveStatic });
  server.on('error', error => {
    console.error(error.code === 'EADDRINUSE' ? `端口 ${config.port} 已使用；请在旧服务窗口按 Ctrl+C 后重启。` : '本地服务启动失败，请检查端口配置。');
    process.exitCode = 1;
  });
  server.listen(config.port, config.host, () => console.log(`江山时序 ${release.version} · http://${config.host}:${config.port}/ · 地图 / 对比 / 实验 / 导师 / 古诗词 / 学习记录`));
  return server;
}
module.exports = { createAppServer, start };
if (require.main === module) {
  try { start(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
