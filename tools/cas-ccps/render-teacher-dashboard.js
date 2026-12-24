#!/usr/bin/env node
'use strict';
// Draws the Teacher Dashboard in a browser, without Google, and measures its
// layout: the real page (07's buildDashboardHtml_), its server calls answered
// from made-up fixtures (FIXTURES below; no real student), opened in the
// pre-installed Playwright Chromium at a desktop and a phone width.
//
//   node tools/cas-ccps/render-teacher-dashboard.js [out-dir]
//     writes teacher-dashboard-<viewport>.png and prints the measurements
//   --json     the measurements only, as JSON (what the layout test reads)
//
// Per viewport it measures:
//   overflowPx      how far the page is wider than the screen (0 = no
//                   sideways scrolling)
//   firstRowTop     where the first student row starts, in CSS pixels from
//                   the top (how much scrolls by before a student shows)
//   smallTargets    visible buttons, links, selects and inputs smaller than
//                   44 × 44 CSS pixels on a phone (WCAG 2.5.5's size); a
//                   control inside running text is still counted
//   waitStrip       whether the waiting strip drew its lights and its
//                   "waiting over" line (the fixture has two over the limit)
//
// tests/cas-ccps/teacher-dashboard-layout.test.js holds these to the numbers
// in teacher-dashboard-layout.json, so a layout change can only make them
// better; it is skipped where no Playwright is installed (CI).

