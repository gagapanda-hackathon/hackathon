'use strict';
const { runRegression } = require('./regression_2.cjs');
runRegression({
  extraChecks: [['tutor-domain-gateway', ['--test', 'scripts/tests/tutor.test.cjs']]],
  reportFile: 'regression-3.json'
});
