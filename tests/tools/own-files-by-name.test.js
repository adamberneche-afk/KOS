'use strict';
// A search of all of Drive by name also returns what other people have shared
// with the account, so any deployed code that acts on a file it found that way
// must ask for its own: "'me' in owners" in the query. DriveApp.getFilesByName
// and getFoldersByName can't ask, so neither is used on DriveApp itself (a
// folder's own getFilesByName is fine).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const MAP = require('../../tools/gas-lint/project-map.json');

// Searches that look for something over-shared, so they must see everything.
const EVERYONES = {
  'cas-ccps/scripts/50_StudentDataAccess.js': 2, // class folders and SCR exports to repair
  'cas-ccps/scripts/10_AdminRecoveryPanel.js': 1, // SCR exports, in the FERPA health check
};

const SEARCH = /DriveApp\s*\.\s*(getFilesByName|getFoldersByName|searchFiles|searchFolders)\s*\(/g;

function unowned(text) {
  const code = text.replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
  return [...code.matchAll(SEARCH)].filter((m) => {
    if (/ByName$/.test(m[1])) return true;
    const statement = code.slice(m.index, code.indexOf(';', m.index));
    if (/me\\?' in owners/.test(statement)) return false;
    // Or the query, or its end, is a constant set earlier in the same function.
    const above = code.slice(code.lastIndexOf('\nfunction ', m.index), m.index);
    const owned = [...above.matchAll(/const (\w+) = [^;]*me\\?' in owners[^;]*;/g)].map((v) => v[1]);
    return !owned.some((v) => new RegExp('[(+]\\s*' + v + '\\s*\\)').test(statement));
  }).length;
}

test('the reader tells an owned search from one that takes anyone\'s file', () => {
  assert.equal(unowned("DriveApp.getFilesByName('A');"), 1);
  assert.equal(unowned("DriveApp.searchFiles(\"title = 'A'\");"), 1);
  assert.equal(unowned("DriveApp.searchFiles(\"title = 'A' and 'me' in owners\");"), 0);
  assert.equal(unowned("\nfunction f() {\n  const q = \"title = 'A' and 'me' in owners\";\n  return DriveApp.searchFiles(q);\n}"), 0);
  assert.equal(unowned("\nfunction f() {\n  const mine = \"' and 'me' in owners\";\n  DriveApp.searchFiles(\"title = '\" + A + mine);\n  DriveApp.searchFiles(\"title = 'A'\");\n}"), 1);
  assert.equal(unowned("folder.getFilesByName('A');\n// DriveApp.getFilesByName('A')"), 0);
});

test('deployed code that finds a file by name across Drive takes only the account\'s own', () => {
  const files = new Set(Object.values(MAP).flatMap((p) => (p && Array.isArray(p.files) ? p.files : [])));
  assert.ok(files.size > 100, 'the project map lists the deployed files');
  const found = {};
  files.forEach((f) => {
    const n = unowned(fs.readFileSync(path.join(ROOT, f), 'utf8'));
    if (n) found[f] = n;
  });
  assert.deepEqual(found, EVERYONES);
});
