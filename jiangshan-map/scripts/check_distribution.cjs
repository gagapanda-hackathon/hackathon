'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
function assertPublicDistribution(root = path.resolve(__dirname, '..')) {
  const profile = JSON.parse(fs.readFileSync(path.join(root, 'data/dataset-profile.json'), 'utf8'));
  if (profile.distribution !== 'public' || profile.redistributionAllowed !== true || profile.historicalPrefectures !== 'omitted') throw new Error('Publication refused: this is not the public distribution. Local academic data must remain local.');
  const context = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'js/atlas_snapshots.js'), 'utf8'), context, { timeout: 5000 });
  for (const [key, snapshot] of Object.entries(context.window.ATLAS_SNAPSHOTS || {})) {
    if (snapshot && !Array.isArray(snapshot) && ((snapshot.prefectures || []).length || snapshot.prefRef)) throw new Error(`Publication refused: historical prefecture geometry found in ${key}.`);
  }
  if (!context.window.ATLAS_FULL_SNAPSHOTS_LOADED || !context.window.ATLAS_SNAPSHOTS?.s_prc || Object.keys(context.window.ATLAS_SNAPSHOTS).length < 200) throw new Error('Publication refused: full historical runtime is incomplete.');
  const source = path.join(root, 'data/atlas/index.json');
  if (fs.existsSync(source)) {
    const { doc } = require('./build_atlas').loadSources(root);
    if (Object.values(doc.snapshots).some(s => s && !Array.isArray(s) && ((s.prefectures || []).length || s.prefRef))) throw new Error('Publication refused: editable sources include historical prefectures.');
    if (require('./build_atlas').checkOutputs(root).length) throw new Error('Publication refused: source and runtime geometry disagree.');
  }
  return { distribution: 'public', historicalPrefectures: 'omitted' };
}
if (require.main === module) {
  try { console.log(JSON.stringify(assertPublicDistribution())); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { assertPublicDistribution };
