#!/usr/bin/env node
'use strict';
const path = require('node:path');
const fs = require('node:fs');
function main(argv = process.argv.slice(2)) {
  const publicEdition = argv.includes('--public');
  let root = path.resolve(__dirname, '..');
  if (!publicEdition) {
    const prepared = require('./local_app.cjs').ensureAcademic(); root = prepared.outDir;
    if (prepared.updated) console.log(`本地功能已更新${prepared.backup ? `，上一版保留在 ${prepared.backup}` : ''}。`);
  }
  if (argv.includes('--prepare-only')) { console.log(`应用已准备：${root}`); return; }
  const source = path.resolve(__dirname, '..');
  for (const file of [...new Set([path.join(source, '.env'), path.join(source, 'server/ai/.env'), path.join(root, 'server/ai/.env'), path.join(root, 'server/poetry.env')])]) {
    if (!fs.existsSync(file)) continue;
    try { process.loadEnvFile(file); } catch (_) { throw new Error('本地环境配置读取失败，请检查 .env 格式。'); }
  }
  return require(path.join(root, 'server/app.cjs')).start();
}
module.exports = { main };
if (require.main === module) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
