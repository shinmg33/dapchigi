// Shared validation for the editor, imported proposals and browser tests.
// The local writer also replays the Python compiler's authoritative checks.
(function(root){
  'use strict';
  const labels={source:'출처',section:'단원',year:'연도',examTags:'출제 이력',printedNumber:'인쇄 번호',
    sourceDocument:'원문 문서',stem:'지문',choices:'보기',answer:'정답',explanation:'해설',
    sourcePages:'문제 영역',sourceAnswerPages:'해설 영역'};
  const modes={single:'단일 정답',multi:'복수 정답',written:'주관식',hold:'채점 보류'};
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const id=q=>q.sid+'~'+q.no;
  const mode=q=>q.shortAnswer?'written':!q.answer.length?'hold':q.answer.length>1?'multi':'single';
  const norm=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
  const years=q=>[...new Set([q.year,...(q.years||[]),...(q.examTags||[]).map(t=>t.year)].filter(Boolean))];
  const terms=(q,title,explanation)=>norm([id(q),title,q.displayNo,q.sourceDocument,q.section,q.source,q.stem,
    ...q.choices,q.sharedCase?.text,explanation,...years(q)].join(' '));
  function matches(row,words,sid,year,grade){
    return (!sid||row.q.sid===sid)&&(!grade||row.mode===grade)&&
      (!year||(year==='unknown'?!row.years.length:row.years.includes(Number(year))))&&
      words.every(w=>w.includes('~')?row.key===w:row.text.includes(w));
  }
  function change(form,base,q){
    const {kind,fields,id,baseSha256,gradingReviewed,reason}=form;
    if(kind==='add')return structuredClone(form);
    const patch={};
    for(const k of Object.keys(fields))if(!equal(fields[k],base[k]))patch[k]=structuredClone(fields[k]);
    if(patch.choices)patch.choices=patch.choices.map((v,i)=>base.choices[i]===v?q.choices[i]:v);
    if('stem' in patch||'choices' in patch)patch.answer=fields.answer.slice();
    return {schemaVersion:1,kind,id,baseSha256,reason:reason.trim(),gradingReviewed,fields:patch};
  }
  function rectOK(p,pages){
    if(!p||!Number.isInteger(p.page)||p.page<1||p.page>pages.length||p.src!==pages[p.page-1]||
      !Array.isArray(p.rect)||!Array.isArray(p.size)||p.rect.length!==4||p.size.length!==2||
      ![...p.rect,...p.size].every(Number.isFinite))return false;
    const [x,y,r,b]=p.rect;
    return x>=0&&y>=0&&x<r&&y<b&&r<=p.size[0]&&b<=p.size[1];
  }
  function overlaps(a,b){
    if(a.src!==b.src)return false;
    const [x,y,r,d]=a.rect,[l,t,u,v]=b.rect;
    return !equal(a.size,b.size)||Math.max(x,l)<Math.min(r,u)&&Math.max(y,t)<Math.min(d,v);
  }
  function validate(c,f,q,docs,rows){
    const errors=[],add=c.kind==='add',patch=c.fields;
    const check=(value,label,max)=>{if(typeof value!=='string'||!value.trim()||value.length>max||
        /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffd]/.test(value))errors.push(label+' 내용을 확인하세요.');};
    const validYear=y=>y===null||Number.isInteger(y)&&y>=1900&&y<=(add?2100:2199);
    if(add){
      if(!/^[a-z0-9_]{1,60}~[a-z][a-z0-9-]*-[1-9][0-9]*$/.test(c.id)||c.id.split('~')[1].length>60)
        errors.push('저장 ID는 영문 소문자로 시작하고 번호로 끝나야 합니다. 예시 pm-extra-79');
      if(!/^[1-9][0-9]{0,5}$/.test(f.printedNumber))errors.push('인쇄 번호는 1부터 6자리까지 숫자로 입력하세요.');
      if(!rows.some(p=>p.sourceDocument===f.sourceDocument))errors.push('선택한 과목의 원문 문서를 지정하세요.');
      if(rows.some(p=>id(p)===c.id))errors.push('이미 사용 중인 문항 ID입니다.');
    }else{
      if(!Object.keys(patch).length)errors.push('바뀐 내용이 없습니다.');
      check(c.reason,'수정 이유',1000);
      if(q.sourceAnswerPages?.length&&!f.sourceAnswerPages.length)errors.push('기존 해설 근거를 모두 지울 수 없습니다.');
      if(patch.choices&&(q.shortAnswer||q.oxAnswers||q.choiceMedia||q.choiceMediaMissing||
        q.choiceLabels?.length&&q.choiceLabels.length!==f.choices.length))errors.push('원문에 연결된 보기 구조를 유지하세요.');
      if('year' in patch||'examTags' in patch){
        const tags=f.examTags||[], ys=tags.map(t=>t.year).filter(y=>y!=null);
        if(!tags.length||tags.some(t=>!validYear(t.year)||![null,'','1','2','3','4'].includes(t.grade??null)||!t.number?.trim())
           ||f.year!==(ys.length?Math.max(...ys):null))errors.push('출제 이력에 연도와 번호를 넣고 가장 최근 연도를 출제 연도와 맞추세요.');
      }
    }
    check(f.section,'단원',300); check(f.source,'출처',500);
    if(add||'stem' in patch||!q.stemMissing)check(f.stem,'지문',40000);
    if(!validYear(f.year))errors.push('출제 연도를 확인하세요.');
    if('explanation' in patch&&(!add||f.explanation!==''))check(f.explanation,'해설',40000);
    if((add||patch.choices)&&(f.choices.length===1||f.choices.length>20))errors.push('선택형 보기는 2개에서 20개까지 가능합니다.');
    f.choices.forEach((v,i)=>check(v,(i+1)+'번 보기',4000));
    if((add||patch.choices)&&!q?.choiceMedia&&new Set(f.choices.map(norm)).size!==f.choices.length)
      errors.push('내용이 같은 보기가 있습니다.');
    if((add||patch.stem||patch.choices)&&rows.some(p=>id(p)!==c.id&&norm(p.stem)===norm(f.stem)&&equal(p.choices.map(norm),f.choices.map(norm))))
      errors.push('같은 과목에 지문과 보기가 동일한 문항이 있습니다.');
    if(f.answer.some(n=>!Number.isInteger(n)||n<1||n>f.choices.length)||new Set(f.answer).size!==f.answer.length)
      errors.push('보기 범위에 맞는 정답을 선택하세요.');
    if((add?f.answer.length:['stem','choices','answer'].some(k=>k in patch))&&!c.gradingReviewed)
      errors.push('채점 기준을 확인한 후 확인란을 선택하세요.');
    if((add||patch.answer)&&f.answer.length){
      if(q?.stemMissing||q?.shortAnswer||q?.oxAnswers)errors.push('이 문항은 자동 채점할 수 없습니다.');
      if((add||!q.answer.length||q.intakeKind)&&!f.sourceAnswerPages.length)errors.push('정답을 확인할 수 있는 해설 영역을 지정하세요.');
    }
    if(add&&f.explanation&&!f.sourceAnswerPages.length)errors.push('원문에서 해설 영역을 지정하세요.');
    if(add||patch.sourcePages||patch.sourceAnswerPages){
      const pages=docs[add?f.sourceDocument:q.sourceDocument]?.pages||[];
      if(!f.sourcePages.length)errors.push('원문에서 문제 영역을 지정하세요.');
      if([...f.sourcePages,...f.sourceAnswerPages].some(r=>!rectOK(r,pages)))errors.push('선택한 페이지와 영역 범위를 확인하세요.');
      else{
        const front=[...f.sourcePages,...q?.sharedCase?.regions||[],...q?.questionFigureRegions||[],...Object.values(q?.choiceMedia||{})];
        const back=[...f.sourceAnswerPages,...q?.answerFigures||[]];
        if(front.some(a=>back.some(b=>overlaps(a,b))))errors.push('문제와 해설 영역이 겹칩니다. 영역을 다시 지정하세요.');
      }
    }
    return errors;
  }

  // Proposals are untrusted input, including those saved by another administrator.
  function checkProposal(c,anchors,docs){
    const invalid=()=>{throw Error('편집안 형식이 올바르지 않습니다.');};
    if(!c||c.schemaVersion!==1||!['edit','add'].includes(c.kind)||typeof c.id!=='string'||
       !/^[a-z0-9_]{1,60}~[a-z0-9_-]{1,60}$/.test(c.id)||typeof c.reason!=='string'||
       typeof c.gradingReviewed!=='boolean'||typeof c.baseSha256!=='string'||!c.fields||
       Object.keys(c).sort().join()!=='baseSha256,fields,gradingReviewed,id,kind,reason,schemaVersion')invalid();
    if(c.kind==='edit' ? anchors[c.id]!==c.baseSha256 : !!anchors[c.id]||!!c.baseSha256)
      throw Error('이미 바뀐 문항이거나 사용 중인 ID입니다. 최신 문항을 다시 열어 주세요.');
    const f=c.fields,add=c.kind==='add';
    if(add&&!Object.hasOwn(docs,f.sourceDocument))invalid();
    for(const k of Object.keys(f)){
      if(!Object.hasOwn(labels,k)||(!add&&['sourceDocument','printedNumber'].includes(k))||(add&&k==='examTags'))invalid();
      const v=f[k];
      if(k==='year'){if(v!==null&&!Number.isInteger(v))invalid();}
      else if(k==='answer'||k==='choices'){
        if(!Array.isArray(v)||v.length>20||v.some(x=>k==='answer'?!Number.isInteger(x):typeof x!=='string'))invalid();
      }else if(k==='examTags'){
        if(!Array.isArray(v)||v.some(t=>!t||typeof t.number!=='string'||(t.year!==null&&!Number.isInteger(t.year))||
            ![undefined,null,'','1','2','3','4'].includes(t.grade)))invalid();
      }else if(['sourcePages','sourceAnswerPages'].includes(k)){
        if(!Array.isArray(v)||v.length>100||v.some(p=>!p||typeof p.src!=='string'||!Array.isArray(p.size)||
           !Array.isArray(p.rect)||!Number.isInteger(p.page)))invalid();
      }else if(typeof v!=='string')invalid();
    }
    if(add&&Object.keys(labels).some(k=>k!=='examTags'&&!(k in f)))invalid();
    return c;
  }
  const api={labels,modes,mode,norm,id,years,terms,matches,equal,change,rectOK,overlaps,validate,checkProposal};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.SCHBankForm=api;
})(globalThis);
