// =============================================================================
// FILE: 93b_GuardrailsList.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger), with 93.
// TRIGGERS: none: data only.
//
// PURPOSE: The list of CAS's guardrails, in words a teacher or a division reviewer can read: what each does, what it protects against, its settings and their defaults, and who changes them where.
//
// One row per guardrail. The code that enforces one carries a
// "GUARDRAIL: <id>" comment, and a test fails when a marker has no row here,
// or a row has no marker. A setting is a Script Property (changed in the
// Central Ledger's Project Settings, and logged by 88), a switch (a _CONFIG
// row or a Script Property: 00k's pause, 37c's QUOTE_CHECK, 40b's AI_NAME_FILTER) or a value in the
// code (changed only by a code change and a push), in the row's `code` file
// unless the setting names its own `file`. `default` is the value
// the code uses when nothing is set; for a code setting a test holds it equal
// to the code's own value, so this list can't drift from what runs.
//
// DATA BOUNDARY: setting names and plain-language text only. A property
// listed here is a threshold, never a secret: 93 shows its value.
// =============================================================================

const GUARDRAILS = [
  {
    id: "system-text-screen",
    name: "The submit-time screen",
    does: "Before a student's words reach the AI, finds text only CAS itself should write (a feedback stamp, a prompt marker), including look-alike and split-up spellings, and replaces it.",
    protects: "A student pasting text the AI would read as instructions from CAS, such as a copied feedback block.",
    code: "00f_SystemTextScreen.js",
    settings: [
      { label: "System-text patterns screened", kind: "code", name: "SYSTEM_TEXT_PATTERNS", unit: "patterns", default: 9 },
    ],
  },
  {
    id: "warmup-shape-gate",
    name: "The warm-up shape gate",
    does: "Refuses a generated warm-up that is not a few sentences to the student (the prompt echoed back, a description of it, a list, a competency code, or no question) and sends the teacher's own warm-up instead.",
    protects: "A student being shown the AI's instructions, or text that is not a warm-up, in place of one.",
    code: "41_WarmUpFlowBridge.js",
    settings: [
      { label: "Longest warm-up", kind: "code", name: "WFB_WARMUP_MAX_CHARS", unit: "characters", default: 900 },
      { label: "Prompt phrases that refuse a warm-up", kind: "code", name: "WFB_WARMUP_PROMPT_MARKERS", unit: "phrases", default: 9 },
      { label: "Phrases that mark a summary of the instructions", kind: "code", name: "WFB_WARMUP_SUMMARY_MARKERS", unit: "phrases", default: 6 },
      { label: "Phrases that mark the whole prompt returned", kind: "code", name: "WFB_WARMUP_PROMPT_ECHO", unit: "phrases", default: 4 },
    ],
  },
  {
    id: "low-agreement-hold",
    name: "The low-agreement hold",
    does: "When re-grading the same work gives different results too often, holds each new piece of feedback for the teacher to read and release, instead of posting it.",
    protects: "Students receiving feedback from an evaluator that is not grading consistently.",
    code: "39g_HeldFeedback.js",
    settings: [
      { label: "Agreement below which feedback is held", kind: "property", name: "CONSISTENCY_MIN_AGREEMENT", unit: "of competencies and task requirements agreeing", default: 0.8 },
      { label: "Competencies and task requirements compared before a version of the AI can start or lift the hold", kind: "code", name: "CP_MIN_COMPARED", unit: "competencies and task requirements", default: 20, file: "39e_ConsistencyProbe.js" },
    ],
  },
  {
    id: "quote-check",
    name: "The quote check",
    does: "Before feedback reaches a student, looks for the words it quotes as theirs in the student's own work. If any aren't there, the AI is asked once more; if it happens again, or no second answer can be used before the submission's 12 minutes are up, the feedback waits for the teacher, with those quotes listed.",
    protects: "A student being told they wrote something they didn't, because the AI made up a quote.",
    code: "37c_QuoteCheck.js",
    settings: [
      { label: "The check on or off", kind: "switch", name: "QUOTE_CHECK", unit: "", default: "on" },
      { label: "Shortest quote checked", kind: "code", name: "QC_MIN_WORDS", unit: "words", default: 4 },
      { label: "Share of a quote's words that must be in the work, in order", kind: "code", name: "QC_MATCH", unit: "of the words", default: 0.75 },
    ],
  },
  {
    id: "name-filter",
    name: "The name filter",
    does: "Before an AI step reads what a student wrote, takes out their name, classmates' and the teacher's names, email addresses, phone numbers and student numbers, and puts a tag like \"[name removed]\" in their place. For feedback, the AI reads a copy of the work that leaves out the document's title and header, which name the student. The student's own document isn't changed.",
    protects: "A student being identified to an AI tool, which the division's rules for AI tools don't allow.",
    code: "40b_NameFilter.js",
    settings: [
      { label: "The filter on or off", kind: "switch", name: "AI_NAME_FILTER", unit: "", default: "on" },
    ],
  },
  {
    id: "flow-pause",
    name: "The pause switch per flow",
    does: "Stops one of CAS's AI steps (feedback, warm-ups, warm-up scoring or the turn-in check) from being sent anything new, without losing work: what was already sent still comes back, and what waits goes once the step is turned back on. While feedback is paused, a student's waiting card says \"AI feedback is paused; your teacher will look at your work.\" While warm-ups are paused, students get the teacher's own warm-up.",
    protects: "An AI step that is misbehaving, or that the division wants stopped, going on while someone decides what to do.",
    code: "00k_FlowPause.js",
    // One per flow in 00k's FLOW_PAUSE_FLOWS, and the line above is 00k's
    // FLOW_PAUSED_STUDENT_LINE (a test holds both equal).
    settings: [
      { label: "Flow 2, feedback on submitted work", kind: "switch", name: "FLOW_2_PAUSED", unit: "", default: "running" },
      { label: "Flow 3, the warm-up written for each student", kind: "switch", name: "FLOW_3_PAUSED", unit: "", default: "running" },
      { label: "Flow 4, warm-up scoring", kind: "switch", name: "FLOW_4_PAUSED", unit: "", default: "running" },
      { label: "Flow 6, the turn-in answer check", kind: "switch", name: "FLOW_6_PAUSED", unit: "", default: "running" },
    ],
  },
];
