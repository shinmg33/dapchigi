(() => {
  const CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩";
  const Reviewed = window.SCHReviewedBank;
  const STORE_KEY = "dapchigi.progress.v1";
  const PREF_KEY = "dapchigi.prefs.v1";
  const NOTES_KEY = "dapchigi.notes.v1";
  const AI_NOTES_KEY = "dapchigi.ainotes.v1";
  const HL_KEY = "dapchigi.highlights.v1";
  const BOOKMARK_KEY = "dapchigi.bookmarks.v1";
  const Study = window.DapchigiStudy;
  const Preferences = window.DapchigiPreferences;
  const HL_COLORS = ["yellow", "green", "pink"];

  const Groups = window.SCHSubjects;
  const subjects = Groups.subjects;
  const subjectById = new Map(subjects.map(s => [s.id, s]));
  const allItems = Groups.unique(subjects);
  // Screen numbers and cursors belong to a view. Only the original pair
  // identifies a question, including in grouped subjects and shared exams.
  const Session=window.SCHStudySession, session=Session.create();
  const view=window.SCHStudyView.create(), {cardFor}=view, itemKey=Session.key;
  const sourceItem = ({sid,no}) => window.SCHContent.questions.get(window.SCHContentCore.key(sid,no));
  function itemForCard(card) {
    const item=sourceItem(card.dataset);
    return item && cardFor(item)===card ? item : null;
  }
  // Preserve historical HTML anchors for navigation and existing links.
  const cardId = item => !isSingle() ? 'q'+Groups.cursor(item,subject().id) : 'q'+item.no;
  const $ = (sel) => document.querySelector(sel);
  const el = (tag, attrs = {}, children = []) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") node.className = v;
      else if (k === "html") node.innerHTML = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, k==='src' && tag==='img' ? SCHAssets.path(v) : v);
    }
    for (const c of [].concat(children)) if (c != null) node.append(c);
    window.SCHUI?.decorate(node);
    return node;
  };

  function zoomImage(src, alt) {
    return el('button',{type:'button',class:'image-button','aria-label':alt+' 확대',onclick:()=>openLightbox(src)},
      el('img',{src,alt,loading:'lazy'}));
  }

  const load = (key, fallback) => {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  };
  const examNotice = $('#examNotice');
  if (examNotice && allItems.some(q=>q.sourceDocument===examNotice.dataset.notice+'.pdf')) {
    const key = 'dapchigi.notice.'+examNotice.dataset.notice;
    const refresh = () => { examNotice.hidden = load(key,false) === true; };
    refresh();
    examNotice.querySelector('button').addEventListener('click',()=>{
      examNotice.hidden=true;
      try { localStorage.setItem(key,'true'); } catch { /* Dismiss for this visit. */ }
    });
    window.addEventListener('storage',event=>{if(event.key===key && event.newValue==='true')examNotice.hidden=true;});
    window.addEventListener('pageshow',()=>{if(!examNotice.hidden)refresh();});
  }
  const progress = load(STORE_KEY, {});
  const notes = load(NOTES_KEY, {});
  const aiNotes = load(AI_NOTES_KEY, {});
  const highlights = load(HL_KEY, {});
  const bookmarks = load(BOOKMARK_KEY, {});
  const prefs = { subject: subjects[0]?.id, reveal: false, view: window.matchMedia("(max-width: 640px)").matches ? "single" : "list", sort: "default", collapsed: true, hlColor: "yellow", pos: {}, ...load(PREF_KEY, {}) };
  prefs.pos=Groups.positions(subjects,prefs.pos||{});
  if(prefs.subject==='pathology')prefs.subject=Groups.viewId('pathology',prefs.pos.pathology,prefs.section);
  prefs.floatingAnswers = prefs.floatingAnswers !== false;
  const shortcuts=window.SCHStudyTools;
  if(!shortcuts.valid(prefs.shortcuts))prefs.shortcuts=shortcuts.defaults;
  let floatingAnswers, settingsOpen = false;
  // Apply the compact layout once for existing installations, then remember the user's choice.
  if (prefs.controlsVersion !== 2) {
    prefs.collapsed = true;
    prefs.controlsVersion = 2;
  }
  const saveStudy = (kind, key, value) => {
    localStorage.setItem(key, JSON.stringify(value));
    window.DAPCHIGI_SYNC?.capture(kind, value);
  };
  const saveProgress = () => saveStudy('progress', STORE_KEY, progress);
  const saveNotes = () => saveStudy('notes', NOTES_KEY, notes);
  const saveAiNotes = () => saveStudy('ainotes', AI_NOTES_KEY, aiNotes);
  const saveHighlights = () => saveStudy('highlights', HL_KEY, highlights);
  const saveBookmarks = () => saveStudy('bookmarks', BOOKMARK_KEY, bookmarks);
  const savePrefs = () => {
    Object.assign(prefs, studySettings());
    localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
  };

  let filter = Preferences.valid("app","filter",prefs.filter) ? prefs.filter : "all";
  let scopeAll = prefs.scopeAll === true;
  // The return route belongs to this tab, not to the synced study preferences.
  let collectionReturn = null;
  let attemptedHere = new Set();
  let retrying = new Set();
  let query = typeof prefs.query === "string" ? prefs.query.slice(0,500) : "";
  let section = typeof prefs.section === "string" ? prefs.section : "";
  let year = Preferences.valid("app","year",prefs.year) ? prefs.year : "";
  let yearMode = prefs.yearMode === "exact" ? "exact" : "since";
  let gradeFilter = Preferences.valid("app","grade",prefs.grade) ? prefs.grade : "";
  let tool = null; // null | "pen" | "eraser"
  let openMemos = new Set();
  let openAiEdits = new Set();
  const aiDrafts = new Map();
  // Multi-answer items keep their in-progress selection here until graded.
  let pending = {};
  // Items whose explanation was opened manually without grading.
  let peeked = new Set();
  // One-at-a-time view navigates a snapshot of the filtered list, so grading
  // a question under "안 푼 문제" doesn't yank it away mid-view.
  let queue = [], listedItems = [], refreshOnMove=false;
  let pos = 0;
  // Explicit links may open one question outside the saved study filters.
  let linkedQuestion = null;
  const reading = window.SCHReadingCards;
  let readingCard=null,pinnedReading=null,stepIndex=0,route=null,preferIntro=false;
  let openChatForItem = null;
  let toggleChatPane = () => {};
  let refreshTutor=()=>{},resetTutor=()=>{};

  const subject = () => subjectById.get(Groups.viewId(scopeAll && queue[pos] ? queue[pos].sid : prefs.subject)) ?? subjects[0];
  const scopeItems = () => scopeAll ? allItems : subject().items;
  const record = ({sid,no}) => progress[sid]?.[no];
  const blindReview = () => filter === 'wrong' || filter === 'twice';
  const staleGrading = item => {
    const last=record(item);
    return Boolean(last && (last.gradingVersion||'')!==(item.gradingVersion||'') &&
      !(item.equivalentGradingVersion && last.gradingVersion===item.equivalentGradingVersion));
  };
  const visibleRecord = item => staleGrading(item) || retrying.has(itemKey(item)) || (blindReview() && !attemptedHere.has(itemKey(item))) ? null : record(item);
  const selfReview = item => !item.answer.length || !item.choices.length || item.stemMissing || item.adminCorrection?.answerMode === 'ungraded';
  function finishedReview(item) {
    const rec = item && record(item);
    return rec?.self && !staleGrading(item) &&
      (filter === 'unsolved' || (blindReview() && !Study.inWrongReview(rec,filter === 'twice')));
  }
  const getNote = ({sid,no}) => notes[sid]?.[no] ?? "";
  const setNote = ({sid,no}, val) => {
    const before=!!getNote({sid,no}).trim();
    notes[sid] ??= {};
    if (val.trim()) notes[sid][no] = val;
    else delete notes[sid][no];
    saveNotes();
    if(before!==!!val.trim()||notebook.open)renderCollections();
    updateBookmarkStatus({sid,no});
  };
  const getAiNote = ({sid,no}) => aiNotes[sid]?.[no] ?? "";
  const setAiNote = ({sid,no}, val) => {
    const before=!!getAiNote({sid,no}).trim();
    aiNotes[sid] ??= {};
    if (val.trim()) aiNotes[sid][no] = val;
    else delete aiNotes[sid][no];
    saveAiNotes();
    if(before!==!!val.trim()||notebook.open)renderCollections();
    updateBookmarkStatus({sid,no});
  };
  const getHls = ({sid,no}) => highlights[sid]?.[no] ?? [];
  const setHls = ({sid,no}, list) => {
    highlights[sid] ??= {};
    if (list.length) highlights[sid][no] = list;
    else delete highlights[sid][no];
    saveHighlights();
  };
  function studySettings() {
    return {subject:prefs.subject, section, year, yearMode, grade:gradeFilter, sort:prefs.sort,
      view:prefs.view, filter, scopeAll, query, reveal:prefs.reveal, hlColor:prefs.hlColor, floatingAnswers:prefs.floatingAnswers, shortcuts:prefs.shortcuts};
  }
  function commitPreferences(fields=Preferences.FIELDS, position=true) {
    savePrefs();
    const values=studySettings(), changes={subject:values.subject,...Object.fromEntries(fields.map(name=>[name,values[name]]))};
    const sid=subject().id, positions=position&&prefs.pos[sid] ? {[sid]:prefs.pos[sid]} : {};
    window.DAPCHIGI_SYNC?.capturePreferences(changes,positions);
  }
  function syncStudyURL() {
    if(location.protocol==='file:')return;
    const params=new URLSearchParams();params.set('subject',subject().id);
    if(isSingle()&&readingCard)params.set('concept',readingCard.id);
    else if(isSingle()&&queue[pos])params.set('question',Groups.cursor(queue[pos],subject().id));
    const defaults={section:'',year:'',yearMode:'since',grade:'',filter:'all',scopeAll:false,query:'',sort:'default'};
    for(const [name,fallback]of Object.entries(defaults))if(studySettings()[name]!==fallback)params.set(name,String(studySettings()[name]));
    params.set('view',prefs.view);
    const next=location.pathname+'?'+params+location.hash;
    if(next!==location.pathname+location.search+location.hash || !!history.state?.collectionReturn!==!!collectionReturn){
      const state={...history.state};
      if(collectionReturn)state.collectionReturn=collectionReturn;
      else delete state.collectionReturn;
      history.replaceState(state,'',next);
    }
  }
  function applyRemotePreferences(map, reset=false) {
    const clean=Preferences.clean(map), values=clean.app;
    if(reset||'progressYear' in values)setProgressYear(values.progressYear||'');
    const keepLinkedFocus = !reset && linkedQuestion && queue[pos] === linkedQuestion;
    if(reset){
      linkedQuestion = null; readingCard=pinnedReading=null;
      Object.assign(prefs,{readingAllYears:false,subject:subjects[0].id,reveal:false,sort:'default',view:matchMedia('(max-width: 640px)').matches?'single':'list',hlColor:'yellow',floatingAnswers:true,shortcuts:shortcuts.defaults,pos:{}});
      section='';year='';yearMode='since';gradeFilter='';query='';filter='all';scopeAll=false;
    }
    const before=JSON.stringify([studySettings(),prefs.pos]);
    const remoteView=Groups.viewId(values.subject,clean.position[values.subject],values.section);
    if(values.subject&&subjectById.has(remoteView))prefs.subject=remoteView;
    for(const name of ['sort','view','reveal','hlColor','floatingAnswers','shortcuts'])if(name in values)prefs[name]=values[name];
    if('section'in values)section=values.section;if('year'in values)year=values.year;
    if('yearMode'in values)yearMode=values.yearMode;if('grade'in values)gradeFilter=values.grade;
    if('query'in values)query=values.query;if('filter'in values)filter=values.filter;
    if('scopeAll'in values)scopeAll=values.scopeAll;
    for(const [sid,no]of Object.entries(Groups.positions(subjects,clean.position)))if(Groups.find(subjects,sid,no))prefs.pos[sid]=no;
    const group=Groups.viewId(values.subject);
    if(Groups.members.includes(values.subject)&&!clean.position[group]){const q=Groups.find(subjects,values.subject,prefs.pos[values.subject]);if(q)prefs.pos[group]=Groups.cursor(q);}
    if(pinnedReading){
      prefs.subject=Groups.viewId(pinnedReading.sid);prefs.view='single';scopeAll=false;
    }
    if(keepLinkedFocus){
      if(!subjectById.get(prefs.subject)?.items.includes(linkedQuestion))prefs.subject=Groups.viewId(linkedQuestion.sid);
      prefs.pos[prefs.subject]=Groups.cursor(linkedQuestion,prefs.subject);prefs.view='single';
    }
    if(before===JSON.stringify([studySettings(),prefs.pos])&&!reset)return false;
    queue=[];pos=0;clearDrafts();peeked.clear();attemptedHere.clear();retrying.clear();openSourcePanels.clear();
    $('#subject').value=subject().id;$('#sort').value=prefs.sort;$('#yearMode').value=yearMode;$('#search').value=query;
    $('#hlColor').dataset.color=prefs.hlColor;
    fillSections();fillYears();fillGrades();return true;
  }
  const isSingle = () => scopeAll || prefs.view === "single";
  const hasInk = item => window.SCHInkStore.has(item);
  const isSaved = item => hasInk(item) || Study.isSaved(bookmarks[item.sid]?.[item.no], getNote(item), getAiNote(item));

  function setRecord({sid,no}, value) {
    session.engage();
    progress[sid] ??= {};
    if (value) progress[sid][no] = value;
    else delete progress[sid][no];
    saveProgress();
  }

  function selectedExam(item) {
    if (!year && !gradeFilter) return null;
    const tags = item.examTags || [];
    const accepts = t => (!gradeFilter || gradeFilter === t.grade) &&
      window.DapchigiFilters.matchesYear(t,year,yearMode);
    const paper = item.otherPapers?.find(accepts);
    const tag = tags.find(accepts);
    if (paper && (!tag || paper.year > tag.year)) {
      return {...paper,number:paper.source.split('/ ').pop().replace(/번$/,'')};
    }
    return tag;
  }
  function unnumbered(item) {
    const exam=selectedExam(item);
    return exam ? !exam.number || exam.number==='추가 복원' : item.unnumbered;
  }
  function examSortKey(item) {
    if(unnumbered(item))return [4,99999,9];
    const src = item.source || "";
    const m = src.match(/\/\s*([R주단]?-?\d+|\?)\s*번/);
    const tok = selectedExam(item)?.number || (m ? m[1] : "");
    const numM = tok.match(/\d+/);
    const num = numM ? Number(numM[0]) : 99999;
    const kind = tok.startsWith("R") ? 1 : /^[주단]/.test(tok) ? 2 : numM ? 0 : 3;
    const grM = src.match(/([1234])\s*학년/);
    const gr = grM ? Number(grM[1]) : 9;
    return [kind, num, gr];
  }

  function sortItems(items) {
    if (prefs.sort !== "qnum") return window.DapchigiFilters.placeUnnumbered(items,unnumbered,q=>selectedExam(q)?.year??q.year);
    return [...items].sort((a, b) => {
      const ka = examSortKey(a), kb = examSortKey(b);
      for (let i = 0; i < 3; i++) {
        if (ka[i] !== kb[i]) return ka[i] - kb[i];
      }
      return String(a.no).localeCompare(String(b.no), undefined, { numeric: true });
    });
  }

  const itemGrade = (item) => {
    if(Groups.viewId(item.sid)==='lm')return item.sid.slice(-1);
    const m = (item.source || "").match(/([1234])\s*학년/);
    return m ? m[1] : "";
  };

  let sameExams=window.SCHContentCore.occupationalIndex(allItems);
  const hasAttempt=q=>!!record(q)&&!staleGrading(q);
  const completedExam=q=>hasAttempt(q)||!!sameExams.get(q)?.some(hasAttempt);
  const groupedStudy=()=>!query&&!isCollection(filter);
  const studied=q=>!!record(q)?.studiedAt&&!staleGrading(q);
  const excludedFromStudy=q=>studied(q)||(groupedStudy()&&sameExams.get(q)?.some(studied));
  function studyList(items,preferred,history) {
    const list=sortItems(items.filter(item=>matches(item,history)));
    if(!groupedStudy())return list;
    return window.SCHContentCore.collapseOccupational(list,sameExams,hasAttempt,preferred,linkedQuestion);
  }
  const uniqueExams=items=>window.SCHContentCore.collapseOccupational(items.filter(q=>!fragmentOf(q)),sameExams,hasAttempt);
  function completion(items){
    const unique=uniqueExams(items),total=unique.length;
    const solved=unique.filter(q=>sameExams.has(q)?completedExam(q):!!record(q)).length;
    return {solved,total,percent:total?solved*100/total:0};
  }
  function examDetails(kind,label,rows){
    const count=rows.length;
    if(count<2)return null;
    const frequency=count>=3?'frequent':'repeated';
    return el('details',{class:'exam-history '+kind,'data-frequency':frequency},[
      el('summary',{},[
        label ? el('span',{},label) : null,
        el('strong',{},count+'회 기출'),
      ]),
      el('ul',{},rows)
    ]);
  }

  function repeatedExamLinks(q){
    const others=sameExams.get(q);
    if(!others)return null;
    const years=[...new Set(others.map(x=>x.year))].sort((a,b)=>a-b);
    return examDetails('same-exams',years.join(' · ')+'년',others.map(x=>{
      const label=x.source+' ('+x.no+'번)';
      return el('li',{},x===q?label+' · 현재 문항':el('a',{href:'?'+new URLSearchParams({subject:x.sid,question:x.no,view:'single',year:'',section:'',filter:'all',grade:'',query:''})},label));
    }));
  }
  // The labels below are citations within their predecessor's answer
  // box. Keep their IDs reachable for saved links, records and later edits.
  const answerFragments=new Set(['uro:235','uro:266','uro:285','uro:301','uro:327','uro:329','uro:352',
    'os:pdf-0237','eye:pdf-0270']);
  const fragmentOf=item=>!item.adminCorrection&&(item.answerFragment||answerFragments.has(itemKey(item)));
  const adjacentNo=(item,offset)=>String(item.no).replace(/\d+$/,n=>String(Number(n)+offset).padStart(n.length,'0'));
  const continuedAnswer=item=>answerFragments.has(item.sid+':'+adjacentNo(item,1));
  const readingState=(id,history)=>history?.concepts.has(id)?null:window.SCHConcepts?.state(id);
  function matches(item,history) {
    if(excludedFromStudy(item))return false;
    if (fragmentOf(item) && !isCollection(filter) && !query && item!==linkedQuestion) return false;
    const rec = record(item);
    if (section && item.section !== section) return false;
    if (!window.DapchigiFilters.matchesYear(item, year, yearMode, gradeFilter, itemGrade(item))) return false;
    if (filter === "A" && item.mode !== "A") return false;
    if (filter === "flag" && !item.flag) return false;
    if (filter === "unsolved" && !history?.attempts.has(item) && (groupedStudy()?completedExam(item):rec && !staleGrading(item))) return false;
    if (isSingle() && (filter === "unsolved" || filter === "all" || filter === "A") && !item.adminCorrection) {
      const replacement=reading?.replacement(item);
      if (replacement && (!reading.matchesYear(replacement,year,yearMode,prefs.readingAllYears===true)
        || (filter==='unsolved' && readingState(replacement.id,history)))) return false;
    }
    if (isCollection(filter) && !inCollection(item,filter)) return false;
    return matchesSearch(item,query);
  }

  function matchesSearch(item,term) {
    if (!term) return true;
    const hay = [item.source, item.section, item.sharedCase?.text, item.stem, ...item.choices, item.adminCorrection?.explanation, item.bodyHtml, item.headerHtml, item.searchText || "", item.originalQuestionText || "", item.learnerExplanation, item.originalAnswerText || "", getNote(item), getAiNote(item)]
      .join(" ")
      .replace(/<[^>]+>/g, "")
      .toLowerCase();
    return hay.includes(term);
  }

  // ---- answering ----

  // Elimination is scratch work for one attempt. It never becomes a
  // submitted answer, a wrong answer, or an entry in the sync journal.
  const eliminated = new Map();
  function clearDraft(item) {
    const key=itemKey(item);
    delete pending[key];
    eliminated.delete(key);
  }
  function clearDrafts() {
    pending={};
    eliminated.clear();
  }
  function solutionVisible(item) {
    return (!blindReview() && !retrying.has(itemKey(item)) && prefs.reveal) || peeked.has(itemKey(item));
  }
  function crossedOut(item,n) {
    return eliminated.get(itemKey(item))?.has(n) && !solutionVisible(item);
  }
  function paintElimination(row,item,n) {
    const control=row.querySelector('.eliminate-btn');
    if(!control)return;
    const off=!!crossedOut(item,n);
    if(control.getAttribute('aria-pressed')===String(off))return;
    row.classList.toggle('is-eliminated',off);
    const choice=row.querySelector('.choice,[data-answer]');
    choice.disabled=off;
    if(off)choice.classList.remove('selected');
    control.title=off?'소거 취소':'오답으로 보고 소거';
    control.setAttribute('aria-label',Reviewed.names(item,[n])+' 선지 '+(off?'소거 취소':'소거'));
    if(off && choice.hasAttribute('aria-pressed'))choice.setAttribute('aria-pressed','false');
    control.setAttribute('aria-pressed',String(off));
    control.replaceChildren(window.SCHUI.icon(off?'restore':'eliminate'));
  }
  function addElimination(row,item,n) {
    const btn=el('button',{type:'button',class:'eliminate-btn','data-eliminate':n,onclick:()=>{
      if(tool || visibleRecord(item) || solutionVisible(item))return;
      const key=itemKey(item);
      const set=eliminated.get(key)||new Set();
      if(set.has(n))set.delete(n);
      else {
        set.add(n);
        if(pending[key])pending[key]=pending[key].filter(v=>v!==n);
      }
      if(set.size)eliminated.set(key,set);else eliminated.delete(key);
      // Keep focus, highlight ranges, expanded images and scroll position.
      const card=cardFor(item);
      const original=card?.querySelector('.choices [data-eliminate="'+n+'"]');
      if(original)paintElimination(original.parentElement,item,n);
      paintElimination(row,item,n);
      if(item.choiceLabels && card)updateLetterSelection(card,item);
      floatingAnswers?.refresh();
    }});
    row.classList.add('can-eliminate');
    row.append(btn);
    paintElimination(row,item,n);
  }

  function finishAttempt(item, result) {
    setRecord(item, {...result, gradingVersion:item.gradingVersion || ''});
    attemptedHere.add(itemKey(item)); retrying.delete(itemKey(item));
    if (linkedQuestion === item && finishedReview(item)) linkedQuestion = null;
    clearDraft(item);
    rerenderCard(item);
    renderStats();
  }

  function grade(item, picked) {
    if (!cardFor(item) || selfReview(item) || contentUpdates.has(itemKey(item))) return;
    const ans = [...item.answer].sort().join(",");
    const ok = Study.answerCount(item)===1
      ? picked.length===1 && item.answer.includes(picked[0])
      : [...picked].sort().join(",") === ans;
    finishAttempt(item, Study.afterAttempt(record(item), picked, ok));
  }

  function chooseNotebook(item, include) {
    if (!cardFor(item) || !selfReview(item) || contentUpdates.has(itemKey(item))) return;
    const current = visibleRecord(item);
    if (current && include === (Study.inWrongReview(current) || Study.inWrongReview(current,true))) return;
    const result = Study.afterSelfReview(record(item), pending[itemKey(item)] ?? [], include, !!current?.self && !current.studiedAt);
    finishAttempt(item, result);
    cardFor(item)?.querySelector('[data-notebook][aria-pressed="true"]')?.focus({preventScroll:true});
  }

  function pick(item, n) {
    if (visibleRecord(item) || n < 1 || n > item.choices.length || Study.blankChoice(item,n) || crossedOut(item,n)) return;
    if (!selfReview(item) && Study.answerCount(item) === 1) return grade(item, [n]);
    const cur = new Set(pending[itemKey(item)] ?? []);
    cur.has(n) ? cur.delete(n) : cur.add(n);
    pending[itemKey(item)] = [...cur];
    rerenderCard(item);
  }

  function updateLetterSelection(card,item) {
    const count=pending[itemKey(item)]?.length||0;
    const meter=card.querySelector('.letter-count'), submit=card.querySelector('.letter-submit');
    if(meter)meter.textContent=count+'개 선택';
    if(submit)submit.disabled=count<2;
  }

  function submitMulti(item) {
    if(item.choiceLabels && item.answer.length>1 && (pending[itemKey(item)]?.length||0)<2)return;
    if (item.answer.length && !visibleRecord(item) && pending[itemKey(item)]?.length) grade(item, pending[itemKey(item)]);
  }

  function togglePeek(item) {
    if (visibleRecord(item) || (!blindReview() && prefs.reveal && !retrying.has(itemKey(item)))) return;
    peeked.has(itemKey(item)) ? peeked.delete(itemKey(item)) : peeked.add(itemKey(item));
    rerenderCard(item);
  }

  function retry(item) {
    retrying.add(itemKey(item)); attemptedHere.delete(itemKey(item));
    clearDraft(item);
    peeked.delete(itemKey(item));
    rerenderCard(item);
    renderStats();
  }

  // ---- rendering ----

  function renderChatMd(src) {
    const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const math = shortcuts.formulas(src);
    const inline = (s) => esc(s)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^\w*])\*(?!\s)(.+?)(?<!\s)\*/g, "$1<em>$2</em>")
      .replace(/`([^`]+)`/g, "<code>$1</code>");

    const out = [];
    let listTag = null;
    const closeList = () => { if (listTag) { out.push(`</${listTag}>`); listTag = null; } };

    for (const raw of math.value.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) { closeList(); continue; }
      if (/^---+$/.test(line)) { closeList(); out.push("<hr>"); continue; }
      const hm = line.match(/^(#{1,4})\s+(.*)$/);
      if (hm) {
        closeList();
        const tag = hm[1].length <= 2 ? "h3" : "h4";
        out.push(`<${tag}>${inline(hm[2])}</${tag}>`);
        continue;
      }
      if (line.startsWith("> ")) {
        closeList();
        out.push(`<blockquote>${inline(line.slice(2))}</blockquote>`);
        continue;
      }
      const ulm = line.match(/^[-*•]\s+(.*)$/);
      if (ulm) {
        if (listTag !== "ul") { closeList(); out.push("<ul>"); listTag = "ul"; }
        out.push(`<li>${inline(ulm[1])}</li>`);
        continue;
      }
      const olm = line.match(/^\d+[.)]\s+(.*)$/);
      if (olm) {
        if (listTag !== "ol") { closeList(); out.push("<ol>"); listTag = "ol"; }
        out.push(`<li>${inline(olm[1])}</li>`);
        continue;
      }
      closeList();
      out.push(`<p>${inline(line)}</p>`);
    }
    closeList();
    return math.restore(out.join(""));
  }

  function renderReadableText(text,formulaItem) {
    const fragment = document.createDocumentFragment();
    let cursor = 0;
    const math=/\\[([]|\$/.test(text)?SCHMath.tokens(text):[];
    if(formulaItem)math.push(...SCHMath.changes(formulaItem,'explanation',text));
    for (const [start,end,kind] of SCHPdfReading.ranges(text)) {
      if(math.some(t=>t.start<end&&start<t.end))continue;
      fragment.append(text.slice(cursor,start),el('span',{class:kind},text.slice(start,end)));
      cursor=end;
    }
    fragment.append(text.slice(cursor));
    return fragment;
  }

  // Layout offsets use Unicode code points. Keep every original text character
  // in the DOM so existing highlight ranges still refer to the same content.
  function renderTableText(text, layouts, answer, formulaItem) {
    const chars = Array.from(text), fragment = document.createDocumentFragment();
    let cursor = 0;
    if(answer){
      const prefix=SCHPdfReading.duplicateHeader(text,answer);
      if(prefix && prefix <= (layouts?.[0]?.start ?? chars.length)){
        fragment.append(el('span',{class:'pdf-original-label','aria-hidden':'true'},text.slice(0,prefix)));
        cursor=prefix;
      }
    }
    for (const layout of layouts || []) {
      fragment.append(renderReadableText(chars.slice(cursor, layout.start).join(''),formulaItem));
      const raw = chars.slice(layout.start, layout.end);
      const block = el('div', {class:'source-table-block'});
      if (layout.mode === 'source') {
        const retained=el('span', {class:'table-retained-text', 'aria-hidden':'true'}, raw.join(''));
        const figure=renderSourceFigure(layout.region, layout.diagram?'원문 도식 · '+layout.region.diagramAlt:'원문 표');
        if(layout.plate)block.classList.add('pdf-plate');
        if(layout.diagram)block.classList.add('source-diagram');
        figure.querySelector('img').addEventListener('error',()=>{
          figure.remove();
          retained.classList.remove('table-retained-text');
          retained.removeAttribute('aria-hidden');
          block.classList.remove('source-table-image','source-diagram','pdf-plate');
          layout.onError?.();
        },{once:true});
        block.append(retained,figure);
        block.classList.add('source-table-image');
      } else {
        const table = el('table', {class:'source-table', 'aria-label':'원문에서 복원한 표'});
        layout.cells.forEach((cells, rowIndex) => {
          const row = el('tr');
          if (layout.hiddenRows?.includes(rowIndex)) row.hidden = true;
          cells.forEach(([a,b]) => {
            const header = rowIndex < (layout.headerRows || 0);
            const cell = el(header ? 'th' : 'td', header ? {scope:'col'} : {});
            let pos = a;
            for (const [start,end] of layout.markers || []) {
              if (end <= a || start >= b) continue;
              const from = Math.max(a,start), to = Math.min(b,end);
              cell.append(raw.slice(pos,from).join(''),
                el('span', {class:'table-retained-text', 'aria-hidden':'true'}, raw.slice(from,to).join('')));
              pos = to;
            }
            cell.append(raw.slice(pos,b).join('')); row.append(cell);
          });
          table.append(row);
        });
        block.append(el('div', {class:'source-table-scroll', tabindex:'0', role:'region', 'aria-label':'표, 좌우로 스크롤할 수 있습니다'}, table));
        if (layout.region) block.append(el('button', {type:'button', class:'table-source-open', 'aria-label':'표 원문 확대',
          onclick:()=>openLightbox(layout.region.src,layout.region)}));
      }
      fragment.append(block); cursor = layout.end;
    }
    fragment.append(renderReadableText(chars.slice(cursor).join(''),formulaItem));
    return fragment;
  }

  function visibleTables(layouts,text,original){
    if(!layouts?.length || text===original)return layouts;
    const end=Array.from(text||'').length;
    return layouts.filter(layout=>layout.end<=end);
  }
  function readingZone(item, zone) {
    while (Object.hasOwn(item.priorReading || {}, zone)) zone = 'audit-' + zone;
    return zone;
  }
  function stemZone(item) {
    return readingZone(item,item.learnerPreviousQuestion ? 'learner-stem' : item.questionRevision ? 'revised-stem' : 'stem');
  }
  function choiceZone(item,i) {
    // 424 changed only its stem. Highlight offsets in its five choices still match.
    if(item.questionRevision==='pm-424-mcq')return readingZone(item,'ch-'+i);
    const prefix = item.editorialPreviousChoices && item.editorialPreviousChoices[i] !== item.choices[i]
      ? 'editorial-' : item.learnerPreviousQuestion ? 'learner-' : item.questionRevision ? 'revised-' : '';
    return readingZone(item,`${prefix}ch-${i}`);
  }
  function caseNavigation(item,peers){
    const links=el('nav',{class:'case-variants','aria-label':'공통 지문 문항'},el('strong',{},'공통 지문'));
    for(const peer of peers){
      const number=Groups.number(peer)+'번';
      if(peer.no===item.no){
        links.append(el('span',{'aria-current':'page'},number));
        continue;
      }
      links.append(el('a',{title:peer.source,href:'?'+new URLSearchParams({subject:peer.sid,question:peer.no}),
        onclick:event=>{
          if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||event.button!==0)return;
          if(!isSingle()){
            const target=cardFor(peer);
            if(target){event.preventDefault();target.scrollIntoView({block:'start'});}
            return;
          }
          const i=queue.findIndex(q=>itemKey(q)===itemKey(peer));
          if(i<0||route.questions[i]==null)return;
          event.preventDefault();
          showPosition(route.questions[i]);
          window.scrollTo({top:0});
        }},number));
    }
    return links;
  }
  function renderSharedCase(shared) {
    if (!shared) return document.createDocumentFragment();
    return el('section',{class:'shared-case'},[
      el('strong',{},'공통 자료'),
      shared.text ? el('div',{'data-hl-zone':'shared-case'},renderStem(shared.text)) : null,
      ...(shared.images || []).map((src,i)=>zoomImage(src, `공통 자료 ${i+1}`)),
      ...(shared.regions || []).map((r,i)=>renderSourceFigure(r, `공통 자료 그림 ${i+1}`)),
    ]);
  }
  function renderStem(stem, layouts, key) {
    if (!layouts?.length && key) {
      const blocks = shortcuts.statementBlocks(stem,key);
      if (blocks) {
        const fragment=document.createDocumentFragment();
        // Match the legacy renderer's text nodes. Titles and inferred markers
        // must not shift even a single character in existing pen selections.
        const retain=t=>el('span',{hidden:'','aria-hidden':'true'},t.replaceAll(' / ',''));
        for (const block of blocks) {
          if (block.plain!==undefined) {
            const plain=block.plain.replace(/(?: \/ )+$/,'');
            if (plain.trim())fragment.append(renderStem(plain));
            else fragment.append(retain(plain));
            continue;
          }
          const list=el('ol',{class:'statement-list',role:'list','aria-label':'보기'});
          for (const row of block.rows) {
            const line=el('li',{class:'statement-line'});
            const content=el('span',{class:'statement-text'});
            if(row.label){
              const inferred=!row.marker || row.lead || row.marker.endsWith(',');
              const label=el('span',{class:'statement-label'});
              if(inferred){
                label.dataset.symbol=row.label+'.';
                label.setAttribute('aria-label',row.label);
                if(row.lead)content.append(row.lead);
                if(row.marker)content.append(retain(row.marker));
              }else label.append(row.marker);
              line.append(label);
            }else line.classList.add('unmarked');
            const lines=row.body.split(' / ');
            lines.forEach((part,i)=>{
              if(i && part.trim() && lines[i-1].trim())content.append(el('br'));
              content.append(renderReadableText(part));
            });
            line.append(content);
            list.append(line);
          }
          const box=el('div',{class:'statement-box'});
          if(block.caption)box.append(retain(block.caption));
          box.append(list);fragment.append(box);
        }
        return fragment;
      }
    }
    if (layouts?.length) {
      const fragment = document.createDocumentFragment();
      let offset = 0;
      // Older stems used " / " as paragraph separators. Preserve their old
      // rendered offsets, including in paragraphs before or after a table.
      for (const part of SCHMath.split(stem,' / ')) {
        const length = Array.from(part).length;
        const local = layouts.filter(t=>t.start >= offset && t.end <= offset+length)
          .map(t=>({...t,start:t.start-offset,end:t.end-offset}));
        fragment.append(local.length ? el('div', {class:'stem structured-stem'}, renderTableText(part,local)) : renderStem(part));
        offset += length + 3;
      }
      return fragment;
    }
    const parts = SCHMath.split(stem," / ");
    if (parts.length === 1 && !stem.includes(" | ")) return el("p", { class: "stem" }, renderReadableText(stem));
    const frag = document.createDocumentFragment();
    let textBuf = [];
    let rows = [];
    const flushText = () => {
      if (!textBuf.length) return;
      const p = el("p", { class: "stem" });
      textBuf.forEach((line, i) => {
        if (i > 0) p.append(document.createElement("br"));
        p.append(renderReadableText(line));
      });
      frag.append(p);
      textBuf = [];
    };
    const flushTable = () => {
      if (!rows.length) return;
      const tbl = el("table", { class: "stem-table" });
      rows.forEach((cells, ri) => {
        const tr = el("tr");
        cells.forEach((c) => tr.append(el(ri === 0 ? "th" : "td", {}, c)));
        tbl.append(tr);
      });
      frag.append(el("div", { class: "stem-table-wrap" }, tbl));
      rows = [];
    };
    for (const p of parts) {
      const cells=SCHMath.split(p," | ");
      if (cells.length>1) {
        flushText();
        rows.push(cells.map((c) => c.trim()));
      } else {
        flushTable();
        textBuf.push(p);
      }
    }
    flushText();
    flushTable();
    return frag;
  }

  function getTextOffsets(root, range) {
    const walker = SCHMath.walker(root);
    let pos = 0, start = null, end = null, node;
    while ((node = walker.nextNode())) {
      const len = node.nodeValue.length;
      if (node === range.startContainer) start = pos + range.startOffset;
      if (node === range.endContainer) { end = pos + range.endOffset; break; }
      pos += len;
    }
    if (start != null && end != null && start > end) [start, end] = [end, start];
    if(start==null||end==null||end<=start)return null;
    // Offsets remain in the original text on disk and on other devices.
    start = SCHProofreading.offset(root.proofreadRanges, start, true);
    end = SCHProofreading.offset(root.proofreadRanges, end, true);
    if (end <= start) return null;
    for(const [at,size] of (root.stemGaps||[]).slice().reverse()){
      if(start>=at)start+=size;
      if(end>at)end+=size;
    }
    return [start,end];
  }

  function wrapZoneRange(root, start, end, color, idx) {
    for(const [at,size] of root.stemGaps||[]){
      if(start>at)start=Math.max(at,start-size);
      if(end>at)end=Math.max(at,end-size);
    }
    start = SCHProofreading.offset(root.proofreadRanges, start, false);
    end = SCHProofreading.offset(root.proofreadRanges, end, false);
    if(start>=end)return;
    const walker = SCHMath.walker(root);
    const segs = [];
    let pos = 0, node;
    while ((node = walker.nextNode())) {
      const len = node.nodeValue.length;
      const nStart = pos, nEnd = pos + len;
      if (nEnd > start && nStart < end) {
        segs.push({ node, s: Math.max(0, start - nStart), e: Math.min(len, end - nStart) });
      }
      pos = nEnd;
      if (pos >= end) break;
    }
    for (const seg of segs) {
      let target = seg.node;
      if (target.parentElement.matches('.sch-raw')) target=target.parentElement.parentElement;
      else {
        if (seg.e < target.nodeValue.length) target.splitText(seg.e);
        if (seg.s > 0) target = target.splitText(seg.s);
        if (!target.nodeValue) continue;
      }
      const mark = document.createElement("mark");
      mark.className = `hl hl-${color}`;
      mark.dataset.hlIdx = String(idx);
      target.parentNode.insertBefore(mark, target);
      mark.appendChild(target);
    }
  }

  function applyCardHighlights(card, item) {
    const list = getHls(item);
    if (!list.length) return;
    list.forEach((h, idx) => {
      const zoneEl = card.querySelector(`[data-hl-zone="${h.zone}"], [data-hl-alias="${h.zone}"]`);
      if (zoneEl) wrapZoneRange(zoneEl, h.start, h.end, h.color || "yellow", idx);
    });
  }

  function caretFromPoint(x, y) {
    if (document.caretRangeFromPoint) {
      const r = document.caretRangeFromPoint(x, y);
      return r ? { node: r.startContainer, offset: r.startOffset } : null;
    }
    if (document.caretPositionFromPoint) {
      const p = document.caretPositionFromPoint(x, y);
      return p ? { node: p.offsetNode, offset: p.offset } : null;
    }
    return null;
  }

  function saveZoneHighlight(zoneEl, card, range) {
    if (!zoneEl || !card || !range || range.collapsed) return;
    const item=itemForCard(card);
    if(!item)return;
    const offs = getTextOffsets(zoneEl, range);
    if (!offs) return;
    const list = [...getHls(item), { zone: zoneEl.dataset.hlZone, start: offs[0], end: offs[1], color: prefs.hlColor || "yellow" }];
    setHls(item,list);
    rerenderCard(item);
  }

  function eraseMarkEl(mark) {
    const card = mark?.closest?.(".card");
    if (!mark || !card) return;
    const item=itemForCard(card);
    if(!item)return;
    const idx = Number(mark.dataset.hlIdx);
    setHls(item,getHls(item).filter((_, i) => i !== idx));
    rerenderCard(item);
  }

  function bindHighlightEvents() {
    const main = $("#list");
    let penDrag = null;

    const makeRange = (a, b) => {
      const r = document.createRange();
      const cmp = a.node === b.node
        ? a.offset - b.offset
        : (a.node.compareDocumentPosition(b.node) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
      if (cmp <= 0) { r.setStart(a.node, a.offset); r.setEnd(b.node, b.offset); }
      else { r.setStart(b.node, b.offset); r.setEnd(a.node, a.offset); }
      return r;
    };

    main.addEventListener("pointerdown", (e) => {
      if (tool !== "pen" || e.pointerType === "mouse") return;
      const zoneEl = e.target.closest?.("[data-hl-zone]");
      const card = zoneEl?.closest?.(".card");
      if (!zoneEl || !card) return;
      const start = caretFromPoint(e.clientX, e.clientY);
      if (!start || !zoneEl.contains(start.node)) return;
      e.preventDefault();
      penDrag = { id: e.pointerId, zoneEl, card, start, last: start };
      zoneEl.setPointerCapture?.(e.pointerId);
    });

    main.addEventListener("pointermove", (e) => {
      if (!penDrag || e.pointerId !== penDrag.id) return;
      e.preventDefault();
      const cur = caretFromPoint(e.clientX, e.clientY);
      if (!cur || !penDrag.zoneEl.contains(cur.node)) return;
      penDrag.last = cur;
      const sel = window.getSelection();
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(makeRange(penDrag.start, cur));
      }
    });

    const finishPenDrag = (e) => {
      if (!penDrag || e.pointerId !== penDrag.id) return;
      const drag = penDrag;
      penDrag = null;
      const cur = caretFromPoint(e.clientX, e.clientY);
      const end = cur && drag.zoneEl.contains(cur.node) ? cur : drag.last;
      const range = makeRange(drag.start, end);
      window.getSelection()?.removeAllRanges();
      saveZoneHighlight(drag.zoneEl, drag.card, range);
    };
    main.addEventListener("pointerup", finishPenDrag);
    main.addEventListener("pointercancel", () => { penDrag = null; window.getSelection()?.removeAllRanges(); });

    main.addEventListener("mouseup", () => {
      if (tool !== "pen" || penDrag) return;
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return;
      const range = sel.getRangeAt(0);
      const anc = range.commonAncestorContainer.nodeType === 3 ? range.commonAncestorContainer.parentElement : range.commonAncestorContainer;
      const zoneEl = anc?.closest?.("[data-hl-zone]");
      const card = zoneEl?.closest?.(".card");
      sel.removeAllRanges();
      saveZoneHighlight(zoneEl, card, range);
    });

    main.addEventListener("pointerup", (e) => {
      if (tool !== "eraser" || e.pointerType === "mouse") return;
      const mark = e.target.closest?.("mark.hl");
      if (!mark) return;
      e.preventDefault();
      e.stopPropagation();
      eraseMarkEl(mark);
    }, true);

    main.addEventListener("click", (e) => {
      if (tool !== "eraser") return;
      const mark = e.target.closest("mark.hl");
      if (!mark) return;
      e.preventDefault();
      e.stopPropagation();
      eraseMarkEl(mark);
    }, true);
  }

  const openSourcePanels = new Set();
  function renderChoiceMedia(media, label) {
    const img = el('img', {src:media.src, alt:label, loading:'lazy'});
    const size = media.size || window.SCH_IMAGE_SIZES?.main[media.src] || [1,1];
    const [x0,y0,x1,y1] = media.rect || [0,0,...size];
    const width=x1-x0, height=y1-y0;
    const frame = el('span', {class:'choice-media'}, img);
    frame.style.setProperty('--media-ratio',String(width/height));
    img.style.cssText=`width:${size[0]/width*100}%;left:${-x0/width*100}%;top:${-y0/height*100}%;`;
    img.addEventListener('error',()=>{
      frame.classList.add('media-unavailable');
      frame.replaceChildren(el('span',{},'그림을 불러오지 못했습니다. 연결 후 확대를 눌러 다시 확인하세요.'));
    },{once:true});
    return frame;
  }
  function renderSourceFigure(page, label) {
    const [x0,y0,x1,y1] = page.rect, width = x1-x0, height = y1-y0;
    const img = el('img', {src:page.src, alt:label, loading:'lazy'});
    img.style.cssText = `width:${page.size[0]/width*100}%;left:${-x0/width*100}%;top:${-y0/height*100}%;`;
    const clip = el('button', {type:'button', class:'source-clip', 'aria-label':`${label} 확대`}, img);
    if (page.faintScan) img.classList.add('faint-scan');
    clip.style.aspectRatio = `${width} / ${height}`;
    clip.style.maxWidth = `${Math.max(260, width*2)}px`;
    clip.addEventListener('click', () => {
      if (!img.complete || !img.naturalWidth) return;
      openLightbox(page.src, page);
    });
    return clip;
  }
  function renderArtwork(item,answer,src){
    const region=SCHFigure.annotated(item,answer,src);
    const label=item.no+'번 '+(answer?'해설':'문제')+' 이미지';
    if(!region)return zoomImage(src,label);
    const clip=renderSourceFigure(region,label);
    clip.classList.add('annotated-artwork');
    clip.querySelector('img').addEventListener('error',()=>clip.replaceWith(zoomImage(src,label)),{once:true});
    return clip;
  }
  function renderFullSource(item) {
    const doc = window.DAPCHIGI.sourceDocuments?.[item.sourceDocument];
    if (!doc?.pages?.length) return null;
    const details = el('details', {class:'full-source'}, el('summary', {}, '원문 페이지 이어보기'));
    let page = Math.min(doc.pages.length, Math.max(1, item.sourceAnswerStartPage || item.pdfPage || 1));
    let loaded = false;
    details.addEventListener('toggle', () => {
      if (!details.open || loaded) return;
      loaded = true;
      const img = el('img', {alt:'해설이 있는 원문 전체 페이지', loading:'lazy'});
      const imageButton=el('button',{type:'button',class:'image-button','aria-label':'원문 전체 페이지 확대',onclick:()=>openLightbox(doc.pages[page-1])},img);
      const input = el('input', {type:'number', name:'sourcePage', inputmode:'numeric', autocomplete:'off', min:'1', max:String(doc.pages.length), 'aria-label':'원문 페이지 번호'});
      const prev = el('button', {type:'button', onclick:()=>change(page-1)}, '이전 페이지');
      const next = el('button', {type:'button', onclick:()=>change(page+1)}, '다음 페이지');
      const change = value => {
        page = Math.min(doc.pages.length, Math.max(1, Number(value) || page));
        input.value = page; img.src = doc.pages[page-1]; img.alt = `원문 전체 ${page}쪽`; window.SCHUI?.decorate(img);
        prev.disabled = page === 1; next.disabled = page === doc.pages.length;
      };
      input.addEventListener('change',()=>change(input.value));
      details.append(
        el('div', {class:'source-navigation'}, [prev, input, el('span',{},`/ ${doc.pages.length}쪽`), next]), imageButton);
      change(page);
    });
    return details;
  }
  function renderSourcePanel(item, source = item) {
    const label = source.includesSolution ? "원문 펼치기 (풀이 포함)" : "문제 원문 펼치기";
    const images = source.sourceImages || [];
    const pages = source.sourcePages || [];
    const text = source.originalQuestionText;
    if (!images.length && !pages.length && !text) return null;
    const key = itemKey(item)+":q";
    const details = el("details", { class: "source-pages", "data-source-kind": "question" },
      el("summary", {}, label));
    let loaded = false;
    const populate = () => {
      if (loaded) return;
      loaded = true;
      if (source.sourcePageFallback || source.sourceCombined) {
        details.append(el("p", { class: "source-label" }, source.sourcePageFallback
          ? "원문 페이지 전체입니다. 다른 문제나 정답이 함께 보일 수 있습니다."
          : "원문에서 문제와 해설을 함께 확인할 수 있습니다."));
      }
      for (const src of images) details.append(zoomImage(src, "문제 원문"));
      for (const page of pages) {
        const [x0, y0, x1, y1] = page.rect;
        const width = x1 - x0, height = y1 - y0;
        const img = el("img", { src: page.src, alt: `PDF 원문 ${page.page}쪽`, loading: "lazy" });
        img.style.cssText = `width:${page.size[0] / width * 100}%;left:${-x0 / width * 100}%;top:${-y0 / height * 100}%;`;
        const clip = el("button", { type: "button", class: "source-clip", "aria-label": `원문 ${page.page}쪽 확대` }, img);
        clip.style.aspectRatio = `${width} / ${height}`;
        clip.addEventListener("click", () => {
          if (!img.complete || !img.naturalWidth) return;
          openLightbox(page.src, page);
        });
        details.append(el("figure", { class: "source-region" }, [clip, el("figcaption", {}, `PDF ${page.page}쪽 · 눌러서 확대`)]));
      }
      if (!images.length && !pages.length && text) {
        details.append(el("div", { class: "source-explanation" }, renderReadableText(text)));
      }
    };
    details.open = !source.includesSolution && openSourcePanels.has(key);
    if (details.open) populate();
    details.addEventListener("toggle", () => {
      if (details.open) {
        if (!source.includesSolution) openSourcePanels.add(key);
        populate();
      }
      else openSourcePanels.delete(key);
    });
    return details;
  }

  function examHistory(item) {
    const tags=item.examTags||[];
    // A second PDF may be another copy of the same exam. Only distinct
    // papers add to the full count, even when a year or grade is selected.
    const extra=(item.otherPapers||[]).filter(p=>p.source!==item.source);
    if(tags.length<2 && !extra.length)return null;
    const current=selectedExam(item);
    const format=t=>[t.year+'년',t.grade && t.grade+'학년',t.number?t.number+'번':'번호 미상'].filter(Boolean).join(' ');
    const labels=tags.length?tags.map(format):[item.source];
    labels.push(...extra.map(p=>p.source));
    return examDetails('exam-papers',current && format(current),[...new Set(labels)].map(text=>el('li',{},text)));
  }

  function renderOx(item,rec,showAnswer) {
    const [prompt,...lines]=SCHMath.split(item.stem,' / ');
    const block=el('div',{class:'ox-question'},el('div',{class:'stem','data-hl-zone':'ox-prompt'},prompt));
    const key=itemKey(item);
    // Keep one pick per statement in the existing self-review record.
    lines.forEach((line,i)=>{
      const group=el('div',{class:'ox-buttons',role:'group','aria-label':(i+1)+'번 OX 선택'});
      const row=el('div',{class:'ox-row'},[el('span',{'data-hl-zone':'ox-'+i},line),group]);
      const first=2*i+1;
      for(const [j,symbol] of ['O','X'].entries()){
        const n=first+j;
        const button=el('button',{type:'button',class:'ghost','aria-label':(i+1)+'번 '+symbol,
          'aria-pressed':String((rec?.picked||pending[key]||[]).includes(n)),onclick:()=>{
            if(tool||visibleRecord(item))return;
            const picks=pending[key]||[];
            const next=picks.filter(p=>p!==first&&p!==first+1);
            if(!picks.includes(n))next.push(n);
            pending[key]=next;
            for(const b of group.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b===button&&next.includes(n)));
          }},symbol);
        button.disabled=!!rec;
        group.append(button);
      }
      if(showAnswer)group.append(el('strong',{class:'ox-key'},'정답 '+item.oxAnswers[i]));
      block.append(row);
    });
    return block;
  }

  // Each publication carries the whole solution, even for a figure-only edit.
  // Compare with the full bank entry before single-question reading trims it.
  function hasEditedExplanation(item, original) {
    const edit = item.adminCorrection;
    if (!edit) return false;
    if (!original) return true;
    const before = window.SCHContentCore.explanationOf(original);
    const normalize = text => text.trim().replace(/\r\n?/g,'\n');
    if(!before && ['별도로 작성된 해설이 없습니다.','원문 해설 없음'].includes(normalize(edit.explanation)))return false;
    return normalize(edit.explanation) !== normalize(before);
  }

  function renderCard(item) {
    const original = item.adminCorrection && window.SCHContent.originals.get(window.SCHContentCore.key(item.sid,item.no));
    const editedStem = original && original.stem !== item.stem;
    const editedChoices = original && JSON.stringify(original.choices) !== JSON.stringify(item.choices);
    const displayStem = !editedStem && isSingle() && reading ? reading.trim(item,'stem') : item.stem;
    const movedFormula=SCHMath.changes(item,'stem',displayStem).some(e=>e.before.includes(' / '));
    const stemTables = visibleTables(item.sourceTables?.question,displayStem,item.stem);
    const ox=item.oxAnswers && !item.choices.length && !item.stemMissing &&
      SCHMath.split(item.stem,' / ').length===item.oxAnswers.length+1;
    // A revised solution may override the imported key. Keep the input rows
    // and defer to the published explanation when that happens.
    const keepOxKey=!editedStem && (!item.adminCorrection ||
      item.adminCorrection.explanation===item.learnerExplanation);
    const written = item.shortAnswer && !item.choices.length && !item.stemMissing;
    const ungraded = item.stemMissing || (!written && item.adminCorrection?.answerMode === 'ungraded');
    const manual = selfReview(item);
    const rec = visibleRecord(item);
    const multi = !manual && Study.answerCount(item) > 1;
    const graded = Boolean(rec);
    const showAnswer = graded || solutionVisible(item);
    const selection = pending[itemKey(item)] ?? [];
    const openComments = () => SCHFeatures.run(()=>{if(cardFor(item))window.SCHDiscussion.open(item);});

    const card = el("article", {
      class: "card" + (item.structured ? " structured-card" : "") + (item.imported ? " imported-card" : "") + (item.photoQuestion ? " photo-card" : "") + (graded ? (rec.ok ? " done-ok" : " done-bad") : ""),
      id: cardId(item), 'data-sid':item.sid, 'data-no':item.no,
    });

    const model={item,original,editedStem,editedChoices,displayStem,movedFormula,stemTables,
      ox,keepOxKey,written,ungraded,manual,rec,multi,graded,showAnswer,selection,openComments};
    appendPrompt(card,model);
    const figureHidden=appendQuestionFigures(card,item);
    const questionSource=appendChoices(card,model);
    appendStudyActions(card,model);
    if(showAnswer)appendExplanation(card,model,questionSource,figureHidden);
    if(item.stemGaps){
      const zone=card.querySelector('[data-hl-zone="'+stemZone(item)+'"]');
      if(zone)zone.stemGaps=item.stemGaps;
    }
    SCHMath.render(card.querySelector('.stem-zone'),item,'stem');
    for(const field of card.querySelectorAll('.source-explanation'))SCHMath.render(field,item,'explanation');
    for(const field of card.querySelectorAll('.ox-question,[data-hl-zone="shared-case"],.previous-question'))SCHMath.render(field);
    SCHProofreading.paint(card, item, SCHMath.walker);
    for(const field of card.querySelectorAll('.source-explanation,.stem-zone,.choice-content,.shared-case')){
      SCHPdfReading.symbols(field);
    }
    applyCardHighlights(card, item);
    return card;
  }

  function appendPrompt(card,{item,original,editedStem,editedChoices,displayStem,movedFormula,
      stemTables,ox,keepOxKey,written,ungraded,rec,showAnswer,openComments}){
    const group=!editedStem&&!ox&&!movedFormula&&!stemTables?.length&&displayStem===item.stem&&
      Study.sharedPrompt(item,no=>window.SCHContent.questions.get(window.SCHContentCore.key(item.sid,no)));
    card.append(
      el("div", { class: "meta" }, [
        el("span", { class: "no" }, `${!scopeAll && item.alsoIn===subject().id ? shortTitle(subjectById.get(item.sid).title)+' ' : ''}${Groups.number(item)}번`),
        el('button',{type:'button',class:'comment-jump','data-icon':'chat',hidden:'',
          'aria-haspopup':'dialog',onclick:openComments},el('span',{class:'comment-tally'})),
        el("span", {}, item.source),
        written ? el("span", {class:'badge'}, ox?'O/X':'주관식') : null,
        examHistory(item),repeatedExamLinks(item),
        scopeAll ? el('span',{},'· '+shortTitle(subjectById.get(Groups.viewId(item.sid)).title)) : null,
        Study.wrongCount(record(item)) ? el("span", { class: "wrong-count" }, `누적 오답 ${Study.wrongCount(record(item))}회`) : null,
        item.mode === "A" ? el("span", { class: "badge a" }, "최근 3개년") : null,
        item.flag && !written ? el("span", { class: "badge flag" }, item.stemMissing ? "발문 미복원" : ungraded ? "채점 제외" : item.imported ? "원문 답 확인" : "기존 답안 재검토") : null,
        subject().hasPdf
          ? (() => {
              const basePdf = item.pdfFile ? `pdf/${item.pdfFile}` : `pdf/${subject().id}.pdf`;
              const href = item.pdfPage ? `${basePdf}#page=${item.pdfPage}` : basePdf;
              const title = item.pdfName
                ? `원문 PDF 열기: ${item.pdfName} (p.${item.pdfPage ?? 1})`
                : "원문 PDF 해당 페이지 열기";
              return el("a", {
                class: "pdf-link",
                href,
                target: "_blank",
                rel: "noopener",
                title,
              }, item.pdfPage ? `원문 p.${item.pdfPage}` : "원문 PDF");
            })()
          : null,
      ]),
      renderSharedCase(item.sharedCase),
      ...(group ? [caseNavigation(item,group.peers)] : []),
      // Table offsets and statement locations refer to the original text only.
      ox ? renderOx(item,rec,showAnswer && keepOxKey) : el("div", { class: editedStem ? "stem-zone structured-stem" : "stem-zone", "data-hl-zone": editedStem ? 'admin-stem-'+window.SCHContentCore.readingId(item.stem) : stemZone(item) },
        group ? [el('div',{class:'case-context'},group.common.replace(/\n/g,' ')),
          renderStem(displayStem.slice(group.common.length))] :
        movedFormula ? el('p',{class:'stem structured-stem'},displayStem) :
        editedStem ? renderStem(item.stem) : renderStem(displayStem, stemTables, itemKey(item))),
    );

    if (linkedQuestion === item && !matches(item)) card.append(el('div', {class:'linked-question-notice'}, [
      el('p', {}, '학습 조건 밖의 연결 문항입니다. 연도·학년 등 기존 학습 조건은 유지됩니다.'),
      el('button', {type:'button',class:'ghost',onclick:()=>{
        linkedQuestion=null;queue=[];transition();commitPreferences([]);window.scrollTo({top:0});
      }}, '학습 목록으로 돌아가기'),
    ]));
    if (ungraded) card.append(el('p',{class:'source-label question-notice'},item.stemMissing
      ? '발문 누락 · 채점 보류'
      : '정답 미확정 · 채점 보류'));
    else if (item.questionNotice && !editedStem && !editedChoices &&
      !/(?:발문을 정리했습니다|일부 보기는 원문 해설에 따라 복원되어 있습니다|어떤 회차의 보기인지는 구분되지 않습니다)/.test(item.questionNotice)) card.append(el('p', {class:'source-label question-notice'}, item.questionNotice));
    if (staleGrading(item)) card.append(el('p', {class:'source-label grading-revised'}, '문항 변경 · 다시 풀 수 있습니다.'));
  }

  function appendQuestionFigures(card,item){
    const correctedFigure=window.SCHContentCore.figurePage(item,item.adminCorrection?.figure);
    const figureHidden=window.SCHContentCore.hiddenFigure(item.adminCorrection?.figure);
    if (correctedFigure) {
      card.append(el('div',{class:'question-figures corrected-figure'},
        renderSourceFigure(correctedFigure,item.no+'번 문제 그림')));
    } else if (!figureHidden && item.questionFigureRegions?.length) {
      card.append(el('div', {class:'question-figures'}, item.questionFigureRegions.map((region,i) =>
        renderSourceFigure(region, `${item.no}번 문제 그림 ${i+1}`))));
    } else if (!figureHidden && item.images?.length && !item.hideQuestionFigures) {
      card.append(
        el("div", { class: "images" }, item.images.filter(src=>!item.sourceTableImages?.question?.includes(src)).map((src) =>
          renderArtwork(item,false,src),
        )),
      );
    }
    return figureHidden;
  }

  function appendChoices(card,{item,original,editedChoices,ox,ungraded,manual,rec,multi,graded,showAnswer,selection}){
    const list = el("ol", { class: "choices" });
    const picturesOnly=item.choiceMedia && item.choices.every((text,i)=>Study.blankChoice(item,i+1)||
      (item.choiceMedia[i+1] && [`그림 ${CIRCLED[i]}`,`사진 ${CIRCLED[i]}`].includes(text)));
    if(picturesOnly)list.classList.add('picture-choices');
    if(item.choiceLabels && multi && !graded)card.append(el('div',{class:'letter-guide'},[
      el('strong',{},'복수 선택 · 2개 이상 고르기'),
      el('span',{class:'letter-count',role:'status'},'')
    ]));
    if (ox) card.append(el('p',{class:'no-choices'},'각 문장의 O 또는 X를 선택하고 해설에서 답을 확인하세요.'));
    else if (!item.choices.length && !ungraded && !item.imported && !item.legacySource) {
      card.append(el("p", { class: "no-choices" }, "선지가 복원되지 않은 문제입니다. 해설에서 정답을 확인하세요."));
    }
    item.choices.forEach((text, i) => {
      const n = i + 1;
      const classes = ["choice"];
      if(Study.blankChoice(item,n)){
        list.append(el('li',{},el('button',{type:'button',class:'choice blank-choice',disabled:'',
          'aria-label':n+'번 원문 공란'},el('span',{class:'num'},CIRCLED[i]??n+'.'))));
        return;
      }
      if (showAnswer && item.answer.includes(n)) classes.push("correct");
      if (graded && !rec.self && rec.picked.includes(n) && !item.answer.includes(n)) classes.push("wrong");
      if (graded && rec.self && rec.picked.includes(n)) classes.push("selected");
      if (!graded && selection.includes(n)) classes.push("selected");

      const media=item.choiceMedia?.[n], missing=item.choiceMediaMissing?.includes(n);
      const zone = editedChoices && original.choices[i] !== text
        ? `admin-ch-${i}-${window.SCHContentCore.readingId(text)}` : choiceZone(item,i);
      const body=el('span',{class:'choice-content'},el("span", { "data-hl-zone": zone, ...(editedChoices ? {class:'structured-stem'} : {}) }, renderReadableText(text)));
      SCHMath.render(body,item,'choice:'+i);
      if(media)body.append(renderChoiceMedia(media,`${n}번 선택지 그림`));
      if(missing)body.append(el('span',{class:'choice-missing'},'원문 사진 미복원'));
      const btn = el("button", { class: classes.join(" "), type: "button", onclick: () => { if (!tool) pick(item, n); } }, [
        el("span", { class: "num" }, item.choiceLabels?Reviewed.label(item,n):CIRCLED[i] ?? `${n}.`),
        body,
      ]);
      if(multi)btn.setAttribute('aria-pressed',String((rec?.picked||selection).includes(n)));
      if (graded) btn.disabled = true;
      const row=el('li',{class:media?'choice-with-media':''},btn);
      if(!showAnswer)addElimination(row,item,n);
      if(media)row.append(el('button',{type:'button',class:'choice-zoom', 'aria-label':`${n}번 선택지 그림 확대`,onclick:()=>openLightbox(media.src,media)},'확대'));
      list.append(row);
    });
    if (list.childElementCount) card.append(list);
    if(fragmentOf(item))card.append(el('div',{class:'linked-question-notice'},[
      '앞 문항의 해설에서 나뉜 부분입니다. ',
      el('a',{href:'?subject='+item.sid+'&question='+adjacentNo(item,-1)},'원래 문항으로 이동')
    ]));
    const protectedSource = item.questionSourceAfterAnswer || item.sourceCombined || item.sourcePageFallback;
    const preview = manual && !showAnswer && protectedSource;
    const questionSource = renderSourcePanel(item, preview ? SCHStudyView.questionPreview(item) : item);
    if (questionSource && (manual || !item.questionSourceAfterAnswer)) card.append(questionSource);
    return questionSource;
  }

  function appendStudyActions(card,{item,manual,rec,multi,graded,showAnswer,openComments}){
    const actions = el("div", { class: "actions" });
    if (manual) {
      const inNotebook = Study.inWrongReview(rec) || Study.inWrongReview(rec,true);
      const group = el('div',{class:'notebook-choice',role:'group','aria-label':'풀이 완료 및 오답노트 선택'});
      for (const [include,label] of [[false,'오답노트에서 제외'],[true,'오답노트에 포함']]) {
        group.append(el('button',{type:'button','data-notebook':include?'include':'exclude',
          'aria-pressed':String(graded && include===inNotebook),onclick:()=>chooseNotebook(item,include)},label));
      }
      group.append(graded
        ? el('span',{class:'result',role:'status'},inNotebook?'풀이 완료 · 오답노트에 포함':'풀이 완료 · 오답노트에서 제외')
        : el('span',{class:'saved-reason'},'어느 쪽을 선택해도 푼 문제로 기록돼요.'));
      actions.append(group);
    }
    if (!graded && multi) {
      actions.append(el("button", { type: "button", class:item.choiceLabels?'letter-submit':'', onclick: () => submitMulti(item) },
        item.choiceLabels?'선택한 답 채점하기':`채점 (${item.answer.length}개 고르기)`));
    }
    if (!graded && (!prefs.reveal || blindReview() || retrying.has(itemKey(item)))) {
      actions.append(el("button", { type: "button", class: "ghost", onclick: () => togglePeek(item) },
        peeked.has(itemKey(item)) ? "해설 닫기" : "해설 보기"));
    }
    if (graded) {
      actions.append(el("button", { type: "button", class: "ghost", onclick: () => retry(item) }, "다시 풀기"));
    }
    const historyRecord = record(item);
    if (!manual && Study.wrongCount(historyRecord)) {
      actions.append(el('button', {type:'button',class:'ghost dismiss-wrong-btn',onclick:()=>{
        const latest = record(item);
        setRecord(item,{...latest,excludeWrong:!latest.excludeWrong});
        rerenderCard(item); renderStats();
      }},historyRecord.excludeWrong ? '오답노트에 다시 포함' : '오답노트에서 제외'));
      if (historyRecord.excludeWrong) actions.append(el('span',{class:'saved-reason'},'오답노트에서 제외됨'));
    }
    const hasNote = Boolean(getNote(item).trim());
    const memoBtn = el("button", {
      type: "button",
      class: "ghost memo-btn" + (hasNote ? " has-note" : ""),
      onclick: () => {
        openMemos.has(itemKey(item)) ? openMemos.delete(itemKey(item)) : openMemos.add(itemKey(item));
        rerenderCard(item);
      },
    }, hasNote ? "메모 있음" : "메모");
    actions.append(memoBtn);
    const writeBtn=el('button',{type:'button',class:'ghost open-ink','data-icon':'pen','aria-haspopup':'dialog',
      title:'문제와 해설을 이어서 보고 손필기하기',onclick:()=>window.SCHInk.open(item,showAnswer||filter==='ink')},hasInk(item)?'손필기 있음':'손필기');
    actions.append(writeBtn);
    const bookmarkBtn = el("button", { type: "button", class: "ghost bookmark-btn",
      "aria-pressed": String(bookmarks[item.sid]?.[item.no] === true), onclick: () => {
        bookmarks[item.sid] ??= {};
        if (bookmarks[item.sid][item.no]) delete bookmarks[item.sid][item.no];
        else bookmarks[item.sid][item.no] = true;
        saveBookmarks(); updateBookmarkStatus(item); renderCollections();
        if (filter === 'saved' && !isSaved(item)) transition();
      } }, bookmarks[item.sid]?.[item.no] ? "보관 중" : "별도 보관");
    actions.append(bookmarkBtn);
    const reportBtn = el('button', {type:'button', class:'ghost report-question', 'data-icon':'flag', 'aria-haspopup':'dialog', onclick:()=>window.SCHReport?window.SCHReport.open(item,reportBtn):SCHFeatures.run(()=>{if(reportBtn.isConnected)window.SCHReport.open(item,reportBtn);})}, '문제 오류 제보');
    actions.append(el('button',{type:'button',class:'ghost discuss-question','data-icon':'chat',
      'aria-haspopup':'dialog',onclick:openComments},['댓글',el('span',{class:'comment-tally',hidden:''})]));
    actions.append(reportBtn);
    actions.append(el("span", { class: "saved-reason" }, getNote(item).trim() || getAiNote(item).trim() ? "메모로 자동 보관" : ""));
    actions.append(el("button", {
      type: "button",
      class: "ghost ai-ask-btn",
      title: "이 문제에 대해 AI 튜터에게 질문",
      onclick: () => openChatForItem?.(item),
    }, "AI 튜터"));
    if (graded && !manual) {
      actions.append(el("span", { class: "result " + (rec.ok ? "ok" : "bad"), role: "status" }, rec.ok ? "정답" : "오답"));
    }
    card.append(actions);
    if(item.choiceLabels && multi && !graded)updateLetterSelection(card,item);

    if (openMemos.has(itemKey(item)) || hasNote) {
      if (openMemos.has(itemKey(item))) {
        const statusEl = el("span", {role:"status"}, hasNote ? "저장됨" : "");
        const ta = el("textarea", { placeholder: "이 문제에 대한 메모를 입력하세요…", "aria-label": "문제 메모", name: "questionMemo", autocomplete: "off" });
        ta.value = getNote(item);
        ta.addEventListener("input", () => {
          setNote(item, ta.value);
          const nowHas = Boolean(ta.value.trim());
          memoBtn.classList.toggle("has-note", nowHas);
          memoBtn.textContent = nowHas ? "메모 있음" : "메모"; window.SCHUI?.decorate(memoBtn);
          statusEl.textContent = nowHas ? "저장됨" : "";
        });
        const clearBtn = el("button", {
          type: "button",
          class: "ghost",
          onclick: () => {
            if(!confirm('이 문제의 메모를 삭제할까요?'))return;
            ta.value = "";
            setNote(item, "");
            openMemos.delete(itemKey(item));
            if (filter === 'saved' && !isSaved(item)) transition();
            else rerenderCard(item);
          },
        }, "메모 삭제");
        card.append(el("div", { class: "memo-box" }, [
          ta,
          el("div", { class: "memo-foot" }, [statusEl, clearBtn]),
        ]));
      }
    }
  }

  // This is the only path allowed to append answer text, images and AI notes.
  function appendExplanation(card,{item,original,editedStem,editedChoices,ungraded},questionSource,figureHidden){
    const d = item.adminCorrection;
    const editedExplanation = hasEditedExplanation(item, original);
    const editedAnswer = original && [...original.answer].sort((a,b)=>a-b).join(',') !== [...item.answer].sort((a,b)=>a-b).join(',');
    // A changed key supersedes old grading advice, but the original
    // explanation remains the main text until its contents actually change.
    const showOriginalReview = !editedExplanation && !editedAnswer;
    const editNotes = d ? [
      editedAnswer && d.reason !== '커뮤니티 직접 수정' ? el('p', {class:'source-label'}, d.reason) : null,
      d.references.length ? el('ul', {}, d.references.map(url=>el('li',{},el('a',{href:url,target:'_blank',rel:'noopener noreferrer'},url)))) : null,
    ].filter(Boolean) : [];
    if (editedStem || editedChoices) {
      // Keep the old ranges available without applying them to different text.
      card.append(el('details',{class:'previous-question'},[
        el('summary',{},'정정 전 지문·보기와 기존 형광펜'),
        ...(!editedExplanation ? editNotes : []),
        editedStem ? el('div',{'data-hl-zone':stemZone(original)},renderStem(original.stem,original.sourceTables?.question,itemKey(original))) : null,
        ...original.choices.flatMap((text,i)=>text === item.choices[i] ? [] :
          [el('p',{},[`${i+1}. `,el('span',{'data-hl-zone':choiceZone(original,i)},text)])]),
      ]));
    } else if (!editedExplanation && editNotes.length) {
      if (questionSource) questionSource.append(...editNotes);
      else card.append(el('details',{class:'previous-question'},[el('summary',{},'문제 수정 근거'), ...editNotes]));
    }
    if (item.editorialPreviousChoices) card.append(el('details',{class:'previous-question'},[
      el('summary',{},'오탈자 수정 전 보기·기존 형광펜'),
      ...item.editorialPreviousChoices.flatMap((text,i)=>text === item.choices[i] ? [] : [el('p',{},[`${i+1}. `,el('span',{'data-hl-zone':`ch-${i}`},text)])]),
    ]));
    if (item.learnerPreviousQuestion) {
      const old = item.learnerPreviousQuestion;
      const prefix = old.revised ? 'revised-' : '';
      card.append(el('details', {class:'previous-question learner-previous-question'}, [
        el('summary', {}, '이전 문제와 형광펜'),
        el('div', {'data-hl-zone':`${prefix}stem`}, renderStem(old.stem)),
        el('ol', {}, old.choices.map((text,i)=>el('li', {'data-hl-zone':`${prefix}ch-${i}`},text))),
      ]));
    }
    if (item.previousQuestion) {
      const old = item.previousQuestion;
      const previous = el('details', {class:'previous-question'}, [
        el('summary', {}, '정리 전 문제·보기와 기존 형광펜 표시'),
        el('div', {'data-hl-zone':'stem'}, renderStem(old.stem)),
        el('ol', {}, old.choices.map((text,i)=>el('li', {'data-hl-zone':`ch-${i}`},text))),
      ]);
      card.append(previous);
    }
    if (questionSource && !questionSource.parentNode) card.append(questionSource);
    if (!figureHidden && item.hideQuestionFigures && item.images?.length) card.append(el('details', {class:'previous-question'}, [
      el('summary', {}, '원문 참고 그림 보기'),
      el('div', {class:'images'}, item.images.map(src=>zoomImage(src, '원문 참고 그림'))),
    ]));
    // Only source-derived text is primary. Old bundled model prose is retired.
    const originalText = isSingle() && reading ? reading.trim(item,'originalAnswerText') : item.originalAnswerText;
    const selectedAnswer = d?.answerFigure;
    const answerCrop = selectedAnswer?.length && window.SCHContentCore.answerFigurePage(item,selectedAnswer);
    const defaultArt = !selectedAnswer?.length;
    const answerImages = defaultArt ? (item.images_a||[]).filter(src=>!item.sourceTableImages?.explanation?.includes(src)) : [];
    const answerFigures = defaultArt ? item.answerFigures||[] : [];
    const rawText = item.learnerExplanation || item.questionExplanation || item.recoveredExplanation || originalText || '';
    const placeholder = /추출된 원문에는 추가 텍스트 설명이 없습니다\./;
    const minimalText = !rawText || placeholder.test(rawText) || /^\s*(?:정?답\s*[:.)]?\s*)?[①-⑳\d, ]+\s*번?\s*[.)]?\s*(?:해설\s*[:)]?)?\s*$/.test(rawText);
    // Older imports point to a removed expander. Keep any real answer and
    // let the full-page fallback below show the source.
    const sourceText = rawText.replace(/(?:\s*)추출된 원문에는 추가 텍스트 설명이 없습니다\.(?: 해설 원문을 펼쳐 그림·표와 이어지는 페이지를 확인할 수 있습니다\.)?\s*$/, '');
    const answerTables = sourceText === originalText
      ? visibleTables(item.sourceTables?.explanation,sourceText,item.originalAnswerText) : item.sourceTables?.explanation;
    const zone = item.learnerExplanation ? 'learner-explain' : item.questionExplanation ? 'question-explain' : item.recoveredExplanation ? 'recovered-explain' : 'source-explain';
    const expWrap = el('div', {class:'explain' + (item.learnerExplanation ? ' learner-explanation' : '')}, [
      item.section ? el('p',{class:'answer-section'},[el('span',{},'단원'),item.section]) : null,
      el('p', {class:'answer-line'}, item.answer.length
        ? `정답: ${item.choiceLabels?Reviewed.names(item,item.answer):item.answer.map(n=>CIRCLED[n-1] || n).join(', ')}` : ungraded ? '채점 제외 · 정답 미확정' : '원문 해설에서 답을 확인하세요.'),
    ]);
    if (editedExplanation) {
      expWrap.append(el('section', {class:'admin-correction'}, [
        ...(editNotes.length ? [el('details',{class:'previous-question'},[el('summary',{},'근거 보기'),...editNotes])] : []),
        el('div', {class:'source-explanation', 'data-hl-zone':`admin-explain-${d.revision}`}, renderTableText(d.explanation,[],item.answer)),
      ]));
    }
    if(showOriginalReview){
      const note=item.answerResolution?.note;
      if(note && (!item.answer.length || item.sourceExplanationDisputed || /불일치|오류|상충|논란|정답이 다|복수 정답|이견|잘못|틀렸|정정했습니다/.test(note))){
        expWrap.append(el('p',{class:'review-caution'},note));
      }
      if(/미복원|복원되지|누락|불확실/.test(item.clinicalReview?.note||'')){
        expWrap.append(el('p',{class:'source-label'},item.clinicalReview.note));
      }
    }
    if (showOriginalReview && item.editorialReview) expWrap.append(el('ul', {class:'ai-evidence'}, item.editorialReview.references.map(ref=>el('li',{},el('a',{href:ref.url,target:'_blank',rel:'noopener noreferrer'},ref.title)))));
    if (item.sourceGroup?.length > 1) expWrap.append(el('details', {class:'related-source-explanation grouped-questions'}, [
      el('summary', {}, `같은 원문에 묶인 문제 ${item.sourceGroup.length}개`),
      el('ul', {}, item.sourceGroup.map(part => {
        const target = window.SCHContent.questions.get(window.SCHContentCore.key(item.sid,part.no));
        const label = `${Groups.number(target || part)}번 · ${part.source}`;
        return el('li', {}, part.no === item.no
          ? el('span', {'aria-current':'page'}, label+' · 현재 문항')
          : el('a', {href:'?' + new URLSearchParams({subject:item.sid,question:part.no})}, label));
      })),
    ]));
    const pair=item.sourcePair || (item.questionRevision==='pm-424-mcq'?'424-1':
      item.sid==='pm' && item.no==='424-1' && item.oxAnswers?'424':null);
    if (pair) {
      const other = window.SCHContent.questions.get(window.SCHContentCore.key(item.sid,pair));
      if (other) expWrap.append(el('p',{class:'source-pair'},el('a',{
        href:'?' + new URLSearchParams({subject:other.sid,question:other.no})
      }, `따로 풀기 · ${Groups.number(other)}번 · ${other.source}`)));
    }
    const sourceSection = editedExplanation ? el('details', {class:'related-source-explanation'}, el('summary',{},'정정 전 해설·원문 확인')) : expWrap;
    if (item.sourceExplanationDisputed) sourceSection.append(el('p',{class:'review-caution'},'원문 해설 오류 제보 있음'));
    const sourceBody = item.sourceExplanationDisputed && (!editedAnswer || editedExplanation)
      ? el('details', {class:'related-source-explanation disputed-explanation'}, [el('summary',{},'원문 해설 확인')]) : sourceSection;
    let restoredPlates=false;
    const fallbackArt=()=>{ if(restoredPlates){
      restoredPlates=false;
      sourceSection.append(el('div',{class:'images'},answerImages.map(src=>renderArtwork(item,true,src))));
    }};
    const placed=Reviewed.placeDiagrams(sourceText,SCHMath.layouts(item,'explanation',sourceText,answerTables),answerFigures);
    if (sourceText) sourceBody.append(el('div', {class:'source-explanation', 'data-hl-zone':readingZone(item,zone)},
      renderTableText(sourceText, placed.layouts, item.answer,item)));
    else if (item.imported && item.bodyHtml) {
      const original = el('div', {'data-hl-zone':'explain', html:item.bodyHtml});
      const text = original.querySelector('.source-explanation');
      for(const label of original.querySelectorAll('.source-label')){
        if(label.textContent.trim()==='원문 해설')label.hidden=true;
      }
      if (text && (item.sourceTables?.explanation?.length || !text.childElementCount)) {
        const raw=text.textContent;
        const plates=SCHPdfReading.originalTables(item,raw,window.DAPCHIGI.sourceDocuments?.[item.sourceDocument]?.pages,answerImages);
        restoredPlates=!!plates;
        const layouts=plates?.map(p=>({...p,onError:fallbackArt})) || SCHMath.layouts(item,'explanation',raw,item.sourceTables?.explanation);
        text.replaceChildren(renderTableText(raw,layouts,item.answer,item));
      }
      sourceBody.append(original);
    }
    else sourceBody.append(el('p', {class:'source-label'}, '별도 해설 없음'));
    // Retain marks from the old duplicate only for identical text offsets.
    if (d && !editedExplanation) {
      const source = sourceBody.querySelector('[data-hl-zone]');
      if (source?.textContent === d.explanation) source.dataset.hlAlias = `admin-explain-${d.revision}`;
    }
    if (sourceBody !== sourceSection) sourceSection.append(sourceBody);
    const sourceNote={
      'pm~28':'변수 사이의 등식','pm~31':'음성예측도의 분자',
      'pm~55':'조사망률에 곱하는 배수','su~205':'나눗셈 결과'
    }[window.SCHContentCore.key(item.sid,item.no)];
    if(sourceNote)sourceBody.append(el('small',{class:'review-caution'},
      '원문 표기를 그대로 옮겼어요. '+sourceNote+' 부분은 재확인이 필요해요.'));
    if (item.sourceExcerpt) {
      const part = item.sourceExcerpt;
      sourceSection.append(el('section',{class:'source-excerpt'},[
        el('a',{href:'?' + new URLSearchParams({subject:item.sid,question:part.no})},`참조한 해설 · ${part.no}번`),
        el('div',{class:'source-explanation','data-hl-zone':'related-excerpt'},renderReadableText(part.text)),
      ]));
    }
    if (item.editorialReview && item.originalAnswerText && item.bodyHtml) sourceSection.append(el('details',{class:'previous-question'},[
      el('summary',{},'정리 전 원문 글·기존 형광펜'),el('div',{'data-hl-zone':'explain',html:item.bodyHtml}),
    ]));
    // Answer artwork never goes in the question, even when the answer is revised.
    if(answerCrop)expWrap.append(el('div',{class:'answer-figure corrected-answer-figure'},
      renderSourceFigure(answerCrop,item.no+'번 해설 그림')));
    if (answerImages.length && !restoredPlates) {
      const art=el('div',{class:'images'},SCHFigure.distinct(item,true,answerImages).map(src=>renderArtwork(item,true,src)));
      const formulaOnly=['an~pdf-0053','lm2~pdf-0008','lm3~pdf-0016'].includes(window.SCHContentCore.key(item.sid,item.no));
      sourceSection.append(formulaOnly&&SCHMath.changes(item,'explanation',window.SCHContentCore.explanationOf(item)).length
        ? el('details',{class:'related-source-explanation'},[el('summary',{},'수식 원본 그림 보기'),art]) : art);
    }
    for (const [i,figure] of placed.remaining.entries()) {
      sourceSection.append(renderSourceFigure(figure, `${item.no}번 해설 그림 ${i+1}`));
    }
    for (const paper of item.otherPapers || []) {
      const ref={...paper, sid:item.sid, no:item.no+'@'+paper.sourceDocument};
      const label=paper.answer.length ? ' · 해당 원문 정답 '+paper.answer.map(n=>CIRCLED[n-1]).join(', ') : '';
      sourceSection.append(el('details',{class:'related-source-explanation other-paper'},[
        el('summary',{},'추가 원문 · '+paper.source),
        el('p',{class:'source-label'},'원문에 따라 보기 순서나 표현이 다를 수 있습니다.'+label),
        renderSourcePanel(ref),renderFullSource(ref)
      ]));
    }
    for (const part of item.relatedSourceExplanations || []) {
      sourceSection.append(el('details', {class:'related-source-explanation'}, [
        el('summary', {}, `관련 원문 해설 · ${part.no}번`),
        el('p', {class:'source-label'}, part.source),
        el('div', {class:'source-explanation'}, renderReadableText(SCHMath.restore({sid:item.sid,no:part.no},'explanation',part.text))),
      ]));
    }
    if (item.priorReading) {
      const marks = getHls(item);
      const previous = Object.entries(item.priorReading).filter(([zone])=>marks.some(h=>h.zone===zone));
      if (previous.length) sourceSection.append(el('details',{class:'previous-question'},[
        el('summary',{},'정리 전 글 · 기존 형광펜'),
        ...previous.map(([zone,text])=>zone==='explain' ? el('div',{'data-hl-zone':zone,html:text}) :
          el('div',{'data-hl-zone':zone}, zone.endsWith('stem') ? renderStem(text) : renderReadableText(text))),
      ]));
    }
    if (sourceSection !== expWrap) expWrap.append(sourceSection);
    const fullSource = renderFullSource(item);
    if (fullSource) {
      expWrap.append(fullSource);
      if(!restoredPlates && !editedExplanation && isSingle() && (continuedAnswer(item) ||
        (minimalText && !item.bodyHtml && defaultArt && !answerImages.length && !answerFigures.length && item.sourceAnswerPages?.length)))
        fullSource.open=true;
    }
    const {editorName,reporterName}=item.adminCorrection||{};
    const name=editorName||reporterName;
    if (typeof name === 'string' && /^[가-힣a-zA-Z0-9_]{2,16}$/.test(name)) {
      expWrap.append(el('small', {class:'report-credit'}, [
        el('bdi', {}, name), editorName?'님이 직접 수정한 페이지입니다.':'님의 제보로 수정된 페이지입니다.',
      ]));
    }
    const savedAi = getAiNote(item);
    if (savedAi || openAiEdits.has(itemKey(item))) {
      const isEditing = openAiEdits.has(itemKey(item));
      const aiBox = el("div", { class: "ai-saved-box" });
      const headBtns = [];
      if (isEditing) {
        const ta = el("textarea", { class: "ai-saved-ta", "aria-label":"저장한 AI 해설 수정", name:"aiNote", autocomplete:"off", placeholder: "저장된 AI 해설을 편집하세요…" });
        ta.value = aiDrafts.get(itemKey(item)) ?? savedAi;
        ta.addEventListener('input',()=>{
          if(ta.value===getAiNote(item))aiDrafts.delete(itemKey(item));
          else aiDrafts.set(itemKey(item),ta.value);
        });
        headBtns.push(
          el("button", {
            type: "button",
            onclick: () => {
              setAiNote(item, ta.value);
              aiDrafts.delete(itemKey(item));
              openAiEdits.delete(itemKey(item));
              if (filter === 'saved' && !isSaved(item)) transition();
              else rerenderCard(item);
            },
          }, "저장"),
          el("button", {
            type: "button",
            class: "ghost",
            onclick: () => {
              aiDrafts.delete(itemKey(item));
              openAiEdits.delete(itemKey(item));
              rerenderCard(item);
            },
          }, "취소"),
        );
        aiBox.append(
          el("div", { class: "ai-saved-head" }, [el("strong", {}, "저장된 AI 해설"), el("div", { class: "ai-saved-btns" }, headBtns)]),
          ta,
        );
      } else {
        headBtns.push(
          el("button", {
            type: "button",
            class: "ghost",
            onclick: () => {
              openAiEdits.add(itemKey(item));
              rerenderCard(item);
            },
          }, "편집"),
          el("button", {
            type: "button",
            class: "ghost",
            onclick: () => {
              if(!confirm('저장된 AI 해설을 삭제할까요?'))return;
              aiDrafts.delete(itemKey(item));
              setAiNote(item, "");
              openAiEdits.delete(itemKey(item));
              if (filter === 'saved' && !isSaved(item)) transition();
              else rerenderCard(item);
            },
          }, "삭제"),
        );
        aiBox.append(
          el("div", { class: "ai-saved-head" }, [el("strong", {}, "저장된 AI 해설"), el("div", { class: "ai-saved-btns" }, headBtns)]),
          el("div", { class: "ai-saved-body", html: renderChatMd(savedAi) }),
        );
      }
      expWrap.append(aiBox);
    }
    const targets = window.DAPCHIGI_KMLE_LINKS?.[item.sid]?.[item.no];
    const theoryIndex = window.DAPCHIGI_THEORY_INDEX;
    const from = item.sid + ':' + item.no;
    const refs = [targets].flat().filter(id=>theoryIndex?.entries[id]).map(id=>{
      const theory = theoryIndex.entries[id];
      const book = theoryIndex.books.find(b=>b.id===theory.book);
      const href = 'theory.html?' + new URLSearchParams({id,from});
      return el('a',{href}, book.title + ' · ' + theory.title);
    });
    if (refs.length) expWrap.append(el('nav', {class:'kmle-reference','aria-label':'참고할 국시내용'}, [
      el('strong', {}, '참고할 국시내용'), ...refs,
    ]));
    else expWrap.append(el('a',{class:'theory-browse',href:'theory.html?'+new URLSearchParams({from})},'국시 이론에서 직접 찾기'));
    card.append(expWrap);
  }

  function studyCard(item) {
    const card=renderCard(item);
    view.register(item,card);
    floatingAnswers?.register(card,item);
    return card;
  }

  function rerenderCard(item) {
    const old=cardFor(item);
    if(!old)return;
    const focus=old.contains(document.activeElement)&&document.activeElement.matches(':focus-visible');
    const button=focus?Array.from(old.querySelectorAll('.choice')).indexOf(document.activeElement):-1;
    const fresh=studyCard(item);
    old.replaceWith(fresh);
    if(focus){
      const node=fresh.querySelector('.result')||fresh.querySelectorAll('.choice')[button]||fresh.querySelector('.actions button');
      if(node){if(!node.matches('button'))node.tabIndex=-1;node.focus({preventScroll:true});}
    }
  }

  function renderList(list,{reuse=false,priority}={}) {
    listedItems=list;
    view.list(list,studyCard,{reuse,priority});
    $('#empty').hidden=list.length>0;
  }

  function rebuildQueue({hold=false,continuing=false}={}) {
    const previous=queue,active=queue[pos];
    const saved = Groups.find(subjects,prefs.subject,prefs.pos[prefs.subject]);
    const keepKey = queue[pos] ? itemKey(queue[pos]) : saved ? itemKey(saved) : '';
    // A live record update may skip work done on another device. Preserve
    // the local attempts and concept steps already in this tab's route.
    const history=continuing && route && filter==='unsolved' ? {
      attempts:new Set(previous.filter(q=>attemptedHere.has(itemKey(q)))),concepts:route.concepts
    } : null;
    queue = studyList(scopeItems(),queue[pos]||saved,history);
    refreshOnMove=hold&&!!active&&!queue.includes(active);
    if(refreshOnMove)queue=Session.retain(queue,previous,active);
    if(linkedQuestion && (scopeAll || subject().items.includes(linkedQuestion)) && !queue.includes(linkedQuestion)){
      queue.unshift(linkedQuestion);
    }
    const idx = queue.findIndex((it) => itemKey(it) === keepKey);
    // Keep question positions stable. The navigation steps alone include the
    // reading cards, including those from other years when explicitly enabled.
    const ordered=scopeAll||!reading?[]:sortItems(subject().items.filter(q=>
      (!section||q.section===section) && (filter!=='A'||q.mode==='A') &&
      window.DapchigiFilters.matchesYear(q,'',yearMode,gradeFilter,itemGrade(q))));
    route=reading?.plan(queue,ordered,{
      year,yearMode,allYears:prefs.readingAllYears===true,filter,query,
      state:id=>readingState(id,history),pinned:pinnedReading?.id,linked:linkedQuestion
    })||{steps:queue.map((_,pos)=>({pos})),questions:queue.map((_,i)=>i),concepts:new Map()};
    const cardStep=route.concepts.get(pinnedReading?.id||readingCard?.id);
    let next=cardStep??route.questions[idx]??0;
    if(preferIntro && cardStep===undefined){
      while(next>0 && route.steps[next-1].card && route.steps[next-1].pos===idx)next--;
    }
    preferIntro=false;
    selectStep(next);
  }

  function selectStep(index){
    stepIndex=index;
    const step=route.steps[index];
    pos=step?.pos??0;
    readingCard=step?.card||null;
  }

  let paintReading=null;
  function renderReading(card){
    const store=window.SCHConcepts;
    const title=shortTitle(subjectById.get(Groups.viewId(card.sid))?.title||card.sid);
    const years=[...new Set(card.years||[])].sort((a,b)=>b-a).map(y=>y+'년');
    const view=el('article',{class:'reading-card','data-concept-id':card.id,'aria-labelledby':'readingTitle'},[
      el('div',{class:'reading-meta'},[el('span',{},'내용 정리'),title,years.length?' · '+years.join(', '):'']),
      el('h2',{id:'readingTitle'},card.title),
      card.regions?.length?el('small',{class:'reading-source'},'원문 '+[...new Set(card.regions.map(r=>r.page))].join(' · ')+'쪽'):null,
      card.text?el('div',{class:'reading-text'},renderReadableText(card.text)):null
    ]);
    SCHMath.render(view.querySelector('.reading-text'));
    if(card.regions?.length)view.append(el('div',{class:'reading-figures'},card.regions.map((region,i)=>
      renderSourceFigure(region,card.title+' 원문 그림 '+(i+1)))));
    const buttons=el('div',{class:'reading-actions',role:'group','aria-label':'개념 학습 기록'});
    const status=el('p',{class:'reading-status',role:'status'});
    function paint(){
      const state=store?.state(card.id);
      for(const button of buttons.children)button.setAttribute('aria-pressed',String(button.dataset.reading===state));
      status.textContent=state==='review'?'다시 볼 개념에 넣었습니다.':state==='read'?'읽기 완료로 기록했습니다.':'';
    }
    for(const [state,label] of [['read','다 읽었어요'],['review','다시 볼 개념에 넣기']]){
      buttons.append(el('button',{type:'button','data-reading':state,onclick:()=>{
        if(!store?.mark(card,state)){
          status.textContent='기록을 저장할 수 없습니다. 기기의 저장 공간을 확인해 주세요.';return;
        }
        paint();renderStats();
      }},label));
    }
    paintReading=paint;
    paint();
    const links=el('div',{class:'reading-links'},el('a',{href:conceptHash},'개념노트 보기'));
    if(card.replaces)links.append(el('a',{href:'index.html?'+new URLSearchParams({subject:card.sid,question:card.replaces})},'원래 문항 보기'));
    if(stepIndex<route.steps.length-1)links.append(el('button',{type:'button','data-icon':'right',onclick:()=>go(1)},'다음으로'));
    else if(pinnedReading||filter==='unsolved')links.append(el('button',{type:'button',onclick:()=>{
      clearStudyLink();prefs.view='list';transition();commitPreferences(['view']);syncStudyURL();window.scrollTo({top:0});
    }},'학습 목록으로 돌아가기'));
    view.append(buttons,status,links);
    return view;
  }

  function renderPager(){
    const item=queue[pos];
    $("#empty").hidden = Boolean(item||readingCard);
    $("#total").textContent = queue.length;
    const position=item ? pos + 1 : 0;
    $("#jump").value = position;
    view.position(position,queue.length);
    $("#jump").max = queue.length;
    $("#jump").disabled=!queue.length;
    $("#readingPosition").hidden=!readingCard;
    $("#prev").disabled = stepIndex <= 0;
    $("#next").disabled = stepIndex >= route.steps.length - 1;
  }
  function renderSingle() {
    refreshTutor();paintReading=null;
    const main=$("#list"), item=queue[pos];
    view.clear();
    renderPager();
    if(readingCard){
      main.append(renderReading(readingCard));
      document.title=readingCard.title+' · SCH library';
      floatingAnswers?.refresh();
      return;
    }
    if (!item) return;
    main.append(studyCard(item));
    $("#activeSubjPill").textContent = shortTitle(subject().title);
    $("#subject").value = subject().id;
    document.title = `SCH library · ${shortTitle(subject().title)}`;
  }

  function rememberPosition(){
    const item=queue[pos];
    if(!isSingle()||readingCard||!item)return;
    prefs.subject=subject().id;
    prefs.pos[subject().id]=Groups.cursor(item,subject().id);
    if(Groups.members.includes(item.sid))prefs.pos[item.sid]=item.no;
  }

  // One boundary owns navigation, local persistence and the public URL.
  // Remote record patches never commit a cursor or reset a reading session.
  function transition(action='conditions',options={}){
    if(action==='records')return receiveRecords(options);
    if(!isCollection(filter)||action==='restore'||action==='filter')collectionReturn=null;
    if(action==='navigate'){
      selectStep(options.step);
      if(options.rebuild){pinnedReading=linkedQuestion=null;rebuildQueue({continuing:true});}
      rememberPosition();
      if(options.rebuild)renderScreen();else{renderSingle();renderStats();}
    }else{
      if(isSingle())rebuildQueue();
      else readingCard=pinnedReading=null;
      rememberPosition();
      renderScreen({...options,priority:panelAnchor?.id});
    }
    if(options.fields)commitPreferences(options.fields);
    else savePrefs();
    syncStudyURL();
  }

  function renderScreen(options={}) {
    $("#studiedNotice").hidden=true;
    if($("#studiedRange").open)$("#studiedRange").close();
    const single = isSingle();
    document.body.classList.toggle("single", single);
    $("#pager").hidden = !single;
    shortcuts.hint(prefs.shortcuts);
    $("#hint").hidden = !single || !$("#hint").children.length;
    for (const b of $("#view").children) {
      b.classList.toggle("active", b.dataset.view === (single ? 'single' : 'list'));
      b.setAttribute('aria-pressed', String(b.dataset.view === (single ? 'single' : 'list')));
      b.disabled = scopeAll && b.dataset.view === 'list';
    }
    $("#reveal").disabled = blindReview();
    $("#reveal").checked = !blindReview() && prefs.reveal;
    $('#floatingEnabled').checked = prefs.floatingAnswers;
    $('#readingAllYears').checked = prefs.readingAllYears===true;
    floatingAnswers?.refresh();
    const canChooseSubject=isCollection(filter);
    $("#collectionContext").hidden = !scopeAll && !canChooseSubject;
    $("#collectionLabel").hidden = canChooseSubject;
    $("#reviewSubjectField").hidden = !canChooseSubject;
    $("#leaveCollection").hidden = !scopeAll;
    $("#collectionLabel").textContent = `전체 과목 · ${{wrong:'틀린 문제',twice:'두 번 이상 틀린 문제',saved:'별도 보관문제'}[filter] || ''}`;
    $("#reviewHint").hidden = !blindReview();
    $('#empty').textContent = filter==='ink'?'손필기한 문제가 없습니다. 문제의 손필기 버튼을 눌러 보세요.':blindReview()
      ? '현재 조건에 맞는 오답이 없습니다. 다른 과목을 고르거나 학습 조건을 바꿔보세요.'
      : '조건에 맞는 문제가 없습니다. 학습 메뉴에서 연도·학년이나 문제 필터를 바꿔보세요.';
    for (const button of $('#filters').querySelectorAll('[data-filter]')) { button.classList.toggle('active',!scopeAll && button.dataset.filter === filter); button.setAttribute('aria-pressed',String(!scopeAll && button.dataset.filter === filter)); }
    if(single)renderSingle();
    else renderList(studyList(subject().items),options);
    renderStats();
  }

  function showPosition(next) {
    // A local reading mark or self-grade does not start a new unsolved session.
    const rebuild = next !== stepIndex && (refreshOnMove || linkedQuestion || pinnedReading ||
      (blindReview() && finishedReview(queue[pos])));
    session.engage();
    transition('navigate',{step:next,rebuild,fields:[]});
  }

  function go(delta) {
    const next = Math.min(Math.max(stepIndex + delta, 0), route.steps.length - 1);
    if (next === stepIndex || next < 0) return;
    showPosition(next);
    window.scrollTo({ top: 0 });
  }

  function shortTitle(title) {
    return title.replace(/\s*\(.*?\)\s*$/, "").trim() || title;
  }

  function renderSubjectTabs() {
    const tabs = $("#subjectTabs");
    if (!tabs) return;
    const curId = subject().id;
    tabs.replaceChildren(
      ...subjects.map((s) => {
        const {solved,total,percent} = completion(s.items);
        const countLabel = solved ? `${solved}/${total}` : `${total}`;
        const button = el(
          "button",
          {
            type: "button",
            role: "button",
            "aria-pressed": String(s.id === curId),
            class: "subject-tab" + (s.id === curId ? " active" : ""),
            title: `${s.term} · ${s.title} · ${solved}/${total} 풀이 (${Math.round(percent)}%)`,
            "aria-label": `${shortTitle(s.title)}, ${total}문항 중 ${solved}문항 풀이, ${Math.round(percent)}퍼센트`,
            onclick: () => selectSubject(s.id),
          },
          [
            el("span", {}, shortTitle(s.title)),
            el("span", { class: "tab-count" }, countLabel),
          ],
        );
        button.style.setProperty('--solved-percent',`${percent}%`);
        return button;
      }),
    );
  }

  function clearStudyLink(){
    linkedQuestion=pinnedReading=readingCard=null;
  }

  function selectSubject(id) {
    if (!subjects.some((s) => s.id === id)) return;
    if (!scopeAll && prefs.subject === id && $("#subject").value === id) return;
    clearStudyLink();
    if (scopeAll) filter = 'all';
    scopeAll = false;
    prefs.subject = id;
    $("#subject").value = id;
    clearDrafts();
    peeked = new Set();
    attemptedHere.clear(); retrying.clear(); openMemos.clear(); openAiEdits.clear();
    queue = [];
    section = "";
    year = "";
    gradeFilter = "";
    savePrefs();
    document.title = `SCH library · ${shortTitle(subject().title)}`;
    const pill = $("#activeSubjPill");
    if (pill) pill.textContent = shortTitle(subject().title);
    fillSections();
    fillYears();
    fillGrades();
    transition('subject',{fields:['subject','section','year','grade','filter','scopeAll']});
    window.scrollTo({ top: 0 });
  }

  const ranges=[...new Set(allItems.flatMap(window.DapchigiFilters.yearsOf))].sort((a,b)=>b-a);
  const progressYear=$('#progressYear');
  function yearOptions(label){
    return [el('option',{value:''},label),...ranges.map(y=>el('option',{value:y},y+'년 이후'))];
  }
  progressYear.replaceChildren(...yearOptions('전체 진도율'));
  function setProgressYear(value){
    progressYear.value=ranges.includes(Number(value))?value:'';
    prefs.progressYear=progressYear.value;
  }
  setProgressYear(load('dapchigi.preferences.v1',{}).app?.progressYear??prefs.progressYear);
  progressYear.onchange=()=>{
    setProgressYear(progressYear.value);
    savePrefs();
    window.DAPCHIGI_SYNC?.capturePreferences({progressYear:progressYear.value},{});
    updateAccountStats();
  };
  const format=n=>n.toLocaleString('ko-KR');
  const percentText=pct=>pct>0&&pct<0.1?'0.1% 미만':(Math.floor(pct*10)/10)+'%';
  function updateAccountStats() {
    const dialog = $('#accountDialog');
    if (!dialog?.open) return;
    const since=progressYear.value;
    const pool=since?allItems.filter(q=>window.DapchigiFilters.matchesYear(q,since)):allItems;
    const {solved,total}=completion(pool);
    const wrong=pool.filter(q=>inCollection(q,'wrong')).length;
    const rows=subjects.map(s=>{
      const items=since?s.items.filter(q=>window.DapchigiFilters.matchesYear(q,since)):s.items;
      const meter=completion(items);
      return el('li',{},[
        el('strong',{},shortTitle(s.title)),el('span',{},format(meter.solved)+' / '+format(meter.total)),
        el('b',{},meter.total?percentText(meter.percent):'—'),
        el('progress',{'aria-label':shortTitle(s.title)+' 진도율',value:meter.solved,max:meter.total||1})
      ]);
    });
    const progressBar = $('#accountProgress');
    const title=since?since+'년 이후 진도율':'전체 진도율';
    $('#progressLabel').textContent=title;
    progressBar.setAttribute('aria-label',title);
    progressBar.max = total || 1;
    progressBar.value = solved;
    const pct = total ? solved * 100 / total : 0;
    $('#accountPercent').textContent=percentText(pct);
    $('#accountTotal').textContent=(since?'':'전체 ')+format(total)+'문제 중 '+format(total-solved)+'문제 남음';
    $('#accountSolved').textContent = format(solved);
    $('#accountWrong').textContent = format(wrong);
    $('#progressDetails summary').textContent=(since?since+'년 이후 ':'')+'과목별 진도율';
    $('#subjectMeters').replaceChildren(...rows);
  }
  $('#openAccount')?.addEventListener('click', () => {
    $('#accountDialog').showModal();
    $('#accountDialog').scrollTop = 0;
    updateAccountStats();
  });
  $('#closeAccount')?.addEventListener('click', () => $('#accountDialog').close());

  function renderStats() {
    const scope=[shortTitle(subject().title),year?year+'년'+(yearMode==='since'?' 이후':''):'전체 연도',gradeFilter&&gradeFilter+'학년',section,filter!=='all'&&document.querySelector('#filters [data-filter="'+filter+'"]')?.textContent.trim()].filter(Boolean).join(' · ');
    $('#studyScope').textContent=scope; $('#studyScope').title=scope;
    updateAccountStats();
    const items = scopeItems();
    const scopeQuestions = groupedStudy() ? uniqueExams(items) : items.filter(q=>!fragmentOf(q));
    const recs = scopeQuestions.map(it => record(it)).filter(Boolean);
    const ok = recs.filter((r) => r.ok).length;
    const pct = recs.length ? Math.round((ok / recs.length) * 100) : 0;
    $("#stats").innerHTML =
      `푼 문제 <b>${recs.length}</b>/${scopeQuestions.length} · 정답 <b>${ok}</b> (${pct}%)`;
    const count = studyList(items,queue[pos]).length;
    const range = year ? `${year}년${yearMode === "since" ? " 이후 (선택 연도 포함)" : "만"}` : "전체 연도";
    $("#yearHint").textContent = `${range} · 현재 조건 ${count}문제 · 대표 출제 연도 기준${year ? " · 연도 미상 제외" : ""}`;
    renderSubjectTabs();
    renderCollections();
    const meter = completion(subject().items);
    $('#activeSubjPill').style.setProperty('--solved-percent',`${meter.percent}%`);
    $('#activeSubjPill').title = `${meter.solved}/${meter.total} 풀이 (${Math.round(meter.percent)}%)`;
  }

  function updateBookmarkStatus(item) {
    const {sid,no}=item;
    const card=cardFor(item);
    if (!card) return;
    const manual = bookmarks[sid]?.[no] === true;
    const button = card.querySelector('.bookmark-btn');
    if (button) { button.textContent = manual ? '보관 중' : '별도 보관'; button.setAttribute('aria-pressed',String(manual)); window.SCHUI?.decorate(button); }
    const reason = card.querySelector('.saved-reason');
    if (reason) reason.textContent = getNote(item).trim() || getAiNote(item).trim() ? '메모로 자동 보관' : '';
  }

  const isCollection=k=>['wrong','twice','saved','ink'].includes(k);
  const activeCollection=kind=>filter===kind && (scopeAll || !!collectionReturn);
  function inCollection(item,kind){
    if(kind==='ink')return hasInk(item);
    if(kind==='saved')return isSaved(item);
    return Study.inWrongReview(record(item),kind==='twice');
  }
  function renderCollections() {
    if(notebook.open)drawNotebook();
    for (const button of document.querySelectorAll('[data-collection]')) {
      const kind = button.dataset.collection;
      const count = allItems.filter(item=>inCollection(item,kind)).length;
      button.querySelector('.collection-count').textContent = count;
      const active=activeCollection(kind);
      button.classList.toggle('active',active);
      button.setAttribute('aria-pressed',String(active));
      button.title=active?'이전 학습으로 돌아가기':'';
    }
    if (isCollection(filter)) {
      const counts = subjects.map(s => ({subject:s,count:s.items.filter(item=>inCollection(item,filter)).length}));
      const select = $('#reviewSubject');
      select.replaceChildren(
        el('option',{value:''},`전체 과목 · ${counts.reduce((sum,row)=>sum+row.count,0)}문제`),
        ...counts.map(({subject:s,count})=>el('option',{value:s.id,title:s.title},`${count}문제 · ${shortTitle(s.title)}`))
      );
      select.value = scopeAll ? '' : prefs.subject;
      $('#reviewSubjectField > span').textContent = {ink:'손필기 과목',saved:'별도 보관 과목',twice:'2회 이상 오답 과목',wrong:'오답 과목'}[filter];
    }
  }

  const collectionFields=['subject','section','year','yearMode','grade','query','filter','scopeAll','sort','view'];
  function resetCollectionView(){
    cancelSearch();clearStudyLink();
    queue = []; pos = 0; clearDrafts(); peeked.clear(); attemptedHere.clear(); retrying.clear();
    openMemos.clear(); openAiEdits.clear(); openSourcePanels.clear();
  }

  function returnFromCollection(){
    const saved=collectionReturn;
    const sid=saved?.subject||subject().id;
    collectionReturn=null;
    resetCollectionView();
    scopeAll=false;prefs.subject=sid;
    filter=saved?.filter||'unsolved';section=saved?.section||'';query=saved?.query||'';
    year=saved?.year||'';gradeFilter=saved?.grade||'';
    panelAnchor=saved?.anchor||null;
    if(saved){
      yearMode=saved.yearMode;prefs.sort=saved.sort;prefs.view=saved.view;
      const current=Groups.find(subjects,sid,saved.cursor);
      if(saved.adjacent && current && !matches(current)){
        // A just-graded question no longer belongs in the unsolved queue.
        prefs.pos[sid]=saved.adjacent;panelAnchor=null;
      }else if(saved.cursor)prefs.pos[sid]=saved.cursor;
      else delete prefs.pos[sid];
      readingCard=reading?.get(saved.concept)||null;
      if(saved.pinned)pinnedReading=readingCard;
      if(saved.linked)linkedQuestion=current||null;
    }
    showCollectionView(collectionFields);
  }

  function openCollection(kind, sid = '', target=null) {
    if (sid && !subjectById.has(sid)) return;
    if(!isCollection(filter)){
      // Save only navigation. Attempts made during review stay in the live journal.
      const anchor=panelAnchor||view.anchor();
      const adjacent=isSingle() && queue[pos] && !linkedQuestion && !readingCard &&
        (queue.slice(pos+1).find(q=>matches(q))||queue.slice(0,pos).findLast(q=>matches(q)));
      collectionReturn={
        owner:studyOwner,subject:subject().id,section,year,yearMode,grade:gradeFilter,
        filter,query,sort:prefs.sort,view:prefs.view,cursor:prefs.pos[subject().id],
        adjacent:adjacent?Groups.cursor(adjacent,subject().id):null,
        concept:readingCard?.id,pinned:!!pinnedReading,linked:!!linkedQuestion,
        anchor:{id:anchor.id,part:anchor.part,offset:anchor.offset,scroll:anchor.scroll}
      };
    }
    panelAnchor=null;
    resetCollectionView();
    scopeAll = !sid; filter = kind; section = ''; year = ''; gradeFilter = ''; query = '';
    if (sid) prefs.subject = sid;
    if(target){
      prefs.view='single';year=notebookYear.value;yearMode='since';
      query=notebookSearch.value.trim().toLowerCase();
      queue=[target];
      if(studied(target))linkedQuestion=target;
      if(!$('#studyControls').hidden)$('#toggleBar').click();
      if(!$('#appSettings').hidden)$('#toggleSettings').click();
    }
    showCollectionView(['subject','section','year','grade','query','filter','scopeAll',...(target?['yearMode','view']:[])]);
  }

  function showCollectionView(fields){
    session.engage();
    $('#subject').value = subject().id;
    $('#activeSubjPill').textContent = shortTitle(subject().title);
    document.title = `SCH library · ${shortTitle(subject().title)}`;
    $('#yearMode').value=yearMode;$('#sort').value=prefs.sort;
    $('#search').value = query;
    fillSections(); fillYears(); fillGrades(); transition('collection',{fields});
    window.scrollTo({top:0});
  }

  // A full-window review page shares the active journal and the regular
  // grading queue, so opening it needs no second download or database query.
  const notebook=$('#notebook'),notebookYear=$('#notebookYear'),notebookSearch=$('#notebookSearch');
  const notebookSubject=$('#notebookSubject'),notebookList=$('#notebookList');
  const shelves=[...notebook.querySelectorAll('[data-shelf]')];
  let shelf='wrong',limitRows=40,results=[],returnToAccount=false,bookScroll=0;
  const conceptList=$('#conceptList'),conceptKind=$('#conceptKind'),conceptSearch=$('#conceptSearch');
  const conceptHash='#review-concepts';
  let conceptResults=[],conceptLimit=40;
  notebookYear.replaceChildren(...yearOptions('전체 연도'));
  notebookSubject.replaceChildren(el('option',{value:''},'전체 과목'),
    ...subjects.map(s=>el('option',{value:s.id},shortTitle(s.title))));

  function notebookRow(q){
    const r=record(q),hasPen=hasInk(q),tags=[];
    if(Study.wrongCount(r)&&!r.excludeWrong)tags.push(el('span',{class:'misses'},'오답 '+Study.wrongCount(r)+'회'));
    if(bookmarks[q.sid]?.[q.no])tags.push(el('span',{},'보관'));
    if(getNote(q).trim()||getAiNote(q).trim())tags.push(el('span',{},'메모'));
    if(hasPen)tags.push(el('span',{},'손필기'));
    const title=shortTitle(subjectById.get(Groups.viewId(q.sid)).title)+' '+Groups.number(q)+'번';
    const preview=String(q.stem||q.sharedCase?.text||q.originalQuestionText||'그림 문제').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
    const open=el('button',{class:'notebook-question',type:'button',onclick:()=>studyFromBook(q)},[
      el('span',{class:'notebook-meta'},[el('strong',{},title),...tags]),
      el('span',{class:'notebook-stem'},preview.slice(0,240)),
      el('small',{},q.source||q.section),
    ]);
    const li=el('li',{},[open,window.SCHUI.icon('right')]);
    if(hasPen)li.append(el('button',{type:'button',class:'notebook-ink','data-icon':'pen',
      'aria-label':title+' 손필기 열기',onclick:()=>window.SCHInk.open(q,true)},'필기 열기'));
    return li;
  }
  function showBookRows(){
    const start=notebookList.childElementCount;
    notebookList.append(...results.slice(start,limitRows).map(notebookRow));
    $('#notebookMore').hidden=limitRows>=results.length;
  }
  // Concepts have their own filters and never contribute to question scores.
  function conceptInfo(item){
    if(item.id.startsWith('kmle:'))return {kind:'theory',line:'국시 이론 · '+item.text};
    const subjectName=subjectById.get(Groups.viewId(item.sid))?.title;
    const years=item.years.map(y=>y+'년').join(', ');
    return {kind:'card',line:['읽기 카드',subjectName?shortTitle(subjectName):item.sid,years].filter(Boolean).join(' · ')};
  }
  function conceptRow(item){
    const {kind,line}=conceptInfo(item),theory=kind==='theory';
    const href=theory?'theory.html?'+new URLSearchParams({id:item.id.slice(5),from:'concepts'}):
      'index.html?'+new URLSearchParams({subject:item.sid,concept:item.id});
    const body=el('div',{class:'concept-entry'},[
      el('small',{},line),el('a',{href,class:'concept-open'},item.title)
    ]);
    if(!theory&&item.text)body.append(el('details',{},[
      el('summary',{},'내용 펼쳐보기'),el('p',{},item.text)
    ]));
    const remove=el('button',{type:'button',class:'concept-remove','aria-label':item.title+' 개념노트에서 해제',onclick:()=>{
      const i=[...conceptList.children].indexOf(remove.closest('li'));
      if(!window.SCHConcepts.mark(item,theory?null:'read')){
        $('#conceptNotice').textContent='변경할 수 없습니다. 기기의 저장 공간을 확인해 주세요.';
        return;
      }
      drawNotebook();
      $('#conceptNotice').textContent=item.title+' 항목을 개념노트에서 해제했습니다.';
      (conceptList.children[Math.min(i,conceptList.childElementCount-1)]?.querySelector('a')||$('#notebookConcepts')).focus({preventScroll:true});
    }},'해제');
    return el('li',{'data-concept-id':item.id},[body,remove]);
  }
  function showConceptRows(){
    conceptList.append(...conceptResults.slice(conceptList.childElementCount,conceptLimit).map(conceptRow));
    $('#conceptMore').hidden=conceptLimit>=conceptResults.length;
  }
  function drawConcepts(saved){
    const kind=conceptKind.value,term=conceptSearch.value.trim().toLowerCase();
    conceptResults=saved.filter(item=>{
      const info=conceptInfo(item);
      return (!kind||kind===info.kind)&&(!term||[info.line,item.title,item.text].join(' ').toLowerCase().includes(term));
    });
    $('#conceptCount').textContent=format(conceptResults.length)+'개 개념';
    $('#conceptReset').hidden=!kind&&!term;
    $('#conceptEmpty').hidden=!!conceptResults.length;
    $('#conceptEmpty').textContent=kind||term?'조건에 맞는 개념이 없습니다.':
      '다시 볼 읽기 카드와 개념노트에 추가한 국시 이론이 여기에 모입니다.';
    const top=notebook.scrollTop;
    conceptList.replaceChildren();showConceptRows();notebook.scrollTop=top;
  }
  function drawNotebook(){
    const concepts=location.hash===conceptHash,saved=window.SCHConcepts?.reviews()||[];
    $('#notebookQuestions').setAttribute('aria-pressed',String(!concepts));
    $('#notebookConcepts').setAttribute('aria-pressed',String(concepts));
    $('#notebookConceptCount').textContent=format(saved.length);
    $('#notebookQuestionPane').hidden=$('#notebookStart').hidden=concepts;
    $('#notebookConceptPane').hidden=$('#notebookTheory').hidden=!concepts;
    if(concepts){drawConcepts(saved);return;}
    const since=notebookYear.value,term=notebookSearch.value.trim().toLowerCase();
    const items=(subjectById.get(notebookSubject.value)?.items||allItems);
    const buckets={wrong:[],twice:[],saved:[],ink:[]};
    for(const q of items){
      if(!window.DapchigiFilters.matchesYear(q,since))continue;
      const kinds=[];
      for(const k of ['wrong','twice','saved','ink'])if(inCollection(q,k))kinds.push(k);
      if(kinds.length&&matchesSearch(q,term))for(const k of kinds)buckets[k].push(q);
    }
    for(const b of shelves){
      b.setAttribute('aria-pressed',String(shelf===b.dataset.shelf));
      b.querySelector('b').textContent=format(buckets[b.dataset.shelf].length);
    }
    results=sortItems(buckets[shelf]);
    const filtered=Boolean(notebookSubject.value||since||term);
    $('#notebookCount').textContent=format(results.length)+'문제';
    $('#notebookReset').hidden=!filtered;
    $('#notebookStart').disabled=!results.length;
    $('#notebookStart').textContent=shelf==='wrong'||shelf==='twice'?'다시 풀기':'문제 보기';
    $('#notebookEmpty').hidden=results.length>0;
    $('#notebookEmpty').textContent=filtered?'조건에 맞는 문제가 없습니다.':{
      wrong:'현재 틀린 문제가 없습니다.',twice:'두 번 이상 틀린 문제가 없습니다.',
      saved:'문제를 보관하거나 메모를 남기면 여기에 모입니다.',ink:'문제에 손필기를 남기면 여기에 모입니다.'
    }[shelf];
    const top=notebook.scrollTop;
    notebookList.replaceChildren();showBookRows();notebook.scrollTop=top;
  }
  function resetBookList(){
    limitRows=40;drawNotebook();notebook.scrollTop=0;
  }
  function showNotebook(){
    if(notebook.open)return;
    notebook.showModal();drawNotebook();notebook.scrollTop=bookScroll;
    document.title='오답노트 · SCH library';
  }
  function hideNotebook(){
    if(!notebook.open)return;
    bookScroll=notebook.scrollTop;notebook.close();
    document.title='SCH library · '+shortTitle(subject().title);
    if(returnToAccount){
      $('#openAccount').click();$('#openNotebook').focus({preventScroll:true});
    }
  }
  function openNotebook(source){
    returnToAccount=source==='account';
    if(returnToAccount)$('#accountDialog').close();
    const resume=source==='study';
    shelf=resume&&isCollection(filter)?filter:'wrong';
    notebookSubject.value=resume&&!scopeAll?subject().id:'';
    notebookYear.value=resume?year:returnToAccount?progressYear.value:'';
    notebookSearch.value=resume?query:'';
    conceptKind.value=conceptSearch.value=$('#conceptNotice').textContent='';
    conceptLimit=40;
    limitRows=40;bookScroll=0;
    if(location.hash!=='#review')history.pushState({notebook:true},'','#review');
    showNotebook();
  }
  function leaveNotebook(){
    if(history.state?.notebook)history.back();
    else{history.replaceState(null,'',location.href.split('#')[0]);hideNotebook();}
  }
  function studyFromBook(q){
    if(!q)return;
    returnToAccount=false;
    hideNotebook();
    history.pushState(null,'',location.href.split('#')[0]);
    openCollection(shelf,notebookSubject.value,q);
    $('#list').focus({preventScroll:true});
  }
  $('#openNotebook').onclick=()=>openNotebook('account');
  $('#menuNotebook').onclick=()=>openNotebook('menu');
  $('#backToNotebook').onclick=()=>openNotebook('study');
  $('#notebookBack').onclick=leaveNotebook;
  notebook.oncancel=e=>{e.preventDefault();leaveNotebook();};
  function followNotebookLink(){
    if(location.hash==='#review'||location.hash===conceptHash){
      if(notebook.open)drawNotebook();else showNotebook();
    }
    else if(notebook.open){hideNotebook();syncStudyURL();}
  }
  function switchBook(hash){
    if(location.hash===hash)return;
    history.replaceState(history.state,'',hash);
    $('#conceptNotice').textContent='';
    drawNotebook();notebook.scrollTop=0;
  }
  $('#notebookQuestions').onclick=()=>switchBook('#review');
  $('#notebookConcepts').onclick=()=>switchBook(conceptHash);
  conceptKind.onchange=conceptSearch.oninput=()=>{
    conceptLimit=40;$('#conceptNotice').textContent='';drawNotebook();notebook.scrollTop=0;
  };
  $('#conceptReset').onclick=()=>{conceptSearch.value=conceptKind.value='';conceptKind.onchange();};
  $('#conceptMore').onclick=()=>{conceptLimit+=40;showConceptRows();};
  window.addEventListener('sch:concept-change',event=>{
    if(readingCard&&(!event.detail?.id||event.detail.id===readingCard.id))paintReading?.();
    if(!event.detail?.id&&notebook.open)drawNotebook();
  });
  window.addEventListener('popstate',followNotebookLink);
  window.addEventListener('hashchange',followNotebookLink);
  $('#notebookStart').onclick=()=>studyFromBook(results[0]);
  $('#notebookMore').onclick=()=>{limitRows+=40;showBookRows();};
  for(const b of shelves)b.onclick=()=>{shelf=b.dataset.shelf;resetBookList();};
  notebookSubject.onchange=notebookYear.onchange=notebookSearch.oninput=resetBookList;
  $('#notebookReset').onclick=()=>{
    notebookSubject.value=notebookYear.value=notebookSearch.value='';resetBookList();
  };

  let lightboxZoom = 1, lightboxFocus = null, previousOverflow = "", lightboxRegion = null;
  function resizeLightbox() {
    const img = $("#lightbox img"), viewport = $("#lightboxViewport"), frame = $("#lightboxFrame");
    if (!img.complete || !img.naturalWidth || $("#lightbox").hidden) return;
    // Clip the original image in the DOM: file:// images cannot be exported from canvas.
    // Keep neighboring questions/answers outside the frame even when zoomed.
    const sx = lightboxRegion ? img.naturalWidth / lightboxRegion.size[0] : 1;
    const sy = lightboxRegion ? img.naturalHeight / lightboxRegion.size[1] : 1;
    const [x0,y0,x1,y1] = lightboxRegion?.rect || [0,0,img.naturalWidth,img.naturalHeight];
    const width = (x1-x0)*sx, height = (y1-y0)*sy;
    const fit = Math.min((viewport.clientWidth - 32) / width, (viewport.clientHeight - 32) / height, 1);
    const scale = fit * lightboxZoom;
    frame.style.width = `${width*scale}px`; frame.style.height = `${height*scale}px`;
    img.style.cssText = `width:${img.naturalWidth*scale}px;height:${img.naturalHeight*scale}px;left:${-x0*sx*scale}px;top:${-y0*sy*scale}px;`;
    $("#zoomLevel").textContent = `${lightboxZoom}×`;
    $("#zoomOut").disabled = lightboxZoom <= 1;
    $("#zoomIn").disabled = lightboxZoom >= 4;
  }
  function closeLightbox() {
    $("#lightbox").hidden = true;
    document.body.style.overflow = previousOverflow;
    lightboxFocus?.focus?.({ preventScroll: true });
  }
  function openLightbox(src, region = null) {
    const box = $("#lightbox");
    lightboxFocus = document.activeElement;
    previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    lightboxZoom = 1;
    lightboxRegion = region;
    box.querySelector("img").classList.toggle('faint-scan', Boolean(region?.faintScan));
    box.querySelector("img").onload = resizeLightbox;
    box.querySelector("img").src = SCHAssets.path(src);
    box.hidden = false;
    $("#lightboxViewport").scrollTo(0, 0);
    resizeLightbox();
    $("#closeLightbox").focus();
  }

  function bindStudiedRange() {
    const dialog=$('#studiedRange'), form=$('#studiedForm'), notice=$('#studiedNotice');
    const from=$('#studiedFrom'), to=$('#studiedTo'), preview=$('#studiedPreview');
    const apply=$('#studiedApply'), history=$('#studiedHistory'), error=$('#studiedError');
    let slots=[], owner, baseline;
    const questionLabel=q=>shortTitle(subjectById.get(Groups.viewId(q.sid)).title)+' '+Groups.number(q)+'번';
    const rangeLabel=items=>questionLabel(items[0])+(items.length>1?' ~ '+questionLabel(items.at(-1)):'');
    function showError(message) {
      error.hidden=false;
      error.textContent=message;
    }
    function previewRange(){
      const items=Study.studyRange(slots,from.value,to.value);
      apply.disabled=!items?.length;
      preview.dataset.invalid=String(!items && !!(from.value&&to.value));
      if(!items){
        preview.textContent=Number(from.value)>Number(to.value)&&to.value&&Number(from.value)<=slots.length
          ? '끝 순번은 시작 순번과 같거나 더 커야 해요.'
          : '1부터 '+format(slots.length)+'까지의 순번을 입력하세요.';
        return;
      }
      if(!items.length){
        preview.textContent='이 구간에는 제외할 문제가 없어요.';
        return;
      }
      const skipped=Number(to.value)-Number(from.value)+1-items.length;
      const wrong=items.filter(q=>Study.inWrongReview(record(q))||Study.inWrongReview(record(q),true)).length;
      preview.replaceChildren(
        el('strong',{},items.length+'문제 · '+rangeLabel(items)),
        el('p',{},'선택한 문제를 정답으로 기록하고 풀이 목록에서 숨겨요.'),
      );
      if(wrong)preview.append(el('p',{},'오답노트에서도 '+wrong+'문제가 빠져요. 누적 오답 횟수는 유지돼요.'));
      if(skipped)preview.append(el('p',{},'개념이나 필터 밖의 항목 '+skipped+'개는 건너뛰어요.'));
    }

    function change(items,at,restore=false){
      if(!items?.length)return;
      // The current page may have been left open during a sign-in or a
      // progress change in another tab. Never overwrite the newer snapshot.
      if(owner!==studyOwner || owner!==(localStorage.getItem('dapchigi.sync.owner')||'guest') ||
         baseline!==localStorage.getItem(STORE_KEY) || JSON.stringify(progress)!==(baseline || '{}')){
        if(!dialog.open)dialog.showModal();
        showError('계정이나 풀이 기록이 바뀌었어요. 새로고침 후 다시 선택하세요.');
        apply.disabled=true;
        return;
      }
      if(restore && items.some(q=>record(q)?.studiedAt!==at))return;
      const next=Study.changeStudied(progress,items,at,restore);
      try { saveStudy('progress',STORE_KEY,next); }
      catch {
        if(!dialog.open)dialog.showModal();
        showError('기기에 저장할 수 없어요. 저장 공간을 확인해 주세요.');
        return;
      }
      Object.assign(progress,next);
      baseline=localStorage.getItem(STORE_KEY);
      for(const q of items){
        clearDraft(q);
        peeked.delete(itemKey(q)); attemptedHere.delete(itemKey(q)); retrying.delete(itemKey(q));
      }
      // Preserve the visible question or move forward past the selected block.
      if(isSingle() && !restore && queue[pos] && excludedFromStudy(queue[pos])){
        const nextPos=queue.findIndex((q,i)=>i>pos&&!excludedFromStudy(q));
        pos=nextPos>=0?nextPos:Math.max(0,queue.findLastIndex(q=>!excludedFromStudy(q)));
      }
      clearStudyLink();
      dialog.close();
      transition();
      commitPreferences([]);
      notice.replaceChildren(el('span',{},items.length+(restore?'문제의 이전 기록을 복원했어요.':'문제를 정답 처리하고 제외했어요.')));
      if(!restore)notice.append(el('button',{type:'button',onclick:()=>change(items,at,true)},'되돌리기'));
      notice.hidden=false;
    }

    function open(){
      error.hidden=true;
      owner=studyOwner;
      baseline=localStorage.getItem(STORE_KEY);
      // Use exactly the rendered order. Grading may have changed filter
      // membership while the original positions are still on the screen.
      slots=(isSingle()?queue:listedItems).map((q,i)=>{
        const concept=isSingle() && route?.steps[route.questions[i]]?.card;
        return concept || fragmentOf(q) || (q===linkedQuestion&&!matches(q)) || studied(q) ? null : q;
      });
      const scope=scopeAll?'전체 과목':shortTitle(subject().title);
      $('#studiedScope').textContent=scope+' · 현재 목록 '+format(slots.length)+'문제';
      form.hidden=!slots.some(Boolean);
      $('#studiedHelp').textContent=form.hidden?'지금 목록에 제외할 문제가 없어요.':
        '현재 필터와 정렬을 적용한 '+(isSingle()?'상단 위치 칸의 순번':'목록의 순서')+'을 사용해요. 문항에 적힌 고유 번호와 다를 수 있어요.';
      from.max=to.max=String(slots.length);
      from.value='1';
      to.value='';
      to.placeholder=slots.length?'최대 '+format(slots.length):'';
      previewRange();
      const batches=new Map();
      for(const q of scopeItems()){
        const at=record(q)?.studiedAt;
        if(!at)continue;
        if(!batches.has(at))batches.set(at,[]);
        batches.get(at).push(q);
      }
      history.hidden=!batches.size;
      history.open=form.hidden && !!batches.size;
      history.querySelector('summary').textContent='제외한 구간 보기 · '+batches.size+'개';
      $('#studiedBatches').replaceChildren(...[...batches].sort(([a],[b])=>b-a).map(([at,items])=>{
        const label=new Date(at).toLocaleString('ko-KR',{month:'numeric',day:'numeric',hour:'numeric',minute:'2-digit'});
        return el('div',{class:'studied-batch'},[
          el('span',{},[items.length+'문제 · '+label,el('small',{},rangeLabel(items))]),
          el('button',{type:'button','data-restore-range':at,onclick:()=>change(items,at,true)},'제외 취소')
        ]);
      }));
      dialog.showModal();
      dialog.scrollTop=0;
    }
    // Invalidate previews when the queue, grades or account changes.
    for(const name of ['dapchigi:remote','sch:content-changed','sch:ink'])window.addEventListener(name,()=>{
      if(dialog.open)dialog.close();
      notice.hidden=true;
    });
    $('#openStudiedRange').addEventListener('click',open);
    $('#studiedClose').addEventListener('click',()=>dialog.close());
    form.addEventListener('input',previewRange);
    form.addEventListener('submit',e=>{
      e.preventDefault();
      if(!apply.disabled)change(Study.studyRange(slots,from.value,to.value),Date.now());
    });
  }

  function resetAll() {
    const sid = subject().id;
    const shared=subject().items.some(q=>q.alsoIn)?'\n다른 과목과 공유하는 문항의 기록도 함께 초기화됩니다.':'';
    if (!confirm(`"${subject().title}"\n\n풀이 기록, 필터, 검색을 모두 지우고 첫 문제로 돌아갈까요?${shared}`)) return;
    clearStudyLink();
    for(const q of subject().items)if(progress[q.sid])delete progress[q.sid][q.no];
    saveProgress();
    clearDrafts();
    peeked = new Set();
    filter = "all";
    scopeAll = false; prefs.subject = sid;
    attemptedHere.clear(); retrying.clear();
    query = "";
    section = "";
    year = "";
    yearMode = "since";
    gradeFilter = "";
    prefs.yearMode = yearMode;
    $("#section").value = "";
    $("#year").value = "";
    $("#yearMode").value = yearMode;
    $("#grade").value = "";
    fillYears();
    $("#search").value = "";
    for (const b of $('#filters').querySelectorAll('[data-filter]')) b.classList.toggle("active", b.dataset.filter === "all");
    prefs.reveal = false;
    prefs.sort = "default";
    $("#reveal").checked = false;
    $("#sort").value = "default";
    for(const id of [subject().id,...(subject().members || [])])delete prefs.pos[id];
    queue = [];
    pos = 0;
    savePrefs();
    transition();
    commitPreferences();
    window.scrollTo({ top: 0 });
  }

  // ---- events ----

  function onKey(e) {
    if (e.target.closest('dialog')) return;
    if (e.key === "Escape") {
      if (!$("#lightbox").hidden) { closeLightbox(); return; }
      if (!$("#canvasModal").hidden) { $("#canvasModal").hidden = true; return; }
      if (!$("#chatPane").hidden) { toggleChatPane(false); return; }
      return;
    }
    if (!$("#lightbox").hidden) return;
    if (!$("#canvasModal").hidden) return;
    if (e.target.closest("#studyControls, #appSettings")) return;
    if ([" ", "Enter"].includes(e.key) && e.target.closest("button, summary, a")) return;
    if (e.target.closest("input, select, textarea, [contenteditable], #floatingAnswers, #chatPane")) return;
    const action = shortcuts.match(e,prefs.shortcuts);
    if (action<0 || (readingCard && action!==0 && action!==1)) return;
    if (action===4) {
      e.preventDefault();
      if (!$("#chatPane").hidden) { toggleChatPane(false); return; }
      const active = e.target.closest(".card") || Array.from(document.querySelectorAll("#list .card")).find(card=>card.getBoundingClientRect().bottom>120);
      if(active)openChatForItem(itemForCard(active));
      else toggleChatPane(true);
      return;
    }
    if(!isSingle()) return;
    const item = queue[pos];
    e.preventDefault();
    if (action===0) go(-1);
    else if (action===1) go(1);
    else if (!item) return;
    else if (action===3) submitMulti(item);
    else if (action===2) togglePeek(item);
    else if (action>=5 && action-4<=item.choices.length) pick(item,action-4);
  }

  function bindSwipe() {
    let x0 = null, y0 = null;
    const main = $("#list");
    main.addEventListener("touchstart", (e) => {
      if (tool) return;
      x0 = e.touches[0].clientX;
      y0 = e.touches[0].clientY;
    }, { passive: true });
    main.addEventListener("touchend", (e) => {
      if (!isSingle() || x0 == null || tool) return;
      const dx = e.changedTouches[0].clientX - x0;
      const dy = e.changedTouches[0].clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 60 && Math.abs(dy) < 50) go(dx < 0 ? 1 : -1);
    }, { passive: true });
  }

  function fillSections() {
    const sel = $("#section");
    const names = [...new Set(scopeItems().map((it) => it.section))];
    sel.replaceChildren(
      el("option", { value: "" }, `전체 단원 (${scopeItems().length})`),
      ...names.map((name) => {
        const n = scopeItems().filter((it) => it.section === name).length;
        return el("option", { value: name }, `${name} (${n})`);
      }),
    );
    sel.value = names.includes(section) ? section : "";
    section = sel.value;
  }

  function fillYears() {
    const sel = $("#year");
    const years = [...new Set(scopeItems().flatMap(window.DapchigiFilters.yearsOf))].sort((a, b) => b - a);
    if(yearMode==='since'&&ranges.includes(Number(year))&&!years.includes(Number(year))){
      years.push(Number(year));years.sort((a,b)=>b-a);
    }
    sel.replaceChildren(
      el("option", { value: "" }, "전체 연도"),
      ...years.map((y) => {
        const n = scopeItems().filter((it) => window.DapchigiFilters.matchesYear(it, y, yearMode)).length;
        return el("option", { value: String(y) }, `${y}년${yearMode === "since" ? " 이후" : ""} (${n})`);
      }),
    );
    sel.value = years.includes(Number(year)) ? year : "";
    year = sel.value;
  }

  function fillGrades() {
    const sel = $("#grade");
    if (!sel) return;
    const grades = [...new Set(scopeItems().flatMap(q=>[itemGrade(q),...window.DapchigiFilters.papers(q).map(p=>p.grade)]).filter(Boolean))].sort();
    sel.replaceChildren(
      el("option", { value: "" }, "전체 학년"),
      ...grades.map((g) => {
        const n = scopeItems().filter(it=>window.DapchigiFilters.matchesYear(it,'',yearMode,g,itemGrade(it))).length;
        return el("option", { value: g }, `${g}학년 (${n})`);
      }),
    );
    sel.value = grades.includes(gradeFilter) ? gradeFilter : "";
    gradeFilter = sel.value;
  }

  function init() {
    if (!subjects.length) {
      $("#list").textContent = "문항집을 불러오지 못했습니다. 새로고침 후 다시 확인해 주세요.";
      return;
    }
    const urlParams=new URLSearchParams(location.search);
    const rawSubj=urlParams.get('subject');
    const urlSubj=rawSubj==='pathology'?Groups.viewId(rawSubj,urlParams.get('question'),urlParams.get('section')):rawSubj;
    if(Groups.members.includes(prefs.subject)){const old=prefs.subject;prefs.subject=Groups.viewId(old);if(!prefs.pos[prefs.subject]){const saved=Groups.find(subjects,old,prefs.pos[old]);if(saved)prefs.pos[prefs.subject]=Groups.cursor(saved);}}
    if(urlSubj&&subjectById.has(Groups.viewId(urlSubj))&&Groups.viewId(urlSubj)!==prefs.subject){prefs.subject=Groups.viewId(urlSubj);section='';year='';gradeFilter='';scopeAll=false;filter='all';}
    for(const name of ['section','year','yearMode','grade','filter','scopeAll','query','sort','view']){
      if(!urlParams.has(name))continue;
      const value=name==='scopeAll'?urlParams.get(name)==='true':urlParams.get(name);
      if(!Preferences.valid('app',name,value))continue;
      if(name==='section')section=value;else if(name==='year')year=value;else if(name==='yearMode')yearMode=value;
      else if(name==='grade')gradeFilter=value;else if(name==='filter')filter=value;else if(name==='scopeAll')scopeAll=value;
      else if(name==='query')query=value;else prefs[name]=value;
    }
    const origin=history.state?.collectionReturn;
    if(isCollection(filter)&&origin?.owner===studyOwner&&subjectById.has(origin.subject))collectionReturn=origin;
    const requested=reading?.get(urlParams.get('concept'));
    if(requested && subject().items.some(q=>q.sid===requested.sid)){
      prefs.view='single';scopeAll=false;readingCard=requested;
      if(!urlParams.has('view'))pinnedReading=requested;
    }
    const urlQuestion=requested?null:urlParams.get('question');
    const targetQuestion=Groups.find(subjects,rawSubj || prefs.subject,urlQuestion);
    const explicitQuestionLink=Boolean(targetQuestion && !urlParams.has('view'));
    if(targetQuestion){
      prefs.view='single';prefs.pos[prefs.subject]=Groups.cursor(targetQuestion,prefs.subject);
      // A shared question link may override filters. A saved app cursor
      // should not reinsert a just-finished item on refresh.
      if(explicitQuestionLink || (filter!=='unsolved' && !matches(targetQuestion) && !excludedFromStudy(targetQuestion) && !finishedReview(targetQuestion)))linkedQuestion=targetQuestion;
    }
    $('#search').value=query;
    const sel = $("#subject");
    for(const term of new Set(subjects.map(s=>s.term))){
      sel.append(el('optgroup',{label:term},subjects.filter(s=>s.term===term).map(s=>
        el("option", { value: s.id }, `${s.title} (${uniqueExams(s.items).length})`))));
    }
    sel.value = subject().id;
    sel.hidden = false;
    sel.addEventListener("change", () => selectSubject(sel.value));
    document.title = `SCH library · ${shortTitle(subject().title)}`;
    const pill = $("#activeSubjPill");
    if (pill) pill.textContent = shortTitle(subject().title);

    const topbar = $("#topbar");
    const toggleBtn = $("#toggleBar");
    const controls = $("#studyControls");
    const settingsBtn = $("#toggleSettings"), settings = $("#appSettings");
    const applyCollapse = () => {
      const c = Boolean(prefs.collapsed);
      topbar?.classList.toggle("collapsed", c && !settingsOpen);
      if (controls) controls.hidden = c;
      settings.hidden = !settingsOpen;
      settingsBtn.setAttribute('aria-expanded', String(settingsOpen));
      settingsBtn.setAttribute('aria-label', settingsOpen ? '설정 접기' : '설정 펼치기');
      settingsBtn.classList.toggle('active', settingsOpen);
      if (toggleBtn) {
        toggleBtn.setAttribute('aria-label', c ? '학습 메뉴 펼치기' : '학습 메뉴 접기');
        toggleBtn.classList.toggle('active', !c);
        toggleBtn.setAttribute("aria-expanded", String(!c));
      }
    };
    applyCollapse();
    savePrefs();
    const setPanel = (panel, focusButton) => {
      if(panel&&!panelAnchor)panelAnchor=view.anchor();
      prefs.collapsed = panel !== 'study';
      settingsOpen = panel === 'settings';
      savePrefs();
      applyCollapse();
      focusButton?.focus({ preventScroll: true });
      if(panel)window.scrollTo({top:0,behavior:'instant'});
      else{
        const anchor=panelAnchor;panelAnchor=null;
        if(anchor&&(!anchor.id||cardFor(anchor.id)))view.restore(anchor,true);
        else window.scrollTo({top:0,behavior:'instant'});
      }
    };
    toggleBtn?.addEventListener("click", () => setPanel(prefs.collapsed ? 'study' : '', toggleBtn));
    settingsBtn.addEventListener('click', () => setPanel(settingsOpen ? '' : 'settings', settingsBtn));
    $("#closeControls")?.addEventListener("click", () => setPanel('', toggleBtn));
    $("#closeSettings").addEventListener('click', () => setPanel('', settingsBtn));
    for (const [panel, button] of [[controls,toggleBtn],[settings,settingsBtn]]) panel.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        event.stopPropagation();
        setPanel('', button);
      }
    });

    fillSections();
    fillYears();
    fillGrades();
    $("#section").addEventListener("change", (e) => {
      clearStudyLink();
      section = e.target.value; preferIntro=true;
      transition();
      window.scrollTo({ top: 0 });
    });
    $("#year").addEventListener("change", (e) => {
      clearStudyLink();
      year = e.target.value;
      transition();
      window.scrollTo({ top: 0 });
    });
    $("#yearMode").value = yearMode;
    $("#yearMode").addEventListener("change", (e) => {
      clearStudyLink();
      yearMode = e.target.value === "exact" ? "exact" : "since";
      prefs.yearMode = yearMode;
      savePrefs();
      fillYears();
      transition();
      window.scrollTo({ top: 0 });
    });
    $("#grade")?.addEventListener("change", (e) => {
      clearStudyLink();
      gradeFilter = e.target.value;
      transition();
      window.scrollTo({ top: 0 });
    });
    const sortSel = $("#sort");
    sortSel.value = prefs.sort || "default";
    sortSel.addEventListener("change", () => {
      clearStudyLink();
      prefs.sort = sortSel.value;
      savePrefs();
      transition();
      window.scrollTo({ top: 0 });
    });

    $("#view").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-view]");
      if (!btn || btn.dataset.view === prefs.view) return;
      clearStudyLink();
      prefs.view = btn.dataset.view; preferIntro=prefs.view==='single';
      savePrefs();
      transition();
      window.scrollTo({ top: 0 });
    });

    $('#readingAllYears').onchange=e=>{
      prefs.readingAllYears=e.target.checked;
      pinnedReading=null;savePrefs();transition();
    };
    const reveal = $("#reveal");
    reveal.checked = prefs.reveal;
    reveal.addEventListener("change", () => { prefs.reveal = reveal.checked; savePrefs(); renderScreen(); });
    $('#floatingEnabled').addEventListener('change',e=>{
      prefs.floatingAnswers=e.target.checked;commitPreferences(['floatingAnswers'],false);floatingAnswers?.refresh();
    });

    $("#filters").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-filter]");
      if (!btn) return;
      const sid = subject().id;
      const wasAll = scopeAll;
      scopeAll = false; prefs.subject = sid;
      clearStudyLink();
      filter = btn.dataset.filter;
      clearDrafts(); peeked.clear(); attemptedHere.clear(); retrying.clear(); openSourcePanels.clear();
      if (wasAll) { queue = []; section = ''; fillSections(); fillYears(); fillGrades(); }
      for (const b of $('#filters').querySelectorAll('[data-filter]')) b.classList.toggle("active", b === btn);
      transition('filter',{fields:['filter','scopeAll','subject','section']});
    });
    document.querySelectorAll('[data-collection]').forEach(button => button.addEventListener('click', () => {
      const kind=button.dataset.collection;
      if(activeCollection(kind))returnFromCollection();
      else openCollection(kind);
    }));
    $('#reviewSubject').addEventListener('change', e => openCollection(filter,e.target.value));
    $('#leaveCollection').addEventListener('click', () => { const sid = subject().id; filter = 'all'; selectSubject(sid); });

    cancelSearch=window.SCHStudyView.search($('#search'),value=>{
      if(query===value)return;
      clearStudyLink();query=value;
      transition('search',{reuse:true,fields:['query']});
    });

    $("#prev").addEventListener("click", () => go(-1));
    $("#next").addEventListener("click", () => go(1));
    $("#jump").addEventListener("change", (e) => {
      const n = Number(e.target.value);
      if (Number.isInteger(n) && n >= 1 && n <= queue.length) showPosition(route.questions[n-1]);
      else e.target.value = pos + 1;
    });

    bindStudiedRange();
    $("#reset").addEventListener("click", resetAll);
    $("#lightboxViewport").addEventListener("click", e => { if (e.target.id === "lightboxViewport") closeLightbox(); });
    $("#closeLightbox").addEventListener("click", closeLightbox);
    $("#zoomIn").addEventListener("click", () => { lightboxZoom = Math.min(4, lightboxZoom + .5); resizeLightbox(); });
    $("#zoomOut").addEventListener("click", () => { lightboxZoom = Math.max(1, lightboxZoom - .5); resizeLightbox(); });
    $("#zoomFit").addEventListener("click", () => { lightboxZoom = 1; resizeLightbox(); $("#lightboxViewport").scrollTo(0, 0); });
    $("#lightbox").addEventListener("keydown", e => {
      if (e.key !== "Tab") return;
      const buttons = [...$("#lightbox").querySelectorAll("button:not(:disabled)")];
      if (e.shiftKey && document.activeElement === buttons[0]) { e.preventDefault(); buttons.at(-1).focus(); }
      else if (!e.shiftKey && document.activeElement === buttons.at(-1)) { e.preventDefault(); buttons[0].focus(); }
    });
    window.addEventListener("resize", resizeLightbox);
    shortcuts.setup(()=>prefs.shortcuts,value=>{
      prefs.shortcuts=value;
      commitPreferences(['shortcuts'],false);
      shortcuts.hint(value);
      if(!isSingle())$("#hint").hidden=true;
    });
    document.addEventListener("keydown", onKey);
    bindSwipe();
    bindHighlightEvents();
    const canvasApi = bindSubjectCanvas();
    let tutorBinding;
    function ensureTutor(){
      return tutorBinding??=SCHFeatures.tutor().then(()=>bindGeminiChat(canvasApi)).catch(error=>{
        tutorBinding=null;throw error;
      });
    }
    const openTutor=it=>{
      const owner=studyOwner;
      ensureTutor().then(()=>{
        if(owner!==studyOwner||it&&!cardFor(it))return;
        if(it)openChatForItem(it);else toggleChatPane(true);
      }).catch(SCHFeatures.failed);
    };
    resetTutor=()=>{sessionStorage.removeItem('dapchigi.gemini.session');sessionStorage.removeItem('sch.factchat.key');};
    openChatForItem=openTutor;
    toggleChatPane=show=>{if(show!==false)openTutor();};
    $('#toggleChat')?.addEventListener('click',()=>toggleChatPane());

    const syncTools = () => {
      $("#hlPen")?.classList.toggle("active", tool === "pen");
      $("#hlEraser")?.classList.toggle("active", tool === "eraser");
      document.body.classList.toggle("tool-pen", tool === "pen");
      document.body.classList.toggle("tool-eraser", tool === "eraser");
      const colBtn = $("#hlColor");
      if (colBtn) colBtn.dataset.color = prefs.hlColor || "yellow";
    };
    syncTools();
    $("#hlPen")?.addEventListener("click", () => { tool = tool === "pen" ? null : "pen"; syncTools(); });
    $("#hlEraser")?.addEventListener("click", () => { tool = tool === "eraser" ? null : "eraser"; syncTools(); });
    $("#hlColor")?.addEventListener("click", () => {
      const idx = HL_COLORS.indexOf(prefs.hlColor || "yellow");
      prefs.hlColor = HL_COLORS[(idx + 1) % HL_COLORS.length];
      tool = "pen";
      savePrefs();
      syncTools();
    });

    for(const [id,fields]of Object.entries({section:['section'],year:['year'],yearMode:['yearMode'],grade:['grade'],sort:['sort'],reveal:['reveal']})){
      $('#'+id).addEventListener('change',()=>commitPreferences(fields));
    }
    $('#view').addEventListener('click',e=>{if(e.target.closest('[data-view]'))commitPreferences(['view']);});

    $('#hlColor').addEventListener('click',()=>commitPreferences(['hlColor'],false));

    $('#search').maxLength=500;

    transition();
    // Record the explicit navigation so an older cloud position cannot replace it.
    if(explicitQuestionLink || linkedQuestion)commitPreferences(['view']);
  }

  function bindSubjectCanvas() {
    const DB_NAME = "dapchigi.canvas.v1";
    const STORE = "canvases";
    const FB_KEY = "dapchigi.canvas.fallback.v1";
    let dbPromise = null;
    const openDB = () => {
      if (dbPromise) return dbPromise;
      dbPromise = new Promise((resolve) => {
        if (!window.indexedDB) { resolve(null); return; }
        try {
          const req = indexedDB.open(DB_NAME, 1);
          req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: "sid" }); };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
        } catch { resolve(null); }
      });
      return dbPromise;
    };

    const loadCanvas = async (sid) => {
      const db = await openDB();
      if (db) {
        const res = await new Promise((resolve) => {
          const tx = db.transaction(STORE, "readonly");
          const rq = tx.objectStore(STORE).get(sid);
          rq.onsuccess = () => resolve(rq.result || null);
          rq.onerror = () => resolve(null);
        });
        if (res) return res;
      }
      try { const stored=JSON.parse(localStorage.getItem(FB_KEY) || "{}")[sid];if(stored)return stored; } catch {}
      if(sid==='path_cheonan'||sid==='path_bucheon'){
        // Keep the old combined notebook intact. Each campus starts from its own copy.
        const previous=await loadCanvas('pathology');
        if(hasContent(previous))return {sid,html:'<h3>기존 통합 병리학 노트</h3>'+migrateLegacy(previous)};
      }
      if(subjectById.get(sid)?.members){
        const old=await Promise.all(subjectById.get(sid).members.map(loadCanvas));
        const heading=id=>sid==='lm'?'진단검사의학 '+id.slice(-1)+'학년':({path:'부천 병리학',path_cheonan1:'천안 병리학',path_cheonan2:'천안 병리학 사진'})[id];
        const combined={sid,html:old.filter(hasContent).map(d=>`<h3>${heading(d.sid)}</h3>${migrateLegacy(d)}`).join('<hr>')};
        await saveCanvas(combined);return combined;
      }
      return {sid,note:'',images:[],drawing:''};
    };

    const saveCanvas = async (data) => {
      const db = await openDB();
      if (db) {
        await new Promise((resolve) => {
          const tx = db.transaction(STORE, "readwrite");
          tx.objectStore(STORE).put(data);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        });
      } else {
        try {
          const all = JSON.parse(localStorage.getItem(FB_KEY) || "{}");
          all[data.sid] = data;
          localStorage.setItem(FB_KEY, JSON.stringify(all));
        } catch {}
      }
    };

    const compressImage = (file) => new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxW = 1400;
          const scale = img.width > maxW ? maxW / img.width : 1;
          const c = document.createElement("canvas");
          c.width = Math.round(img.width * scale);
          c.height = Math.round(img.height * scale);
          c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL("image/jpeg", 0.85));
        };
        img.onerror = () => resolve(null);
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });

    const modal = $("#canvasModal");
    const editor = $("#canvasEditor");
    const statusEl = $("#canvasStatus");
    let cur = { sid: "", html: "" };
    let saveTimer = null;

    const hasContent = (d) => Boolean(
      (d.html && (d.html.includes("<img") || d.html.replace(/<[^>]*>/g, "").trim())) ||
      (d.note && d.note.trim()) ||
      d.images?.length
    );

    const migrateLegacy = (d) => {
      if (d.html !== undefined) return d.html;
      const parts = [];
      if (d.note && d.note.trim()) {
        const div = document.createElement("div");
        div.textContent = d.note;
        parts.push(div.innerHTML.replace(/\n/g, "<br>"));
      }
      for (const src of d.images || []) {
        parts.push(`<img src="${src}" alt="첨부 이미지">`);
      }
      return parts.join("<br>");
    };

    const refreshBadge = async () => {
      const d = await loadCanvas(subject().id);
      $("#openCanvas")?.classList.toggle("has-canvas", hasContent(d));
    };

    const persist = async () => {
      cur.html = editor.innerHTML;
      statusEl.textContent = "저장 중…";
      await saveCanvas(cur);
      statusEl.textContent = "자동 저장됨";
      $("#openCanvas")?.classList.toggle("has-canvas", hasContent(cur));
    };

    const scheduleSave = () => {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(persist, 250);
    };

    const insertImageAtCaret = (dataUrl) => {
      editor.focus();
      const img = document.createElement("img");
      img.src = dataUrl;
      img.alt = "첨부 이미지";
      const sel = window.getSelection();
      if (sel && sel.rangeCount && editor.contains(sel.anchorNode)) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        const br = document.createElement("br");
        range.insertNode(br);
        range.insertNode(img);
        range.setStartAfter(br);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      } else {
        editor.append(img, document.createElement("br"));
      }
      persist();
    };

    const addFiles = async (files) => {
      const imgs = [...files].filter((f) => f.type.startsWith("image/"));
      if (!imgs.length) return;
      for (const f of imgs) {
        const dataUrl = await compressImage(f);
        if (dataUrl) insertImageAtCaret(dataUrl);
      }
    };

    const openModal = async () => {
      const s = subject();
      const loaded = await loadCanvas(s.id);
      cur = { sid: s.id, html: migrateLegacy(loaded) };
      $("#canvasTitle").textContent = `${s.title} · 암기 캔버스`;
      editor.innerHTML = cur.html || "";
      statusEl.textContent = hasContent(cur) ? "불러옴" : "";
      modal.hidden = false;
      editor.focus();
    };

    $("#openCanvas")?.addEventListener("click", openModal);
    $("#closeCanvas")?.addEventListener("click", () => { modal.hidden = true; });
    modal?.addEventListener("click", (e) => { if (e.target === modal) modal.hidden = true; });

    editor?.addEventListener("input", scheduleSave);
    editor?.addEventListener("click", (e) => {
      if (e.target.tagName === "IMG") openLightbox(e.target.src);
    });

    $("#canvasImgInput")?.addEventListener("change", (e) => {
      addFiles(e.target.files);
      e.target.value = "";
    });

    editor?.addEventListener("paste", (e) => {
      const files = [...(e.clipboardData?.items || [])]
        .filter((it) => it.type.startsWith("image/"))
        .map((it) => it.getAsFile())
        .filter(Boolean);
      if (files.length) {
        e.preventDefault();
        addFiles(files);
        return;
      }
      // Paste plain text cleanly without external page styles
      const text = e.clipboardData?.getData("text/plain");
      if (text != null && !e.clipboardData?.types?.includes("Files")) {
        e.preventDefault();
        document.execCommand("insertText", false, text);
      }
    });

    editor?.addEventListener("dragover", (e) => { e.preventDefault(); editor.classList.add("dragover"); });
    editor?.addEventListener("dragleave", () => editor.classList.remove("dragover"));
    editor?.addEventListener("drop", (e) => {
      if (!e.dataTransfer?.files?.length) return;
      e.preventDefault();
      editor.classList.remove("dragover");
      addFiles(e.dataTransfer.files);
    });

    // Update badge on subject change
    $("#subjectTabs")?.addEventListener("click", () => setTimeout(refreshBadge, 0));
    $("#subject")?.addEventListener("change", () => setTimeout(refreshBadge, 0));
    refreshBadge();

    return {
      appendHtml: async (snippet) => {
        const s = subject();
        const loaded = await loadCanvas(s.id);
        const existing = migrateLegacy(loaded);
        const nextHtml = existing ? `${existing}<hr>${snippet}` : snippet;
        await saveCanvas({ sid: s.id, html: nextHtml });
        if (!modal.hidden) editor.innerHTML = nextHtml;
        refreshBadge();
      },
    };
  }

  function bindGeminiChat(canvasApi) {
    const GEMINI_STORE = "dapchigi.gemini.v1";
    const pane = $("#chatPane");
    const settingsEl = $("#chatSettings");
    const keyInput = $("#geminiKey");
    const modelSel = $("#geminiModel");
    const includeQ = $("#chatIncludeQ");
    const ctxLabel = $("#chatCtxLabel");
    const msgList = $("#chatMessages");
    const input = $("#chatInput");
    const sendBtn = $("#chatSend");

    let cfg = (() => {
      try { return JSON.parse(localStorage.getItem(GEMINI_STORE) || "{}"); }
      catch { return {}; }
    })();
    if (!cfg.model || cfg.model.startsWith("gemini-2.")) cfg.model = "gemini-4-neon";
    if (cfg.width) document.documentElement.style.setProperty("--chat-w", `${cfg.width}px`);
    const rememberGemini=$('#geminiRemember');
    const geminiSession='dapchigi.gemini.session';
    rememberGemini.checked=!!cfg.key;
    if(!cfg.key)cfg.key=sessionStorage.getItem(geminiSession)||'';
    keyInput.value=cfg.key;
    if(modelSel)modelSel.value=cfg.model;

    let targetItem=null,history=[],busy=false,independent=false,contextId=null,controller=null;
    const tutor=window.SCHTutor,api=window.SCHTutorAPI,media=tutor.media();
    const provider=$('#tutorProvider'),factKey=$('#factKey'),factModel=$('#factModel');
    const school=()=>provider.value==='sch',gemini=()=>provider.value==='gemini';
    const ext=tutor.providers(()=>resetConnection());
    const saveCfg=()=>{
      try{
        const copy={...cfg};
        if(!rememberGemini.checked)delete copy.key;
        localStorage.setItem(GEMINI_STORE,JSON.stringify(copy));
        if(!rememberGemini.checked&&cfg.key)sessionStorage.setItem(geminiSession,cfg.key);
        else sessionStorage.removeItem(geminiSession);
      }catch{}
    };
    const refreshModels=async()=>{
      const key=cfg.key;
      if(!key||!modelSel)return;
      try{
        const all=await api.models({provider:'gemini',key,signal:AbortSignal.timeout(18000)});
        if(cfg.key!==key)return;
        const list=all.filter(id=>/^gemini-/.test(id)&&!/(embedding|tts|image|live|aqa)/.test(id)).reverse();
        if(!list.length)return;
        modelSel.replaceChildren(...list.map(id=>new Option(id,id)));
        if(!list.includes(cfg.model))cfg.model=list[0];
        modelSel.value=cfg.model;saveCfg();
      }catch(e){if(gemini()&&cfg.key===key)tutor.status(e.message);}
    };
    const factToken='sch.factchat.key',remember=$('#factRemember'),factStatus=$('#factStatus');
    let generation=0;
    provider.value=cfg.provider||'gemini';
    if(!provider.value)provider.value='gemini';
    factKey.value=localStorage.getItem(factToken)||sessionStorage.getItem(factToken)||'';
    remember.checked=!!localStorage.getItem(factToken);
    function resetModels(){
      ++generation;factModel.disabled=true;factModel.replaceChildren(new Option('연결 후 선택하세요',''));
      factStatus.textContent='';$('#factLoad').disabled=false;
    }
    function forget(){
      localStorage.removeItem(factToken);sessionStorage.removeItem(factToken);
    }
    function rememberKey(){
      forget();
      if(!factModel.disabled)(remember.checked?localStorage:sessionStorage).setItem(factToken,factKey.value.trim());
    }
    const factError=code=>({
      401:'팩트챗 키가 만료됐거나 올바르지 않습니다. 새 키를 복사해 주세요.',
      403:'학교 계정에서 API 또는 선택한 모델을 사용할 수 있는지 확인하세요.',
      429:'사용 한도에 도달했습니다. 팩트챗에서 잔여량을 확인하세요.',
      404:'사용할 수 없는 모델입니다. 모델을 다시 불러오세요.',
      400:'이 모델에서 처리할 수 없는 요청입니다. 다른 대화 모델을 선택하세요.'
    }[code]||'팩트챗 연결을 확인하지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.');
    async function loadFact(){
      const key=factKey.value.trim();
      resetModels();
      if(!key||/^AIza/.test(key)){factStatus.textContent='순천향 팩트챗에서 발급한 API 키를 입력하세요.';return;}
      const attempt=generation;
      $('#factLoad').disabled=true;factStatus.textContent='학교 계정에서 사용 가능한 모델 확인 중…';
      try{
        const entries=await api.models({provider:'sch',key,signal:AbortSignal.timeout(18000)});
        if(attempt!==generation)return;
        const list=entries.filter(id=>!/(?:embed|whisper|tts|dall-e|imagen|veo-|image|sora-|audio|moderation|transcri|rerank|realtime)/i.test(id));
        if(!list.length){factStatus.textContent='대화 모델이 없습니다. 학교 계정의 API 이용 권한을 확인하세요.';return;}
        factModel.replaceChildren(...list.map(id=>new Option(id,id)));
        factModel.value=list.includes(cfg.schoolModel)?cfg.schoolModel:list[0];
        factModel.disabled=false;cfg.schoolModel=factModel.value;saveCfg();rememberKey();
        $('#factGuide').open=false;factStatus.textContent='연결됨 · 대화 모델 '+list.length+'개';
        settingsEl.scrollTop=0;
      }catch(e){if(attempt===generation)factStatus.textContent=factError(e.status);}
      finally{if(attempt===generation)$('#factLoad').disabled=false;}
    }
    function showProvider(){
      tutor.status('');
      $('#geminiSettings').hidden=!gemini();$('#factSettings').hidden=!school();
      ext.show(provider.value);
      settingsEl.scrollTop=0;
      $('#tutorTo').textContent=provider.selectedOptions[0].textContent;
      $('#tutorTo').title=provider.selectedOptions[0].textContent+'에 전송';
      if(school()&&factKey.value&&factModel.disabled&&!$('#factLoad').disabled)loadFact();
    }
    function ready(){
      return school()?!factModel.disabled&&!!factKey.value.trim():gemini()?!!cfg.key:ext.ready();
    }
    function options(){
      if(school()){
        if(!ready())throw Error('팩트챗 키를 입력한 뒤 모델 불러오기를 누르세요.');
        return {provider:'sch',key:factKey.value.trim(),model:factModel.value};
      }
      if(!gemini())return ext.config();
      if(!cfg.key)throw Error('Gemini API 키를 입력하세요.');
      return {provider:'gemini',key:cfg.key,model:cfg.model};
    }
    factKey.oninput=()=>{resetModels();forget();resetConnection();};
    remember.onchange=rememberKey;
    $('#factForget').onclick=()=>{forget();factKey.value='';remember.checked=false;resetModels();resetConnection();$('#factGuide').open=true;factStatus.textContent='이 기기에서 키를 삭제했습니다.';};
    factModel.onchange=()=>{cfg.schoolModel=factModel.value;saveCfg();};
    $('#factLoad').onclick=loadFact;
    factKey.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();loadFact();}});
    factKey.addEventListener('focus',()=>{if($('#factGuide').open)$('#factGuide').open=false;});
    provider.onchange=()=>{
      if(busy||(history.length&&!confirm('튜터를 바꾸면 현재 대화가 지워집니다. 바꿀까요?'))){provider.value=cfg.provider||'gemini';return;}
      resetConnection();input.value='';cfg.provider=provider.value;saveCfg();
      settingsEl.hidden=false;showProvider();
    };
    function currentItem(){
      if(isSingle())return readingCard?null:queue[pos]||null;
      return targetItem&&subject().items.includes(targetItem)?targetItem:null;
    }
    function changeMode(blind,retain=false){
      history=[];independent=blind;
      $('#tutorScope').hidden=!blind;
      media.set(includeQ.checked?currentItem():null,blind,retain);
    }
    function resetConnection(){
      msgList.replaceChildren();
      changeMode(independent,true);
    }
    function clearThread(remove){
      if(remove){msgList.replaceChildren();input.value='';}
      changeMode(false);
    }
    function refreshCtx(){
      const it=currentItem();
      const id=it?itemKey(it)+'@'+(it.adminCorrection?.revision||0):'empty:'+subject().id;
      if(contextId!==id){
        if(contextId!==null)controller?.abort();
        contextId=id;
        clearThread(true);
      }
      ctxLabel.textContent=it?Groups.number(it)+'번 · '+subject().title:subject().title;
      $('#tutorFresh').disabled=busy||!it||!includeQ.checked;
      $('#tutorFresh').title=it&&includeQ.checked?'정답과 해설, 메모, 이전 대화, 직접 첨부한 그림을 제외합니다.':'문항을 열고 현재 문제 포함을 켜 주세요.';
    }
    refreshTutor=()=>{if(!pane.hidden||busy)refreshCtx();};
    resetTutor=()=>{
      controller?.abort();contextId=null;clearThread(true);
      ext.endSession();
      sessionStorage.removeItem(geminiSession);sessionStorage.removeItem(factToken);
      if(!rememberGemini.checked)keyInput.value=cfg.key='';
      if(!remember.checked){factKey.value='';resetModels();}
      if(!ready())settingsEl.hidden=false;
    };
    toggleChatPane=(force)=>{
      const show=force!==undefined?force:pane.hidden;
      pane.hidden=!show;
      document.body.classList.toggle('chat-open',show);
      $('#toggleChat')?.classList.toggle('active',show);
      if(show){showProvider();refreshCtx();if(!ready())settingsEl.hidden=false;}
    };
    openChatForItem=item=>{
      if(!item)return;
      targetItem=item;
      toggleChatPane(true);
      if(settingsEl.hidden)input.focus();
    };
    $('#chatCloseBtn').onclick=()=>toggleChatPane(false);
    $('#chatSettingsBtn').onclick=()=>{settingsEl.hidden=!settingsEl.hidden;};
    $('#tutorDone').onclick=()=>{
      if(!ready()){
        tutor.status(school()?'먼저 모델을 불러와 주세요.':'API 키와 모델을 확인해 주세요. 호환 API는 기본 주소도 필요해요.');
        return;
      }
      if(!gemini()&&!school())ext.persist();
      settingsEl.hidden=true;input.focus();
    };
    $('#chatClearBtn').onclick=()=>{
      if(history.length&&!confirm('AI 튜터의 대화 내역을 지울까요?'))return;
      clearThread(true);
    };
    includeQ.onchange=()=>{changeMode(false);refreshCtx();};
    $('#tutorNormal').onclick=()=>changeMode(false,true);
    keyInput.oninput=()=>{cfg.key=keyInput.value.trim();resetConnection();saveCfg();};
    rememberGemini.onchange=saveCfg;
    $('#geminiForget').onclick=()=>{
      keyInput.value=cfg.key='';rememberGemini.checked=false;saveCfg();resetConnection();
      tutor.status('Gemini 키를 삭제했어요.');
    };
    keyInput.addEventListener('change',refreshModels);
    if(cfg.key&&gemini())refreshModels();
    modelSel.onchange=()=>{cfg.model=modelSel.value;saveCfg();};

    const attachCanvasBtn = (box, text, it) => {
      const footBtns = [];
      if (it) {
        const expSaveBtn = el("button", {
          type: "button",
          onclick: () => {
            const prev = getAiNote(it);
            const next = prev ? `${prev}\n\n---\n\n${text}` : text;
            setAiNote(it, next);
            if (cardFor(it)) {
              if (!record(it) && !prefs.reveal) peeked.add(itemKey(it));
              rerenderCard(it);
            }
            expSaveBtn.textContent = "✓ 해설에 저장됨";
            expSaveBtn.disabled = true;
          },
        }, "📌 해설에 저장");
        footBtns.push(expSaveBtn);
      }
      const saveBtn = el("button", {
        type: "button",
        onclick: async () => {
          await canvasApi?.appendHtml?.(renderChatMd(text));
          saveBtn.textContent = "✓ 캔버스에 저장됨";
          saveBtn.disabled = true;
        },
      }, "🎨 캔버스에 추가");
      footBtns.push(saveBtn);
      box.append(el("div", { class: "chat-msg-foot" }, footBtns));
    };

    const addMsg = (role, text, isErr = false, withCanvasBtn = true) => {
      const box = el("div", { class: `chat-msg ${role}` + (isErr ? " err" : "") }, text);
      if (role === "bot" && !isErr && withCanvasBtn) attachCanvasBtn(box, text, null);
      msgList.append(box);
      msgList.scrollTop = msgList.scrollHeight;
      return box;
    };

    function solution(it){
      const original=it.adminCorrection&&window.SCHContent.originals.get(window.SCHContentCore.key(it.sid,it.no));
      const edit=hasEditedExplanation(it,original)?it.adminCorrection:null;
      return (edit?.explanation||(it.sourceExplanationDisputed?it.answerResolution?.note:'')||
        window.SCHContentCore.explanationOf(original||it)||'').trim();
    }
    function lock(value){
      busy=value;
      for(const selector of ['#tutorProvider','#chatClearBtn','#chatIncludeQ','#tutorNormal','#tutorInspect','#tutorAdd','#chatSend','#chatSettingsBtn']){
        $(selector).disabled=value;
      }
      settingsEl.inert=value;$('#chatQuick').inert=value;
      refreshCtx();
    }
    async function sendMessage(promptText,fresh=false){
      if(busy)return;
      refreshCtx();
      const it=includeQ.checked?currentItem():null;
      if(fresh&&!it)return;
      const q=fresh?tutor.freshPrompt:(promptText??input.value).trim();
      if(!q)return;
      let config;
      try{config=options();}
      catch(e){
        settingsEl.hidden=false;tutor.status(e.message);
        $('#tutorStatus').scrollIntoView({block:'nearest'});return;
      }
      if(fresh)changeMode(true,true);
      settingsEl.hidden=true;
      let selection;
      try{selection=media.snapshot();}catch(e){media.notify(e.message);return;}
      const blind=independent;
      const context=tutor.prompt({
        item:it,subject:subject().title,independent:blind,question:q,explanation:solution,
        memo:row=>getNote(row),attached:selection.count,omitted:selection.omitted
      });
      const ac=controller=new AbortController();
      const timer=setTimeout(()=>ac.abort(),100000);
      const token=contextId;
      const prior=history.slice(-8);
      const user=addMsg('user',fresh?'원문 해설 보지 않고 다시 작성하기':q);
      const stamp=el('small',{class:'tutor-receipt'},(blind?'독립 풀이 · ':'')+config.model+' · 그림 '+selection.count+'장');
      user.append(stamp);
      const pendingEl=addMsg('bot',selection.count?'그림을 준비하고 있어요…':'답변을 작성하고 있어요…',false,false);
      lock(true);
      try{
        const images=await selection.encode(ac.signal);
        ac.signal.throwIfAborted();
        pendingEl.textContent='답변을 작성하고 있어요…';
        const onText=text=>{
          if(!ac.signal.aborted){pendingEl.innerHTML=renderChatMd(text);msgList.scrollTop=msgList.scrollHeight;}
        };
        // Never send image requests to a different model, or silently retry
        // them as text. Preserve the existing Gemini text fallback on overload.
        const models=[config.model];
        if(config.provider==='gemini'&&!images.length){
          for(const m of ['gemini-3.8-flash','gemini-3.5-flash-lite',...Array.from(modelSel.options,o=>o.value)]){
            if(m&&!models.includes(m))models.push(m);
          }
        }
        let reply,used;
        for(const model of models.slice(0,3)){
          used=model;
          try{
            reply=await api.send({...config,model,...context,history:prior,images,signal:ac.signal,onText});
            break;
          }catch(e){
            if(ac.signal.aborted||![404,429,503].includes(e.status)||model===models.slice(0,3).at(-1))throw e;
          }
        }
        if(token!==contextId||!pendingEl.isConnected)return;
        ac.signal.throwIfAborted();
        pendingEl.innerHTML=renderChatMd((used===config.model?'':'> *'+used+'로 자동 전환됨*\n\n')+reply);
        attachCanvasBtn(pendingEl,reply,it);
        history=prior.concat({role:'user',text:q},{role:'model',text:reply});
        if(!fresh&&promptText==null&&input.value.trim()===q)input.value='';
        selection.finish();
        msgList.scrollTop=msgList.scrollHeight;
      }catch(err){
        pendingEl.remove();
        if(token===contextId&&user.isConnected){
          user.remove();
          const note=ac.signal.aborted?'요청 시간이 초과됐어요.':err.message||'응답을 가져오지 못했어요.';
          addMsg('bot',note+(selection.count?' 그림을 변경하려면 아래 그림 목록을 누르세요.':''),true);
        }
      }finally{
        clearTimeout(timer);controller=null;lock(false);
      }
    }
    $('#tutorFresh').onclick=()=>sendMessage(null,true);

    sendBtn?.addEventListener("click", () => sendMessage());
    input?.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
      }
    });
    $("#chatQuick")?.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-q]");
      if (btn) sendMessage(btn.dataset.q);
    });
    $("#prev")?.addEventListener("click", () => { targetItem = null; setTimeout(refreshCtx, 0); });
    $("#next")?.addEventListener("click", () => { targetItem = null; setTimeout(refreshCtx, 0); });
    $("#subjectTabs")?.addEventListener("click", () => { targetItem = null; setTimeout(refreshCtx, 0); });
    $("#subject")?.addEventListener("change", () => { targetItem = null; setTimeout(refreshCtx, 0); });
    $('#reviewSubject')?.addEventListener('change', () => { targetItem = null; setTimeout(refreshCtx, 0); });
    for (const selector of ['#collections', '#leaveCollection', '#filters']) {
      $(selector)?.addEventListener('click', () => { targetItem = null; setTimeout(refreshCtx, 0); });
    }
    $('#jump')?.addEventListener('change', () => { targetItem = null; setTimeout(refreshCtx, 0); });

    const resizer = $("#chatResizer");
    let resizing = null;
    resizer?.setAttribute('role','separator');resizer?.setAttribute('aria-orientation','vertical');
    resizer?.setAttribute('aria-label','AI 튜터 너비 조절');resizer?.setAttribute('tabindex','0');
    resizer?.addEventListener('keydown',e=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();
      const max=Math.max(340,Math.round(innerWidth*.75));
      cfg.width=e.key==='Home'?340:e.key==='End'?max:Math.max(340,Math.min(max,(cfg.width||480)+(e.key==='ArrowLeft'?40:-40)));
      document.documentElement.style.setProperty('--chat-w',`${cfg.width}px`);saveCfg();
      resizer.setAttribute('aria-valuenow',String(cfg.width));
    });
    resizer?.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      resizing = e.pointerId;
      resizer.classList.add("active");
      resizer.setPointerCapture?.(e.pointerId);
    });
    resizer?.addEventListener("pointermove", (e) => {
      if (resizing !== e.pointerId) return;
      const w = Math.max(340, Math.min(Math.round(window.innerWidth * 0.75), window.innerWidth - e.clientX));
      cfg.width = w;
      document.documentElement.style.setProperty("--chat-w", `${w}px`);
    });
    const endResize = (e) => {
      if (resizing !== e.pointerId) return;
      resizing = null;
      resizer.classList.remove("active");
      saveCfg();
    };
    resizer?.addEventListener("pointerup", endResize);
    resizer?.addEventListener("pointercancel", endResize);
  }

  let studyOwner = localStorage.getItem('dapchigi.sync.owner') || 'guest';
  window.addEventListener('beforeunload',event=>{if(aiDrafts.size){event.preventDefault();event.returnValue='';}});
  let panelAnchor=null, cancelSearch=()=>{};
  const editing=()=>document.activeElement?.matches('textarea,[contenteditable="true"],[contenteditable="plaintext-only"],#search');
  const contentUpdates = new Map();
  let reviewFilterChanged = false;
  function refreshCorrectedCards() {
    if (editing()) return;
    // Corrections and account records invalidate the same mounted cards.
    dirtyList||=reviewFilterChanged;
    reviewFilterChanged=false;
    for(const [id,item] of contentUpdates)if(cardFor(item))dirtyCards.set(id,item);
    contentUpdates.clear();
    refreshRecords();renderStats();
  }
  window.addEventListener('sch:content-changed',event=>{
    if(event.detail.some(q=>q.sid==='pm'&&sourceItem(q)?.source?.includes('직업환경의학'))){
      sameExams=window.SCHContentCore.occupationalIndex(allItems);
      reviewFilterChanged=true;
    }
    for (const change of event.detail) {
      const item=sourceItem(change);
      if(!item)continue;
      contentUpdates.set(itemKey(item),item);
      if(query||item.answerFragment)reviewFilterChanged=true;
      if(change.gradingChanged){
        if (record(item)?.studiedAt || (filter === 'unsolved' && record(item)?.self)) reviewFilterChanged = true;
        clearDraft(item);
        peeked.delete(itemKey(item));
        attemptedHere.delete(itemKey(item));
      }
    }
    refreshCorrectedCards();
    refreshTutor();
  });
  document.addEventListener('focusout',()=>setTimeout(()=>{if(contentUpdates.size)refreshCorrectedCards();},0));
  const adminLink = el('a',{href:'admin.html',class:'theory-nav',hidden:''},'문항 관리');
  const contentStatus = el('span',{class:'content-status',role:'status'});
  $('#appSettings .app-tools .tool-actions')?.append(adminLink);
  $('#appSettings .app-tools')?.append(contentStatus);
  function showContentStatus(){const state=window.SCHContent?.state;adminLink.hidden=!state?.admin;contentStatus.textContent=state?.status||'';}
  window.addEventListener('sch:content-state',showContentStatus);showContentStatus();
  const records={progress,notes,ainotes:aiNotes,highlights,bookmarks};
  const dirtyCards=new Map();
  let dirtyList=false;
  function refreshRecords(){
    if(!dirtyList&&!dirtyCards.size)return;
    // A correction, progress update and saved note may arrive during one edit.
    // Keep the active field and IME range alive until editing actually ends.
    if(editing())return;
    const anchor=view.anchor();
    if(dirtyList){
      dirtyList=false;
      if(isSingle()){
        const current=queue[pos];
        if(readingCard)refreshOnMove=true;
        else{
          rebuildQueue({hold:Boolean(current),continuing:true});
          if(current===queue[pos])renderPager();
          else renderSingle();
        }
      }else{
        const current=anchor.id&&sourceItem(anchor.id);
        const list=Session.retain(studyList(subject().items),listedItems,current);
        if(list.length!==listedItems.length||list.some((q,i)=>listedItems[i]!==q))
          renderList(list,{reuse:true,priority:current});
      }
    }
    for(const q of dirtyCards.values())rerenderCard(q);
    dirtyCards.clear();
    view.restore(anchor);
    floatingAnswers?.refresh();
  }
  function resetSession(){
    notebookSearch.value=notebookSubject.value=notebookYear.value='';
    conceptSearch.value=conceptKind.value=$('#conceptNotice').textContent='';
    conceptList.replaceChildren();conceptResults=[];conceptLimit=40;
    shelf='wrong';bookScroll=0;limitRows=40;results=[];notebookList.replaceChildren();
    resetTutor();clearDrafts();peeked.clear();attemptedHere.clear();retrying.clear();
    openMemos.clear();openAiEdits.clear();aiDrafts.clear();openSourcePanels.clear();
    dirtyCards.clear();dirtyList=false;contentUpdates.clear();reviewFilterChanged=false;
    cancelSearch();panelAnchor=null;collectionReturn=null;session.reset();
    $('#resumeRemote').hidden=true;
  }
  function receiveRecords(snapshot){
    const nextOwner=localStorage.getItem('dapchigi.sync.owner')||'guest', owner=studyOwner!==nextOwner;
    if(owner){resetSession();studyOwner=nextOwner;}
    const changes=Session.merge(records,snapshot,owner);
    const map=snapshot.preferences;
    const preferenceChange=map&&(!snapshot.changes||snapshot.changes.some(c=>c.kind==='preferences'));
    const action=session.receive(map,{owner,explicit:snapshot.restore,changed:preferenceChange,
      editing:editing()||(!linkedQuestion&&scrollY>0)||!!panelAnchor?.scroll});
    if(action==='restore'&&applyRemotePreferences(map,owner)){
      $('#resumeRemote').hidden=true;
      transition('restore');return;
    }
    if(action==='offer'){
      const next=Preferences.clean(map);
      if('progressYear' in next.app && next.app.progressYear!==$('#progressYear').value)setProgressYear(next.app.progressYear);
      const sid=Groups.viewId(next.app.subject||prefs.subject);
      const target=Groups.find(subjects,sid,Groups.positions(subjects,next.position)[sid]);
      const button=$('#resumeRemote');
      button.textContent='다른 기기에서 이어 풀기 · '+shortTitle(subjectById.get(sid)?.title||subject().title)+(target?' '+Groups.number(target)+'번':'');
      button.hidden=!subjectById.has(sid);
    }
    let stats=false,collections=false;
    for(const [id,row]of changes){
      const q=sourceItem(row);
      if(!q)continue;
      const read=(kind,now)=>row.kinds.has(kind)?row.before[kind]:now;
      const wasSaved=hasInk(q)||Study.isSaved(read('bookmarks',bookmarks[q.sid]?.[q.no]),read('notes',getNote(q))||'',read('ainotes',getAiNote(q))||'');
      const impact=Session.impact(row.kinds,filter,query,wasSaved!==isSaved(q));
      stats||=impact.stats;collections||=impact.collections;
      const mounted=cardFor(q);
      if(impact.list&&(scopeAll||mounted||subject().items.includes(q))){
        const changesOrder=impact.stats&&(sameExams.has(q)||!!row.before.progress?.studiedAt!==!!record(q)?.studiedAt);
        dirtyList||=changesOrder||isCollection(filter)||filter==='unsolved'||!!query;
      }
      if(!mounted)continue;
      if(row.kinds.has('progress')&&(pending[id]?.length||eliminated.has(id)))retrying.add(id);
      if(impact.badgeOnly)updateBookmarkStatus(q);
      else dirtyCards.set(id,q);
    }
    refreshRecords();
    if(stats)renderStats();else if(collections||notebook.open&&changes.size)renderCollections();
  }
  window.addEventListener('dapchigi:remote',event=>transition('records',event.detail));
  document.addEventListener('focusout',()=>setTimeout(refreshRecords,0));
  $('#resumeRemote').onclick=()=>{
    const map=session.deferred;
    if(!map)return;
    session.reset();clearStudyLink();
    $('#resumeRemote').hidden=true;$('#accountDialog').close();
    if(applyRemotePreferences(map))transition('restore');
    window.scrollTo({top:0,behavior:'instant'});
  };
  for(const type of ['pointerdown','keydown','input','click'])$('#list').addEventListener(type,()=>session.engage(),true);
  window.addEventListener('scroll',()=>{if(scrollY>0&&prefs.collapsed&&!settingsOpen)session.engage();},{passive:true});
  floatingAnswers=window.SCHFloatingAnswers.create({
    itemKey,cardFor,
    enabled:()=>prefs.floatingAnswers&&prefs.collapsed&&!settingsOpen&&!tool,
    state:item=>{
      const rec=visibleRecord(item);
      return {subject:shortTitle(subjectById.get(Groups.viewId(item.sid)).title),answered:Boolean(rec),
        revealed:solutionVisible(item),
        selected:rec?.picked||pending[itemKey(item)]||[]};
    },
    select:(item,n)=>{
      if(visibleRecord(item)||Study.blankChoice(item,n)||crossedOut(item,n))return;
      if(Study.answerCount(item)===1){pending[itemKey(item)]=[n];rerenderCard(item);}else pick(item,n);
    },
    submit:submitMulti,
    addElimination,paintElimination,
    explain:togglePeek,
    preview:renderChoiceMedia,
    zoom:media=>openLightbox(media.src,media.rect?media:null),
  });
  window.addEventListener('sch:ink',event=>{
    if(event.detail.id)return;
    if(filter==='ink'||filter==='saved'){
      // Clearing a drawing here explicitly removes it from the collection.
      // An incoming change should leave the current page in place.
      if(event.detail.local){transition('ink');return;}
      dirtyList=true;refreshRecords();renderStats();
    }
    else renderCollections();
    for(const btn of document.querySelectorAll('.open-ink')){
      const q=btn.closest('.card').dataset;
      btn.textContent=hasInk(q)?'손필기 있음':'손필기';window.SCHUI.decorate(btn);
    }
  });
  init();
  followNotebookLink();
})();
