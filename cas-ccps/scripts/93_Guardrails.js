// =============================================================================
// FILE: 93_Guardrails.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none. ⚙️ Admin Controls › 🛡 Guardrails runs showGuardrails().
//
// PURPOSE: A read-only view of CAS's guardrails (93b's list) for a teacher or a division reviewer: each one's name, what it does and protects against, each setting's current value and default, who changes it and where, and its last logged change.
//
// Values are read live when the view opens: a Script Property from the
// Ledger's properties, a switch (00k's pause) from _CONFIG or a property as
// the code reads it, a code setting from the code that runs. The last
// change comes from ConfigChangeLog (88), which sees a property change at its
// next check, up to 6 hours late; a code setting changes only with a push,
// and its history is in cas-ccps/HISTORY.md. Editing stays where it is: the
// view links to Project Settings and never writes a setting.
//
// DATA BOUNDARY: reads 93b's settings and ConfigChangeLog's When, Source,
// Key, Change and By; writes nothing. No student data.
// =============================================================================

const GR_PROPERTY_SOURCE = "Script property"; // 88's CCL_SOURCES.prop
const GR_CONFIG_SOURCE = "_CONFIG"; // 88's CCL_SOURCES.config
const GR_CODE_HISTORY = "a code change and a push; see cas-ccps/HISTORY.md";

// A code setting's value as the running code has it: a number, or a list's length.
function _grCodeValue_(name) {
  switch (name) {
    case "SYSTEM_TEXT_PATTERNS": return SYSTEM_TEXT_PATTERNS.length;
    case "WFB_WARMUP_MAX_CHARS": return WFB_WARMUP_MAX_CHARS;
    case "WFB_WARMUP_PROMPT_MARKERS": return WFB_WARMUP_PROMPT_MARKERS.length;
    case "WFB_WARMUP_SUMMARY_MARKERS": return WFB_WARMUP_SUMMARY_MARKERS.length;
    case "WFB_WARMUP_PROMPT_ECHO": return WFB_WARMUP_PROMPT_ECHO.length;
    case "CP_MIN_COMPARED": return CP_MIN_COMPARED;
    default: throw new Error("No reader for the code setting " + name + " (93's _grCodeValue_)");
  }
}

// A property setting's value in force, by the rule the code that reads it uses.
function _grPropertyValue_(name) {
  switch (name) {
    case "CONSISTENCY_MIN_AGREEMENT": return consistencyThreshold_();
    default: throw new Error("No reader for the property " + name + " (93's _grPropertyValue_)");
  }
}

// { key: { at, change, by } }: the newest ConfigChangeLog row per key from
// one source (a Script Property unless named).
function _grLastChanges_(ss, source) {
  const out = {};
  const sheet = ss && ss.getSheetByName(CCL_LOG_TAB);
  if (!sheet || sheet.getLastRow() < 2) return out;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, CCL_LOG_HEADERS.length).getValues().forEach(function (r) {
    if (String(r[1] || "").trim() !== (source || GR_PROPERTY_SOURCE)) return;
    const key = String(r[2] || "").trim(), at = sheetTimestampMs_(r[0]);
    if (!key || isNaN(at) || (out[key] && out[key].at >= at)) return;
    out[key] = { at: at, change: String(r[3] || "").trim(), by: String(r[6] || "").trim() || CCL_NOT_RECORDED };
  });
  return out;
}

