'use strict';
// Run every maintained gate plus recorded closes compatible with the raw-response replay schema.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const run = args => execFileSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
const tests = fs.readdirSync(path.join(root, 'tests')).filter(name => name.endsWith('.cjs')).sort();
for (const test of tests) run(['tests/' + test]);
let replays = 0;
for (const name of fs.readdirSync(path.join(root, 'tests/fixtures')).sort()) {
  if (!/^close-\d{4}-\d{2}-\d{2}\.json$/.test(name)) continue;
  const fixture = JSON.parse(fs.readFileSync(path.join(root, 'tests/fixtures', name), 'utf8'));
  // Early captures use the legacy schema and are exercised by integrity.cjs instead.
  if (!fixture.rawAshares || !fixture.qqqmHistoryAudit || !fixture.sinaCrossChecks || !fixture.tencentDailyCrossChecks) continue;
  run(['tests/close-integrity.cjs', name]);
  replays++;
}
console.log(`PASS: ${tests.length} maintained test suites and ${replays} full-schema closing-response replays`);
