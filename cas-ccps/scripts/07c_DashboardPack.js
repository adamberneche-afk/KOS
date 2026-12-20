// =============================================================================
// FILE: 07c_DashboardPack.js
// PROJECT: Teacher Dashboard (standalone web app, with 07)
// PURPOSE: The roster the dashboard opens with, sent compressed. A row per
//          student per lesson made the answer megabytes as lessons were
//          rolled out, and google.script.run is slow to carry a large
//          object. getDashboardDataPacked sends the same answer as
//          getDashboardData, as gzipped JSON in base64; the page's reader
//          (07c_DashboardPackScript.html, in the page's script) turns it back into that object,
//          and asks getDashboardData itself in a browser that can't.
// DATA:    the same as getDashboardData, owner-guarded there. The log line
//          holds counts and timings only.
// =============================================================================

function getDashboardDataPacked(termFilter) {
  // Anyone else gets getDashboardData's own refusal (logged there), unpacked.
  if (!_isAuthorizedTeacher_(getConfig_())) return getDashboardData(termFilter);
  const startedMs = Date.now();
  const data = getDashboardData(termFilter);
  if (!data || data.error) return data;
  const builtMs = Date.now() - startedMs;
  const json = JSON.stringify(data);
  const packed = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(json, "application/json")).getBytes());
  Logger.log("[S07] page data: " + builtMs + " ms to build, " + (Date.now() - startedMs - builtMs) + " ms to pack, " +
    (data.students || []).length + " rows, " + json.length + " characters sent as " + packed.length);
  return { packed: packed };
}

// A page script file's code without its <script> tags, for the page's main
// script (07's buildDashboardHtml_): the roster's reader, where loadData calls
// it, and the lesson editor's paste (65d).
function pageScriptJs_(file) {
  const html = renderPageTemplate_(file, {}).trim();
  const open = "<script>", close = "</script>";
  if (!html.startsWith(open) || !html.endsWith(close)) throw new Error(file + " must be one <script> block");
  return "\n" + html.slice(open.length, html.length - close.length) + "\n";
}
