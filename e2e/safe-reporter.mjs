// Live test errors may contain filled values or request headers. Do not serialize
// Playwright errors, steps, stdout, attachments, or session state into a report.
export default class SafeReporter {
  onTestEnd(test, result) {
    console.log(`[live] ${test.title}: ${result.status}`);
    if (result.status !== 'passed') console.log('Live failed. Inspect the local UI and known operation IDs in the trusted environment; do not enable trace with credentials.');
  }
  onError() { console.log('[live] Runner failed; sensitive error detail suppressed.'); }
  onEnd(result) { console.log(`[live] Result: ${result.status}`); }
}
