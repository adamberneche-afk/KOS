'use strict';
// Makes a FakeSheet (gas-sandbox.js) read what it is given as Sheets does,
// for competency IDs: the plain mock keeps "8177-5" as written, so a writer
// that forgets setNumberFormat("@") passes there and fails live.

// "8177-5" becomes a date unless its cell is already plain text ("@"), a
// format that stays with its row when rows above are deleted.
function likeSheets(sheet) {
  const text = []; // text[row][col], 1-based
  const read = (v, r, c) => {
    const m = typeof v === 'string' && !(text[r] || [])[c] && /^(\d{4})-(\d{1,2})$/.exec(v);
    return m && +m[2] >= 1 && +m[2] <= 12 ? new Date(+m[1], +m[2] - 1, 1) : v;
  };
  const add = sheet.appendRow.bind(sheet), get = sheet.getRange.bind(sheet), del = sheet.deleteRows.bind(sheet);
  sheet.appendRow = (row) => { const at = sheet.getLastRow() + 1; return add(row.map((v, i) => read(v, at, i + 1))); };
  sheet.getRange = (...a) => {
    const g = get(...a), many = g.setValues.bind(g), one = g.setValue.bind(g);
    g.setNumberFormat = (f) => {
      for (let r = g.row; r < g.row + g.numRows; r++) for (let c = g.col; c < g.col + g.numCols; c++) (text[r] = text[r] || [])[c] = f === '@';
      return g;
    };
    g.setValues = (rows) => many(rows.map((row, i) => row.map((v, j) => read(v, g.row + i, g.col + j))));
    g.setValue = (v) => one(read(v, g.row, g.col));
    return g;
  };
  sheet.deleteRows = (at, n) => { for (let r = 0; r < at; r++) if (!(r in text)) text[r] = undefined; text.splice(at, n); return del(at, n); };
  return sheet;
}

module.exports = { likeSheets };
