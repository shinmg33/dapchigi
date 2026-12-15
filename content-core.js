(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SCHContentCore = api;
})(globalThis, () => {
  'use strict';
  const categories = ['정답', '해설', '문제·선지', '그림·표', '기타'];
  const statuses = {open:'접수', reviewing:'검토 중', resolved:'해결', dismissed:'검토 완료'};
  const key = (sid, no) => `${sid}~${no}`;
  const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,60}$/.test(value);
  function reference(url) {
    try { const u = new URL(url); return u.protocol === 'https:' && !u.username && !u.password && url.length <= 2000; }
    catch { return false; }
  }
  function normalize(draft, choiceCount) {
    const explanation = String(draft.explanation || '').trim();
    const reason = String(draft.reason || '').trim();
    const references = [...new Set((draft.references || []).map(x=>String(x).trim()).filter(Boolean))];
    const answerMode = draft.answerMode;
    const answers = answerMode === 'keep' ? [] : [...new Set(draft.answers || [])].sort((a,b)=>a-b);
    if (!explanation || explanation.length > 40000) throw new Error('정정 해설을 40,000자 이내로 입력해 주세요.');
    if (!reason || reason.length > 1000) throw new Error('정정 이유를 1,000자 이내로 입력해 주세요.');
    if (references.length > 5 || references.some(x=>!reference(x))) throw new Error('참고 링크는 https 주소로 최대 5개까지 입력해 주세요.');
    if (!['keep','replace'].includes(answerMode) || (answerMode === 'replace' && (!answers.length || answers.some(n=>!Number.isInteger(n) || n<1 || n>choiceCount || n>20)))) throw new Error('현재 보기에 해당하는 정답을 선택해 주세요.');
    return {explanation, reason, references, answerMode, answers};
  }
  async function basis(q) {
    const basis = [q.stem, q.choices, q.answer];
    if (q.sharedCase) basis.push(q.sharedCase);
    const bytes = new TextEncoder().encode(JSON.stringify(basis));
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), n=>n.toString(16).padStart(2,'0')).join('');
  }
  function valid(d, q, hash) {
    if (!d || d.sid !== q.sid || String(d.no) !== String(q.no) || d.basis !== hash || !Number.isSafeInteger(d.revision) || d.revision < 1 || typeof d.enabled !== 'boolean') return false;
    try { const clean = normalize(d, q.choices.length); return ['explanation','reason','references','answerMode','answers'].every(k=>JSON.stringify(clean[k]) === JSON.stringify(d[k])); }
    catch { return false; }
  }
  function effective(base, correction) {
    const active = correction?.enabled ? correction : null;
    const answer = active?.answerMode === 'replace' ? active.answers.slice() : base.answer.slice();
    const changed = JSON.stringify(answer.slice().sort((a,b)=>a-b)) !== JSON.stringify(base.answer.slice().sort((a,b)=>a-b));
    return {answer, gradingVersion:changed ? `admin-${active.basis}-${answer.join('-')}` : base.gradingVersion,
      manualReview:active?.answerMode === 'replace' ? false : base.manualReview,
      flag:active?.answerMode === 'replace' ? false : base.flag, adminCorrection:active};
  }
  return {key, validId, reference, normalize, basis, valid, effective, categories, statuses};
});
