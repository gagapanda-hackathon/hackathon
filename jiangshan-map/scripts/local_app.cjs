'use strict';
// Refresh generated local editions transactionally. Original data/configuration stay recoverable.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const ROOT = path.resolve(__dirname, '..');
function appFingerprint(root = ROOT) {
  const hash = createHash('sha256');
  function visit(rel) {
    const file = path.join(root, rel), stat = fs.lstatSync(file);
    if (stat.isSymbolicLink()) throw new Error('本地应用输入不允许符号链接。');
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(file).sort()) {
        if (name.startsWith('.') || ['node_modules', '__pycache__'].includes(name)) continue;
        visit(rel + '/' + name);
      }
    } else if (stat.isFile()) { hash.update(rel); hash.update('\0'); hash.update(fs.readFileSync(file)); }
  }
  for (const rel of ['index.html', 'app-release.json', 'data/dataset-profile.json', 'assets', 'css', 'js', 'server', 'scripts', 'data/experiments', 'data/compare', 'data/sources']) visit(rel);
  return hash.digest('hex');
}
function inside(root, target) {
  const prefix = fs.realpathSync(root) + path.sep, full = path.resolve(target);
  if (!full.toLowerCase().startsWith(prefix.toLowerCase()) || fs.existsSync(full) && fs.lstatSync(full).isSymbolicLink()) throw new Error('本地构建路径必须位于项目内，且不能是符号链接。');
  return full;
}
function ensureAcademic({ root = ROOT } = {}) {
  root = fs.realpathSync(root);
  const outDir = inside(root, path.join(root, '_academic'));
  const fingerprint = appFingerprint(root);
  const marker = path.join(outDir, 'academic-build.json');
  if (!fs.existsSync(outDir)) {
    const report = require('./build_local_academic.cjs').buildAcademic({ root, outDir });
    return { updated: true, outDir, report, backup: null };
  }
  const profileFile = path.join(outDir, 'data/dataset-profile.json');
  if (!fs.existsSync(marker) || !fs.existsSync(profileFile)) throw new Error('_academic 不是已识别的生成产物，已保留现有文件。请检查目录。');
  const profile = JSON.parse(fs.readFileSync(profileFile, 'utf8')), previous = JSON.parse(fs.readFileSync(marker, 'utf8'));
  if (profile.distribution !== 'local-academic' || profile.redistributionAllowed !== false) throw new Error('本地数据档案不符合学术版要求。');
  const required = ['server/app.cjs', 'server/poetry.cjs', 'js/atlas_workspace_boot.js', 'assets/poetry/panel.js', 'app-release.json'];
  if (previous.appFingerprint === fingerprint && required.every(rel => fs.existsSync(path.join(outDir, rel)))) return { updated: false, outDir, backup: null };
  const staging = inside(root, fs.mkdtempSync(path.join(root, '_academic-next-')));
  const report = require('./build_local_academic.cjs').buildAcademic({ root, source: outDir, outDir: staging });
  for (const rel of ['.env', 'server/ai/.env', 'server/poetry.env']) {
    const from = path.join(outDir, rel);
    if (!fs.existsSync(from)) continue;
    if (!fs.lstatSync(from).isFile() || fs.lstatSync(from).isSymbolicLink()) throw new Error('本地配置必须为普通文件。');
    fs.mkdirSync(path.dirname(path.join(staging, rel)), { recursive: true }); fs.copyFileSync(from, path.join(staging, rel));
  }
  const backupRoot = inside(root, path.join(root, '_local-backups'));
  fs.mkdirSync(backupRoot, { recursive: true });
  const backup = inside(root, path.join(backupRoot, `academic-${Date.now()}`));
  // Both rename targets are resolved and validated inside the project before moving either directory.
  inside(root, outDir); inside(root, staging); inside(root, backup);
  fs.renameSync(outDir, backup);
  try { fs.renameSync(staging, outDir); }
  catch (error) { fs.renameSync(backup, outDir); throw error; }
  report.outDir = outDir;
  fs.writeFileSync(path.join(outDir, 'academic-build.json'), JSON.stringify(report, null, 2) + '\n');
  return { updated: true, outDir, report, backup };
}
module.exports = { appFingerprint, ensureAcademic };
