'use strict';
const { runRegression } = require('./regression_2.cjs');
runRegression({
  extraChecks: [
    ['public-distribution', ['scripts/check_distribution.cjs']],
    ['prefecture-availability', ['scripts/audit_prefectures.js', '--check']],
    ['topic-metadata', ['scripts/build_seo_topics.js', '--check']],
    ['topic-history', ['scripts/audit_topics.js', '--check']],
    ['performance-budget', ['scripts/perf_budget.js', '--check']],
    ['tutor-domain-gateway', ['--test', 'scripts/tests/tutor.test.cjs']],
    ['update-integration', ['--test', 'scripts/tests/integration.test.cjs']],
    ['distribution-boundaries', ['--test', 'scripts/tests/distribution.test.cjs']]
  ], reportFile: 'regression-distributions.json'
});
