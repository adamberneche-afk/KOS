// The teacher guide "Build your course in CAS" (docs/BUILD_YOUR_COURSE.md)
// names buttons, functions, tabs and properties; each must still exist in the
// code, so a renamed button fails here rather than misleading a teacher.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', 'cas-ccps');
const guide = fs.readFileSync(path.join(ROOT, 'docs', 'BUILD_YOUR_COURSE.md'), 'utf8');
const scripts = path.join(ROOT, 'scripts');
const code = fs.readdirSync(scripts).filter((f) => /\.(js|html)$/.test(f))
  .map((f) => fs.readFileSync(path.join(scripts, f), 'utf8')).join('\n');

// The page builds labels in JS strings, so an apostrophe may be escaped (\')
// or typographic (\u2019, ’), and a label may be split around a value.
const flat = code.replace(/\\'/g, "'").replace(/\\u2019|’/g, "'");

test('every button the guide names in bold is a label in the dashboard code', () => {
  const labels = [...guide.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1].replace(/\s+/g, ' ').replace(/[.:]$/, ''))
    // Headings of the guide's own lists, not buttons.
    .filter((l) => !/^(Next step|From |Check|Sharing|A lesson in parts|A started course)/.test(l));
  assert.ok(labels.length >= 15, 'the guide names its buttons: ' + labels.length);
  const missing = labels.filter((l) => {
    const parts = l.split('<course>');
    return !parts.every((p) => flat.includes(p.trim()));
  });
  assert.deepEqual(missing, []);
});

test('every function the guide says to run is defined, and every tab and property it names is in the code', () => {
  const fns = [...new Set([...guide.matchAll(/`(\w+)\(\)`/g)].map((m) => m[1]))];
  assert.ok(fns.length >= 5, fns.join(', '));
  assert.deepEqual(fns.filter((f) => !new RegExp('function ' + f + '\\(').test(code)), []);
  for (const name of ['LessonMap', 'RolloutLog', 'CompetencyRubrics', 'CompetencyRegistry', 'SCHOOL_COURSES', 'LESSON_DRAFTS_BUILD']) {
    assert.ok(guide.includes('`' + name + '`'), 'the guide names ' + name);
    assert.ok(code.includes('"' + name + '"'), name + ' is in the code');
  }
});

test("the Courses row's columns are the tab's own", () => {
  const headers = /COURSES_TAB_HEADERS = (\[[^\]]+\])/.exec(code);
  const cols = JSON.parse(headers[1].replace(/\s+/g, ' '));
  const named = [...guide.slice(guide.indexOf('## 1.'), guide.indexOf('## 2.')).matchAll(/`([a-z_]+)`/g)].map((m) => m[1]);
  assert.ok(named.length >= 7);
  assert.deepEqual(named.filter((c) => c !== 'export_file' ? !cols.includes(c) : !cols.includes('export_file')), []);
});
