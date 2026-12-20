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
  const labels = [...guide.slice(0, guide.indexOf('## Not covered yet')).matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1].replace(/\s+/g, ' ').replace(/[.:]$/, ''))
    // Headings of the guide's own lists, not buttons.
    .filter((l) => !/^(Next step|From )/.test(l));
  assert.ok(labels.length >= 15, 'the guide names its buttons: ' + labels.length);
  const missing = labels.filter((l) => {
    const parts = l.split('<course>');
    return !parts.every((p) => flat.includes(p.trim()));
  });
  assert.deepEqual(missing, []);
});

test('the guide sends a teacher to no script editor and no Ledger tab, except what it lists as not covered yet', () => {
  const steps = guide.slice(0, guide.indexOf('## Not covered yet'));
  assert.deepEqual([...steps.matchAll(/`(\w+)\(\)`/g)].map((m) => m[1]), [], 'no function to run');
  assert.deepEqual([...steps.matchAll(/`([A-Z]\w+)` tab/g)].map((m) => m[1]), [], 'no Ledger tab');
  assert.doesNotMatch(steps, /script editor|Script Properties/);
  const later = guide.slice(guide.indexOf('## Not covered yet'));
  for (const tab of [...later.matchAll(/`([A-Z]\w+)` tab/g)].map((m) => m[1])) {
    assert.ok(new RegExp('"' + tab + '"').test(code), tab + ' is a tab in the code');
  }
});

test('starting a course is the Lessons panel\'s form: its fields in the guide are the form\'s labels, in order', () => {
  const step = guide.slice(guide.indexOf('## 1.'), guide.indexOf('## 2.'));
  const named = [...step.matchAll(/^\s+- \*\*([^*]+)\*\*/gm)].map((m) => m[1]);
  const form = fs.readFileSync(path.join(scripts, '51d_CourseStartScript.html'), 'utf8');
  const labels = [...form.matchAll(/field\("cs-\w+", "([^"]+)"/g)].map((m) => m[1]).concat(/>(Export) </.exec(form)[1]);
  assert.deepEqual(named, labels);
  assert.doesNotMatch(step, /`\w+\(\)`|Courses` tab|script editor/, 'no editor step');
});
