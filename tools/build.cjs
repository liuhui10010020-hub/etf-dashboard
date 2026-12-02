'use strict';
// Static deployment: deliberately exclude tests, fixtures and Git metadata.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const dist = path.resolve(root, process.argv[2] || 'dist');
fs.mkdirSync(dist, { recursive: true });
const publicFiles = ['index.html','quote-integrity.js','history-integrity.js','extended-quotes.js'];
for (const file of fs.readdirSync(dist)) {
  if (file !== '.git' && !publicFiles.includes(file)) throw new Error('Unexpected deployment file: '+file);
}
for (const file of publicFiles) fs.copyFileSync(path.join(root,file),path.join(dist,file));
console.log('Static build ready: '+publicFiles.join(', '));
