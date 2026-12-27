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
  // The public study value stays compatible with older installations. Merge
  // metadata lives only inside the existing progress payload in the journal.
  const note = kind => kind==='notes'||kind==='ainotes';
  const version = r => String(r.clock).padStart(16,'0')+'.'+r.op;
  const readValue = r => r ? JSON.parse(r.payload) : null;
  const visible = r => {
    const value=readValue(r);
    if(r?.kind==='progress'&&value)delete value._attemptLog;
    return value;
  };
  const counted = v => v && Number.isSafeInteger(v.attempts)&&v.attempts>0&&typeof v.ok==='boolean';
  function epoch(r,v){
    if(!r)return '';
    if(v===null)return r.op.startsWith('reset:')?r.op.slice(6):version(r);
    return v._attemptLog?.epoch||'';
  }
  function track(record,prior,value){
    if(value===null){record.op='reset:'+version(record);return;}
    if(!counted(value)||!record.clock)return;
    const old=readValue(prior), count=old?Math.max(1,old.attempts||0,old.wrongCount||0):0;
    const wrong=old?Math.max(Number(old.ok===false),old.wrongCount||0):0;
    const id=version(record), added=value.attempts===count+1;
    // Unversioned totals are a shared baseline. Imports that replace totals
    // begin a new generation instead of adding the imported history again.
    const replace=!added&&(count!==value.attempts||
      value.wrongCount!==wrong-Number(old?.ok===false)+Number(!value.ok));
    const log=!replace&&old?._attemptLog||{
      epoch:replace&&prior?id:epoch(prior,old), count:replace?value.attempts-1:Math.max(0,count-1),
      wrong:replace?value.wrongCount-Number(!value.ok):wrong-Number(old?.ok===false),
      current:'base', events:count&&!replace?{base:Number(old.ok===false)}:{}
    };
    if(added)log.current=id;
    const miss=Number(!value.ok);
    if(added||replace)log.events[log.current]=miss;
    else if(value.ok!==old.ok)log.events[log.current]=[id,miss];
    log.latest=id;
    record.payload=JSON.stringify({...value,_attemptLog:log});
  }
  function combined(a,b){
    const x=readValue(a),y=readValue(b),ex=epoch(a,x),ey=epoch(b,y);
    if(ex!==ey)return ex>ey?a.payload:b.payload;
    if(!x||!y)return x?a.payload:b.payload;
    const p=x._attemptLog,q=y._attemptLog;
    if(!p||!q||p.count!==q.count||p.wrong!==q.wrong)return null;
    const result=p.latest>q.latest?x:y, log=result._attemptLog;
    const events={};
    const ids=[...new Set([...Object.keys(p.events),...Object.keys(q.events)])].sort();
    let misses=log.wrong;
    for(const id of ids){
      const l=p.events[id],r=q.events[id];
      const item=(l?.[0]||'')>(r?.[0]||'')?l:r??l;
      events[id]=item;
      misses+=Array.isArray(item)?item[1]:item;
    }
    log.events=events;
    result.attempts=log.count+ids.length;
    result.wrongCount=misses;
    return JSON.stringify(result);
  }
  function resolveProgress(local,remote){
    const latest=newer(local,remote)?local:remote;
    if(!local.clock||!remote.clock||local.op===remote.op)return latest;
    let payload;
    try{payload=combined(local,remote);}catch{return latest;}
    if(payload===null||payload===latest.payload)return latest;
    if(payload.length>150000)throw Error('이 문항의 풀이 기록이 동기화 한도를 넘었습니다.');
    const op=payload==='null'?(local.payload==='null'?local.op:remote.op):randomId();
    return {...latest,payload,clock:latest.clock+1,op};
  }
  function randomId(){
    return globalThis.crypto?.randomUUID?.()||Math.random().toString(36).slice(2)+Math.random().toString(36).slice(2);
  }
  function noteToken(record){
    return record.op.startsWith('memo:')?record.op.split(':')[1]:record.op;
  }

  class Journal {
    constructor(state = {}, id = 'device', now = Date.now) {
      this.entries = state.entries || {};
      this.dirty = new Set(state.dirty || []);
      this.id = id;
      this.now = now;
      this.counter = 0;
      this.recovery = state.recovery || [];
    }
    preserve(a,b){
      if(!a||!b||!note(a.kind)||a.payload===b.payload||a.op===b.op)return false;
      const lost=newer(a,b)?b:a, kept=lost===a?b:a;
      if(kept.op.endsWith(':'+noteToken(lost))||lost.payload==='null'||this.recovery.some(r=>r.op===lost.op))return false;
      this.recovery.unshift(lost);
      let size=0;
      this.recovery=this.recovery.slice(0,12).filter(r=>(size+=r.payload.length)<=250000);
      return true;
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
        if ((prior && JSON.stringify(visible(prior)) === payload) || (!prior && value === null)) continue;
        const record = {kind, sid, no, payload, clock: seed ? 0 : Math.max(this.now(), (prior?.clock || 0) + 1),
          op: `${this.id}-${++this.counter}-${Math.random().toString(36).slice(2)}`};
        if(kind==='progress')track(record,prior,value);
        if(note(kind))record.op='memo:'+randomId()+':'+(prior?noteToken(prior).slice(0,90):'');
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
      const saved=this.preserve(prior,record);
      if(prior&&prior.clock>0&&record.clock>0&&record.kind==='progress'){
        const resolved=resolveProgress(prior,record);
        if(resolved===prior)return false;
        if(resolved!==record){
          this.entries[id]=resolved;
          this.dirty.add(id);
          return true;
        }
      }
      if (!newer(record, prior) && !(prior?.clock === 0 && prior.op !== record.op)) return saved;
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
        try { value = visible(record); } catch { continue; }
        if (value === null) continue;
        const subject = result[record.kind][record.sid] ??= {};
        subject[record.no] = value;
      }
      return result;
    }
    serialize() { return {entries: this.entries, dirty: [...this.dirty], recovery:this.recovery}; }
  }
  const api = {Journal, key, newer, valid, KINDS, resolveProgress, note};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DapchigiSyncCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
