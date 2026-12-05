/* Local academic adapter: preserve lazy API dependencies with a populated prefecture layer. */
(function () {
  'use strict';
  window.addEventListener('DOMContentLoaded', () => {
    if (window.ATLAS_DATASET_PROFILE?.distribution !== 'local-academic') return;
    for (const name of ['inspect', 'locate']) {
      const original = window.atlasAPI[name];
      window.atlasAPI[name] = async (...args) => {
        await Promise.all([window.atlasApp._ensureGenealogy(), window.atlasApp._ensureFullSnapshots(), window.atlasApp._ensureLoreDetail()]);
        return original(...args);
      };
    }
  });
})();
