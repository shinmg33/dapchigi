/* Backward-compatible study statistics; retries do not delete completed work. */
(function(root) {
  const count = n => Number.isSafeInteger(n) && n >= 0 ? n : 0;
  const wrongCount = record => record ? Math.max(count(record.wrongCount), record.ok === false ? 1 : 0) : 0;
  const attemptCount = record => record ? Math.max(1, count(record.attempts), wrongCount(record)) : 0;
  const afterAttempt = (record, picked, ok, self = false, at = Date.now()) => ({
    picked: [...picked], ok: Boolean(ok), ...(self ? {self: true} : {}),
    ...(record?.excludeWrong && ok ? {excludeWrong:true} : {}),
    attempts: attemptCount(record) + 1, wrongCount: wrongCount(record) + (ok ? 0 : 1), lastAttemptAt: at,
  });
  // Changing the notebook choice corrects only this attempt. Reopening a
  // question to try again starts a new attempt and preserves earlier misses.
  function afterSelfReview(record, picked, include, editing = false, at = Date.now()) {
    const result = editing && record?.self
      ? {...record, ok:!include, attempts:attemptCount(record),
          wrongCount:wrongCount(record) - Number(record.ok === false) + Number(include)}
      : afterAttempt(record, picked, !include, true, at);
    if (include) delete result.excludeWrong;
    else result.excludeWrong = true;
    return result;
  }
  const isSaved = (manual, note, aiNote) => manual === true || Boolean(String(note || '').trim()) || Boolean(String(aiNote || '').trim());
  const inWrongReview = (record, twice = false) => Boolean(record && !record.excludeWrong && (twice ? wrongCount(record) >= 2 : record.ok === false));
  const completion = (items, records = {}) => {
    const solved = items.filter(item => Boolean(records[item.no])).length;
    return {solved, total: items.length, percent: items.length ? solved / items.length * 100 : 0};
  };
  const api = {wrongCount, attemptCount, afterAttempt, afterSelfReview, isSaved, inWrongReview, completion};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DapchigiStudy = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
