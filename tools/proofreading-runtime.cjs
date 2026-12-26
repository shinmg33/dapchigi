// This factory is embedded in proofreading.js for offline students and the review worker.
function createProofreader(records) {
  const explanationKeys = ['learnerExplanation', 'questionExplanation', 'recoveredExplanation', 'originalAnswerText'];
  function source(q, group) {
    if (group.field === 'stem') return q.stem;
    if (group.field === 'choice') return q.choices?.[group.index];
    const key = explanationKeys.find(key => q[key]);
    return key ? q[key].trim() : undefined;
  }
  function groupsFor(q) {
    if (q.adminCorrection) return [];
    const groups = records[q.sid + '~' + q.no] || [];
    return groups.filter(group => source(q, group) === group.source);
  }
  function display(q) {
    const groups = groupsFor(q);
    if (!groups.length) return q;
    const result = {...q};
    // A consumer that hashes the display copy must still use the published
    // question basis used by existing Firestore corrections.
    if (!result.importBasis && groups.some(group => group.field !== 'explanation')) {
      result.importBasis = [q.stem, q.choices, q.answer];
    }
    for (const group of groups) {
      let value = group.source;
      for (const [start, before, after] of [...group.edits].reverse()) {
        value = value.slice(0, start) + after + value.slice(start + before.length);
      }
      if (group.field === 'stem') result.stem = value;
      if (group.field === 'choice') {
        if (result.choices === q.choices) result.choices = [...q.choices];
        result.choices[group.index] = value;
      }
      if (group.field === 'explanation') result[explanationKeys.find(key => q[key])] = value;
    }
    return result;
  }
  // The renderer can split paragraphs and omit a repeated source header. Use
  // surrounding source text to identify a unique occurrence in those zones.
  function locate(shown, sourceText, start, before) {
    if (shown === sourceText) return start;
    let anchor = before;
    for (let radius = 0; radius <= 64; radius++) {
      const left = Math.max(0, start - radius);
      anchor = sourceText.slice(left, start + before.length + radius);
      const at = shown.indexOf(anchor);
      if (at < 0) break;
      if (shown.indexOf(anchor, at + 1) < 0 && sourceText.indexOf(anchor) === left &&
          sourceText.indexOf(anchor, left + 1) < 0) return at + start - left;
    }
    return -1;
  }
  function paintZone(zone, group, walker) {
    if (!zone) return;
    let shown = '', node;
    const nodes = [];
    const scan = walker(zone);
    while ((node = scan.nextNode())) {
      nodes.push({node, start: shown.length});
      shown += node.nodeValue;
    }
    const ranges = [];
    for (const [sourceStart, before, after] of group.edits) {
      const start = locate(shown, group.source, sourceStart, before);
      if (start < 0) continue;
      const segment = nodes.find(part => start >= part.start && start + before.length <= part.start + part.node.nodeValue.length);
      if (!segment || segment.node.parentElement?.closest('.sch-raw,.katex')) continue;
      ranges.push({start, before, after, segment});
    }
    ranges.sort((a, b) => a.start - b.start);
    for (const {start, before, after, segment} of [...ranges].reverse()) {
      const at = start - segment.start, value = segment.node.nodeValue;
      segment.node.nodeValue = value.slice(0, at) + after + value.slice(at + before.length);
    }
    zone.proofreadRanges = ranges.map(({start, before, after}) => [start, before.length, after.length]);
  }
  function paint(card, item, walker) {
    for (const group of groupsFor(item)) {
      let zone;
      if (group.field === 'stem') zone = card.querySelector('.stem-zone');
      if (group.field === 'choice') zone = card.querySelectorAll('.choices .choice-content [data-hl-zone]')[group.index];
      if (group.field === 'explanation') zone = card.querySelector('.explain .source-explanation[data-hl-zone]');
      paintZone(zone, group, walker);
    }
  }
  function offset(ranges, position, inverse) {
    let delta = 0;
    for (const [rawStart, original, corrected] of ranges || []) {
      const start = inverse ? rawStart + delta : rawStart;
      const from = inverse ? corrected : original, to = inverse ? original : corrected;
      if (position <= start) break;
      if (position < start + from) return (inverse ? rawStart : start + delta) + Math.round((position - start) * to / from);
      delta += corrected - original;
    }
    return position + (inverse ? -delta : delta);
  }
  return {source, display, paint, offset};
}
module.exports = createProofreader;
