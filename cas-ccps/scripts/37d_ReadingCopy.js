// =============================================================================
// FILE: 37d_ReadingCopy.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none (37's builder makes the copies; its harvest and the overnight check clear them).
//
// PURPOSE: The reading copy: the Doc Flow 2 reads, holding a student's response without their name.
//
// WHY A COPY. Studio's Extract step reads the Doc that FlowInput's
// StudentDocURL names. A student's own Doc has their name in its title and
// page header, so the row names a copy instead: a new Doc with a fixed title,
// no header, and only the response, between the same two markers, with names
// and numbers taken out (40b). Studio needs no change.
//
// THE STUDENT'S OWN DOC is never changed here. Its ID is in the row's
// WorkDocID, where the feedback, the quote check and the held-feedback panel
// go (workDocIdOf_).
//
// WHEN. Written as a row is about to be set READY, and again if the row is
// started again, so a resubmission is read as it is then. Trashed once the
// row has ended (harvested, held, given up on), and the row names the
// student's Doc again. A copy that can't be written leaves the row waiting:
// it is tried again each run, and given up on after FI_REARM_AFTER_MS, when
// the submission's own wait ends too. Work is never sent with its name on.
//
// DATA BOUNDARY: one student's response, in a Doc only this account can
// open, for the minutes the check takes; then Drive's trash. The log holds
// row numbers and counts.
// =============================================================================

const READING_COPY_TITLE = "CAS reading copy (deleted after the check)";
const READING_COPY_END = "[CONFIG_ID: reading copy]"; // 03's responseZoneBounds_ and Studio stop at "[CONFIG_ID:"

// The Doc with the student's work, where the feedback goes: the row's
// WorkDocID, or for a row that never had a copy the Doc its URL names.
function workDocIdOf_(row) {
  return String(row[FI.WORK_DOC_ID] || "").trim() || _fiDocIdFromUrl_(row[FI.STUDENT_DOC_URL]) ||
    String(row[FI.STUDENT_FILE_ID] || "").trim();
}

// Which of these FlowInput rows may go READY: those whose copy is written.
// With the name filter off (40b), all of them, reading the student's own Doc.
function readingCopiesFor_(fiSheet, rowNums, now) {
  if (!nameFilterOn_()) return rowNums;
  return rowNums.filter(function (n) {
    const row = fiSheet.getRange(n, 1, 1, FI_HEADERS.length).getValues()[0];
    try {
      _rcWrite_(fiSheet, n, row);
      return true;
    } catch (e) {
      const over = now.getTime() - _fiArmedAtMs_(row) > FI_REARM_AFTER_MS && !row[FI.FIRST_ANSWER]; // with a first answer, 37c holds that one
      Logger.log("[ReadingCopy] Row " + n + ": no copy to read, so nothing was sent; " + (over ? "given up on" : "tried again next run") + ". " + e.message);
      if (over) {
        fiSheet.getRange(n, FI.READY_STATUS + 1).setValue(FI_NO_ANSWER_STATUS);
        _fiScrubEarlierParts_(fiSheet, n, row[FI.PROMPT_TEXT]);
      }
      return false;
    }
  });
}

// Writes the row's copy. The row names it before it holds any work, so a run
// that stops in between leaves no copy the row doesn't know about.
function _rcWrite_(fiSheet, rowNum, row) {
  const workId = workDocIdOf_(row), named = _fiDocIdFromUrl_(row[FI.STUDENT_DOC_URL]);
  const text = neutralizeSystemText_(withoutNames_(_rcText_(workId), row[FI.STUDENT_EMAIL])).trim();
  let doc = null;
  if (named && named !== workId) {
    try { doc = DocumentApp.openById(named); } catch (e) { doc = null; } // gone: a new one
  }
  if (!doc) {
    doc = DocumentApp.create(READING_COPY_TITLE);
    fiSheet.getRange(rowNum, FI.WORK_DOC_ID + 1).setValue(workId);
    fiSheet.getRange(rowNum, FI.STUDENT_DOC_URL + 1).setValue(_rcUrl_(doc.getId()));
  }
  doc.getBody().setText([BRIDGE_RESPONSE_MARKER, text, READING_COPY_END].join("\n"));
  doc.saveAndClose();
}

