'use strict';
// Static deployment: deliberately exclude tests, fixtures and Git metadata.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const checkOnly = process.argv.includes('--check');
const output = process.argv.slice(2).find(arg => arg !== '--check') || 'dist';
const dist = path.resolve(root, output);
if (!checkOnly) fs.mkdirSync(dist, { recursive: true });
const publicFiles = ['index.html','quote-integrity.js','history-integrity.js','extended-quotes.js'];
for (const file of fs.readdirSync(dist)) {
  if (file !== '.git' && !publicFiles.includes(file)) throw new Error('Unexpected deployment file: '+file);
}
for (const file of publicFiles) {
  const source = path.join(root, file), target = path.join(dist, file);
  if (!checkOnly) fs.copyFileSync(source, target);
  if (!fs.existsSync(target) || !fs.readFileSync(source).equals(fs.readFileSync(target))) {
    throw new Error('Deployment artifact differs from source: '+file);
  }
}
console.log((checkOnly ? 'Static build verified: ' : 'Static build ready: ')+publicFiles.join(', '));
