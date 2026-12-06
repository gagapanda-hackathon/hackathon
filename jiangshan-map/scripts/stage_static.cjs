#!/usr/bin/env node
'use strict';
// Stage only public runtime inputs. Never copy the repository by subtracting exclusions.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const ROOT = path.resolve(__dirname, '..');
const FILES = ['index.html', 'app-release.json', 'manifest.webmanifest', 'robots.txt', 'sitemap.xml', 'llms.txt', 'LICENSE', 'UPSTREAM.md'];
const DIRS = ['assets', 'css', 'js', 'geojson', 'topics', 'data/sources', 'data/experiments', 'data/compare', 'data/ai'];
const REQUIRED = ['js/atlas_learning.js', 'css/learning.css', 'js/atlas_compare.js', 'js/atlas_experiments.js', 'js/atlas_tutor_boot.js', 'js/atlas_tutor.js',
  'js/atlas_tutor_core.js', 'js/atlas_domain.js', 'js/atlas_tutor_research.js', 'js/atlas_workspace_boot.js',
  'assets/poetry/core.js', 'assets/poetry/templates.js', 'assets/poetry/panel.js', 'assets/poetry/panel.css', 'data/experiments/silk_road_route_v1.json',
  'data/compare/feature_lineage.json', 'data/sources/works.json', 'data/sources/persons.json',
  'js/atlas_tutor_stream.js', 'js/atlas_tutor_chat.js', 'data/ai/identities.json'];
function stageStatic({ root = ROOT, outDir = path.join(root, '_site'), requireTopics = false } = {}) {
  root = fs.realpathSync(root); outDir = path.resolve(outDir);
  if (outDir === root || root.startsWith(outDir + path.sep) || DIRS.some(dir => {
    const publicDir = path.join(root, dir); return outDir === publicDir || outDir.startsWith(publicDir + path.sep);
  })) throw new Error('Output must be a separate empty directory outside public source directories.');
  if (fs.existsSync(outDir) && (fs.lstatSync(outDir).isSymbolicLink() || !fs.statSync(outDir).isDirectory() || fs.readdirSync(outDir).length)) throw new Error('Output directory must be empty; existing files are never deleted.');
  const files = [];
  function collect(rel) {
    const full = path.join(root, rel), stat = fs.lstatSync(full);
    if (stat.isSymbolicLink()) throw new Error(`Symlinks are not allowed in public inputs: ${rel}`);
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(full).sort()) {
        if (name.startsWith('.') || name === 'node_modules') continue;
        const child = `${rel}/${name}`;
        if (child === 'geojson/demo.html' || /^assets\/(hero_demo_|preview_).*\.webp$/.test(child)) continue;
        collect(child);
      }
    } else if (stat.isFile()) files.push(rel);
  }
  for (const rel of [...FILES, ...DIRS]) collect(rel);
  const available = new Set(files);
  for (const rel of [...REQUIRED, ...(requireTopics ? ['topics/index.html', 'topics/ming.html'] : [])]) {
    if (!available.has(rel)) throw new Error(`Required runtime file is missing: ${rel}`);
  }
  require('./check_distribution.cjs').assertPublicDistribution(root);
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  for (const tag of html.match(/<(?:script|link)\b[^>]*>/gi) || []) {
    if (/^<link/i.test(tag) && !/\brel=["'](?:stylesheet|manifest)["']/i.test(tag)) continue;
    const ref = tag.match(/\b(?:src|href)=["']([^"']+)["']/i)?.[1];
    if (!ref || /^(?:[a-z]+:|\/\/|#)/i.test(ref)) continue;
    const rel = ref.split(/[?#]/)[0].replace(/^\.\//, '');
    if (!available.has(rel)) throw new Error(`Page dependency is missing from the public bundle: ${rel}`);
  }
  fs.mkdirSync(outDir, { recursive: true });
  const manifest = { schemaVersion: 1, files: [] };
  for (const rel of files.sort()) {
    const target = path.join(outDir, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(root, rel), target, fs.constants.COPYFILE_EXCL);
    const bytes = fs.readFileSync(target);
    manifest.files.push({ path: rel, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
  }
  fs.writeFileSync(path.join(outDir, 'static-build.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  return manifest;
}
if (require.main === module) {
  try {
    const at = process.argv.indexOf('--out');
    const options = { requireTopics: process.argv.includes('--require-topics') };
    if (at >= 0) options.outDir = path.resolve(process.argv[at + 1]);
    const manifest = stageStatic(options);
    console.log(`Staged ${manifest.files.length} public files in ${options.outDir || '_site'}; server, credentials and editable atlas sources excluded.`);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { stageStatic };
