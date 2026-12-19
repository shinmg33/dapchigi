(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SCHContentCore = api;
})(globalThis, () => {
  'use strict';
  const categories = ['정답', '해설', '문제·선지', '그림·표', '기타'];
  const statuses = {open:'접수', reviewing:'검토 중', resolved:'해결', dismissed:'검토 완료'};
  const MISSING_STEM = '원문에 발문이 복원되지 않았습니다.';
  const questionCue = /[?？]|(?:고르|선택하|쓰|기술하|구하|표시하|설명하|답하|서술하)(?:시오|십시오|세요|라)|(?:다음|아래|위)\s*(?:보기|그림|표|사진)\s*(?:에서|중|을|를)|다음\s*중|(?:옳은|맞는|틀린|적절한|않은)\s*것[은을]/;
  // Only offer a split for a plausible run of alternatives. Never silently
  // turn a vignette, dose (mg/kg), or numbered sub-questions into choices.
  function splitStatements(q) {
    if (q?.choices?.length || typeof q?.stem !== 'string' || questionCue.test(q.stem)) return [];
    const stem = q.stem.trim();
    const pieces = stem.split(/\s+\/\s+|\r?\n+|\s+(?=[①-⑳])/u).filter(s=>s.trim());
    const numbered = pieces.every((s,i)=>s.trim().startsWith(String.fromCodePoint(0x2460+i))) ||
      pieces.every((s,i)=>Number(s.trim().match(/^(\d{1,2})[.)]\s+/)?.[1])===i+1);
    const parts = pieces.map(s=>numbered ? s.trim().replace(/^(?:[①-⑳]|\d{1,2}[.)])\s*/u,'') : s.trim());
    return parts.length >= 2 && parts.length <= 20 && parts.every(s=>s && s.length <= 2000) ? parts : [];
  }
  function missingPrompt(q) {
    if (!q) return false;
    if (q.stemMissing === true || q.stem === MISSING_STEM) return true;
    const stem = String(q.stem || '').trim();
    if (questionCue.test(stem) || q.sharedCase) return false;
    const choices = q.choices?.length ? q.choices : splitStatements(q);
    if (choices.length < 2) return false;
    if (!stem) return true;
    const text = [q.learnerExplanation,q.questionExplanation,q.recoveredExplanation,q.originalAnswerText,
      typeof q.bodyHtml === 'string' ? q.bodyHtml.replace(/<[^>]*>|&nbsp;/g,'') : '']
      .filter(Boolean).join('\n').replace(/\s+/g,'');
    // Uncertain answers, missing pictures, and a missing *choice* are distinct
    // from a source that explicitly says the question itself is unavailable.
    if (/(?:발문|질문|문제|지문)(?:자체)?[은는이가]?(?:복원[이가]?(?:안|되지않|되질않|못|불가)|미복원|누락)|(?:발문|질문|지문)[은는이가]?없|(?:선지|보기|선택지)(?:랑|와|과)?(?:그림|사진)?만(?:있|남|복원)/.test(text)) return true;
    return !q.choices?.length && choices.length >= 3 && stem.startsWith('①') &&
      choices.every((_,i)=>stem.includes(String.fromCodePoint(0x2460+i)));
  }
  const key = (sid, no) => `${sid}~${no}`;
  const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,60}$/.test(value);
  function reference(url) {
    try { const u = new URL(url); return u.protocol === 'https:' && !u.username && !u.password && url.length <= 2000; }
    catch { return false; }
  }
  // An empty array restores the original media. Hiding is an explicit edit.
  const hiddenFigure = value => Array.isArray(value)&&value.length===1&&value[0]==='hidden';
  // Crop coordinates always refer to a shipped document. No remote URL or binary data.
  function validFigure(value) {
    if(!Array.isArray(value))return false;
    if(!value.length||hiddenFigure(value))return true;
    if(value.length!==5||!Array.from(value).every(Number.isInteger))return false;
    const [page,x,y,right,bottom]=value;
    return page>=1&&page<=1000&&x>=0&&y>=0&&right<=10000&&bottom<=10000&&right-x>=50&&bottom-y>=50;
  }
  function figurePage(q,figure,documents=globalThis.DAPCHIGI?.sourceDocuments){
    if(hiddenFigure(figure))return null;
    // Restore both CTG traces in the shipped question, also on a fresh offline install.
    // A later correction takes precedence. Resetting returns to this source crop.
    if((figure==null||Array.isArray(figure)&&!figure.length)&&q?.sid==='ob'&&String(q.no)==='207'&&q.sourceDocument==='ob.pdf')
      figure=[109,716,4070,8332,6400];
    if(!validFigure(figure)||!figure.length)return null;
    const src=documents?.[q?.sourceDocument]?.pages?.[figure[0]-1];
    if(typeof src!=='string'||!/^assets\/sources\/[\w/-]+\.webp$/.test(src))return null;
    const page=figure[0];
    const size=q.sourcePages?.find(p=>p.page===page)?.size||q.sourcePages?.[0]?.size||[595,842];
    return {src,page,size,rect:figure.slice(1).map((n,i)=>n*size[i%2]/10000)};
  }
  function normalize(draft, choiceCount) {
    const explanation = String(draft.explanation || '').trim();
    const reason = String(draft.reason || '').trim();
    const references = [...new Set((draft.references || []).map(x=>String(x).trim()).filter(Boolean))];
    const answerMode = draft.answerMode;
    const answers = answerMode === 'replace' ? [...new Set(draft.answers || [])].sort((a,b)=>a-b) : [];
    const edits = {};
    if(Object.hasOwn(draft,'figure')){
      if(!validFigure(draft.figure))throw Error('원문 그림의 페이지와 선택 범위를 확인해 주세요.');
      edits.figure=draft.figure.slice();
    }
    if (Object.hasOwn(draft,'stem')) {
      if (typeof draft.stem !== 'string' || !draft.stem.trim() || draft.stem.trim().length > 8000)
        throw new Error('발문을 8,000자 이내로 입력해 주세요.');
      edits.stem = draft.stem.trim();
    }
    if (Object.hasOwn(draft,'choices')) {
      if (!Array.isArray(draft.choices) || draft.choices.length > 20 ||
          Array.from(draft.choices).some(s=>typeof s !== 'string' || !s.trim() || s.trim().length > 2000))
        throw new Error('빈 보기를 지우고 각 보기를 2,000자 이내로 입력해 주세요. 최대 20개까지 가능합니다.');
      if (answerMode === 'keep') throw new Error('보기를 변경하면 정답을 다시 선택하거나 채점에서 제외해 주세요.');
      edits.choices = draft.choices.map(s=>s.trim());
      choiceCount = edits.choices.length;
    }
    if (Object.hasOwn(draft,'stemMissing')) {
      if (typeof draft.stemMissing !== 'boolean') throw new Error('발문 복원 여부를 확인해 주세요.');
      edits.stemMissing = draft.stemMissing;
    }
    if (edits.stemMissing || edits.stem === MISSING_STEM) {
      if (answerMode !== 'ungraded') throw new Error('발문이 미복원된 문항은 채점에서 제외해 주세요.');
      if (edits.stem && edits.stem !== MISSING_STEM) throw new Error('발문을 입력하려면 발문 미복원 표시를 해제해 주세요.');
      edits.stemMissing = true;
      edits.stem = MISSING_STEM;
    }
    if (!explanation || explanation.length > 40000) throw new Error('정정 해설을 40,000자 이내로 입력해 주세요.');
    if (!reason || reason.length > 1000) throw new Error('정정 이유를 1,000자 이내로 입력해 주세요.');
    if (references.length > 5 || references.some(x=>!reference(x))) throw new Error('참고 링크는 https 주소로 최대 5개까지 입력해 주세요.');
    if (!['keep','replace','ungraded'].includes(answerMode) || (answerMode === 'replace' && (!answers.length || answers.some(n=>!Number.isInteger(n) || n<1 || n>choiceCount || n>20)))) throw new Error('현재 보기에 해당하는 정답을 선택해 주세요.');
    return {explanation, reason, references, answerMode, answers, ...edits};
  }
  // pm.pdf p.185 contains two independent exams in one imported record.
  // Retain the original ID/hash so published corrections still apply to the MCQ.
  function restoreExams(subjects){
    const items=subjects.find(s=>s.id==='pm')?.items;
    const index=items?.findIndex(q=>String(q.no)==='424');
    if(index==null||index<0||items.some(q=>q.no==='424-1'))return;
    const q=items[index],page=q.sourcePages?.[0],next=q.sourceAnswerPages?.[1];
    const lines=q.originalQuestionText?.split('\n')||[];
    if(q.sourceDocument!=='pm.pdf'||q.pdfPage!==185||page?.page!==185||next?.page!==186||
       q.year!==2013||lines[7]!=='O, O, X, O, X'||lines[10]!=='1학년 예방의학 기말 14-27'||
       !lines[11]?.startsWith('각 병원에서 경쟁적으로')||!q.stem.endsWith(lines[11])||
       q.choices?.length!==5||q.choices[3]!=='효율성'||String(q.answer)!=='4')return;
    const crop=(p,top,bottom)=>({...p,rect:[0,top,p.size[0],bottom]});
    const exam=(year,number)=>({year,source:year+' 1학년 예방의학 기말 / '+number+'번',
      examTags:[{year,grade:'1',number}]});
    const statements=lines.slice(1,6).map((s,i)=>(i+1)+') '+s.replace(/\s*\( \)$/,''));
    const prompt=lines[0].replace('X 로','X로');
    const key=lines[7].split(', ');
    const solution='정답  '+key.map((v,i)=>(i+1)+') '+v).join('    ')+'\n\n2013년 합본 해설\n'+lines.slice(8,10).join('\n');
    const ox={sid:'pm',no:'424-1',section:q.section,mode:q.mode,flag:false,...exam(2013,'26'),
      header:'2013 1학년 예방의학 기말 / 26번',headerHtml:'',bodyHtml:'',
      stem:[prompt,...statements].join(' / '),oxAnswers:key,choices:[],answer:[],
      originalQuestionText:lines.slice(0,6).join('\n'),originalAnswerText:lines.slice(7,10).join('\n'),
      learnerExplanation:solution,structured:true,shortAnswer:true,manualReview:true,legacySource:true,
      sourceDocument:q.sourceDocument,pdfPage:185,sourceAnswerStartPage:185,sourceMatch:'tag',
      explanationPolicy:q.explanationPolicy,sourcePages:[crop(page,455.7,565)],sourceAnswerPages:[crop(page,565,638)]};
    Object.assign(q,{...exam(2014,'27'),header:'2014 1학년 예방의학 기말 / 27번',
      importBasis:[q.stem,q.choices,q.answer],questionRevision:'pm-424-mcq',
      stem:lines[11],originalQuestionText:lines.slice(11).join('\n'),
      sourcePages:[crop(page,638,777)],sourceAnswerPages:[crop(page,777,page.size[1]),crop(next,0,122)]});
    items.splice(index+1,0,ox);
  }

  // The 2015 short answer on pm.pdf p.42 was imported as five options:
  // three table rows followed by two lines from the answer box. Match the
  // verified import only. Later exports and other years remain untouched.
  function sourceQuestion(q) {
    if(q.sid!=='pm'||String(q.no)!=='78'||q.sourceDocument!=='pm.pdf'||q.pdfPage!==42||
       q.source!=='2015 1학년 예방의학 중간 / 주1번'||q.year!==2015||
       q.stem!=='흡연과 심근경색증과의 관련성을 조사한 코호트 연구 결과이다. 비흡연자와 비교하여 흡연을 하는 사람들의 심근경색증 발생에 대한 비교 위험도는? / 하루 흡연량 | 심근경색증 발생군 | 정상군 | 계'||
       JSON.stringify(q.choices)!==JSON.stringify(['0 개비 | 20 | 1,980 | 2,000','1-14 개비 | 10 | 990 | 1,000',
         '15 개비 이상 | 20 | 480 | 500','RR = 30/1500 / 20 / 2000','= 2'])||
       q.answer?.length!==1||q.answer[0]!==2)return q;
    const stem=[q.stem,...q.choices.slice(0,3)].join(' / ');
    const page=q.sourcePages?.[0];
    // The gap above the answer box is at y=190 in the shipped PDF coordinates.
    const regions=page?.page===42&&page.src==='assets/sources/pm/p0042.webp'?{
      sourceCombined:false,sourcePages:[{...page,rect:[0,66.85,594.75,190]}],
      sourceAnswerPages:[{...page,rect:[0,190,594.75,250.02]}]
    }:{questionSourceAfterAnswer:true};
    return {...q,...regions,header:q.source,stem,choices:[],answer:[],shortAnswer:true,manualReview:true,
      questionRevision:'pm-78-written',gradingVersion:'pm-78-written-v1',
      importBasis:[q.stem,q.choices,q.answer],
      originalQuestionText:stem.split(' / ').join('\n'),
      originalAnswerText:'RR = 30/1500 / 20 / 2000\n= 2\n답 2',
      learnerExplanation:'답 2\n\n흡연군 발생 위험 = (10 + 20) / (1,000 + 500) = 30/1,500 = 2%\n비흡연군 발생 위험 = 20/2,000 = 1%\n비교위험도(RR) = (30/1,500) ÷ (20/2,000) = 2'};
  }
  async function basis(q) {
    // Keep existing revision checks tied to the immutable bank.
    const basis = q.importBasis?.slice() || [q.stem, q.choices, q.answer];
    if (q.sharedCase) basis.push(q.sharedCase);
    const bytes = new TextEncoder().encode(JSON.stringify(basis));
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), n=>n.toString(16).padStart(2,'0')).join('');
  }
  function valid(d, q, hash) {
    if(d?.figure?.length&&!hiddenFigure(d.figure)&&!figurePage(q,d.figure))return false;
    if (!d || d.sid !== q.sid || String(d.no) !== String(q.no) || d.basis !== hash || !Number.isSafeInteger(d.revision) || d.revision < 1 || typeof d.enabled !== 'boolean') return false;
    if (d.editorName !== undefined && (d.reporterName !== undefined || typeof d.editorName !== 'string' || !/^[가-힣a-zA-Z0-9_]{2,16}$/.test(d.editorName))) return false;
    if (d.choices && fixedChoices(q) && JSON.stringify(q.choices)!==JSON.stringify(d.choices)) return false;
    if (q.stemMissing && !d.stem && d.stemMissing===false) return false;
    try { const clean = normalize(d, q.choices.length); return Object.keys(clean).every(k=>JSON.stringify(clean[k]) === JSON.stringify(d[k])); }
    catch { return false; }
  }
  const fixedChoices = q => !!(Object.keys(q.choiceMedia||{}).length || q.choiceMediaMissing?.length);
  function explanationOf(q) {
    const text=q.adminCorrection?.explanation||q.learnerExplanation||q.questionExplanation||q.recoveredExplanation||q.originalAnswerText;
    if(text)return text.trim();
    // Only shipped source markup is parsed, never text from public edits.
    return q.bodyHtml && typeof DOMParser!=='undefined'
      ? new DOMParser().parseFromString(q.bodyHtml,'text/html').body.textContent.trim() : '';
  }
  // Some imports append a missing final option directly to its own explanation.
  // Only suggest a move when the same marker already occurs on a separate line.
  // This is a private preview. Never use the suggestion for automatic grading.
  function detachedChoice(base,q){
    if(!q||!base||q.stemMissing||fixedChoices(base)||q.choices.length<2||q.choices.length>=20)return null;
    const text=explanationOf(q), n=q.choices.length+1, marker=String.fromCodePoint(0x2460+n-1);
    const i=text.lastIndexOf(marker);
    if(i<1||/\s/.test(text[i-1])||!text.slice(0,i).split('\n').some(s=>s.trimStart().startsWith(marker)))return null;
    const value=text.slice(i+1).trim(),explanation=text.slice(0,i).trim();
    if(value.length<2||value.length>300||/[\r\n①-⑳:：]/u.test(value)||q.choices.includes(value))return null;
    const d={...q.adminCorrection,choices:[...q.choices,value],explanation,
      answers:q.answer.slice(),answerMode:q.answer.length?'replace':'ungraded',
      reason:'해설 끝에 붙어 있던 '+n+'번 보기를 분리해 복원했습니다.',references:q.adminCorrection?.references||[]};
    try{return comparePatch(base,q,d,'문제·선지');}catch{return null;}
  }
  // Conservative, reviewable repairs for Korean words split at line wraps in
  // older reports. Never import wording from a similar year's question.
  const wrapRepairs=[
    [/조 산아(?=[가-힣\s.,(]|$)/g,'조산아'],
    [/황산마 그네슘/g,'황산마그네슘'],
    [/투 여(?=\s*\d+\s*시간)/g,'투여'],
    [/활 력징후/g,'활력징후'],
    [/호흡 수(?=\s*\d+\s*회)/g,'호흡수'],
    [/\) 이었다(?=[.。]|$)/g,')이었다'],
    [/하였 다(?=[.。]|$)/g,'하였다']
  ];
  function spacingDraft(base,q){
    if(!base||!q?.stem||q.stemMissing||!explanationOf(q))return null;
    const stem=wrapRepairs.reduce((s,[pattern,value])=>s.replace(pattern,value),q.stem);
    if(stem===q.stem||stem.replaceAll(' ','')!==q.stem.replaceAll(' ',''))return null;
    try{
      const p=comparePatch(base,q,{answerMode:'keep',...q.adminCorrection,stem,
        reason:'지문에서 잘못 끊긴 단어의 띄어쓰기를 바로잡았습니다.',explanation:explanationOf(q)},'문제·선지');
      if(p.before!==p.explanation||p.beforeAnswerMode!==p.answerMode||
         JSON.stringify(p.beforeAnswers)!==JSON.stringify(p.answers)||
         JSON.stringify(p.beforeChoices)!==JSON.stringify(p.choices))return null;
      return p;
    }catch{return null;}
  }
  // The preview, public write and receipt all use a complete patch relative
  // to the immutable question, even when this is the second or later edit.
  function comparePatch(base,current,patch,category) {
    const beforeFigure=current.adminCorrection?.figure;
    const clean=normalize(beforeFigure&&!Object.hasOwn(patch,'figure')?{...patch,figure:beforeFigure}:patch,base.choices.length);
    if(clean.figure?.length&&!hiddenFigure(clean.figure)&&!figurePage(base,clean.figure))throw Error('이 문항의 원문에서 그림을 선택해 주세요.');
    if(base.shortAnswer&&clean.choices?.length)throw Error('원문이 주관식인 문항입니다. 표는 지문에, 계산식은 해설에 입력해 주세요.');
    const figures=clean.figure?{beforeFigure:beforeFigure||[],figure:clean.figure}:{};
    const next=effective(base,{...clean,enabled:true});
    if(fixedChoices(base)&&JSON.stringify(base.choices)!==JSON.stringify(next.choices))
      throw Error('그림과 번호가 연결된 보기는 순서나 내용을 변경할 수 없어요.');
    if(next.stemMissing && clean.answerMode!=='ungraded' || base.stemMissing && !next.stemMissing && !clean.stem)
      throw Error('복원한 발문을 입력하거나 채점을 보류해 주세요.');
    const before=explanationOf(current);
    const beforeAnswerMode=current.adminCorrection?.answerMode||(current.stemMissing?'ungraded':'keep');
    const beforeAnswers=current.answer.slice().sort((a,b)=>a-b);
    const answers=next.answer.slice().sort((a,b)=>a-b);
    if(JSON.stringify(beforeFigure||[])===JSON.stringify(clean.figure||[]) &&
       (current.stem||'').trim()===(next.stem||'').trim() &&
       !!current.stemMissing===next.stemMissing && JSON.stringify(current.choices)===JSON.stringify(next.choices) &&
       JSON.stringify(beforeAnswers)===JSON.stringify(answers) &&
       (beforeAnswerMode==='ungraded')===(clean.answerMode==='ungraded')){
      if(['문제·선지','그림·표','정답'].includes(category))
        throw Error('해설만 바뀌었어요. 제보한 발문, 보기, 그림 또는 채점 기준을 수정해 주세요.');
      if(before===clean.explanation)throw Error('발문, 그림, 보기, 정답 또는 해설에서 바꿀 내용을 입력해 주세요.');
    }
    return {...figures,beforeStem:current.stem||'',beforeChoices:current.choices.slice(),beforeStemMissing:!!current.stemMissing,
      beforeAnswers,beforeAnswerMode,before,stem:next.stem||'',choices:next.choices,stemMissing:next.stemMissing,
      answers,answerMode:clean.answerMode,explanation:clean.explanation,references:clean.references,reason:clean.reason,patch:clean};
  }
  // A compact content label for study records, never a publication guard.
  // A change to the explanation alone must not invalidate a previous attempt.
  function readingId(text) {
    let id = 2166136261;
    for (let i = 0; i < text.length; i++) id = Math.imul(id ^ text.charCodeAt(i),16777619);
    return (id >>> 0).toString(36);
  }
  // A line-wrap repair on an otherwise unchanged bank item must not
  // return it to the unsolved list. Keep numbers, units and newlines exact.
  const gradingText=s=>typeof s==='string'?s.replace(/([가-힣)]) +(?=[가-힣])/g,'$1'):s;
  const sameGradingText=(a,b)=>a===b||gradingText(a)===gradingText(b);
  function effective(base, correction) {
    // A cached correction to the bad multiple-choice import must not turn the
    // numerical result back into an option number or reintroduce the answer.
    const obsolete=base.shortAnswer&&correction&&(correction.choices?.length||
      correction.answerMode==='replace'||base.importBasis && correction.stem===base.importBasis[0]||
      /RR\s*=\s*30\s*\/\s*1,?500/i.test(correction.stem||''));
    const active = correction?.enabled&&!obsolete ? correction : null;
    // The first published repair included the exam label inside the question.
    const labelOnly = base.questionRevision==='pm-424-mcq' &&
      active?.stem==='[2014년 1학년 예방의학 기말 27번] '+base.stem;
    const stem = labelOnly ? base.stem : active?.stem ?? base.stem;
    const choices = (active?.choices ?? base.choices).slice();
    const stemMissing = active?.stemMissing ?? (active?.stem ? false : !!base.stemMissing);
    const ungraded = active?.answerMode === 'ungraded' || stemMissing;
    const replace = active?.answerMode === 'replace';
    const answer = ungraded ? [] : (replace ? active.answers : base.answer).slice();
    const changed = JSON.stringify(answer.slice().sort((a,b)=>a-b)) !== JSON.stringify(base.answer.slice().sort((a,b)=>a-b));
    const edited = !sameGradingText(stem,base.stem) || choices.length!==base.choices.length ||
      choices.some((choice,i)=>!sameGradingText(choice,base.choices[i]));
    const suffix = edited ? '-q'+readingId(JSON.stringify([stem,choices])) : '';
    const gradingVersion = active && (edited || changed || ungraded)
      ? `admin-${active.basis}-${ungraded ? 'ungraded' : answer.join('-')}${suffix}` : base.gradingVersion;
    const equivalentGradingVersion = labelOnly && !changed && !edited && !ungraded
      ? 'admin-'+active.basis+'-4-q'+readingId(JSON.stringify([active.stem,choices])) : undefined;
    return {stem, choices, stemMissing, answer, gradingVersion, equivalentGradingVersion,
      manualReview:ungraded ? true : replace ? false : base.manualReview,
      flag:ungraded ? true : replace ? false : base.flag, adminCorrection:active};
  }
  return {key, validId, reference, normalize, basis, valid, effective, categories, statuses,validFigure,hiddenFigure,figurePage,sourceQuestion,
    restoreExams, MISSING_STEM, missingPrompt, splitStatements, readingId, fixedChoices, explanationOf, comparePatch, detachedChoice, spacingDraft};
});
