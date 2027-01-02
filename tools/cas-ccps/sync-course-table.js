#!/usr/bin/env node
'use strict';
// Writes 00's COURSE_TABLE block from cas-ccps/data/courses/courses.json, the
// one course table (D20 Phase A): each course's code, the word that names it
// in a class name, its title, the competencies rated outside CAS and the
// expected data counts. 00 derives SCHOOL_COURSES' default,
// COMPETENCIES_OUTSIDE_LESSONS and 51's expected counts from it; the lesson
// tools read the JSON itself.
//
//   node tools/cas-ccps/sync-course-table.js           write the block
//   node tools/cas-ccps/sync-course-table.js --check   exit 1 if it differs

const fs = require('fs');
const path = require('path');
const { blockUpdates, runBlockSync } = require('../lib/block-sync.js');

const ROOT = path.join(__dirname, '..', '..');
const CANONICAL = 'cas-ccps/data/courses/courses.json';
const TARGETS = ['cas-ccps/scripts/00_SharedConfig.js'];
const BEGIN = '// ===== BEGIN course table: generated from ' + CANONICAL +
  ' by tools/cas-ccps/sync-course-table.js. Edit there, then run it. =====';
const END = '// ===== END course table =====';
// The fields Apps Script reads; the rest (format, persona, subject) are the tools'.
const FIELDS = ['code', 'word', 'title', 'docTitle', 'outsideLessons', 'expected'];

function courses() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, CANONICAL), 'utf8')).courses;
}

function renderBlock() {
  const rows = courses().map((c) => '  ' + JSON.stringify(Object.fromEntries(FIELDS.map((f) => [f, c[f]]))) + ',');
  return [BEGIN, 'const COURSE_TABLE = ['].concat(rows, ['];', END]).join('\n');
}

function computeUpdates() {
  return blockUpdates(ROOT, TARGETS, BEGIN, END, renderBlock(), 'course table');
}

if (require.main === module) {
  process.exit(runBlockSync(process.argv.slice(2), ROOT, TARGETS, computeUpdates(), CANONICAL, 'Course table',
    'node tools/cas-ccps/sync-course-table.js'));
}
module.exports = { courses, renderBlock, computeUpdates, TARGETS, BEGIN, END, CANONICAL, FIELDS };
