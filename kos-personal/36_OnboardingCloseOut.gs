// =============================================================================
// FILE: 36_OnboardingCloseOut.gs
// TRIGGERS: none (editor functions; the primer calls the line).
//
// PURPOSE: The 21-day onboarding's close-out and its one line: "Onboarding Day N of 21" while it runs, the close-out announced once by the primer, then "Onboarding: closed <date>" (L18, 4A).
//
// DATA BOUNDARY: Script Properties (the day, the close date, the announced
// date) and ONBOARDING_TRACKER through 5's _logOnboardingDay; no session text.
// =============================================================================

/**
 * The one onboarding line the primer, the session context block and the
 * KOS Project read: "Onboarding Day N of 21" while it runs, and once
 * closeOutOnboarding() has run the compact "Onboarding: closed <date>"
 * (L18, 4A). Before the close-out the counter stops at the cap and stays
 * there, which said nothing about whether onboarding had finished.
 */
function _onboardingStatusLine_(props) {
  const closed = props.getProperty(CFG.PROP.ONBOARDING_CLOSED);
  if (closed) return 'Onboarding: closed ' + closed;
  return 'Onboarding Day ' + (props.getProperty(CFG.PROP.ONBOARDING_DAY) || '0') +
    ' of ' + CFG.ONBOARDING_DAYS;
}

/**
 * The primer's line (L18, 4A): the first primer after the close-out marks
 * the occasion once; every later one has the compact line. { line,
 * announce }: announce is true when this primer is the one that announces,
 * and the caller records it (_onboardingAnnounced_) once the primer is
 * written, so a failed run announces again the next day.
 */
function _onboardingPrimerLine_(props) {
  const closed = props.getProperty(CFG.PROP.ONBOARDING_CLOSED);
  if (!closed || props.getProperty(CFG.PROP.ONBOARDING_ANNOUNCED)) return { line: _onboardingStatusLine_(props), announce: false };
  return { line: 'Onboarding: closed ' + closed + '. All ' + CFG.ONBOARDING_DAYS + ' days are done: the RTP has its ' +
    'baseline, and from tomorrow this is one short line.', announce: true };
}

function _onboardingAnnounced_(props, dateStr) {
  props.setProperty(CFG.PROP.ONBOARDING_ANNOUNCED, dateStr);
}

/**
 * Show-then-confirm close-out of the 21-day onboarding. The preview
 * changes nothing; closeOutOnboarding() records the close date, writes an
 * ONBOARDING_CLOSED row in ONBOARDING_TRACKER, and from then on the
 * primer has no onboarding line. Refuses while the engine
 * is cold or before the counter reaches CFG.ONBOARDING_DAYS. Safe to
 * re-run: a second call reports the existing close date and writes
 * nothing. Re-arming the engine (either onboarding path) clears it.
 */
function previewOnboardingCloseOut() { return runRecorded_("previewOnboardingCloseOut", previewOnboardingCloseOutRecorded_, this, arguments); }
function previewOnboardingCloseOutRecorded_() {
  return _onboardingCloseOut_(false);
}

function closeOutOnboarding() {
  return _onboardingCloseOut_(true);
}

function _onboardingCloseOut_(apply) {
  const props = PropertiesService.getScriptProperties();
  const day = parseInt(props.getProperty(CFG.PROP.ONBOARDING_DAY) || '0', 10);
  const start = props.getProperty(CFG.PROP.ONBOARDING_START) || '';
  const closed = props.getProperty(CFG.PROP.ONBOARDING_CLOSED) || '';
  let result;
  if (closed) {
    result = { ok: true, changed: false, message: 'Onboarding was already closed on ' + closed + '.' };
  } else if (props.getProperty(CFG.PROP.THESIS_VERIFIED) !== 'true') {
    result = { ok: false, changed: false, message: 'The engine is not armed, so there is no onboarding to close.' };
  } else if (day < CFG.ONBOARDING_DAYS) {
    result = { ok: false, changed: false, message: 'Onboarding is on day ' + day + ' of ' +
      CFG.ONBOARDING_DAYS + '; it can be closed once it reaches day ' + CFG.ONBOARDING_DAYS + '.' };
  } else {
    const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
    const note = 'Day ' + day + ' of ' + CFG.ONBOARDING_DAYS + (start ? '; started ' + start.slice(0, 10) : '');
    if (apply) {
      props.setProperty(CFG.PROP.ONBOARDING_CLOSED, today);
      _logOnboardingDay(day, 'ONBOARDING_CLOSED', note);
      result = { ok: true, changed: true, message: 'Onboarding closed on ' + today + ' (' + note + ').' };
    } else {
      result = { ok: true, changed: false, message: 'PREVIEW: onboarding would be closed today, ' + today +
        ' (' + note + '). Run closeOutOnboarding() to close it.' };
    }
  }
  console.log('[OnboardingCloseOut] ' + result.message);
  return result;
}