function _rcUrl_(docId) { return "https://docs.google.com/document/d/" + docId + "/edit"; }

// The response in a work Doc as plain text: a list item keeps a dash, a table
// row is one line, and pictures, which a copy can't carry, are counted.
function _rcText_(docId) {
  const body = DocumentApp.openById(docId).getBody(), T = DocumentApp.ElementType, lines = [];
  for (let i = 0; i < body.getNumChildren(); i++) {
    const el = body.getChild(i), type = el.getType();
    if (type === T.TABLE) {
      for (let r = 0; r < el.getNumRows(); r++) {
        const row = el.getRow(r), cells = [];
        for (let c = 0; c < row.getNumCells(); c++) cells.push(row.getCell(c).getText().trim().replace(/\s*\n\s*/g, " / "));
        lines.push(cells.join(" | "));
      }
    } else if (typeof el.getText === "function") {
      lines.push((type === T.LIST_ITEM ? "- " : "") + el.getText());
    }
  }
  const full = lines.join("\n"), zone = responseZoneBounds_(full), pictures = body.getImages().length;
  return (zone ? full.substring(zone.from, zone.to) : full) +
    (pictures ? "\n[The document also has " + pictures + (pictures === 1 ? " picture, which isn't" : " pictures, which aren't") + " shown here.]" : "");
}

// Trashes the copy of every row that has ended and names the student's Doc
// again. Returns how many. Only a Doc with the copy's own title is trashed.
const READING_COPY_IN_USE = ["", "READY", "EVALUATED"];
function trashReadingCopies_(fiSheet) {
  const n = fiSheet ? fiSheet.getLastRow() - 1 : 0;
  if (n < 1) return 0;
  const col = function (c) { return fiSheet.getRange(2, c + 1, n, 1).getValues(); };
  const work = col(FI.WORK_DOC_ID);
  if (!work.some(function (r) { return String(r[0] || "").trim(); })) return 0;
  const urls = col(FI.STUDENT_DOC_URL), status = col(FI.READY_STATUS);
  let done = 0;
  work.forEach(function (r, i) {
    const workId = String(r[0] || "").trim(), copyId = _fiDocIdFromUrl_(urls[i][0]);
    if (!workId || !copyId || copyId === workId || READING_COPY_IN_USE.indexOf(String(status[i][0] || "").trim()) !== -1) return;
    try {
      const file = DriveApp.getFileById(copyId);
      if (file.getName() !== READING_COPY_TITLE) return;
      file.setTrashed(true);
      fiSheet.getRange(i + 2, FI.STUDENT_DOC_URL + 1).setValue(_rcUrl_(workId));
      done++;
    } catch (e) {
      Logger.log("[ReadingCopy] Row " + (i + 2) + "'s copy wasn't trashed; tried again overnight. " + e.message);
    }
  });
  if (done) Logger.log("[ReadingCopy] Trashed " + done + " reading cop" + (done === 1 ? "y" : "ies") + ".");
  return done;
}

function trashReadingCopiesDaily_() {
  const cfg = getConfig_();
  return trashReadingCopies_(SpreadsheetApp.openById(cfg.ledgerSsId).getSheetByName(cfg.tabs.flowInput || TABS.flowInput));
}

// What is wrong with a built row's copy, for the canary (35): "" when the row
// names a copy of `workDocId` with a neutral title and no header or name.
function readingCopyProblem_(row, workDocId, studentName) {
  const copyId = _fiDocIdFromUrl_(row[FI.STUDENT_DOC_URL]);
  if (!nameFilterOn_()) return copyId === workDocId ? "" : "the name filter is off, but StudentDocURL isn't the student's Doc";
  if (workDocIdOf_(row) !== workDocId) return "WorkDocID isn't the student's Doc";
  if (!copyId || copyId === workDocId) return "StudentDocURL still names the student's own Doc";
  const doc = DocumentApp.openById(copyId), text = doc.getBody().getText();
  if (DriveApp.getFileById(copyId).getName() !== READING_COPY_TITLE || doc.getHeader()) return "the copy has another title, or a header";
  if (text.indexOf(BRIDGE_RESPONSE_MARKER) === -1 || text.indexOf(READING_COPY_END) === -1) return "the copy is missing a marker";
  return text.indexOf(studentName) === -1 ? "" : "the copy names the student";
}
