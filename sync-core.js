/* Per-question field revisions. Deletions are tombstones so resets also sync. */
(function (root) {
  const Preferences = root.DapchigiPreferences || (typeof require === 'function' ? require('./preferences.js') : null);
  const KINDS = ['progress', 'notes', 'ainotes', 'highlights', 'bookmarks', 'preferences'];
  const key = (kind, sid, no) => [kind, sid, no].map(encodeURIComponent).join('~');
  const newer = (a, b) => !b || a.clock > b.clock || (a.clock === b.clock && a.op > b.op);
  const valid = r => r && KINDS.includes(r.kind) && typeof r.sid === 'string' && /^[a-z0-9_]+$/.test(r.sid)
    && typeof r.no === 'string' && /^[a-zA-Z0-9_-]+$/.test(r.no) && Number.isSafeInteger(r.clock)
    && r.clock >= 0 && typeof r.op === 'string' && typeof r.payload === 'string' && r.payload.length <= 150000
    && (r.kind !== 'preferences' || validPreference(r));
  function validPreference(r) {
    try { const value=JSON.parse(r.payload);return value===null
      ? (r.sid==='app'&&Preferences.FIELDS.includes(r.no))||(r.sid==='position'&&/^[a-z0-9_]{1,60}$/.test(r.no))
      : Preferences.valid(r.sid,r.no,value); } catch { return false; }
  }
  class Journal {
    constructor(state = {}, id = 'device', now = Date.now) {
      this.entries = state.entries || {};
      this.dirty = new Set(state.dirty || []);
      this.id = id;
      this.now = now;
      this.counter = 0;
    }
    capture(kind, maps, seed = false) {
      const wanted = new Map();
      for (const [sid, items] of Object.entries(maps)) {
        for (const [no, value] of Object.entries(items || {})) wanted.set(key(kind, sid, no), {sid, no, value});
      }
      for (const [id, record] of Object.entries(this.entries)) {
        if (record.kind === kind && !wanted.has(id)) wanted.set(id, {sid: record.sid, no: record.no, value: null});
      }
      for (const [id, {sid, no, value}] of wanted) {
        const payload = JSON.stringify(value);
        const prior = this.entries[id];
        if (prior?.payload === payload || (!prior && value === null)) continue;
        const record = {kind, sid, no, payload, clock: seed ? 0 : Math.max(this.now(), (prior?.clock || 0) + 1),
          op: `${this.id}-${++this.counter}-${Math.random().toString(36).slice(2)}`};
        if (!valid(record)) throw new Error('메모가 너무 큽니다. 15만 자 이하로 나누어 저장해 주세요.');
        this.entries[id] = record;
        this.dirty.add(id);
      }
    }
    merge(record) {
      if (!valid(record)) return false;
      try { JSON.parse(record.payload); } catch { return false; }
      const id = key(record.kind, record.sid, record.no);
      const prior = this.entries[id];
      if (!newer(record, prior) && !(prior?.clock === 0 && prior.op !== record.op)) return false;
      this.entries[id] = record;
      this.dirty.delete(id);
      return true;
    }
    acknowledge(id, op) {
      if (this.entries[id]?.op === op) this.dirty.delete(id);
    }
    maps() {
      const result = Object.fromEntries(KINDS.map(k => [k, {}]));
      for (const record of Object.values(this.entries)) {
        if (!valid(record)) continue;
        let value;
        try { value = JSON.parse(record.payload); } catch { continue; }
        if (value === null) continue;
        const subject = result[record.kind][record.sid] ??= {};
        subject[record.no] = value;
      }
      return result;
    }
    serialize() { return {entries: this.entries, dirty: [...this.dirty]}; }
  }
  const api = {Journal, key, newer, valid, KINDS};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DapchigiSyncCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
