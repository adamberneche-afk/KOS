// =============================================================================
// FILE: 32_DataQuality.gs
// TRIGGERS: none. getDataQuality() is called by the web app's page.
//
// PURPOSE: The web app's view of data quality: the daily primer's flags (6's _primerDataQuality_) on a "Needs you" item and a banner over Topic focus.
//
// One server call, run once per page load: the primer computes the flags
// for its own doc, and getVectorState() doesn't (the primer would compute
// them twice). Flags only, the same sentences the primer writes. The
// banner's markup and script are 32b_DataQualityBanner.html, placed by 7's
// doGet (dataQualityBanner).
//
// WHO CAN CALL: the web app, which only its owner can open (7's doGet).
// Reads only.
// =============================================================================

// { success, flagged, flags: [sentence] }, or { success: false, message }.
function getDataQuality() {
  try {
    const q = _primerDataQuality_({});
    return { success: true, flagged: q.flagged, flags: q.flags };
  } catch (e) {
    Logger.log('[DataQuality] not checked: ' + e.message);
    return { success: false, message: 'Data quality could not be checked.' };
  }
}

// The banner's markup and script, for 7's doGet.
function dataQualityBannerHtml_() {
  return HtmlService.createHtmlOutputFromFile('32b_DataQualityBanner').getContent();
}
