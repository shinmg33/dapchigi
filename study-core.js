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

  // The pager is one-based. Null slots are reading cards or links outside
  // this study set: keep their positions without writing a question record.
  function studyRange(slots, from, to) {
    if (!/^\d+$/.test(from) || !/^\d+$/.test(to)) return null;
    const first=Number(from), last=Number(to);
    if (first<1 || first>last || last>slots.length) return null;
    return slots.slice(first-1,last).filter(Boolean);
  }

  // One capture for the whole range, including untouched subjects. Retain
  // the previous attempt for undo without recording a fictional choice.
  function changeStudied(progress, items, at, restore=false) {
    const next={...progress};
    for(const q of items){
      const {sid,no}=q;
      if(next[sid]===progress[sid])next[sid]={...progress[sid]};
      const prior=next[sid][no];
      if(restore){
        if(prior?.studiedAt!==at)continue;
        if(prior.beforeStudied)next[sid][no]=prior.beforeStudied;
        else delete next[sid][no];
        continue;
      }
      const previous=prior?.studiedAt ? prior.beforeStudied : prior;
      const current=previous?.ok && (previous.gradingVersion||'')===(q.gradingVersion||'');
      const manual=!q.answer.length || !q.choices.length || q.stemMissing || q.adminCorrection?.answerMode==='ungraded';
      const result=current ? previous : afterAttempt(previous,[],true,manual,at);
      next[sid][no]={...result,gradingVersion:q.gradingVersion||'',excludeWrong:true,studiedAt:at,
        ...(previous ? {beforeStudied:previous} : {})};
    }
    return next;
  }
  function answerCount(q) {
    return q.acceptAny && q.answer.length && q.adminCorrection?.answerMode!=='replace' ? 1 : q.answer.length;
  }
  // A missing printed option keeps its slot. Never shift the following key.
  function blankChoice(item,n){
    return item.choices[n-1]==='(원문 공란)'&&!item.choiceMedia?.[n]&&!item.answer.includes(n);
  }
  function sharedPrompt(item,find){
    if(item.sharedCase||!Array.isArray(item.sourceGroup)||item.sourceGroup.length<2||!item.choices?.length)return null;
    const lead=['다음 중','이 환자에 대한 설명으로'].find(s=>item.stem.lastIndexOf(s)>=30);
    if(!lead)return null;
    const split=item.stem.lastIndexOf(lead);
    const common=item.stem.slice(0,split);
    if(!/[.?!]\s+$/.test(common))return null;
    const peers=item.sourceGroup.map(part=>find(part.no));
    if(!peers.some(q=>q?.no===item.no)||!peers.every(q=>q?.choices?.length&&
      q.stem?.startsWith(common+lead)&&q.sourceDocument===item.sourceDocument))return null;
    return {common,peers};
  }
  const api = {answerCount, blankChoice, sharedPrompt, studyRange, changeStudied, wrongCount, attemptCount, afterAttempt, afterSelfReview, isSaved, inWrongReview, completion};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DapchigiStudy = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
