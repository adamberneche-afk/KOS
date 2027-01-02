// =============================================================================
// FILE: 79c_CanvasAssignment.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger). Also run by
//           tools/cas-ccps/build-canvas-cartridge.js (tools/lib/gas-script.js),
//           so a lesson's Canvas assignment is written by one set of rules:
//           the repo's cartridges and 79b, and the weekly cartridge's lessons
//           from the Ledger's Lessons tab (79).
// TRIGGERS: none.
//
// PURPOSE: A lesson's Canvas assignment (assignment.xml, IMS Common Cartridge):
// its task as HTML, where the student works, how to get feedback and how to
// submit (a Website URL, or the turn-in code as a text entry). Pure functions;
// calls no Apps Script service.
//
// DATA BOUNDARY: lesson text only, no student data.
// =============================================================================

const CCA_POINTS = 100;

// The "How to submit" text for a turn-in assignment (stage 4).
const ccaTurnInHowToSubmit_ = (inParts) => (inParts
  ? 'When you have finished every part and have your turn-in code, choose Start Assignment → Text Entry here, ' +
    'paste the code and submit. Paste only the code: your teacher can see every part in your assignment docs.'
  : 'When you have your turn-in code, choose Start Assignment → Text Entry here, paste the code and submit. ' +
    'Paste only the code: your teacher reads your work in your assignment doc.');

const ccaEsc_ = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// A lesson's *emphasis* as <em>, not literal asterisks.
// An https:// address in a task (a lesson's video link, VIDEO_LINKS.json)
// becomes a link; a trailing "." or ")" isn't part of it.
const ccaLinkUrls_ = (h) => h.replace(/https:\/\/[^\s<()]+/g, (u) => {
  const url = u.replace(/[.,;:]+$/, '');
  return '<a href="' + url + '">' + url + '</a>' + u.slice(url.length);
});
const ccaInline_ = (s) => ccaLinkUrls_(ccaEsc_(s).replace(/\*([^*\n]+)\*/g, '<em>$1</em>'));
const ccaFmtDate_ = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