const fs = require('fs');
const path = require('path');
const { loadGasFiles } = require('../../tests/harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const VIEWPORTS = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } };
const TARGET_MIN = 44;

// A made-up class: two courses, the statuses a real roster shows.
function fixtureStudents() {
  const states = [
    ['compliant', 'PASSED'], ['queued', 'NOT_CHECKED'], ['active', 'NOT_CHECKED'], ['flagged', 'NOT_CHECKED'],
    ['evaluated', 'PASSED'], ['not-started', 'NOT_CHECKED'], ['compliant', 'PASSED_BEFORE'], ['evaluated', 'NOT_PASSING'],
  ];
  const out = [];
  for (let i = 0; i < 16; i++) {
    const [statusClass, evalState] = states[i % states.length];
    const course = i < 10 ? '8175' : '8177';
    out.push({
      assignmentId: course === '8175' ? 'L-SPONSOR' : 'L-PITCH', assignmentName: course === '8175' ? 'L12 Sponsorship Deals' : 'L09 Product Pitch',
      part: null, isCurrentLesson: true, evalState, checkCount: i % 3, firstPassedAt: evalState === 'PASSED' ? 'Nov 20' : null,
      lastSuggestedScore: evalState === 'PASSED' ? 3 : null, name: 'Student ' + String.fromCharCode(65 + i) + ' Example',
      googleId: 'student' + i + '@example.invalid', block: '', className: '', period: String(1 + (i % 4)), courseCode: course,
      subject: course === '8175' ? 'Sports & Entertainment Marketing' : 'Advanced Marketing', unitCode: 'U3',
      configId: 'CFG-' + i, status: statusClass.toUpperCase(), statusClass, ledgerStatus: '', submittedAtMs: 0,
      lastEval: i % 3 ? 'Nov 21' : 'Never', submittedAt: i % 2 ? 'Nov 21' : '—',
      flagReason: statusClass === 'flagged' ? 'The check timed out. Try again from the student page.' : '',
      docUrl: 'https://docs.google.com/document/d/FIXTURE' + i + '/edit',
      workType: 'doc',
    });
  }
  return out;
}

const FIXTURES = {
  getDashboardData: () => {
    const students = fixtureStudents();
    return {
      students,
      lessons: [{ id: 'L-SPONSOR', name: 'L12 Sponsorship Deals', course: '8175', start: '2026-11-23', current: true },
        { id: 'L-PITCH', name: 'L09 Product Pitch', course: '8177', start: '2026-11-23', current: true }],
      unitSummary: { U3: { total: 16, compliant: 4, pending: 4, flagged: 2 } },
      teacherEmail: 'teacher@example.invalid', activeTerm: '2627_MP2', availableTerms: ['2627_MP2', '2627_MP1'],
      generatedAt: 'Nov 28, 2026 9:00 AM',
      warmUpReadiness: { total: 16, withEval: 10, withWarmup: 12, withShadowConfidence: 3, locked: 0,
        withEvalEmails: [], withWarmupEmails: [], withConfEmails: [], lockedEmails: [],
        currentUnit: '8175: L12 SPONSORSHIP DEALS · 8177: L09 PRODUCT PITCH' },
      m2Enabled: true,
    };
  },
  // _tdWaitingStrip_'s shape (07): two students over the limit, one red light.
  getWaitingStrip: () => ({ success: true, overMin: 10, silentMin: 10, waitingCount: 3, queueUnreadable: false,
    checkedAt: 'Nov 28, 2026 9:00 AM',
    over: [
      { name: 'Student B Example', googleId: 'student1@example.invalid', configId: 'CFG-1', assignment: 'L12 Sponsorship Deals', period: '1', kind: 'feedback', stopped: false, minutes: 24 },
      { name: 'Student K Example', googleId: 'student10@example.invalid', configId: 'CFG-10', assignment: 'L09 Product Pitch', period: '3', kind: 'turnIn', stopped: false, minutes: 12 },
    ],
    health: {
      flow2: { state: 'red', work: 2, oldestMin: 24, lastVerdictMin: 31 },
      flow6: { state: 'ok', work: 1, oldestMin: 12, lastVerdictMin: 4 },
      paused: [],
    } }),
  getFragileConcepts: () => ({ success: true, minEvidence: 3, courses: [
    { course: '8175', tooFew: 2, concepts: [
      { id: '8175-12', text: 'Explain the role of sponsorship in sports marketing', pieces: 9, met: 3, partly: 4, notMet: 2, students: 8 },
      { id: '8175-14', text: 'Identify target markets for an event', pieces: 7, met: 3, partly: 2, notMet: 2, students: 7 },
      { id: '8175-9', text: 'Describe brand loyalty', pieces: 6, met: 4, partly: 1, notMet: 1, students: 6 }] }] }),
  getWritingAlertCount: () => ({ success: true, count: 0, tests: 0, oldest: '', watch: false }), // nothing waiting: the panel stays hidden
  getTalkList: () => ({ success: true, open: [], cap: 3, outcomes: [] }), // no one waiting: the panel stays hidden
  getDoneForYou: () => ({ success: true, week: 'this', feedback: 42, warmups: 120, turnIns: 15, medianMin: 6 }),
  // What 07c sends: the same roster, gzipped JSON in base64.
  getDashboardDataPacked: () => packed(FIXTURES.getDashboardData()),
};
const packed = (data) => ({ packed: require('zlib').gzipSync(JSON.stringify(data)).toString('base64') });

// The page as 07 builds it, with google.script.run answered from FIXTURES.
// data: another getDashboardData answer (a test's own roster); more: other
// calls' answers, by name.
function pageHtml(data, more) {
  const answers = Object.assign(Object.fromEntries(Object.keys(FIXTURES).map((k) => [k, FIXTURES[k]()])), more);
  if (data) Object.assign(answers, { getDashboardData: data, getDashboardDataPacked: packed(data) });
  const files = require('../lib/repo.js').projectMap()['cas-ccps:teacher-dashboard'].files.map((f) => path.join(ROOT, f));
  const { exported } = loadGasFiles(files, ['buildDashboardHtml_']);
  const stub = '<script>(function(){var F=' + JSON.stringify(answers) +
    ';function runner(ok,fail){return new Proxy({},{get:function(_,name){' +
    'if(name==="withSuccessHandler")return function(f){return runner(f,fail);};' +
    'if(name==="withFailureHandler")return function(f){return runner(ok,f);};' +
    'if(name==="withUserObject")return function(){return runner(ok,fail);};' +
    'return function(){setTimeout(function(){if(name in F){ok&&ok(F[name]);}else{ok&&ok({success:false,error:"fixture: none"});}},0);};}});}' +
    'window.google={script:{run:runner(null,null),host:{close:function(){}}}};})();</script>';
  return exported.buildDashboardHtml_().replace('<head>', '<head>' + stub);
}

async function measure(page, name) {
  return page.evaluate(({ name, min }) => {
    const doc = document.documentElement;
    const row = document.querySelector('.student-row');
    const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const small = name === 'phone' ? [...document.querySelectorAll('button, a[href], select, input:not([type=hidden])')]
      .filter(visible).filter((el) => { const r = el.getBoundingClientRect(); return r.width < min || r.height < min; }) : [];
    return {
      overflowPx: Math.max(0, Math.round(doc.scrollWidth - doc.clientWidth)),
      firstRowTop: row ? Math.round(row.getBoundingClientRect().top + window.scrollY) : null,
      smallTargets: small.length,
      waitStrip: !!document.querySelector('#wait-strip:not([hidden]) .ws-light.ws-red') &&
        /2 students waiting over 10 minutes/.test((document.getElementById('wait-strip') || {}).textContent || ''),
    };
  }, { name, min: TARGET_MIN });
}

async function render(outDir) {
  const { chromium } = require('playwright');
  const html = pageHtml();
  const browser = await chromium.launch();
  const out = {};
  try {
    for (const [name, vp] of Object.entries(VIEWPORTS)) {
      const page = await browser.newPage({ viewport: vp, deviceScaleFactor: 1 });
      await page.setContent(html, { waitUntil: 'load' });
      await page.waitForSelector('.student-row', { timeout: 10000 });
      await page.waitForTimeout(300);
      out[name] = await measure(page, name);
      if (outDir) await page.screenshot({ path: path.join(outDir, 'teacher-dashboard-' + name + '.png'), fullPage: false });
      await page.close();
    }
  } finally {
    await browser.close();
  }
  return out;
}

if (require.main === module) {
  const json = process.argv.includes('--json');
  const outDir = process.argv.slice(2).find((a) => !a.startsWith('--')) || (json ? '' : fs.mkdtempSync(path.join(require('os').tmpdir(), 'td-')));
  render(outDir).then((m) => {
    if (json) { process.stdout.write(JSON.stringify(m) + '\n'); return; }
    for (const [name, v] of Object.entries(m)) {
      console.log(name + ': overflow ' + v.overflowPx + 'px, first student row at ' + v.firstRowTop + 'px' +
        (name === 'phone' ? ', ' + v.smallTargets + ' controls under ' + TARGET_MIN + 'px' : ''));
    }
    console.log('Screenshots in ' + outDir);
  }).catch((e) => { console.error(e.message); process.exit(1); });
}

module.exports = { render, pageHtml, FIXTURES, VIEWPORTS, TARGET_MIN };