// The guardrails with each setting's live value: [{ id, name, does, protects,
// code, settings: [{ label, kind, name, unit, value, default, state, who, lastChange }] }].
function guardrailsReport_(ss, props, tz) {
  const changes = _grLastChanges_(ss);
  const configChanges = _grLastChanges_(ss, GR_CONFIG_SOURCE);
  const pause = flowPauseValues_();
  const day = function (ms) { return ymd_(new Date(ms), tz || "America/New_York"); };
  return GUARDRAILS.map(function (g) {
    return {
      id: g.id, name: g.name, does: g.does, protects: g.protects, code: g.code,
      settings: g.settings.map(function (s) {
        const out = { label: s.label, kind: s.kind, name: s.name, unit: s.unit, default: s.default };
        if (s.kind === "code") {
          out.value = _grCodeValue_(s.name);
          out.state = "in the code";
          out.who = "A code change to " + (s.file || g.code) + ", pushed by the operator";
          out.lastChange = GR_CODE_HISTORY;
          return out;
        }
        if (s.kind === "switch") {
          const raw = pause[Number(s.name.replace(/\D/g, ""))] || "";
          out.value = _flowPauseOn_(raw) ? "paused" : "running";
          out.state = !raw ? "not set: running" : out.value === "paused" ? "set to \"all\""
            : "set to \"" + raw + "\", which doesn't pause: only \"all\" does";
          out.who = "The operator: the Central Ledger's _CONFIG tab (or a Script Property of the same name)";
          const c = [changes[s.name], configChanges[s.name]].filter(Boolean).sort(function (a, b) { return b.at - a.at; })[0];
          out.lastChange = c ? day(c.at) + ", " + c.change + " (" + c.by + ")" : "no change logged";
          return out;
        }
        const raw = props.getProperty(s.name);
        out.value = _grPropertyValue_(s.name);
        out.state = raw === null || raw === "" ? "not set: the default applies"
          : String(out.value) === String(parseFloat(raw)) ? "set" : "set to \"" + raw + "\", which isn't valid: the default applies";
        out.who = "The operator: the Central Ledger's Apps Script project, Project Settings › Script Properties";
        const c = changes[s.name];
        out.lastChange = c ? day(c.at) + ", " + c.change + " (" + c.by + ")" : "no change logged";
        return out;
      }),
    };
  });
}

// One line per setting, for the log (and for 10.2's card).
function guardrailsLines_(report) {
  const lines = [];
  report.forEach(function (g) {
    lines.push(g.name + ": " + g.does);
    g.settings.forEach(function (s) {
      lines.push("  " + s.label + ": " + s.value + (s.unit ? " " + s.unit : "") + " (default " + s.default + "; " + s.state +
        "). Changed by: " + s.who + ". Last change: " + s.lastChange + ".");
    });
  });
  return lines;
}

function _grHtml_(report, settingsUrl) {
  const h = _casHtml_;
  const rows = report.map(function (g) {
    const settings = g.settings.map(function (s) {
      const who = s.kind === "property" && settingsUrl
        ? h(s.who) + ' (<a href="' + h(settingsUrl) + '" target="_blank">open</a>)' : h(s.who);
      return "<tr><td>" + h(s.label) + "</td><td><b>" + h(s.value) + "</b> " + h(s.unit) + "<br><small>" + h(s.state) +
        "</small></td><td>" + h(s.default) + "</td><td>" + who + "</td><td>" + h(s.lastChange) + "</td></tr>";
    }).join("");
    return "<h3>" + h(g.name) + "</h3><p>" + h(g.does) + "<br><i>Protects against:</i> " + h(g.protects) + "</p>" +
      "<table><tr><th>Setting</th><th>Now</th><th>Default</th><th>Who changes it, where</th><th>Last change</th></tr>" +
      settings + "</table>";
  }).join("");
  return "<style>body{font-family:sans-serif;font-size:13px}table{border-collapse:collapse;width:100%}" +
    "td,th{border:1px solid #ccc;padding:4px;text-align:left;vertical-align:top}</style>" +
    "<p>Read-only. Values are read now; a property change is logged at the next check, up to 6 hours later.</p>" + rows;
}

// ⚙️ Admin Controls › 🛡 Guardrails.
function showGuardrails() {
  const ss = SpreadsheetApp.openById(getConfig_().ledgerSsId);
  const report = guardrailsReport_(ss, PropertiesService.getScriptProperties(), Session.getScriptTimeZone());
  guardrailsLines_(report).forEach(function (l) { Logger.log("[S93] " + l); });
  let url = "";
  try { url = "https://script.google.com/home/projects/" + ScriptApp.getScriptId() + "/settings"; } catch (e) { /* the view still opens, unlinked */ }
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(_grHtml_(report, url)).setWidth(900).setHeight(600), "Guardrails");
  return report;
}