// parts: a lesson in parts' [{ part, partTitle }] (PARTS.json), or none. Canvas keeps one assignment and one grade per
// lesson (archive/2026-27-Q2/meta/STUDENT_WORK_PLAN_2026-10.md, "Where the costs land"); the
// page lists the parts, says each has its own doc that opens in turn, and
// asks for the last part's link.
// opts.turnIn (stage 4): a text entry for the turn-in code, not a Website URL;
// the turn-in instruction opens the page and "How to submit" asks for the code.
function canvasAssignmentXml_(id, title, promptText, unit, dashboardUrl, parts, opts) {
  const inParts = Array.isArray(parts) && parts.length > 1;
  const turnIn = !!(opts && opts.turnIn);
  let paras = promptText.split(/\n{2,}/);
  if (unit) {
    paras.shift(); // the unit title line; Canvas shows the assignment title
    paras.pop();   // "Write your response under “Your response” below." is for the doc itself
  } else {
    // A teacher's lesson: drop its title line and its Canvas "Submission:" part,
    // which the CAS instructions below replace.
    paras = paras.filter((para, i) => !/^(Title:|Assignment:)/.test(para.trim()) &&
      !(i === 0 && /^(Project|Discussion|Extra Credit):/.test(para.trim())));
    const sub = paras.findIndex((para) => /^Submission:\s*$/.test(para.trim()));
    if (sub !== -1) paras = paras.slice(0, sub);
  }
  const promptHtml = paras.map((para) => {
    const lines = para.split('\n');
    if (lines.every((l) => l.startsWith('- '))) return '<ul>\n' + lines.map((l) => '<li>' + ccaInline_(l.slice(2)) + '</li>').join('\n') + '\n</ul>';
    if (lines.length === 1 && /^[A-Z][^.!?]{0,60}:$/.test(lines[0].trim())) return '<h3>' + ccaEsc_(lines[0].trim().replace(/:$/, '')) + '</h3>';
    return '<p>' + lines.map(ccaInline_).join('<br>') + '</p>';
  });
  const where = unit ? 'unit' : 'lesson';
  const partsHtml = inParts ? [
    '<h3>This lesson is in ' + parts.length + ' parts</h3>',
    '<ol>\n' + parts.map((p) => '<li>' + ccaEsc_(p.partTitle) + '</li>').join('\n') + '\n</ol>',
    '<p>Each part has its own assignment doc. Part 1 opens with the lesson. Each later part opens on your ' +
      'assignment dashboard once the part before it is checked and shows what that part asks for, or when your ' +
      'teacher opens it.</p>',
  ] : [];
  const dashboard = dashboardUrl ? '<a href="' + ccaEsc_(dashboardUrl) + '">assignment dashboard</a>' : 'assignment dashboard';
  const html = [
    // The turn-in instruction (build-canvas-cartridge.js's TURN_IN_INSTRUCTION), its label bold and the dashboard linked.
    ...(turnIn ? ['<p><strong>To turn this in:</strong> open your ' + dashboard + ', answer the question about your ' +
      'feedback, then copy your turn-in code and paste it here.</p>'] : []),
    ...promptHtml,
    ...partsHtml,
    '<h3>Where to do this work</h3>',
    inParts
      ? '<p>Work in each part\'s assignment doc, not in Canvas. They are Google Docs shared with you in Google Drive ' +
        '(<strong>Shared with me</strong>); each name starts with this lesson\'s name and its part, and ends with your ' +
        'name. Write under each doc\'s <strong>Your response</strong> heading.</p>'
      : '<p>Work in your assignment doc for this ' + where + ', not in Canvas. It is a Google Doc shared with you in ' +
      'Google Drive (<strong>Shared with me</strong>), and its name starts with this ' + where + '\'s name and ends ' +
      'with your name. Write under its <strong>Your response</strong> heading.</p>',
    ...(dashboardUrl ? [
      '<h3>Get feedback</h3>',
      '<p>To have your work checked, open your <a href="' + ccaEsc_(dashboardUrl) + '">assignment dashboard</a> and click ' +
        '<strong>Submit for Feedback</strong> on this assignment. Feedback arrives as a comment on your assignment doc. ' +
        'A passing check before you turn it in is a good idea, but it isn\'t required.</p>',
    ] : []),
    '<h3>How to submit</h3>',
    turnIn ? '<p>' + ccaEsc_(ccaTurnInHowToSubmit_(inParts)).replace('Start Assignment → Text Entry',
      '<strong>Start Assignment</strong> → <strong>Text Entry</strong>') + '</p>'
    : inParts
      ? '<p>When you have finished every part, copy the link to your Part ' + parts.length + ' document, then choose ' +
        '<strong>Start Assignment</strong> → <strong>Website URL</strong> here and paste it. Your teacher can see ' +
        'every part.</p>'
      : '<p>When you are finished, copy the link to that document, then choose <strong>Start Assignment</strong> → ' +
      '<strong>Website URL</strong> here and paste it.</p>',
    ...(unit ? ['<p><em>Pacing guide dates for this unit: ' + ccaEsc_(ccaFmtDate_(unit.approx_start)) + ' to ' +
      ccaEsc_(ccaFmtDate_(unit.approx_end)) + '.</em></p>'] : []),
  ].join('\n');
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<assignment xmlns="http://www.imsglobal.org/xsd/imscc_extensions/assignment" ' +
    'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
    'xsi:schemaLocation="http://www.imsglobal.org/xsd/imscc_extensions/assignment http://www.imsglobal.org/profile/cc/cc_extensions/cc_extresource_assignmentv1p0_v1p0.xsd" ' +
    'identifier="' + id + '">\n' +
    '  <title>' + ccaEsc_(title) + '</title>\n' +
    '  <text texttype="text/html">' + ccaEsc_(html) + '</text>\n' +
    '  <gradable points_possible="' + CCA_POINTS + '">true</gradable>\n' +
    // Canvas's Common Cartridge importer reads type="text" (or "html") as
    // online_text_entry and "url" as online_url.
    '  <submission_formats>\n    <format type="' + (turnIn ? 'text' : 'url') + '"/>\n  </submission_formats>\n' +
    '</assignment>\n';
}
