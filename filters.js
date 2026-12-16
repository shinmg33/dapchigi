(function (root) {
  "use strict";
  // Unknown years participate only when there is no year restriction.
  function yearMatch(year, selectedYear, mode) {
    if (selectedYear === "" || selectedYear == null) return true;
    const cutoff = Number(selectedYear);
    if (!Number.isInteger(cutoff) || !Number.isInteger(year)) return false;
    return mode === "exact" ? year === cutoff : year >= cutoff;
  }
  const papers = item => (item.examTags || []).concat(item.otherPapers || []);
  function matchesYear(item, selectedYear, mode = "since", grade = "", primaryGrade = "") {
    // Match both fields on the same paper, never combine a year with another paper's grade.
    const primaryTagged = item.examTags?.some(t=>t.year===item.year && t.grade);
    return ((!grade || (!primaryTagged && primaryGrade === grade)) && yearMatch(item.year, selectedYear, mode)) ||
      papers(item).some(p => (!grade || p.grade === grade) && yearMatch(p.year, selectedYear, mode));
  }
  const yearsOf = item => [item.year, ...papers(item).map(p => p.year)].filter(Number.isInteger);
  // Keep topic order, but put unnumbered entries at the end of their exam year.
  function placeUnnumbered(items, isUnknown = q=>q.unnumbered, yearOf = q=>q.year) {
    const pending = new Map(), last = new Map(), sorted = [];
    for (const q of items) {
      const key=yearOf(q);
      if (isUnknown(q)) {
        if (!pending.has(key)) pending.set(key, []);
        pending.get(key).push(q);
      } else last.set(key, q);
    }
    for (const q of items) {
      if (isUnknown(q)) continue;
      const key=yearOf(q);
      sorted.push(q);
      if (last.get(key) === q && pending.has(key)) {
        sorted.push(...pending.get(key));
        pending.delete(key);
      }
    }
    for (const rest of pending.values()) sorted.push(...rest);
    return sorted;
  }
  const api = { matchesYear, yearsOf, papers, placeUnnumbered };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.DapchigiFilters = api;
})(typeof window !== "undefined" ? window : globalThis);
