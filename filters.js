(function (root) {
  "use strict";
  // Unknown years participate only when there is no year restriction.
  function matchesYear(item, selectedYear, mode = "since") {
    if (selectedYear === "" || selectedYear == null) return true;
    const cutoff = Number(selectedYear);
    const year = item.year;
    if (!Number.isInteger(cutoff) || !Number.isInteger(year)) return false;
    return mode === "exact" ? year === cutoff : year >= cutoff;
  }
  const api = { matchesYear };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.DapchigiFilters = api;
})(typeof window !== "undefined" ? window : globalThis);
