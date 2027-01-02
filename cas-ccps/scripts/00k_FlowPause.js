// =============================================================================
// FILE: 00k_FlowPause.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger), the Teacher
//           Dashboard and the Student Dashboard: each project that starts,
//           watches or shows an AI flow's work.
// TRIGGERS: none: helpers.
//
// PURPOSE: The pause switch per flow: whether a flow is paused, the paused flows in words, and the line a student sees while feedback is paused.
//
// GUARDRAIL: flow-pause
// One switch per flow, FLOW_<n>_PAUSED: "all" pauses it; blank or "off"
// runs it. It is a row of the Ledger's _CONFIG tab or a Script Property of
// the same name (00's SHARED_CONFIG_KEYS), so 88 logs each change. While a
// flow is paused nothing new is sent to it, work already sent is harvested
// as usual, and nothing waiting is failed or timed out: it goes once the
// switch is cleared.
//   2  feedback: the turnstile (06) releases no submission; they wait at
//      PENDING_INFERENCE and the student's card says FLOW_PAUSED_STUDENT_LINE.
//   3  warm-ups: 41 writes no Flow 3 input; the morning check (86) gives
//      the teacher's own warm-up at 6:15, as when Studio doesn't answer.
//   4  warm-up scoring: 41 writes no Flow 4 input; answers wait at
//      PENDING_EVAL, and the watchdog (34) doesn't time them out.
//   6  turn-in check: 72 writes no input; answers wait at PENDING_CHECK,
//      and the teacher can still give a code.
// Only "all" pauses. A course list (the pivot flags' form) is not a pause;
// the morning notice and the 🛡 Guardrails view say so.
//
// DATA BOUNDARY: settings only.
// =============================================================================

const FLOW_PAUSE_FLOWS = [
  { flow: 2, name: "Flow 2, feedback on submitted work" },
  { flow: 3, name: "Flow 3, the warm-up written for each student" },
  { flow: 4, name: "Flow 4, warm-up scoring" },
  { flow: 6, name: "Flow 6, the turn-in answer check" },
];
const FLOW_PAUSED_STUDENT_LINE = "AI feedback is paused; your teacher will look at your work.";
// The student's line while Flow 6 or Flow 4 is paused (the operator, 12-13),
// in place of "Checking your answer…" and "Being checked".
const FLOW_PAUSED_TURN_IN_LINE = "Turn-in checks are paused; your teacher can give you a code.";
const FLOW_PAUSED_WARMUP_LINE = "Warm-up scoring is paused; your answer is saved.";

function flowPauseKey_(n) { return "FLOW_" + n + "_PAUSED"; }

// { 2: "all", 3: "", ... }: each switch's value as set, read once.
function flowPauseValues_() {
  let values = {};
  try { values = _resolveConfigValues_().values; } catch (e) { values = {}; } // unconfigured: nothing paused
  const out = {};
  FLOW_PAUSE_FLOWS.forEach(function (f) {
    const raw = values[flowPauseKey_(f.flow)];
    out[f.flow] = String(raw === undefined || raw === null ? "" : raw).trim();
  });
  return out;
}

function _flowPauseOn_(raw) { return _pivotValueOn_(raw, ""); }

function flowPaused_(n) { return _flowPauseOn_(flowPauseValues_()[n]); }

// [{ flow, name }] for each paused flow.
function pausedFlows_(values) {
  const v = values || flowPauseValues_();
  return FLOW_PAUSE_FLOWS.filter(function (f) { return _flowPauseOn_(v[f.flow]); });
}

// The morning notice's lines: what is paused, and any switch set to a value
// that doesn't pause. [] when every flow runs as usual.
function flowPauseLines_(values) {
  const v = values || flowPauseValues_();
  const lines = [];
  const paused = pausedFlows_(v);
  if (paused.length) {
    lines.push("Paused on purpose: " + paused.map(function (f) { return f.name; }).join("; ") +
      ". Nothing new goes to " + (paused.length === 1 ? "it" : "them") + "; waiting work goes once " +
      paused.map(function (f) { return flowPauseKey_(f.flow); }).join(", ") + " is cleared.");
  }
  FLOW_PAUSE_FLOWS.forEach(function (f) {
    const raw = v[f.flow];
    if (raw && raw.toLowerCase() !== "off" && !_flowPauseOn_(raw)) {
      lines.push(flowPauseKey_(f.flow) + " is \"" + raw + "\": only \"all\" pauses a flow, so " + f.name.split(",")[0] + " is running.");
    }
  });
  return lines;
}

// " (Flow n is paused: FLOW_n_PAUSED)" for a health line about work that
// waits on purpose, or "".
function flowPauseNote_(n, values) {
  const v = values || flowPauseValues_();
  return _flowPauseOn_(v[n]) ? " (Flow " + n + " is paused: " + flowPauseKey_(n) + ")" : "";
}

// The line under a student's waiting card while feedback is paused, or "".
function flowPausedStudentNote_() { return flowPaused_(2) ? FLOW_PAUSED_STUDENT_LINE : ""; }

// flowPaused_, read once an execution: for a page that asks per row.
let _flowPauseOnce_ = null;
function flowPausedOnce_(n) {
  if (!_flowPauseOnce_) _flowPauseOnce_ = flowPauseValues_();
  return _flowPauseOn_(_flowPauseOnce_[n]);
}
