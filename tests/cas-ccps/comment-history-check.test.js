'use strict';
// 89_CommentHistoryCheck.js (sprint 6.2, 3A): one made-up comment through
// posted, edited, replied, resolved, and a second deleted, read back with the
// Drive API (v3) after each step; the findings say whether a feedback history
// view can read the Doc live. Stand-ins for the API, one per behaviour.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);

// A Drive v3 stand-in. keepResolved: whether list() still returns a resolved
// comment (Google's documented behaviour is yes).
function fakeDrive({ keepResolved = true } = {}) {
  const comments = [];
  let n = 0;
  return {
    Comments: {
      create(r) { const c = { id: 'c' + (++n), content: r.content, replies: [] }; comments.push(c); return { id: c.id }; },
      update(r, f, id) { comments.find((c) => c.id === id).content = r.content; return { id }; },
      remove(f, id) { const c = comments.find((x) => x.id === id); c.deleted = true; c.content = ''; },
      list(f, opts) {
        assert.equal(opts.includeDeleted, true, 'deleted comments asked for too');
        return { comments: comments.filter((c) => keepResolved || !c.resolved).map((c) => JSON.parse(JSON.stringify(c))) };
      },
    },
    Replies: {
      create(r, f, id) {
        const c = comments.find((x) => x.id === id);
        if (r.action === 'resolve') c.resolved = true;
        c.replies.push({ action: r.action || '', content: r.content });
        return { id: 'r' + c.replies.length };
      },
    },
  };
}

function load() {
  return loadGasFiles([S('89_CommentHistoryCheck.js')], ['commentHistoryProbe_', 'commentHistoryFindings_']).exported;
}

test('as Google documents it: resolved comments are kept with their replies; an edit keeps only the latest text', () => {
  const r = JSON.parse(JSON.stringify(load().commentHistoryProbe_(fakeDrive(), 'scratch')));
  assert.deepEqual(r.steps.map((s) => [s.step, s.listed, s.resolved, s.deleted, s.replies]), [
    ['posted', true, false, false, 0], ['edited', true, false, false, 0], ['replied', true, false, false, 1],
    ['resolved', true, true, false, 2], ['deleted', true, false, true, 0]]);
  assert.deepEqual(r.findings, [
    'Edited: the comment keeps only its latest text; the earlier version is not returned.',
    'Resolved: the comment is still returned, marked resolved, with its text and its replies.',
    'Deleted: returned only as a deleted marker, with no text.',
    'So: a feedback history view can read the Doc live for every comment a student resolved (3A). An edit or a deletion is not recoverable from the Doc.']);
});

test('if resolved comments were not returned, the finding sends the choice back to the operator', () => {
  const r = load().commentHistoryProbe_(fakeDrive({ keepResolved: false }), 'scratch');
  assert.equal(r.findings[1], 'Resolved: the comment is no longer returned.');
  assert.match(r.findings[3], /^So: resolved comments can't be read back from the Doc; the history view needs the operator's decision/);
});
