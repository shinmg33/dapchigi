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
  function figurePage(q,figure,documents=globalThis.DAPCHIGI?.sourceDocuments,answer=false){
    if(hiddenFigure(figure))return null;
    // Restore both CTG traces in the shipped question, also on a fresh offline install.
    // A later correction takes precedence. Resetting returns to this source crop.
    if(!answer&&(figure==null||Array.isArray(figure)&&!figure.length)&&q?.sid==='ob'&&String(q.no)==='207'&&q.sourceDocument==='ob.pdf')
      figure=[109,716,4070,8332,6400];
    if(!validFigure(figure)||!figure.length)return null;
    const src=documents?.[q?.sourceDocument]?.pages?.[figure[0]-1];
    if(typeof src!=='string'||!/^assets\/sources\/[\w/-]+\.webp$/.test(src))return null;
    const page=figure[0];
    const size=q.sourceAnswerPages?.find(p=>p.page===page)?.size||q.sourcePages?.find(p=>p.page===page)?.size||q.sourcePages?.[0]?.size||[595,842];
    return {src,page,size,rect:figure.slice(1).map((n,i)=>n*size[i%2]/10000)};
  }
  function answerFigurePage(q,value) {
    return figurePage(q,value,undefined,true);
  }
  function normalize(draft, choiceCount) {
    const explanation = String(draft.explanation || '').trim();
    const reason = String(draft.reason || '').trim();
    const references = [...new Set((draft.references || []).map(x=>String(x).trim()).filter(Boolean))];
    const answerMode = draft.answerMode;
    const answers = answerMode === 'replace' ? [...new Set(draft.answers || [])].sort((a,b)=>a-b) : [];
    const edits = {};
    for(const field of ['figure','answerFigure'])if(Object.hasOwn(draft,field)){
      if(!validFigure(draft[field]))throw Error('원문 그림의 페이지와 선택 범위를 확인해 주세요.');
      edits[field]=draft[field].slice();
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
  // Duplicated choices verified on the scans. Do not invent replacements
  // or remove original option numbers, including repeated distractors.
  function restoreVerifiedOptions(q) {
    if(q.adminCorrection||q.importBasis)return q;
    const id=q.sid+'~'+q.no;
    if(id!=='pm~539'&&id!=='derm~329'&&id!=='pm~824')return q;
    const stamp=readingId(JSON.stringify([q.stem,q.choices,q.answer]));
    if(id==='pm~539'&&q.sourceDocument==='pm.pdf'&&q.pdfPage===221&&stamp==='tu9udg'&&
        q.originalAnswerText?.includes('BMI ≥25 kg/m2 : 비만')){
      // pp.221–222 print BMI 23 three times. The keyed second choice does
      // not match the definition given in the explanation on that same page.
      const note='원문 ①~③이 모두 같은 값이고, 표시된 답 ②가 해설의 기준과 달라 자동 채점을 보류합니다.';
      const text=note+'\n\n'+q.originalAnswerText.replace(/^답\) 2 /,'원문 해설 ')
        .replace(/BMI ≥|(?=- 복부비만)|(?=WHO는)/g,t=>'\n'+t);
      return {...q,header:q.source,headerHtml:'',answer:[],answerText:'',flag:true,manualReview:true,
        importBasis:[q.stem,q.choices,q.answer],gradingVersion:'pm-539-duplicate-hold',
        priorReading:{...q.priorReading,'learner-explain':q.learnerExplanation||q.originalAnswerText},
        learnerExplanation:text,questionNotice:'원문에 같은 보기가 반복되고 해설과 일치하는 보기가 없어 자동 채점을 보류합니다.'};
    }
    if(id==='derm~329'&&q.sourceDocument==='derm.pdf'&&q.pdfPage===158&&stamp==='17cvk81'&&
        q.sourceAnswerPages?.[0]?.page===159&&q.learnerExplanation?.includes('추가 텍스트 설명이 없습니다')){
      // Multi-select: both 8 and 9 are expressly keyed, also at the foot
      // of the common explanation. Crop out the next question and its key.
      const p=q.sourceAnswerPages[0], figure={...p,rect:[27,216,569,439]};
      const text=q.originalAnswerText+'\n원문 ⑧과 ⑨는 같은 보기이며 두 번호 모두 정답으로 표시되어 있습니다.';
      return {...q,learnerExplanation:text,questionSourceAfterAnswer:false,answerFigures:[figure],
        sourceAnswerPages:[p,figure],priorReading:{...q.priorReading,'learner-explain':q.learnerExplanation}};
    }
    if(id==='pm~824'&&q.sourceDocument==='pm/09.pdf'&&q.pdfPage===4&&stamp==='1hnz91j'&&
        !q.learnerExplanation&&q.originalAnswerText?.includes('유병률-100/10000=10%')&&
        q.originalAnswerText.endsWith('총 1000명')){
      // Both the stem and total cell give 1,000, not 10,000. Keep the
      // original visible on the scan and retain the table offsets.
      const text=q.originalAnswerText.replace('유병률-100/10000=10%','유병률 100/1,000=10%');
      return {...q,learnerExplanation:text,priorReading:{...q.priorReading,'source-explain':q.originalAnswerText}};
    }
    return q;
  }

  // Two exams share the first four choices. The note under the answer
  // explicitly identifies the different last choice in the second exam.
  function restoreAnesthesiaExams(subjects){
    const items=subjects.find(s=>s.id==='an')?.items;
    const i=items?.findIndex(q=>q.no==='pdf-0103');
    if(i==null||i<0||items.some(q=>q.no==='pdf-0103-2'))return;
    const q=items[i];
    if(q.sourceDocument!=='an.pdf'||q.pdfPage!==48||!q.bodyHtml?.includes('5번 갑상선 기능 항진증 대신 6번 만성 알코올 투여')||
       readingId(JSON.stringify([q.stem,q.choices,q.answer]))!=='amxjz0')return;
    const basis=[q.stem,q.choices,q.answer],variants=q.choices.at(-1).split(/\n○6\s+/);
    const figure={src:'assets/sources/an/p0047.webp',page:47,rect:[48,498,443,756],size:[595,841]};
    const part=(grade,number,n)=>{
      const source=grade+'학년 마취통증의학 22-'+number;
      const choices=[...q.choices.slice(0,4),variants[n]];
      const text=[q.stem,...choices.map((s,i)=>String.fromCodePoint(0x2460+i)+' '+s)].join('\n');
      return {source,examTags:[{year:2022,grade,number}],choices,originalQuestionText:text,
        searchText:text,learnerExplanation:'답 4 · 임신',answerFigures:[figure],sourcePair:n?q.no:q.no+'-2'};
    };
    items.splice(i+1,0,{...q,...part('2','11',1),no:q.no+'-2'});
    Object.assign(q,part('4','10',0),{importBasis:basis,gradingVersion:'an-22-10-split'});
  }

  // Checked against the published exam scans. Some "위 표 참조" answers
  // refer to a figure in a preceding answer. Clip only the referenced area,
  // leaving the other question, answer key and commentary out.
  const verifiedArt={
    'pedi~526':['691qcy',286,[41,45,358,275]], // Shared tetanus prophylaxis table
    'pedi~527':['1hm9yqp',286,[41,45,358,275]],
    'pedi~728':['1w0f1v3',380,[39,595,560,699]], // Four drug groups
    'pedi~1186':['pr5m9t',594,[149,132,363,210]], // Both examples are in the solution box
    'em~9-2':['1hikmwv',5,[46,204,391,582]], // Basic life support summary
    'og~318':['ifi861',163,[46,342,421,449]], // Germ cell tumour markers
    'pm~286':['daw20c',132,[66,343,365,512]], // Two heat injury tables
    'pm~292':['q6ieeq',134,[65,380,416,679]], // Graph and radiation effects table
    'pm~325':['1nrz6c6',148,[59,193,328,348]], // Highlighted sampling times
    'pm~330':['1hvp663',150,[60,113,314,259]], // Highlighted metabolites
    'rm~155':['41y6z0',79,[425,94,555,262]], // Diagram in the solution
    'eye~pdf-0214':['1s2bwt9',97,[40,419.5,166,527.5],[595.32,841.92]]
  };
  function restoreVerifiedArt(q){
    const id=q.sid+'~'+q.no,row=verifiedArt[id];
    if(!row||q.adminCorrection||q.images_a?.length||q.answerFigures?.length)return q;
    const [stamp,page,rect,size=q.sourceAnswerPages?.[0]?.size]=row;
    if(!size||readingId(JSON.stringify([q.source,q.sourceDocument,q.pdfPage,q.sourceAnswerPages,q.images,q.sourceAnswerImages]))!==stamp)return q;
    const src='assets/sources/'+q.sid+'/p'+String(page).padStart(4,'0')+'.webp';
    const r={...q,answerFigures:[{src,page,rect:rect.slice(),size:size.slice()}]};
    // Both texts explicitly say the question photograph was unavailable.
    // The legacy question image came from the corresponding solution.
    if(id==='pedi~1186'||id==='rm~155')r.images=[];
    return r;
  }

  // Match only the reviewed occupational medicine imports. Recheck the live
  // wording and the answer by content so a later edit separates variants.
  const occupationalSets=[[592,148,617],[593,171],[594,169,619],[595,172],[596,173],[597,221],[234,579,598],[599,216,624],[285,600,625],[601,284,626],[602,299,627],[603,300,628],[604,629,266],[605,280,630],[606,250,631],[607,251],[608,252,633],[609,318,634],[610,303,584],[611,304,585],[612,322,637],[613,340],[614,324,639,657],[615,326,640],[616,349]];
  function occupationalIndex(items) {
    const byNo=new Map(items.filter(q=>q.sid==='pm').map(q=>[String(q.no),q]));
    const index=new Map();
    const clean=s=>s.normalize('NFC').trim().replace(/([.!?]) \/ /g,'$1 ')
      .replace(/([0-9])\s+(?=[0-9])/g,'$1␠').replace(/\s+/g,'').replace(/\.$/,'');
    for(const ids of occupationalSets){
      const buckets=new Map();
      for(const no of ids){
        const q=byNo.get(String(no));
        if(!q||!q.source?.includes('직업환경의학')||!q.stem||q.stemMissing||q.shortAnswer||
          q.manualReview||q.flag||!q.answer?.length||!q.choices?.length||q.sharedCase||q.sourceGroup?.length||
          q.questionFigureRegions?.length||q.images?.length||fixedChoices(q)||q.sourceTables?.question?.length||
          q.adminCorrection?.figure?.length||q.adminCorrection?.answerMode==='ungraded')continue;
        const values=q.choices.map(clean);
        if(values.some(x=>!x)||new Set(values).size!==values.length||q.answer.some(i=>!values[i-1]))continue;
        const answers=q.answer.map(i=>values[i-1]).sort();
        const key=JSON.stringify([clean(q.stem.replace(/^(?:10|11|12)\. /,'').replace(/ \/ /g,' ')),values.slice().sort(),answers]);
        if(!buckets.has(key))buckets.set(key,[]);
        buckets.get(key).push(q);
      }
      for(const list of buckets.values())if(list.length>1)for(const q of list)index.set(q,list);
    }
    return index;
  }
  // Filter first, then choose a visible representative. Records, notes and
  // source links always refer to the actual exam, even for permuted choices.
  function collapseOccupational(items,index,completed,preferred,linked){
    const available=new Set(items),seen=new Set(),out=[];
    for(const q of items){
      const group=index.get(q);
      if(!group){out.push(q);continue;}
      if(seen.has(group))continue;
      seen.add(group);
      const visible=group.filter(x=>available.has(x));
      out.push(visible.includes(linked)?linked:visible.includes(preferred)?preferred:
        visible.find(completed)||visible.find(x=>x.answerFigures?.length||x.adminCorrection?.answerFigure?.length)||visible[0]);
    }
    return out;
  }

  function restoreOccupationalImports(subjects){
    const items=subjects.find(s=>s.id==='pm')?.items;
    if(!items)return;
    const get=no=>items.find(q=>String(q.no)===no);
    const bad=get('266'),exam=get('604');
    const matches=(q,hash)=>q?.sourceDocument==='pm.pdf'&&q.pdfPage===122&&
      readingId(JSON.stringify([q.stem,q.choices,q.answer]))===hash;
    if(!matches(bad,'1sa0493')||!matches(exam,'c61bvb')||exam.sourcePages?.[0]?.page!==122)return;
    const p=exam.sourcePages[0];
    for(const q of [bad,exam]){
      Object.assign(q,{header:q.source,importBasis:[q.stem,q.choices,q.answer],stem:exam.stem,
        choices:exam.choices.slice(),answer:[1],originalQuestionText:exam.originalQuestionText,
        originalAnswerText:exam.originalAnswerText,learnerExplanation:explanationOf(exam),manualReview:false,
        sourceCombined:false,sourcePageFallback:false,sourcePages:[{...p,rect:[0,410,p.size[0],537]}],
        sourceAnswerPages:[{...p,rect:[0,537,p.size[0],640]}]});
    }
  }

  // 2023 occupational medicine, exam 7–24. Match the printed year and number
  // on pp.36–47, not the similar 2022 prompts in pm.pdf. Exam 25 is already
  // bounded on p.48 by restoreEmptyClips. Coordinates are PDF points.
  const pm2023Clips={
    623:['4gptrc', [[36,68,237]],  [[36,254,765]]],
    624:['2lr473', [[37,68,221]],  [[37,227,504]]],
    625:['p7pex4', [[37,582,753]], [[38,96,239]]],
    626:['t31ygh', [[38,305,452]], [[38,491,687]]],
    627:['1one927',[[39,68,209]],  [[39,231,402]]],
    628:['1v03gz7',[[39,491,646]], [[39,688,765],[40,68,214]],['방 문하였다','방문하였다']],
    629:['og2yd0', [[40,258,414]], [[40,438,551]],['주소 로','주소로']],
    630:['19phiv', [[40,596,772]], [[41,95,172]],['호소 하였고','호소하였고']],
    631:['ok72va', [[41,238,432]], [[41,456,518]],['체 중이','체중이']],
    // Exam 23-16, p.42 explicitly gives ③. Keep the rightmost image text.
    632:['1k8cg2b',[[41,584,749]], [[42,68,664,595.2]]],
    633:['219wty', [[43,68,211]],  [[43,232,467]]],
    634:['16tg5m9',[[43,535,717]], [[43,740,765],[44,67,190,585]],['빈혈소견 을','빈혈소견을']],
    635:['1ti9ro9',[[44,292,453]], [[44,478,640]]],
    636:['11hbkhy',[[45,67,235]],  [[45,262,385]]],
    637:['jgsblh', [[45,451,647]], [[45,690,761],[46,67,252]]],
    638:['1fkvzqn',[[46,319,511]], [[46,536,690]],['주 변','주변'],['중 금속은','중금속은']],
    639:['1i6z6ez',[[47,68,225]],  [[47,248,448]]],
    640:['xl6zlr', [[47,489,770]], [[48,95,216]],['병 가 후','병가 후']]
  };
  function restoreOccupational2023(q){
    if(q.sid!=='pm'||q.year!==2023||q.adminCorrection||q.importBasis||!Object.hasOwn(pm2023Clips,q.no))return q;
    const [stamp,question,answer,...joins]=pm2023Clips[q.no];
    if(q.source!=='2023 3학년 직업환경의학 / '+(Number(q.no)-616)+'번'||
       readingId(JSON.stringify([q.stem,q.choices,q.answer]))!==stamp)return q;
    const crop=([page,top,bottom,right=555])=>({
      src:'assets/sources/pm-15/p'+String(page).padStart(4,'0')+'.webp',
      page,rect:[40,top,right,bottom],size:[595.2,841.92]
    });
    const r={...q,importBasis:[q.stem,q.choices,q.answer],header:q.source,
      sourceDocument:'pm/15.pdf',pdfFile:'pm/15.pdf',pdfName:'2020-2025 본과3학년 직업환경의학 해설.pdf'.normalize('NFD'),
      sourceMatch:'tag',sourceCombined:false,sourcePageFallback:false,questionSourceAfterAnswer:false,
      pdfPage:question[0][0],sourceAnswerStartPage:answer[0][0],
      sourcePages:question.map(crop),sourceAnswerPages:answer.map(crop)};
    delete r.learnerSourceReview;
    for(const [from,to] of joins)r.stem=r.stem.replace(from,to);
    if(String(q.no)==='634'){
      // Exam 18 continues with the table on p.44. The next subject line
      // belongs to exam 19. Keep the searchable transcript and show the table.
      r.originalAnswerText=q.originalAnswerText.replace(/\n23-19 유해가스\s*$/,'').replace('è 미나마타병','→ 미나마타병');
      const start=r.originalAnswerText.indexOf('유해금속별 임상 증상');
      if(start!==-1)r.sourceTables={...q.sourceTables,explanation:[{
        mode:'source',start,end:Array.from(r.originalAnswerText).length,region:r.sourceAnswerPages[1]
      }]};
    }
    return r;
  }

  // Occupational medicine papers in pm/15.pdf. Match the exam edition even
  // when the same question appeared elsewhere with a different explanation.
  // Source rectangles use PDF points, not the WebP image pixel dimensions.
  const occupationalCrops={
    568:[2021,'rgblrc',[[6,284,501]],[[6,502,777],[7,62,115]]],
    569:[2021,'1fhvijq',[[7,123,301]],[[7,305,575]]],
    570:[2021,'15ljxkz',[[7,580,766]],[[8,61,410]]],
    571:[2021,'f9e5cz',[[8,415,597]],[[8,598,772],[9,64,620]]],
    572:[2021,'xfh3da',[[9,625,770]],[[10,82,187]]],
    573:[2021,'1w6q6h0',[[10,191,356]],[[10,357,461]]],
    574:[2021,'w5z5s5',[[10,466,720]],[[10,721,777],[11,61,154]]],
    575:[2021,'jqb644',[[11,155,319]],[[11,320,392]]],
    576:[2021,'17lh6yj',[[11,395,537]],[[11,538,630]]],
    577:[2021,'1bvox1w',[[11,634,777]],[[12,79,170]]],
    578:[2021,'19mcvm6',[[12,174,336]],[[12,337,583]]],
    579:[2021,'1oufbm1',[[12,586,731]],[[12,732,771],[13,62,134]]],
    580:[2021,'16rguwf',[[13,138,370]],[[13,371,598]],[[13,516,593,56,502]]],
    581:[2021,'1ojwbyn',[[13,602,765]],[[14,78,188]]],
    582:[2021,'lya073',[[14,191,335]],[[14,336,683]]],
    583:[2021,'8mouj9',[[14,688,773],[15,64,191]],[[15,192,300]]],
    584:[2021,'128a2f0',[[15,304,483]],[[15,484,628]]],
    585:[2021,'1ulf9eg',[[15,631,772],[16,65,97]],[[16,98,190]]],
    586:[2021,'m3vbmu',[[16,193,372]],[[16,373,517]]],
    587:[2021,'1dq0ici',[[16,519,738]],[[16,739,779],[17,62,152]]],
    588:[2021,'1oax7kr',[[17,156,319]],[[17,320,444]]],
    589:[2021,'fwwi1z',[[17,448,628]],[[17,629,736]]],
    590:[2021,'15n5tak',[[17,739,772],[18,62,210]],[[18,211,301]]],
    591:[2021,'qwrucl',[[18,304,448]],[[18,449,524]]],
    592:[2022,'24fjej',[[19,109,258]],[[19,259,474]]],
    593:[2022,'15zh9p4',[[19,484,640]],[[19,641,779]]],
    594:[2022,'f5me0i',[[20,89,237]],[[20,238,524]]],
    595:[2022,'1rsxylp',[[20,557,709]],[[21,90,230]]],
    596:[2022,'5row2',[[21,240,372]],[[21,373,511]]],
    597:[2022,'1f2ejud',[[21,514,639]],[[21,640,747]]],
    598:[2022,'1oufbm1',[[22,66,189]],[[22,190,303]]],
    599:[2022,'5t1w4l',[[22,318,452]],[[22,453,727]]],
    600:[2022,'p7pex4',[[23,64,200]],[[23,201,626]]],
    601:[2022,'t31ygh',[[23,629,777]],[[24,78,278]]],
    602:[2022,'1one927',[[24,294,415]],[[24,430,625]]],
    603:[2022,'6k9j6g',[[25,80,219]],[[25,235,427]]],
    605:[2022,'1xwrwfb',[[26,65,199]],[[26,202,367]]],
    606:[2022,'1325gys',[[26,368,510]],[[26,511,644]]],
    608:[2022,'1i6mmhk',[[27,347,464]],[[27,465,694]]],
    609:[2022,'1v6tszx',[[27,698,773],[28,64,138]],[[28,139,272]]],
    610:[2022,'nk7zx6',[[28,280,415]],[[28,416,561]]],
    611:[2022,'1ulf9eg',[[28,564,677]],[[28,678,753],[29,64,184]]],
    612:[2022,'jgsblh',[[29,186,331]],[[29,332,546]]],
    613:[2022,'5udgsp',[[30,65,225]],[[30,226,370]]],
    614:[2022,'1i6z6ez',[[30,410,538]],[[30,539,702]]],
    615:[2022,'1t241yc',[[31,65,290]],[[31,291,395]]],
    616:[2022,'18eyeg0',[[31,421,617]],[[31,618,715]]],
    617:[2023,'18h0vgn',[[32,132,321]],[[32,322,480]]],
    618:[2023,'kf2kof',[[32,516,702]],[[32,703,753],[33,64,335]]],
    619:[2023,'id92eo',[[33,391,581]],[[33,582,718]]],
    620:[2023,'fapcym',[[34,64,250]],[[34,251,557]],[[34,375,550,50,546]]],
    657:[2025,'12ajnl9',[[61,655,753],[62,90,200]],[[62,205,563]]],
  };
  function restoreOccupationalPages(q) {
    if(q.sid!=='pm'||q.adminCorrection)return q;
    const entry=occupationalCrops[q.no];
    if(!entry||q.year!==entry[0]||!q.originalAnswerText||
        readingId(JSON.stringify([q.stem,q.choices,q.answer]))!==entry[1])return q;
    const clips=rows=>rows.map(([page,top,bottom,left=0,right=595.2])=>({
      src:'assets/sources/pm-15/p'+String(page).padStart(4,'0')+'.webp',page,
      rect:[left,top,right,bottom],size:[595.2,841.92]
    }));
    const r={...q,sourceDocument:'pm/15.pdf',pdfFile:'pm/15.pdf',pdfName:'2020-2025 본과3학년 직업환경의학 해설.pdf'.normalize('NFD'),sourceMatch:'tag',sourcePageFallback:false,
      sourceCombined:false,questionSourceAfterAnswer:false,sourceImages:[],sourceAnswerImages:[],
      sourcePages:clips(entry[2]),sourceAnswerPages:clips(entry[3]),
      pdfPage:entry[2][0][0],sourceAnswerStartPage:entry[3][0][0]};
    // Exact edition takes precedence over automatic explanation matching.
    const old=q.learnerExplanation||q.recoveredExplanation||q.originalAnswerText;
    let solution=q.originalAnswerText;
    if(String(q.no)==='580'){
      // Broken OCR of the fractions on p.13. Preserve the actual typeset formula.
      solution=solution.split('\n측정농도-')[0].trimEnd();
    }
    if(String(q.no)==='620'){
      // p.34 appends a related 2022 exam as a boxed illustration. Keep its
      // different answer number inside that box, separate from the 2023 key.
      solution=solution.split('\n본3 22-4')[0].trimEnd();
    }
    if(entry[4])r.answerFigures=clips(entry[4]);
    if(old!==solution){
      r.priorReading={...r.priorReading,[q.learnerExplanation?'learner-explain':'source-explain']:old};
      r.learnerExplanation=solution;
    }
    r.originalAnswerText=solution;
    delete r.recoveredExplanation;
    return r;
  }

  // The public surgery scans are 595.32 by 841.92 PDF points. Reuse the
  // existing media URLs so the same crops work offline and in the worker.
  function surgeryRegion(page,top,bottom,left=0,right=595.32){
    return {src:'assets/sources/su/p'+String(page).padStart(4,'0')+'.webp',page,
      size:[595.32,841.92],rect:[left,top,right,bottom]};
  }
  // Verify the exact text import before moving a boundary or a grading key.
  const surgerySources={
    '615':['1ghccnn','2022 3학년 외과학 / 02-18번'],  // pp.306–307
    '617':['18js8k6','2015 3학년 외과학 / 2-38번'],   // pp.307–308
    '644':['1o5ds8z','2025 4학년 외과학 / 38번'],     // pp.318–320
    '646':['fjqzij','2015 3학년 외과학 / 1-37번'],    // p.321
    '843':['egfqxm','2023 3학년 외과학 / 02-27번'],   // p.411
    '844':['7flxfg','2017 2학년 소화기학 / 4번'],      // p.412 also lists surgery 15-42
    '897':['2ysprx','2025 3학년 외과학 / 01-31번'],   // p.438
    '899':['6syear','2021 3학년 외과학 / 2-01번']     // pp.440–441
  };
  function restoreSurgeryNeighbor(q){
    const no=String(q.no);
    if(q.sourceDocument!=='su.pdf'||q.sid&&q.sid!=='su'||!Object.hasOwn(surgerySources,no))return q;
    const [signature,source]=surgerySources[no];
    if(readingId(JSON.stringify([q.stem,q.choices,q.answer,q.originalQuestionText,q.originalAnswerText]))!==signature)return q;
    const patch={source,header:(q.header||'').replace(q.source,source)};
    if(no==='644'){
      // p.319 shows the CT on the left, then the endoscopy. The printed
      // answer and the subsequent fourth-year annotation on p.320 disagree.
      patch.stem=q.stem.replace(/ \/ \([가-힣]{3}\) \/ /,' / ');
      patch.images=['assets/img/su/p0644_2.webp','assets/img/su/p0644_1.webp'];
      patch.header=source;
      patch.answer=[];patch.manualReview=true;patch.flag=true;
      patch.gradingVersion='su-644-source-conflict-v1';
      patch.answerResolution={previousAnswer:q.answer.slice(),
        note:'합본 319쪽의 답은 ①이고 320쪽의 4학년 38번 추가 해설은 ③을 제시합니다. 두 기록이 달라 자동 채점을 보류합니다.'};
    }
    if(no==='843'){
      patch.stem=q.stem.replace('반발압통 이','반발압통이').replace('혈액검사 는','혈액검사는')
        .replace('알칼 리','알칼리').replace('아밀라아 제','아밀라아제');
      patch.sourceAnswerPages=[surgeryRegion(411,525,591)];
    }
    if(no==='897'){
      // The original embedded JPEG has two panels. Only the first was printed.
      patch.stem=q.stem.replace(/ \/ \([가-힣]{3}\)$/,'');
      patch.questionFigureRegions=[surgeryRegion(438,203,504,71,224)];
    }
    if(no==='899'){
      // The last line is the printed key. The full explanation starts on
      // p.440 before that key and continues around two figures on p.441.
      const [question,explanation]=q.originalQuestionText.split('\n해설\n');
      patch.originalQuestionText=question;
      patch.originalAnswerText=q.originalAnswerText+'\n\n'+explanation;
      patch.learnerExplanation=patch.originalAnswerText;
      patch.learnerReview={reason:'문제 부분으로 들어간 합본 440~441쪽 해설을 복원했습니다.',source:{document:q.sourceDocument,page:440}};
      patch.priorReading={...q.priorReading,'learner-explain':q.learnerExplanation};
      patch.sourcePages=[surgeryRegion(440,278.82,508)];
      patch.sourceAnswerPages=[surgeryRegion(440,508,841.92),surgeryRegion(441,0,519.56)];
      patch.sourceAnswerStartPage=440;patch.questionSourceAfterAnswer=false;
      // The scan has just a dash at ③. Do not invent its wording.
      patch.choices=q.choices.slice();patch.choices[2]='원문 보기 미복원';
      patch.priorReading['revised-ch-2']=q.choices[2];
    }
    if(patch.stem&&patch.stem!==q.stem)patch.priorReading={...q.priorReading,stem:q.stem};
    if(patch.stem||patch.choices||patch.answer)patch.importBasis=q.importBasis||[q.stem,q.choices,q.answer];
    return {...q,...patch};
  }
  function restoreSurgeryExams(subjects){
    const items=subjects.find(s=>s.id==='su')?.items;
    if(!items)return;
    for(const q of items){
      const restored=restoreSurgeryNeighbor(q);
      if(restored!==q)Object.assign(q,restored);
    }
    function add(after,year,grade,number,section,stem,choices,answer,solution,pages,answerPages,figures=[]){
      const no=after+'-1',index=items.findIndex(q=>String(q.no)===after&&q.sourceDocument==='su.pdf');
      if(index<0||items.some(q=>String(q.no)===no||q.examTags?.some(t=>t.year===year&&t.grade===grade&&t.number===number)))return;
      const source=year+' '+grade+'학년 외과학 / '+number+'번';
      const text=[stem,...choices.map((choice,i)=>String.fromCodePoint(0x2460+i)+' '+choice)].join('\n');
      items.splice(index+1,0,{sid:'su',no,section,year,source,examTags:[{year,grade,number}],header:source,
        stem,choices,answer:[answer],originalQuestionText:text,originalAnswerText:solution,
        mode:year>=2024?'A':'B',flag:false,manualReview:false,structured:true,legacySource:true,headerHtml:'',bodyHtml:'',
        pdfPage:pages[0].page,sourceAnswerStartPage:answerPages[0].page,sourceMatch:'tag',sourceDocument:'su.pdf',
        sourcePages:pages,sourceAnswerPages:answerPages,questionFigureRegions:figures,explanationPolicy:'source-first-v1'});
    }
    // 16-45 is distinct from 15-2-38 on the following page. Both the
    // age range at ① and the order of the next two choices differ.
    add('616',2016,'4','45','결장직장의 용종, 유전성결장암증후군',
      '가족성 선종성 용종증(FAP)과 유전성 비용종성 대장암(HNPCC)에서 추천되는 선별 검사 내용 중 맞는 것은?',[
        '가족성 선종성 용종증의 경우 10~12세부터 매년 대장 내시경을 시행한다',
        '유전성 비용종성 대장암의 경우 30세부터 2년마다 대장 내시경을 시행한다.',
        '가족성 선종성 용종증의 경우 40세부터 매년 상부 위장관 내시경을 시행한다.',
        '유전성 비용종성 대장암의 경우 40세부터 자궁 내막암에 대한 선별 검사를 매년 시행한다.',
        '유전성 비용종성 대장암의 경우 50세부터 담낭과 담도암에 대한 선별 검사를 매년 시행한다.'
      ],1,'답: 1.\n해설:\nFAP : 10~15세부터 매년 대장내시경 #17 정확히는 sigmoidoscopy\nHNPCC : 20~25세부터 1~2년 간격으로 대장 내시경.\n추가적으로 자궁내막/난소, 비뇨기 초음파 검사, 위내시경을 30~35세부터 1~2년 간격으로 시행.',
      [surgeryRegion(307,551.12,660)],[surgeryRegion(307,660,744.95)]);
    // 25-01-46 has two images on p.439 and choices ③–⑤ before the
    // answer box on p.440. The related 2022/2023 questions are on p.442.
    add('898',2025,'3','01-46','급성 동맥 폐쇄',
      '59세 남자가 걷다가 갑작스러운 우측 종아리 통증과 뻣뻣해지는 느낌을 느껴 내원하였다. 발을 보니 좌측에 비해 창백하였고 족배동맥(발등동맥) 맥박이 느껴지지 않았다. 혈압은 150/89 mmHg, 맥박은 100회/분 체온은 36.6°C이었다. 환자에서 촬영한 심전도검사와 컴퓨터단층혈관조영 사진은 다음과 같았다. 진단은?',
      ['버거씨 병','레이노병','베흐체트','급성동맥폐쇄증','결절다발동맥염'],4,
      '답: 4번\nEKG를 보면 Afib을 관찰할 수 있고, Angio 상에서 Rt. Popliteal a. 부위 혈류가 관찰되지 않는 소견이 있습니다. 즉 Afib에 의해 혈전이 발생하여 해당 부위를 막은 것을 유추할 수 있고,\n*급성 동맥 폐쇄의 증상 (6P): pain, pallor, paresthesia, paralysis, pulselessness, poikilothermia (=cold sensation)\n환자는 6P 중 pain, pallor, paralysis, pulselessness를 호소하고 있습니다.',
      [surgeryRegion(439,314.82,841.92),surgeryRegion(440,0,133)],[surgeryRegion(440,133,232)],
      [surgeryRegion(439,370.8,640,71.5,266.5),surgeryRegion(439,640,739.5,71.5,266.5)]);
  }

  // Public source pages checked against the individual reports, Dec 2026.
  // Keep original publication fingerprints and attach evidence to the exam.
  const reviewedDec = {'pm~285':'p7pex4','su~616':'lfqd9a','su~645':'dg56uw','su~843-2':'69iih2','su~898':'1t8ya7r'};
  function restoreReviewedSource(q){
    const id=key(q.sid,q.no);
    if(!reviewedDec[id]||q.sourceDocument!==q.sid+'.pdf'||q.importBasis)return q;
    const importBasis=[q.stem,q.choices,q.answer];
    if(readingId(JSON.stringify(importBasis))!==reviewedDec[id])return q;
    const page=(n,rect)=>{
      const ref=[...q.sourcePages,...q.sourceAnswerPages].find(p=>p.page===n);
      return {...ref,rect};
    };
    const out={...q,importBasis,header:q.source,sourceCombined:false};
    if(id==='pm~285'){
      out.sourcePages=[page(131,[0,81,594.75,203])];
      out.sourceAnswerPages=[page(131,[39,203,546,615])];
      out.answerFigures=[page(131,[49,238,398,582])];
      out.learnerExplanation='답 ④ · 중추성 체온 조절 기능 장애, 열사병';
      out.explanationOrigin='2022 직업환경의학 9번 · 합본 131쪽';
      return out;
    }
    const reference=(title,url)=>{out.editorialReview={references:[{title,url}]};};
    const exam=q.examTags[0];
    out.header=out.source=exam.year+' '+exam.grade+'학년 외과학 / '+exam.number+'번';
    out.gradingVersion='review-246-'+id;
    out.explanationOrigin='원문 대조 · 2026년 12월 20일';
    if(id==='su~616'){
      out.sourcePages=[page(307,[0,235.21,595.32,377])];
      out.sourceAnswerPages=[page(307,[62,388,535,495])];
      out.answer=[2];
      out.originalAnswerText='합본 답란 ⑤. 같은 해설에서는 게실염 진단에 CT가 가장 유용하다고 설명합니다.';
      out.learnerExplanation='② 복부·골반 CT(APCT)\n좌하복부 통증과 발열로 급성 게실염이 의심됩니다. 항생제 치료 48시간 뒤에도 발열이 지속되므로 농양이나 천공 등 합병증을 평가합니다. 정맥 조영 복부·골반 CT가 적절합니다.';
      out.answerResolution={note:'합본 307쪽 답란은 ⑤ MRI로 적혀 있으나, 같은 문항의 해설과 ACR 권고에 근거해 ②로 채점합니다. 공식 정답은 확인되지 않았습니다.'};
      reference('ACR · 좌하복부 통증 및 게실염, 항목 2·3','https://gravitas.acr.org/ACPortal/TopicNarrative?topicId=20');
    }else if(id==='su~898'){
      out.stem='34세 남성이 고혈압, 당뇨병, 만성콩팥병으로 좌상완의 인조혈관을 통해 투석 중이다. 1주 전부터 투석 부위의 열감, 고름, 발열, 오한이 있다. 의식은 명료하며 활력징후는 정상이다. 처치는?';
      out.images=[];out.questionFigureRegions=[];out.answer=[5];
      out.sourcePages=[q.sourcePages[0],page(439,[0,0,595.32,185])];
      out.sourceAnswerPages=[page(439,[60,191,535,260])];
      out.sourceAnswerStartPage=439;
      out.originalAnswerText=out.learnerExplanation='⑤ 인조혈관 제거\n투석용 인조혈관 감염입니다. 합본에서는 단순 배액만으로는 감염원을 제거할 수 없으므로 인조혈관을 제거하여 감염을 조절한 뒤 새 혈관 통로를 마련하는 것으로 설명합니다.';
      reference('ESVS · 인조혈관 감염 지침, 투석용 혈관 접근로','https://ourarchive.otago.ac.nz/view/delivery/64OTAGO_INST/12461275540001891/13462235940001891#page=48');
    }else{
      out.answer=[];out.flag=true;out.manualReview=true;
      if(id==='su~645'){
        out.images=[];
        out.questionFigureRegions=[page(321,[193,80,401,235]),page(321,[150,235,445,379])];
        out.stem=q.stem.split(' / ').at(-1);
        out.learnerExplanation='합본 321쪽에는 ② 좌측 결장반절제술이 기재되어 있습니다. ④ 전방절제술을 제안한 이견은 병변이 구불결장에 있다는 해석에 근거합니다. 절제 범위를 결정하려면 종양의 위치와 림프혈관 배액 영역을 확인해야 합니다. 현재 복원된 영상과 지문만으로는 두 수술 중 하나를 확정하기 어렵습니다.';
        out.answerResolution={note:'합본 답 ②와 ④라는 이견이 있어 채점을 보류합니다. 유사 문항의 영상은 다릅니다.'};
        reference('ASCRS · 결장암 수술의 절제 범위','https://fascrs.org/ascrs/media/files/downloads/Clinical%20Practice%20Guidelines/cpg_treatment_of_colon_cancer.pdf#page=4');
      }else{
        out.stem='음주력이 있는 34세 남성이 2일 전부터 복통과 구토를 호소한다. 3개월 전 급성 췌장염으로 치료받았다. CT에서 췌장 두부에 커다란 단일 농양이 보였다. 치료 방법은?';
        out.learnerExplanation='합본 411~412쪽은 ④ 경피적 배농으로 적고 있습니다. 증상이 있는 성숙한 가성낭종이 위나 십이지장에 인접해 있다면 ② 내시경적 배농을 고려합니다. 벽으로 둘러싸인 괴사에서도 내시경적 배액과 경피적 배액 모두 초기 접근법이 될 수 있습니다. 발병 후 3개월이라는 정보만으로 병변의 종류와 접근 경로를 확정할 수 없습니다.';
        out.answerResolution={note:'합본 답 ④와 복원 의견 ②가 다릅니다. 원래 CT와 ① 보기가 없어 채점을 보류합니다.'};
        reference('대한소화기내시경학회 · 췌장 주위 액체저류의 내시경 치료 지침','https://www.e-ce.org/upload/pdf/ce-2021-185.pdf#page=6');
        out.editorialReview.references.push({title:'AGA · 췌장 괴사 관리 권고 7·8',url:'https://pubmed.ncbi.nlm.nih.gov/31479658/'});
      }
    }
    out.originalQuestionText=[out.stem,...out.choices.map((v,i)=>String.fromCodePoint(0x2460+i)+' '+v)].join('\n');
    if(out.stem!==q.stem)out.priorReading={...q.priorReading,stem:q.stem};
    return out;
  }

  // Manually aligned to the public page images. The label detects changed
  // imports. The original SHA-256 basis remains the publication guard.
  // [import label, source page of answer, top, split, bottom, ...]
  // Where the question begins on the previous page, keep that first crop.
  const reviewedPages = {
    'pm~60': ['170ykmz',35,116,232,334,6],
    'pm~71': ['mg99nf',39,293,405,490,6],
    'pm~79': ['6u5g0k',42,250,386,449],
    'pm~80': ['1r3gtwh',43,121,233,335,24],
    'pm~81': ['1cxghfi',43,337,465,721],
    'pm~82': ['v7xywv',44,180,350,707,23],
    'pm~93': ['1mzofdj',49,71,183,240,21],
    'pm~95': ['q4st4a',49,467,611,669,6],
    'pm~99': ['pvi4o2',51,0,201,266,6],
    'pm~107': ['1r97u45',53,0,83,140,9],
    'pm~111': ['wuwk1s',54,0,127,182,6],
    'pm~112': ['ocnunh',54,188,297,426,6],
    'pm~118': ['jjc6le',56,0,173,272,6],
    'pm~120': ['mn7zmu',56,610,724,821,9],
    'pm~142': ['1k9q7m2',65,609,724,771,16],
    'pm~312': ['gavv1q',142,506,615,815],
    'pm~314': ['qe7z0b',143,301,420,552],
    'pm~317': ['11v69de',144,386,568,805],
    'pm~319': ['1ttc3u0',145,314,457,568],
    'pm~339': ['g71n94',154,78,266,330],
    'pm~346': ['1yc1jlc',156,589,696,818],
    'pm~350': ['i5yeip',158,65,186,331],
    'pm~455': ['pvz1li',195,648,771,808],
    'pm~530': ['djiel6',218,457,571,673],
    'pm~555': ['95t3se',228,108,229,440],
    'pm~556': ['3oljef',229,83,204,285],
    'pm~557': ['1myyxf7',229,405,525,677],
    'ob~54': ['1jeomrw',26,484,649,741],
    'ob~316': ['5nys9g',166,276,481,730],
    'og~329': ['8znyzd',170,0,27,443],
  };

  function restoreAuditedQuestion(q) {
    const id=key(q.sid,q.no), row=reviewedPages[id];
    if (!row || q.importBasis || q.adminCorrection) return q;
    const [stamp,page,top,split,bottom,answerLine]=row;
    if (readingId(JSON.stringify([q.sourceDocument,q.pdfPage,q.stem,q.choices,q.answer,
      q.originalQuestionText,q.originalAnswerText,q.learnerExplanation,q.images,q.images_a]))!==stamp) return q;
    const p=q.sourcePages?.find(v=>v.page===page)||q.sourceAnswerPages?.find(v=>v.page===page);
    if (!p || p.src!=='assets/sources/'+q.sid+'/p'+String(page).padStart(4,'0')+'.webp') return q;
    const crop=(y,end,x=0,right=p.size[0])=>({...p,rect:[x,y,right,end]});
    const previous=['pm~99','pm~107','pm~111','pm~118','og~329'].includes(id);
    const question=previous ? q.sourcePages.slice(0,1) : [];
    if(id!=='og~329') question.push(crop(top,split));
    const r={...q,importBasis:[q.stem,q.choices,q.answer],sourceCombined:false,sourcePageFallback:false,
      pdfPage:question[0].page,sourcePages:question,sourceAnswerStartPage:page,sourceAnswerPages:[crop(split,bottom)]};
    const lines=q.originalQuestionText.split('\n');
    const exam=(year,grade,name,number,others=[])=>{
      r.year=year;
      r.source=year+' '+grade+'학년 '+name+' / '+number+'번';
      r.examTags=[{year,grade,number},...others];
      r.unnumbered=false;
    };
    const solution=text=>{
      const previousText=q.learnerExplanation || q.originalAnswerText;
      if (text!==previousText) r.priorReading={...r.priorReading,
        [q.learnerExplanation?'learner-explain':'source-explain']:previousText};
      r.learnerExplanation=r.originalAnswerText=text;
    };
    if (answerLine) {
      const recovered=lines.slice(answerLine).join('\n').replaceAll('♘','었').replace(/\n\.$/,'').trim();
      solution('답: '+q.answer.join(', ')+'번\n'+recovered);
    }
    const fifth={
      'ob~54':'⑤ 정상 임신',
      'ob~316':'⑤ 기존 고혈압이 단백뇨가 동반된 경우 (Pre-existing hypertension plus superimposed preeclampsia)',
      'pm~314':'직업성 천식','pm~317':'크롬','pm~319':'페인트칠','pm~339':'⑤ Carbon disulfide',
      'pm~346':'⑤ polychlorinated biphenyls (PCBs)',
      'pm~350':'⑤ 파라퀴트 중독시 폐부종을 예방하기 위해 초기에 산소를 공급하는 것은 치료에 도움이 된다.',
    }[id];
    if(fifth){
      if(q.choices.length!==4 || !q.originalAnswerText.endsWith(fifth))return q;
      r.choices=[...q.choices,fifth.replace(/^⑤ /,'')];
      solution(q.originalAnswerText.slice(0,-fifth.length).trimEnd());
    }
    switch(id){
      case 'og~329':
        r.editorialPreviousChoices=q.choices;
        r.choices=[...q.choices.slice(0,3),'레이저치료','자궁절제술'];
        break;
      case 'ob~316':
        r.images_a=[...q.images]; r.images=[]; break;
      case 'pm~60': exam(2016,'1','예방의학 중간','24'); break;
      case 'pm~79':
        r.stem=[q.stem.slice(1),...q.choices.slice(0,3)].join(' / ');
        r.choices=[]; r.answer=[]; r.shortAnswer=true; r.manualReview=true;
        r.questionRevision='pm-79-written'; r.unnumbered=false;
        solution('RR = (30/1,000) ÷ (10/1,000) = 3\n답 3');
        break;
      case 'pm~80': exam(2017,'1','예방의학 중간','7'); break;
      case 'pm~81': r.answerFigures=[crop(553,687,109,475)]; break;
      case 'pm~82':
        exam(2015,'3','예방의학','9',[{year:2017,grade:'1',number:'11'}]);
        // Two distinct stems share a single explanation on p.44.
        r.relatedSourceExplanations=[...(q.relatedSourceExplanations||[]),{
          no:q.no, text:lines.slice(17,23).join('\n'), source:lines[16]}];
        break;
      case 'pm~93':
        exam(2013,'1','예방의학 기말','7');
        r.section='2-6. 분야별 역학연구'; break;
      case 'pm~95': r.stem=q.stem.replace('피료제로써','치료제로써'); break;
      case 'pm~99':
        exam(2013,'1','예방의학 기말','1');
        r.questionFigureRegions=[crop(38,185,40,233)]; break;
      case 'pm~107':
        exam(2014,'1','예방의학 기말','3');
        r.stem='우리나라의 사망 원인 중 증가 양상을 보이는 질환은? / 가. 뇌혈관질환 / 나. 자살 / 다. 운수사고 / 라. 악성신생물';
        break;
      case 'pm~111': r.questionFigureRegions=[crop(14,126,43,215)]; break;
      case 'pm~120': exam(2016,'1','예방의학 중간','21'); break;
      case 'pm~142': exam(2015,'3','예방의학','15'); break;
      case 'pm~312':
        r.choices=[...lines.slice(1,5),'카드뮴']; r.answer=[5]; r.manualReview=false; r.flag=false;
        solution(q.originalAnswerText.replace(/\n카드뮴$/,''));
        r.answerFigures=[crop(669,791,50,224)]; break;
      case 'pm~339':
        exam(2015,'1','예방의학 중간','24',[{year:2014,grade:'1',number:'12'}]); break;
      case 'pm~346': exam(2015,'3','예방의학','30'); break;
      case 'pm~350':
        exam(2013,'4','예방의학','23',[{year:2013,grade:'1',number:'19'}]); break;
      case 'pm~455':
        exam(2016,'1','예방의학 기말','30'); r.answer=[3]; solution(lines[6]); break;
      case 'pm~530':
      case 'pm~555':
      case 'pm~556':
      case 'pm~557': {
        const answer={'pm~530':2,'pm~555':3,'pm~556':1,'pm~557':4}[id];
        const body=lines.slice(6,id==='pm~530'?7:8).join('\n');
        r.choices=lines.slice(1,6).map(line=>line.replace(/^[①-⑤➃]\s*/,''));
        r.answer=[answer]; r.answerText=String(answer); r.manualReview=false; r.flag=false;
        solution('답: '+answer+'번\n'+body.replace(/답\s*[):]\s*[1-5]번?$/,'').replace(/([①-⑧])/g,'\n$1')
          .replace(/(environment| x|policy|health) *([2-5]:)/g,'$1\n$2').trim());
        if(id==='pm~530')r.section='건강증진과 보건교육';
        else {
          r.section='국제보건';
          if(id!=='pm~556')exam(2015,'1','예방의학 기말',id==='pm~555'?'76':'78');
        }
        break;
      }
    }
    if (r.stem!==q.stem) r.priorReading={...r.priorReading,[q.learnerPreviousQuestion?'learner-stem':'stem']:q.stem};
    r.header=r.source;
    r.originalQuestionText=[r.stem.replaceAll(' / ','\n'),...r.choices.map((v,i)=>String.fromCodePoint(0x2460+i)+' '+v)].join('\n');
    // Only a changed answer or a different response type invalidates an attempt.
    if (String(q.answer)!==String(r.answer)) r.gradingVersion='source-'+id+'-v1';
    return r;
  }

  // The 2020 exam has two parallel columns. A y-only cut would show the
  // answer with the question and discard figures continued on the next page.
  // Each row gives the import label and arrays of [page,left,top,right,bottom]
  // for question, explanation, explanation figures and question figures.
  const verifiedLayouts = {
    96: ['9nc0wo',[[49,40,671,568,800]],[[50,40,41,542,96]]],
    126: ['1bkiosj',[[59,40,260,558,439]],[[59,40,439,553,495]]],
    665: ['1xu5m7',[[1,38,320,391,631]],[[1,392,320,564,480]],[[1,42,632,391,691],[2,42,102,391,386]]],
    666: ['1oreni1',[[2,33,421,391,786],[3,40,103,391,218]],[[2,392,434,564,686]],[],[[2,29,503,275,741]]],
    667: ['1vhjdj6',[[3,40,279,391,448]],[[3,392,288,564,518]],[[3,45,453,383,684]]],
    668: ['w41ywn',[[3,40,722,391,789],[4,40,102,391,270]],[[3,392,722,564,800],[4,392,103,564,165]],[[4,40,278,391,477]]],
    669: ['jbfqpa',[[4,40,516,391,718]],[[4,392,513,564,763]],[[5,42,110,391,396]]],
    670: ['9f5iy3',[[5,40,432,391,631]],[[5,392,432,564,600]],[[5,42,634,391,699],[6,40,106,391,337]]],
    671: ['1s6f7bm',[[6,40,402,391,602]],[[6,392,394,564,428]],[[7,40,100,391,402]]],
    672: ['k0s0ng',[[7,40,431,391,686]],[[7,392,431,564,591]]],
    673: ['xzblq4',[[8,67,636,323,762],[9,67,76,531,146],[9,67,146,380,361]],[[9,67,458,540,550]],[[9,75,551,519,768]]],
    674: ['19p9cl9',[[10,64,136,530,164],[10,64,164,261,193],[10,64,193,530,331]],[[10,69,331,540,516]]],
    675: ['1y5kqxa',[[10,64,565,274,589],[10,64,589,535,733]],[[10,69,733,535,772],[11,69,79,535,120]]],
    676: ['eyqnqn',[[11,63,136,535,164],[11,63,164,126,188],[11,63,188,535,473]],[[11,69,492,535,643]]],
    677: ['1kf09zn',[[12,66,362,535,501],[12,66,501,221,528],[12,66,528,535,667]],[[12,68,667,535,710]]],
    678: ['a7a4q0',[[12,66,725,323,760],[13,66,77,535,220]],[[13,66,220,535,298]]],
    679: ['hfte4a',[[15,30,291,389,444]],[[15,390,316,565,480]]],
    680: ['1xyc9jb',[[15,30,480,389,644]],[[15,390,495,565,644]]],
    681: ['1rcxyds',[[15,30,689,389,791],[16,30,104,389,155]],[[15,390,655,565,802],[16,390,107,565,206]]],
    682: ['lf4xqk',[[16,30,446,389,804]],[[16,390,456,565,749]],[],[[16,32,472,252,638]]],
    683: ['m6659i',[[17,30,103,389,274]],[[17,390,117,565,274]]],
    684: ['k3rjbo',[[18,30,320,394,800]],[[18,395,320,564,405]],[[19,36,161,394,500]]],
    685: ['u9mvl4',[[19,31,712,394,796],[20,31,104,394,188]],[[19,395,650,564,699]],[[20,75,188,391,407]]],
    686: ['3yqko',[[20,31,420,394,590]],[[20,395,355,564,519]]],
    687: ['15ku9ep',[[20,31,626,394,802],[21,31,103,394,253]],[[20,395,550,564,717]],[[21,38,255,359,346]]],
    688: ['1lgj0b3',[[22,31,164,394,584]],[[22,395,103,564,246]],[[22,40,593,394,797],[23,31,102,394,178]],[[22,48,173,357,285]]],
    689: ['1cz0bzj',[[23,31,255,394,422]],[[23,395,100,564,498]]],
    718: ['x7ixzt',[[21,30,368,570,495]],[[21,30,495,570,640]]],
    775: ['1pm87m3',[[8,62,151,535,279]],[[8,62,279,535,425]]],
    777: ['d1wya8',[[8,62,557,535,652]],[[8,62,652,535,739],[9,62,78,535,179]]],
    778: ['14u9pl',[[9,62,186,535,224]],[[9,62,224,535,447]],[[9,76,320,517,438]]],
  };
  function restoreExamLayout(q,row) {
    const n=Number(q.no);
    const file=n<665?'pm':n<718?'pm-01':n===718?'pm-03':'pm-06';
    const doc=file.replace('-','/')+'.pdf';
    const size=file==='pm'?[594.75,842.25]:[file==='pm-01'?595.2:595.32,841.92];
    const regions=(list=[])=>list.map(([page,...rect])=>({
      src:'assets/sources/'+file+'/p'+String(page).padStart(4,'0')+'.webp',size,page,rect}));
    const [,stems,answers,figures,illustrations]=row;
    const sourcePages=regions(stems), sourceAnswerPages=regions(answers), answerFigures=regions(figures);
    const r={...q,importBasis:[q.stem,q.choices,q.answer],header:q.source,pdfFile:doc,sourceDocument:doc,
      pdfPage:sourcePages[0].page,sourcePages,sourceAnswerStartPage:sourceAnswerPages[0].page,
      sourceAnswerPages:[...sourceAnswerPages,...answerFigures],sourceCombined:false,sourcePageFallback:false,
      sourceImages:[],sourceAnswerImages:[],images:[],images_a:[],answerFigures,
      questionFigureRegions:regions(illustrations),questionSourceAfterAnswer:false};
    if(doc!==q.sourceDocument) delete r.pdfName;
    for(const prop of ['recoveredExplanation','sourceTables','learnerSourceReview','learnerReview'])delete r[prop];
    const lines=q.originalQuestionText.split('\n');
    let solution=q.originalAnswerText;
    const setAnswer=i=>{r.answer=[i]; r.manualReview=r.flag=false; r.answerText=String(i);};
    switch(n){
      case 96: solution='답 1\n'+lines[6]; break;
      case 126:
        r.source=r.header='2014 1학년 예방의학 기말 / 5번';
        r.stem=[lines[2].split('있다.')[1],lines[0],lines[1].replace(' 다. ',' / 다. '),'라. 잠복기간을 알 수 있다.'].join(' / ');
        solution='답 5\n'+lines.slice(8).join(' ');break;
      case 665:
      case 666:
      case 667:
      case 668:
      case 669:
      case 670: {
        const clean={
          665:'정답 1번\n12개월 간 매월 1회 체중을 측정하는 설계는 참여자들로 하여금 자신의 행동을 수정하게 할 가능성이 높다. 문제의 운동 프로그램에 참여하지 않은 사람들조차도 매월 자신의 체중이 측정 받는다는 사실 때문에 건강관리, 식이관리에 신경을 쓸 가능성이 높다. 측정 자체가 사람의 행동을 변화시키는 것은 호손효과',
          666:'정답 4번\n검사를 중복으로 시행하면 첫 번째에서 양성 판정을 받은 사람 중에서 다시 검사를 시행하므로 첫 번째 검사에서 위양성 받은 사람들이 두 번째 검사에서 일부 탈락한다. 실제 환자 수는 검사에 영향을 받지 않는데 검사에서 양성 나오는 사람은 검사를 2번 했을 때 더 적어지므로 민감도는 감소. 같은 논리를 위음성에도 적용하면 특이도는 증가함을 알 수 있다.',
          667:'정답 3번\n① 율이 분모에 시간 개념을 포함\n② 율에 관한 설명\n③ 정답\n④ 분율이 0~1 사이\n⑤ 교차비는 환자-대조군 연구에서 사용되는 지표로 두 대응비(odds)의 비로 이루어짐',
          668:'정답 4번\n총사망자 중 결핵으로 인한 사망자의 비율을 나타내는 수치이다. 특정 연도의 특정 질환에 의한 사망자수를 해당 연도의 총 사망자 수로 나눈 값을 비례사망률이라고 한다.',
          669:'정답 4번\n환자-대조군 연구는 연구하고자 하는 질병에 이환된 집단을 환자군, 해당 질병이 없는 군을 대조군으로 선정합니다. 두 군 간에 질병의 원인 또는 위험요인이라고 의심되는 요인이 과거에 노출된 분율을 구하여 비교함으로써 질병 유무와 연구하고자 하는 요인의 상관관계를 odds ratio로 제시하는 설계를 갖는 연구입니다.\n희귀한 질병을 연구할 수 있는 것은 환자-대조군 연구의 장점',
          670:'정답 5번\n노출군과 비노출군이 모두 포함된 전체 인구집단(우리나라 전체 국민)에서 질병 발생의 어느 정도가 특정 요인의 노출에 기인한 것인지(음주로 인한 식도암)를 파악하는 데 활용되는 지표로는 인구집단 기여위험도와 인구집단 기여위험분율이 활용된다.'
        };
        solution=clean[n];
        if(n===666)r.stem=q.stem.replace('분별 잠혈','분변잠혈');
        break;
      }
      case 672:
        solution='정답 4번\n가설검정에서 귀무가설이 기각될 수 있는 최소 유의수준을 p-value라고 합니다. 즉 귀무가설이 참일 때 검정통계량이 계산된 검정통계량의 값보다 더 극단에 위치할 확률입니다.';break;
      case 673:
        solution='정답 4번\n교육연수기간을 4그룹으로 나눔. 범주형 변수 / 흡연 여부도 범주형 변수\n보기는 각 연수기간 그룹에 따른 흡연율의 차이가 있는지 알아보는 검사로, 범주형-범주형 이므로 카이제곱 검정이 적합하다.';break;
      case 674:
        solution='정답 5번\n코호트 연구는 특정 인구집단을 선정하고 그 연구대상으로부터 특정 질병의 발생에 관여할 것으로 의심되는 특성, 인자에 노출된 정보를 수집한 후 질병의 발생을 전향적으로 추적관찰함으로써 요인에 노출되지 않은 집단에 비해 노출된 집단에서의 질병 발생률을 비교하는 연구\n콕스비례위험모형은 생존분석에서 가장 많이 사용되는 분석법으로 여러 가지 혼란변수를 통제한 상태에서 집단들 간의 위험도를 비교하고, 생존기간 및 관찰인년을 고려하여 평가함';break;
      case 675:
        r.stem=q.stem.replace(/ 2$/,'');
        r.choices=[...q.choices.slice(0,4),lines[5].replace(/^5\) /,'')];
        setAnswer(2);
        solution='정답 2번\n사회역학의 방법론\n위험요인의 맥락화 개념 적용, 생애과정 관점에서 접근, 다학제적 접근, 다수준모형 분석법, 인구집단 전략(고위험접근 전략과 반대)';break;
      case 676:
        solution='정답 2번\n환경적 요인이 주요 결정요인이라면 한국에 살고 있는 한국인과 이주해간 한국인의 표준화사망비가 크게 차이가 나야 하는데 100:90으로 큰 차이가 없다.\n유전적 요인이 주요 결정요인이라면 한국인과 미국백인의 표준화사망비가 크고 이주해간 한국인과 그 자녀의 표준화사망비의 차이가 별로 없어야 한다. 보기에서 한국인과 미국백인의 사망비 차이가 뚜렷하므로 유전적 요인이 주요 결정요인이라고 할 수 있다.';break;
      case 677:
        r.stem=q.stem.replace(/ 5$/,'').replaceAll('\n',' ');
        r.choices=[...q.choices.slice(0,4),lines[10].replace(/^5\) /,'')];r.answerText='5';
        solution='답 5\n'+lines[11];break;
      case 678:
        setAnswer(1);solution='답 1\n'+lines.slice(6,8).join('\n');break;
      case 679: solution=solution.replace('\n위 뇌','\n4위 뇌').replace('\n위 자','\n5위 자'); break;
      case 680:
        r.stem=q.stem.replace('원\n인','원인');
        solution='정답 1번\n30대 사망원인 통계\n1위 자살\n2위 악성신생물\n3위 심장 질환\n4위 운수 사고\n5위 뇌혈관 질환';break;
      case 681:
        setAnswer(3);
        solution='정답 3번\n1. 고령화사회(aging society) 65세 이상 인구가 총인구를 차지하는 비율이 7% 이상\n2. 고령사회(aged society) 65세 이상 인구가 총인구를 차지하는 비율이 14% 이상\n3. 초고령사회(post-aged society) 65세 이상 인구가 총인구를 차지하는 비율이 20% 이상인 사회를 말한다.';break;
      case 682:
        r.choices=['(100÷1,000)×100 = 10.0 (%)','(100÷400)×100 = 25.0 (%)','(150÷400)×100 = 37.5 (%)','(250÷350)×100 = 71.4 (%)','(300÷350)×100 = 85.7 (%)'];
        // The printed solution uses 50 where its own list says 100. Do not grade automatically.
        solution='원문 정답 ④\n감수성 있는 학생 1,000−600−50=350명\n무증상 감염자 150명, 유증상 감염자 100명, 감염에 의한 사망자 0명\n원문 마지막 계산식의 유증상 감염자 수와 위 수치가 일치하지 않아 채점을 보류합니다.';break;
      case 683:
        setAnswer(4);
        solution='정답 4번\n직접 전파는 병원소와 새로운 숙주 간 병원체 이동에 중간매개체 없이 바로 전파되는 것(비말)\n간접 전파는 공기나 물, 음식과 같은 중간 매개체를 거친 후 전파되는 것(공기매개전파, 식품매개전파, 혈액매개전파)';break;
      case 684: solution='정답 2번\n비교위험도\n아래 해설 참조';break;
      case 685:
        r.stem=q.stem.replace('6단게','6단계');solution='정답 5번\n그림 참조';break;
      case 686:
        r.stem=q.stem.replace('면역비율 을','면역비율을').replace('감염 병','감염병');
        r.choices=['A','B','C','D','E'];setAnswer(5);
        r.questionFigureRegions=regions([[20,38,474,265,585]]);
        solution='정답 5번\n2단계 감염자수가 높은(R>1) 감염병은 질병의 유행이 일어날 수 있기 때문에 예방접종을 필요로 한다.\n2단계 감염자수 R=(1-p)R0\np는 집단 면역 비율, R0는 감염 재생산수\n계산 결과 감염병 E가 R값이 1.2로 예방접종을 필요로 한다.';break;
      case 688:
        r.choices=[...q.choices.slice(0,3),'이산형 곡선(bimodal curve)',q.choices[3]];
        r.editorialPreviousChoices=q.choices;
        solution='정답 3번\n불규칙한 봉우리 크기와 비교적 일정한 봉우리 간격을 특징으로 한다. 곡선의 봉우리의 크기가 커지는 전형적인 증식형 유행곡선을 보인다. (예. 호흡기질환)\n다른 선지들은 예방의학 교재 1권 p.306~307 읽고 참고';break;
      case 689:
        setAnswer(1);
        solution='정답 1번\n2005 WHO 보고서(10개 항목)';
        r.answerFigures=sourceAnswerPages;break;
      case 718:
        solution=solution.replace('원\n인','원인').replace('접\n근','접근');break;
      case 775:
        r.stem=q.stem.replace('인 과성','인과성').replace(/ ([ㄴㄷㄹ]\.)/g,' / $1');break;
      case 777:
        r.stem=q.stem.replace(/ ([ㄱㄴㄷㄹ]\.)/g,' / $1');
        solution=solution.replace('\n8\n','\n').replace('사례꾼','사례군');break;
      case 778:
        r.stem=lines[0];
        solution=lines.slice(1,4).join(' ').replace('비 교','비교')+'\n'+lines[4]+lines[5]+'\n'+lines[6];break;
    }
    const previous=q.learnerExplanation||q.recoveredExplanation||q.originalAnswerText;
    if(previous&&solution!==previous) r.priorReading={...r.priorReading,
      [q.learnerExplanation?'learner-explain':'source-explain']:previous};
    if(q.stem!==r.stem)r.priorReading={...r.priorReading,[q.learnerPreviousQuestion?'learner-stem':'stem']:q.stem};
    r.learnerExplanation=r.originalAnswerText=solution;
    r.originalQuestionText=[r.stem.replaceAll(' / ','\n'),...r.choices.map((v,i)=>String.fromCodePoint(0x2460+i)+' '+v)].join('\n');
    if(String(q.answer)!==String(r.answer)) r.gradingVersion='source-pm~'+n+'-v1';
    return r;
  }
  function restoreAdditionalSource(q) {
    if(q.sid!=='pm'||q.importBasis||q.adminCorrection||!Object.hasOwn(verifiedLayouts,q.no))return q;
    const row=verifiedLayouts[q.no];
    if (readingId(JSON.stringify([q.sourceDocument,q.pdfPage,q.stem,q.choices,q.answer,
      q.originalQuestionText,q.originalAnswerText,q.learnerExplanation,q.images,q.images_a]))!==row[0]) return q;
    return restoreExamLayout(q,row);
  }

  // Matched against the printed stem and options on each cited page, not the
  // number in an adjacent "similar question" solution. Zero means disputed.
  // Rows contain import signature, key, question/answer/figure slices.
  // A slice is [page, top, bottom, left?, right?] in original source coordinates.
  const verifiedAnswerPages = {
    'pedi~161':['gg1sls',5,[[94,291,429]],[[94,429,569]]],
    'pedi~162':['1dmkxs1',5,[[94,588,751]],[[94,751,815]]],
    'pedi~219':['xax2ww',4,[[123,339,493]],[[123,493,742]]],
    'pedi~254':['nov4rh',3,[[142,582,730]],[[142,730,817],[143,26,109]]],
    'pedi~255':['rt8zde',2,[[143,115,233]],[[143,233,318]]],
    'pedi~371':['1urhphv',0,[[201,458,598]],[[201,598,815],[202,24,516]],[[201,633,779,36,438],[202,132,323,44,200]]],
    'pedi~415':['4nwo6i',4,[[222,751,817],[223,26,87]],[[223,87,737]],[[223,356,711,45,270]]],
    'pedi~499':['tbz42l',3,[[274,119,252]],[[274,252,537]]],
    'pedi~563':['9amva4',3,[[303,457,790]],[[303,790,817],[304,27,82]]],
    'pedi~808':['ipngm3',2,[[423,443,695]],[[423,695,788]]],
    'pedi~873':['1zzor5',4,[[452,662,815],[453,27,70]],[[453,70,131]]],
    'pedi~907':['4foums',4,[[469,428,547]],[[469,547,815]]],
    'pedi~958':['1tnwph4',1,[[491,221,358]],[[491,358,653]]],
    'em~337':['14h4srv',2,[[156,349,579]],[[156,579,802],[157,28,581]]],
    'ob~142':['fxl10z',5,[[69,567,613],[70,31,338]],[[70,338,697]],[[70,508,670,40,483]]],
    'ob~449':['1inm8d6',4,[[240,32,319.2]],[[240,319.2,696]],[[240,558,693,45,210]]],
    'su~200':['1agwpq5',4,[[99,261,426]],[[99,426,596]]],
    'su~538':['1rhkxki',1,[[264,708,768],[265,79,162]],[[265,162,292]]],
    'pm~700':['mdbua4',4,[[10,361,481]],[[10,481,575]]],
    'pm~702':['z21els',3,[[11,31,138]],[[11,138,278]]],
    'pm~735':['e5einw',0,[[30,189,298]],[[30,298,740],[31,30,504]],[[30,590,737,39,400],[31,32,497,42,402]]],
    'pm~738':['1r01y9p',1,[[1,165,326]],[[1,326,370]]],
    'path~54':['1q9yws8',3,[[56,237,339]],[[56,339,427]]],
    'derm~307':['2iabft',0,[[147,248,532]],[[147,532,770]]],
    'uro~63':['1ty5xct',2,[[28,485,625]],[[28,625,720]]],
    'uro~236':['1u18xim',5,[[92,214,331]],[[92,331,373]]],
    'ns~71':['1g8flke',4,[[38,264,376]],[[38,376,652]],[[38,412,617,36,263]]],
    'rm~107':['1agxjm3',4,[[59,401,506]],[[59,506,632]]],
    'og~547':['1f971xl',4,[[276,460,574]],[[276,574,722]]],
  };
  function restoreVerifiedAnswers(q){
    const id=key(q.sid,q.no),row=verifiedAnswerPages[id];
    if(!row||q.importBasis||q.adminCorrection)return q;
    const [stamp,answer,questionPages,solutionPages,figures]=row;
    if(readingId(JSON.stringify([q.sourceDocument,q.pdfPage,q.stem,q.choices,q.answer,
      q.originalQuestionText,q.originalAnswerText,q.learnerExplanation,q.images,q.images_a,q.recoveredExplanation]))!==stamp)return q;
    const size=q.sourcePages[0].size, file=q.sourceDocument.replace(/\.pdf$/,'').replace('/','-');
    const regions=list=>list.map(([page,top,bottom,x=0,end=size[0]])=>({
      src:'assets/sources/'+file+'/p'+String(page).padStart(4,'0')+'.webp',size,page,rect:[x,top,end,bottom]}));
    const r={...q,importBasis:[q.stem,q.choices,q.answer],header:q.source,sourceCombined:false,sourcePageFallback:false,
      sourceImages:[],sourceAnswerImages:[],sourcePages:regions(questionPages),sourceAnswerPages:regions(solutionPages),
      pdfPage:questionPages[0][0],sourceAnswerStartPage:solutionPages[0][0],questionSourceAfterAnswer:false,
      answer:answer?[answer]:[],answerText:answer?String(answer):'',manualReview:!answer,flag:!answer};
    if(figures){r.answerFigures=regions(figures);r.images_a=[];}
    for(const k of ['learnerSourceReview','recoveredExplanation','sourceTables','learnerReview'])delete r[k];
    let text=q.originalAnswerText;
    switch(id){
      case 'pedi~254':
      case 'pedi~255':
        r.stem=q.stem.replace(' (선지 1개 미복원)','');
        r.choices=q.choices.slice();
        r.choices.splice(id==='pedi~254'?1:0,0,'부신백질이영양증');
        break;
      case 'pedi~371':
        text='원문에 정답이 물음표와 함께 기재되어 채점을 보류합니다.\n'+text;break;
      case 'pedi~499':
        r.choices=['홍역',...q.choices]; break;
      case 'pedi~563':
        r.images=[];r.questionFigureRegions=regions([[303,490,688,45,257]]);break;
      case 'pedi~808':
        r.images=[];r.questionFigureRegions=regions([[423,493,611,34,315]]);break;
      case 'pedi~873':
        // "위 해설 참조" refers to the explanation above, not that exam's choice number.
        text+='\n\n'+q.recoveredExplanation.replace(/^답\s*:\s*⑤\s*/,'');break;
      case 'pedi~907':
        // Printed as a continuation (6..10). Its ‘답 ④’ refers to the 4th of these five rows.
        r.choices=['홍역','돌발진','장티푸스','급성 출혈','말라리아 감염'];break;
      case 'em~337':
        text=text.replace(/\n—-+\n/,'\n\n').replace('이전 해설자의 해설도 첨부합니다.\n답: 5',
          '이전 해설자는 ⑤를 제시했습니다. 아래는 이전 해설입니다.');break;
      case 'ob~142':
        r.images=[];r.questionFigureRegions=regions([[70,31,251,45,312]]);break;
      case 'ob~449':
        text=text.split('\n4-22-12')[0];r.stem=q.stem.replace(/ {2,}/g,' ');break;
      case 'su~200':
        text=text.replace('\n답: 5.','\n유사 문항의 보기 번호는 ⑤입니다.');break;
      case 'su~538':
        r.source=r.header='2021 3학년 외과학 / 1-25번';
        r.examTags=[{year:2021,grade:'3',number:'1-25'}];break;
      case 'pm~735':
        text='원문 풀이에서 ④와 ⑤를 각각 제시해 채점을 보류합니다.\n'+text;break;
      case 'pm~738':
        r.stem=q.stem.replace(' /다음',' / 다음').replace(/ 충분조건([BC]):/g,' / 충분조건$1:');break;
      case 'ns~71':
        r.images=[];text=q.recoveredExplanation;break;
      case 'derm~307':
        r.stem=q.stem.replace(' 8-1) 8-2)','');
        r.source=r.header='2023 3학년 피부과학 / 17번';
        r.examTags=[{year:2023,grade:'3',number:'17'},{year:2023,grade:'4',number:'16'}];
        text='원문 해설의 첫 정답 ③과 마지막 정답 ④가 일치하지 않아 채점을 보류합니다.\n'+text;break;
      case 'rm~107': {
        // The 2025 options 3 and 4 are reversed in the older commentary.
        const [line,,,a,b,c,d,e]=text.split('\n');
        text=[line,a,b,d.replace(/^4\)/,'3)'),c.replace(/^3\)/,'4)'),e].join('\n');
        break;
      }
      case 'og~547':
        r.choices=[...q.choices.slice(0,3),'헤마토크릿 증가','혈청 칼륨 감소'];
        text+='\n\n원문 보기에는 “S 혈청 칼륨”까지만 남아 있어 해설 마지막 문장의 “칼륨 감소”로 ⑤를 복원했습니다.';break;
    }
    const prior=q.learnerExplanation||q.recoveredExplanation||q.originalAnswerText;
    if(prior!==text)r.priorReading={...r.priorReading,[q.learnerExplanation?'learner-explain':'source-explain']:prior};
    if(r.choices!==q.choices)r.editorialPreviousChoices=q.choices;
    if(q.stem!==r.stem)r.priorReading={...r.priorReading,[q.learnerPreviousQuestion?'learner-stem':'stem']:q.stem};
    r.learnerExplanation=r.originalAnswerText=text;
    r.originalQuestionText=[r.stem.replaceAll(' / ','\n'),...r.choices.map((v,i)=>String.fromCodePoint(0x2460+i)+' '+v)].join('\n');
    if(String(q.answer)!==String(r.answer))r.gradingVersion='source-'+id+'-v1';
    return r;
  }

  // Line and page breaks verified against the cited scans. Zero denotes self-review.
  // Rows contain import signature, key, question/answer/figure slices.
  // A slice is [page, top, bottom, left?, right?] in original source coordinates.
  const verifiedLinePages = {
    'ns~18':['kkz20l',5,[[10,231,340]],[[10,340,496]]],
    'ns~21':['1o65v9p',4,[[11,246,277,26,168.5],[11,277,410]],[[11,410,660]],[[11,437,648,41,222]]],
    'ns~94':['5ydcwo',0,[[50,209.5,489]],[[50,489,831]]],
    'ns~113':['1eu27gj',0,[[58,325,448]],[[58,448,699]]],
    'ns~122':['7njwvv',0,[[63,540,569],[63,590,671]],[[63,671,801],[64,29,230]],[[64,36.8,166,70,472]]],
    'ns~258':['c8hhyp',3,[[133,480,708]],[[133,708,772],[134,25,218]]],
    'ns~346':['atszg9',2,[[180,347,669]],[[180,669,808]]],
    'uro~286':['182l1sa',3,[[110,478,597]],[[110,597,692]]],
    'su~537':['22bwjl',3,[[264,367,651]],[[264,655,693]]],
    'su~601':['qd6b99',1,[[296,512,632]],[[296,632,660]]],
    'su~698':['v4y0yz',1,[[350,213,402]],[[350,402,760],[351,80,224]]],
    'su~952':['115dmi',3,[[471,718,775],[472,82,190]],[[472,190,367]]],
    'su~955':['3kbf8y',1,[[473,571,706]],[[473,706,757]]],
    'pm~206':['1qhvpoq',0,[[95,381,592]],[[95,592,726]]],
    'pm~408':['1a8jdie',0,[[180,566,610],[180,720,759]],[[180,610,701],[180,759,811],[181,61,229]]],
    'pm~892':['1u3ie7p',2,[[17,441,584]],[[17,584,760]]],
    'pm~893':['92ny11',4,[[18,81,224]],[[18,224,747]],[[18,407,737,77,497]]],
    'pm~971':['t82pex',0,[[17,592,768]],[[18,84,341]]],
    'og~642':['12jom4t',3,[[318,762,811],[319,30,118.5]],[[319,118.5,498]]],
    'ob~206':['1xiusu0',3,[[108,565,749],[109,29,58]],[[109,58,274]]],
    'ob~226':['195gwwq',2,[[117,254,438]],[[117,438,699]],[[117,493,688,43,377]]],
    'em~225':['1rt7hgu',0,[[102,543,573],[102,573,587,34,164],[102,587,638]],[[102,638,719],[103,31,665]]],
    'path~43':['1n3lxbb',4,[[47,616,770]],[[48,27,251]]],
  };
  function matchesLineImport(q,stamp){
    return readingId(JSON.stringify([q.sourceDocument,q.pdfPage,q.stem,q.choices,q.answer,q.originalQuestionText,q.originalAnswerText,q.learnerExplanation,q.images,q.images_a,q.recoveredExplanation]))===stamp;
  }
  function restoreLineBoundary(q){
    const id=key(q.sid,q.no),row=verifiedLinePages[id];
    if(!row||q.importBasis||q.adminCorrection)return q;
    const [stamp,answer,questionPages,solutionPages,figures]=row;
    if(!matchesLineImport(q,stamp))return q;
    const sourceDocument=id==='pm~893'?'pm/11.pdf':q.sourceDocument;
    const size=id==='pm~893'?[595.32,841.92]:q.sourcePages[0].size, file=sourceDocument.replace(/\.pdf$/,'').replace('/','-');
    const regions=list=>list.map(([page,top,bottom,x=0,end=size[0]])=>({
      src:'assets/sources/'+file+'/p'+String(page).padStart(4,'0')+'.webp',size,page,rect:[x,top,end,bottom]}));
    const r={...q,sourceDocument,sourceMatch:'tag',importBasis:[q.stem,q.choices,q.answer],header:q.source,sourceCombined:false,sourcePageFallback:false,
      sourceImages:[],sourceAnswerImages:[],sourcePages:regions(questionPages),sourceAnswerPages:regions(solutionPages),
      pdfPage:questionPages[0][0],sourceAnswerStartPage:solutionPages[0][0],questionSourceAfterAnswer:false,
      answer:answer?[answer]:[],answerText:answer?String(answer):'',manualReview:!answer,flag:!answer};
    if(figures){r.answerFigures=regions(figures);r.images_a=[];}
    for(const k of ['learnerSourceReview','recoveredExplanation','sourceTables','learnerReview'])delete r[k];
    let text=q.originalAnswerText;
    const lines=q.originalQuestionText.split('\n');
    switch(id){
      case 'ns~18':
      case 'ns~258':
        text=text.replace(/^[^\n]+/,'원문 정정 답 '+answer+'번'); break;
      case 'ns~21':
        r.stem='다음 (a)가 가리키는 뇌신경의 이름은?';
        r.images=[];r.questionFigureRegions=regions([[11,277,404,36,161]]); break;
      case 'ns~94':
        r.choices=[...q.choices,lines.at(-1)];
        text=text.replace(/^[^\n]+/,'원문은 ③을 ②로 정정했지만 해설에서도 근거가 불확실하다고 밝혀 채점을 보류합니다.'); break;
      case 'ns~113':
        r.choices=[...q.choices.slice(0,3),...q.choices[3].split('\n')];
        text='원문에 사진이 없고 정답도 불확실해 채점을 보류합니다.\n'+text; break;
      case 'ns~122':
        // The labelled comparison images on p.64 illustrate the commentary.
        r.stem=lines[0].replace(/^20\. /,'');
        r.images=[];r.questionNotice='원문에 실제 시험 영상이 없습니다. 해설에서 비교용 영상을 확인할 수 있습니다.';
        text=['원문 정답은 ③이지만 시험 영상이 없고 해설에 따라 답이 달라져 채점을 보류합니다.',
          lines[1],...lines.slice(7)].join('\n'); break;
      case 'ns~346':
      case 'uro~286':
        r.choices=[...q.choices,lines.at(-1)];
        if(id==='uro~286')r.stem=q.stem.replace('6 시간','6시간').replace('헐압','혈압')
          .replace('넬라른카테터','넬라톤카테터').replace('소변랑','소변량');
        break;
      case 'su~537':
        r.stem=q.stem.replace(/^13\. /,'');
        r.header=r.source='2022 3학년 외과학 / 02-25번';break;
      case 'su~601':
        r.images=[];r.questionFigureRegions=regions([[296,515,616,435,521]]);
        text=lines[6].replace(/^#17 /,'');break;
      case 'su~698':
        r.stem=q.stem.replace('변비있는','변비 있는').replace('직장내에는 병변이 업었다','직장 내에는 병변이 없었다');
        text='답 ① 3도 내치핵\n\n'+lines.slice(5).join('\n').replace('의미합니.','의미합니다.')
          .replace('정복이 됩니.','정복이 됩니다.').replace('것은3도','것은 3도'); break;
      case 'su~952':
        r.header=r.source='2021 3학년 외과학 / 2-42번';
        r.examTags=[{year:2021,grade:'3',number:'2-42'}];
        r.choices=q.choices.slice();r.choices[1]='(원문 미복원)';
        text+='\n'+lines.slice(6).join('\n');break;
      case 'su~955':
        r.stem=lines[1];r.year=2013;r.header=r.source='2013 4학년 외과학 / 4번';
        r.examTags=[{year:2013,grade:'4',number:'4'}];break;
      case 'pm~206':
      case 'ob~206':
      case 'ob~226': {
        const pos=text.lastIndexOf('⑤');
        r.choices=[...q.choices,text.slice(pos+1).split('\n')[0].trim()];
        text=text.slice(0,pos).trim();
        if(id==='pm~206')text=text.replace(/^답 :\?+/,'원문에서 정답이 확정되지 않아 채점을 보류합니다.');
        if(id==='ob~226')r.images=[];
        break;
      }
      case 'pm~408':
        r.unnumbered=false;r.shortAnswer=true;
        r.header=r.source='2013 1학년 예방의학 기말 / 주11·주12번';
        r.examTags=['주11','주12'].map(number=>({year:2013,grade:'1',number}));
        r.stem='주11. '+lines[0]+' / 주12. '+lines[7];
        text='주11. 정책의제 채택 사례\n'+lines.slice(1,6).join('\n')+
          '\n\n주12. 정책결정 참여자\n'+text.replace(/^답\)\s*/,'');break;
      case 'pm~892':
        // p.18 is a separate exam question, now attached to pm~893.
        break;
      case 'pm~971':
        r.stem=q.stem.split(' (해설자')[0];
        r.questionNotice='원문에 보기 내용과 번호가 불확실하다고 적혀 있습니다.';
        text='원문에 정답이 물음표로 표시되어 채점을 보류합니다.\n'+text;break;
      case 'og~642':
        r.stem=q.stem.split('?')[0]+'?';
        text='원문 정정 답 ③\n'+text.split('\n').slice(2).join('\n');break;
      case 'em~225':
        r.section='뱀 물림 / 동물 물림';
        text='원문 해설이 정답으로 지목한 ⑤가 복원되지 않아 채점을 보류합니다.\n'+text;break;
      case 'path~43':
        text+='\n\n'+lines.slice(5).join('\n');break;
    }
    const prior=q.learnerExplanation||q.recoveredExplanation||q.originalAnswerText;
    if(prior!==text)r.priorReading={...r.priorReading,[q.learnerExplanation?'learner-explain':'source-explain']:prior};
    if(r.choices!==q.choices)r.editorialPreviousChoices=q.choices;
    if(q.stem!==r.stem)r.priorReading={...r.priorReading,[q.learnerPreviousQuestion?'learner-stem':'stem']:q.stem};
    r.learnerExplanation=r.originalAnswerText=text;
    r.originalQuestionText=[r.stem.replaceAll(' / ','\n'),...r.choices.map((v,i)=>String.fromCodePoint(0x2460+i)+' '+v)].join('\n');
    if(String(q.answer)!==String(r.answer))r.gradingVersion='source-'+id+'-v1';
    return r;
  }

  // The 2014 question was followed by three distinct cases inside its imported
  // question text. Recover them before applying the first case's display fix.
  function restoreExtraSurgery(subjects){
    const items=subjects.find(s=>s.id==='su')?.items;
    const index=items?.findIndex(q=>String(q.no)==='601');
    if(index==null||index<0)return;
    const q=items[index];
    if(!matchesLineImport(q,verifiedLinePages['su~601'][0]))return;
    const lines=q.originalQuestionText.split('\n'),crop=surgeryRegion;
    const cases=[
      [8,5,[[2019,'3','2-32'],[2017,'4','41']],
        [crop(296,663,780),crop(297,80,119)],[crop(297,119,146)],[crop(296,675,775,433,519)]],
      [16,3,[[2019,'3','1-39'],[2019,'4','32']],
        [crop(297,151,376)],[crop(297,376,402)],[crop(297,196,289,72,331)]],
      [25,4,[[2013,'3','1-67'],[2015,'4','28']],
        [crop(297,429,564)],[crop(297,564,591)],[]]
    ];
    cases.forEach(([i,correct,tags,pages,answers,figures],k)=>{
      const no='601-'+(k+1),stem=lines[i],choices=lines.slice(i+1,i+6).map(v=>v.slice(1).trim());
      if(items.some(x=>String(x.no)===no||x.stem===stem))return;
      const examTags=tags.map(([year,grade,number])=>({year,grade,number}));
      const {year,grade,number}=examTags.reduce((a,b)=>a.year>=b.year?a:b);
      const source=year+' '+grade+'학년 외과학 / '+number+'번';
      const solution=i===25?q.originalAnswerText:lines[i+6].replace(/^#17 /,'');
      items.splice(index+k+1,0,{sid:'su',no,section:q.section,year,source,examTags,header:source,
        mode:q.mode,flag:false,manualReview:false,structured:true,legacySource:true,headerHtml:'',bodyHtml:'',
        stem,choices,answer:[correct],originalQuestionText:lines.slice(i,i+6).join('\n'),originalAnswerText:solution,
        pdfPage:pages[0].page,sourceAnswerStartPage:answers[0].page,sourceMatch:'tag',sourceDocument:'su.pdf',
        sourcePages:pages,sourceAnswerPages:answers,questionFigureRegions:figures,explanationPolicy:'source-first-v1'});
    });
  }

  // Verified on the bundled page scans. Only change the matching import.
  // User edits to figures are applied later and still take precedence.
  const clipImports={
    'em~445':'922k5h','ps~34':'1avs8nu','pm~641':'1i714h1','ns~325':'8eqtbu',
    'cs~45':'1vdw9ua','cs~82':'15i4fm5','cs~83':'7jhmjk','su~560':'5k011e',
    'pedi~469':'1m3jle9','su~496':'1q4tn58','su~893-2':'1wztarw','cs~106':'163x5y7','derm~50':'3o33tb'
  };
  function restoreEmptyClips(q){
    const id=q.sid+'~'+q.no;
    if(!Object.hasOwn(clipImports,id)||clipImports[id]!==readingId(JSON.stringify([
      q.source,q.sourceDocument,q.pdfPage,q.sourcePages,q.sourceAnswerPages,q.questionFigureRegions,q.answerFigures
    ])))return q;
    const [p,next]=q.sourcePages,[a,more]=q.sourceAnswerPages;
    const crop=(page,top,bottom,left=0,right=page.size[0])=>({...page,rect:[left,top,right,bottom]});
    switch(id){
      case 'cs~106':return {...q,sourcePages:[crop(p,p.rect[1],740)],sourceAnswerPages:[crop(a,82,258)]};
      case 'derm~50':return {...q,sourcePages:[p,crop(next,0,337)],sourceAnswerPages:[crop(a,337,453)]};
      // No continuation of these answers. In pm/15.pdf, p.49 is blank and
      // p.50 starts the next exam. In ns.pdf the illustration is on p.166.
      case 'em~445': return {...q,sourcePages:[crop(p,p.rect[1],445)],sourceAnswerPages:[crop(a,445,802)]};
      case 'ps~34': return {...q,sourceAnswerPages:[crop(a,a.rect[1],799)]};
      case 'pm~641': return {...q,sourcePages:[crop(p,p.rect[1],438)],sourceAnswerPages:[crop(a,438,585)]};
      case 'ns~325': return {...q,sourceAnswerPages:[crop(a,a.rect[1],820)],
        answerFigures:[crop(a,494,678,31,378)]};
      // The first line of the solution (including the answer) was in the question.
      case 'cs~45': return {...q,sourcePages:[crop(p,p.rect[1],767),crop(next,81,145)],
        sourceAnswerPages:[crop(a,145,686)]};
      case 'cs~82': return {...q,sourcePages:[crop(p,p.rect[1],665)],sourceAnswerPages:[a]};
      case 'cs~83': {
        // Different option order from the 2023 case on pp.70–71. The 2022
        // version begins on p.72. Its explanatory notes ②–⑤ continue on p.73.
        const continuation={...more,page:73,src:'assets/sources/cs/p0073.webp'};
        return {...q,pdfPage:72,sourceAnswerStartPage:72,sourceMatch:'tag',
          sourcePages:[crop(more,126,410)],sourceAnswerPages:[crop(more,410,760),crop(continuation,82,230)],
          questionFigureRegions:[crop(more,187.6,346,69,497)],images:[]};
      }
      case 'su~560': return {...q,sourcePages:[crop(p,p.rect[1],759)]};
      // Extend the lower edge through the bottom of the oral photograph.
      case 'pedi~469': return {...q,questionFigureRegions:[crop(p,599,755.9,389,560)]};
      // The CT itself is complete. Move the printed answer back into the solution.
      case 'su~496': return {...q,sourcePages:[crop(p,p.rect[1],449)],sourceAnswerPages:[crop(a,449,650)]};
      case 'su~893-2': {
        // The lower legs are beside the explanation. Separate the right
        // column from the answer so neither crop clips the angiogram.
        const angiogram=crop(p,459,574,467,538);
        return {...q,questionFigureRegions:[angiogram],
          sourcePages:[crop(p,p.rect[1],458),crop(p,458,533,0,462),angiogram],
          sourceAnswerPages:[crop(a,539,588,0,462)]};
      }
    }
    return q;
  }

  function alignSource(q){
    // These standalone records came from the reference line inside the
    // solution box. Keep the archived IDs, reunite the answer with its exam.
    if(q.sid==='uro'&&q.sourceDocument==='uro.pdf' && !q.adminCorrection){
      const p=q.sourceAnswerPages?.[0],no=String(q.no);
      const stamp=readingId(JSON.stringify([q.stem,q.choices,q.answer]));
      if((no==='300'&&p?.page===117&&stamp==='1gmikbh')||(no==='328'&&p?.page===130&&stamp==='zk4rx3')){
        const bottom=no==='300'?251:545;
        const answer='답: '+(no==='300'?'④':'③');
        const end=q.originalAnswerText.trimEnd();
        return {...q,originalAnswerText:end.endsWith(answer)?end:end+'\n'+answer,
          sourceAnswerPages:[{...p,rect:[0,p.rect[1],p.size[0],bottom]}]};
      }
      if(no==='330'&&p?.page===131&&stamp==='1avcjj4'){
        const source=q.sourcePages[0];
        return {...q,answerFigures:[{...source,src:source.src.replace('p0131.webp','p0130.webp'),
          page:130,rect:[24,587,572,778]}]};
      }
    }
    if(q.sid==='pm' && q.sourceDocument==='pm/15.pdf' && !q.importBasis && !q.adminCorrection){
      const stamp=readingId(JSON.stringify([q.stem,q.choices,q.answer]));
      const p=q.sourceAnswerPages?.[0];
      if(p?.page===35 && String(q.no)==='621' && stamp==='hrdsqc'){
        return {...q,sourcePages:q.sourcePages.filter(s=>s.page===34),sourceAnswerPages:[{...p,rect:[40,63,555,362]}],
          answerFigures:[{...p,rect:[61,208,510,354]}]};
      }
      // Exam 23-6. The explanation identifies the fourth option throughout.
      if(p?.page===35 && String(q.no)==='622' && stamp==='z82h5d' && q.originalAnswerText?.startsWith('정답 3\n')){
        const solution=q.originalAnswerText.replace(/^정답 3/,'답 4').replace('질환\n입니다.','질환입니다.');
        return {...q,importBasis:[q.stem,q.choices,q.answer],answer:[4],header:q.source,
          manualReview:false,flag:false,sourceCombined:false,sourcePageFallback:false,
          originalAnswerText:solution,learnerExplanation:solution,gradingVersion:'pm-622-key4',questionRevision:'pm-622-key4',
          sourcePages:[{...p,rect:[40,418,555,618]}],sourceAnswerPages:[{...p,rect:[40,668,555,730]}]};
      }
    }
    if(q.sid==='pm'&&q.sourceDocument==='pm.pdf'&&/^(?:28[6-9]|29[013-6])$/.test(q.no)&&!q.adminCorrection){
      const tail='지속적인 소음노출이 단속적인 소음 노출보다 더 큰 장해를 초래함.';
      const old=explanationOf(q);
      if(old.endsWith(tail)){
        q={...q,learnerExplanation:old.slice(0,-tail.length).trimEnd(),
          originalAnswerText:q.originalAnswerText?.endsWith(tail)?q.originalAnswerText.slice(0,-tail.length).trimEnd():q.originalAnswerText,
          priorReading:{...q.priorReading,'source-explain':old}};
      }
    }
    if(q.sid==='ob'&&String(q.no)==='358'&&!q.importBasis&&!q.adminCorrection&&
       readingId(JSON.stringify([q.stem,q.choices,q.answer]))==='1o3s987'){
      q={...q,importBasis:[q.stem,q.choices,q.answer],choices:q.choices.map(s=>s.replace(/^[⑥-⑩]\s*/,''))};
    }
    // The 2022 item ends on p114. The reference belongs to p115, where
    // the same answer line is already present in the original explanation.
    if(q.sid==='pm' && String(q.no)==='607' && q.sourceDocument==='pm.pdf' && q.pdfPage===114 &&
      !q.adminCorrection && !q.importBasis && readingId(JSON.stringify([q.stem,q.choices,q.answer]))==='1tm166h'){
      const [choice,tail]=q.choices[4].split('\n');
      if(choice==='흉막석회화 정도' && q.originalAnswerText?.startsWith(tail+'\n') && q.originalQuestionText?.endsWith(tail)){
        return {...q,header:q.source,importBasis:[q.stem,q.choices,q.answer],
          choices:[...q.choices.slice(0,4),choice],
          originalQuestionText:q.originalQuestionText.slice(0,-tail.length).trimEnd(),
          sourcePages:q.sourcePages.map(p=>p.page===114?{...p,rect:[0,592.32,594.75,702]}:p)};
      }
    }
    return alignExamLabel(q);
  }
  function alignExamLabel(q){
    // Only reconcile labels if the year and exam number identify one tag.
    // Retain distinct course names and never infer a year from a range.
    const m=q.source?.match(/^((?:19|20)\d{2}) ([1-4])학년(.*?) \/ ([0-9-]+)번$/);
    if(!m || q.year!==Number(m[1]) || !q.examTags?.length)return q;
    const sameYear=q.examTags.filter(t=>t.year===q.year);
    const matches=sameYear.filter(t=>/^[1-4]$/.test(t.grade) && /^\d+(?:-\d+)*$/.test(t.number)
      && (String(t.number)===m[4] || (sameYear.length===1 && String(t.number).startsWith(m[4]+'-'))));
    if(matches.length!==1)return q;
    const source=m[1]+' '+matches[0].grade+'학년'+m[3]+' / '+matches[0].number+'번';
    return source===q.source?q:{...q,source,header:q.header?.replace(q.source,source)||source};
  }

  // Several answer boxes were imported above the answer label. These offsets
  // are in PDF points, verified on the cited published pages. Never split by
  // content heuristics when a source has changed or a user edit is present.
  function restoreBoxedExams(subjects) {
    const stamps={'path~26':'1y5rx9','path~66':'1n6bzyt','ns~428':'jrpflb',
      'derm~12':'1nouebz','derm~13':'5383os','derm~119':'1tnugud','derm~148':'wgn4wa',
      'derm~149':'zm2gyr','derm~154':'lqh923','derm~200':'bkaci7','derm~231':'1de27ek','derm~272':'1xnwhpz'};
    for(const [id,stamp] of Object.entries(stamps)){
      const [sid,no]=id.split('~'),items=subjects.find(s=>s.id===sid)?.items;
      const i=items?.findIndex(q=>q.no===no);
      if(i==null||i<0)continue;
      const q=items[i];
      if(q.importBasis||q.adminCorrection||q.sourceDocument!==sid+'.pdf'||
        readingId(JSON.stringify([q.stem,q.choices,q.answer,q.originalQuestionText,q.originalAnswerText]))!==stamp)continue;
      const size=q.sourcePages[0].size,lines=q.originalQuestionText.split('\n'),before=[q.stem,q.choices,q.answer];
      const slice=(start,end)=>lines.slice(start,end).join('\n');
      const regions=list=>list.map(([page,top,bottom,x=28,right=570])=>({
        src:'assets/sources/'+sid+'/p'+String(page).padStart(4,'0')+'.webp',page,size,rect:[x,top,right,bottom]}));
      function record(question,solution,pages,answers,figures=[],art=[]){
        return {originalQuestionText:question,originalAnswerText:solution,learnerExplanation:solution,
          sourcePages:regions(pages),sourceAnswerPages:regions(answers),sourceCombined:false,sourcePageFallback:false,
          pdfPage:pages[0][0],sourceAnswerStartPage:answers[0][0],sourceMatch:'document-region',
          questionFigureRegions:regions(figures),answerFigures:regions(art),questionSourceAfterAnswer:false,
          images:[],images_a:[],sourceImages:[],sourceAnswerImages:[],bodyHtml:'',headerHtml:'',searchText:question+'\n'+solution};
      }
      const printed=(start,end)=>[q.originalAnswerText,slice(start,end)].filter(Boolean).join('\n\n');
      const extra=[];
      function add(suffix,exams,stem,choices,answer,data){
        const [year,grade,number]=exams[0],source=year+' '+grade+'학년 피부과학 / '+number+'번';
        const key=no+'-'+suffix;
        if(items.some(x=>x.no===key))return;
        extra.push({sid,no:key,year,section:q.section,source,header:source,stem,choices,answer,answerText:answer.join(', '),
          examTags:exams.map(([year,grade,number])=>({year,grade,number})),sourceDocument:q.sourceDocument,
          structured:true,legacySource:true,explanationPolicy:'source-first-v1',mode:choices.length?'B':'A',
          shortAnswer:!choices.length,flag:false,manualReview:!answer.length,...data});
      }
      let patch;
      switch(id){
        case 'path~26':
          patch=record(slice(0,6),printed(6),[[20,582,701]],[[20,701,744],[21,34,327]],[],[[21,46,193,331,554]]);break;
        case 'path~66':
          patch=record(lines[0],slice(1,9),[[68,182,214]],[[68,214,532]]);break;
        case 'ns~428':
          patch=record(slice(7),q.originalAnswerText,[[217,615,714]],[[217,714,739,28,585]]);break;
        case 'derm~12':
          patch=record(slice(0,6),printed(6),[[6,345,452]],[[6,452,604]]);break;
        case 'derm~13':{
          const explanation=slice(26),answers=[[7,309,472]],shared=[[6,612,775]];
          patch={...record(slice(0,10)+'\n'+slice(13,15),'답 ⑦\n\n'+explanation,[...shared,[7,74,137]],answers),
            examTags:[{year:2013,grade:'3',number:'R7'}]};
          add(1,[[2013,'3','R6']],slice(11,13).replace('\n',' '),q.choices.slice(),[1,6,7,9],
            record(slice(0,13),'답 ①, ⑥, ⑦, ⑨\n\n'+explanation,[[6,612,798],[7,33,69]],answers));
          add(2,[[2015,'4','R2'],[2014,'4','R2'],[2012,'3','2-R1']],slice(16,18).replace('\n',' '),
            lines.slice(18,26).map(l=>l.slice(1).trim()),[1,6,7],
            record(slice(15,26),'답 ①, ⑥, ⑦\n\n'+slice(26,31),[[7,145,306]],answers));
          break;
        }
        case 'derm~119':{
          const shared=[53,505,665],art=[[54,446,618,35,531]];
          patch=record(slice(0,12),'답 ②, ④, ⑦',[shared,[53,670,701]],[[53,701,715]],[],art);
          add(1,[[2013,'3','R5']],lines[14],q.choices.slice(),[2],
            record(slice(0,10)+'\n'+slice(13,15),'답 ②',[shared,[53,715,742]],[[53,742,756]],[],art));
          add(2,[[2012,'3','1-18'],[2012,'3','2-11']],lines[17],lines.slice(18,23).map(l=>l.slice(1).trim()),[4],
            record(slice(16),'답 ④',[[53,756,802],[54,34,90]],[[54,90,103]],[],art));
          break;
        }
        case 'derm~148':
          patch=record(slice(0,7),printed(7),[[73,595,663],[74,32,289]],[[74,289,801],[75,33,286]],
            [[74,34,202,34,294]],[[75,50,171,38,424]]);break;
        case 'derm~149':
          patch=record(slice(0,6),printed(6),[[75,297,586]],[[75,586,804],[76,33,468]],
            [[75,357,508,34,275]],[[76,325,449,38,424]]);break;
        case 'derm~154':
          patch=record(lines[0],printed(1),[[78,586,644]],[[78,644,767]]);break;
        case 'derm~200':
          patch=record(slice(0,6),printed(6),[[100,486,739]],[[100,739,805],[101,32,333]],[[100,534,654,34,378]]);break;
        case 'derm~231':{
          const source='2021 3학년 피부과학 / 19번';
          patch={...record(slice(5),'답 ①',[[113,49,313]],[[113,313,328]],[[113,107,245,35,315]],
            [[113,384,503,34,559]]),year:2021,source,header:source,examTags:[{year:2021,grade:'3',number:'19'}]};
          const stem='체간에 발진이 있는 사진이 제시되었다. 진단은?';
          add(1,[[2019,'3','15']],stem,[],[],record(stem,'답 돌발피진(장미진)\nHHV-6',
            [[112,360,505,34,237]],[[112,505,780,29,232]],[[112,360,505,34,237]],[[112,509,775,35,230]]));
          break;
        }
        case 'derm~272':
          patch=record(slice(0,6),printed(6),[[130,311,560]],[[130,560,669]],[[130,359,478,34,482]]);break;
      }
      Object.assign(q,patch,{importBasis:before});
      for(const k of ['learnerReview','learnerPreviousQuestion','sourceTables','recoveredExplanation','questionExplanation'])delete q[k];
      if(extra.length)items.splice(i+1,0,...extra);
    }
  }

  // Checked against eye.pdf pp.67, 125–126, 144–146, 172–173 and 181–182.
  // Run before grouping, in both the student app and the review worker.
  function restoreEyeExams(subjects){
    const items=subjects.find(s=>s.id==='eye')?.items;
    if(!items)return;
    const original=(no,stamp)=>{
      const q=items.find(x=>x.no===no);
      if(!q||q.adminCorrection||q.importBasis||q.sourceDocument!=='eye.pdf')return;
      if(readingId(JSON.stringify([q.source,q.sourceDocument,q.pdfPage,q.stem,q.choices,q.answer,q.bodyHtml,q.searchText]))===stamp)return q;
    };
    const clip=([page,top,bottom,right=564])=>({src:'assets/sources/eye/p'+String(page).padStart(4,'0')+'.webp',
      page,rect:[31,top,right,bottom],size:[595.32,841.92]});
    const pages=(questions,answers)=>({pdfPage:questions[0][0],sourceAnswerStartPage:answers[0][0],
      sourceImages:[],sourceAnswerImages:[],sourceCombined:false,questionSourceAfterAnswer:false,
      sourcePages:questions.map(clip),sourceAnswerPages:answers.map(clip)});
    const prompt=(stem,choices)=>[stem,...choices.map((s,i)=>String.fromCodePoint(0x2460+i)+' '+s)].join('\n');
    const text=(stem,choices,answer)=>{
      const question=prompt(stem,choices);
      return {stem,choices,originalQuestionText:question,originalAnswerText:answer,searchText:question+'\n'+answer,
        bodyHtml:'<p class="source-label">원문 해설</p><div class="source-explanation">'+
          answer.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')+'</div>'};
    };
    // Both scans print a lone 6 on the fifth line. The explanation in 25-64
    // explicitly calls it ⑤. Neither exam has an additional sixth alternative.
    for(const [id,stamp,question,answers] of [
      ['pdf-0352','hc2sul',[146,75,229],[[146,232,367]]],
      ['pdf-0421','fwn467',[172,348,463],[[172,470,694],[173,32,462]]]
    ]){
      const q=original(id,stamp);
      if(!q)continue;
      const choices=[...q.choices.slice(0,3),...q.choices[3].split('\n6\n')];
      if(choices.length!==5)continue;
      const originalQuestionText=prompt(q.stem,choices);
      const originalAnswerText=q.bodyHtml.match(/class="source-explanation">([\s\S]+)<\/div>$/)[1];
      Object.assign(q,{importBasis:[q.stem,q.choices,q.answer],choices,originalQuestionText,originalAnswerText,
        questionRevision:'eye-'+id+'-five',searchText:q.searchText.replace('\n6\n','\n⑤ ')},pages([question],answers));
    }
    const exam=(year,grade,number)=>({year,years:[year],examTags:[{year,grade,number}],
      source:grade+' 학년 안과학 '+String(year).slice(-2)+'-'+number});
    for(const [id,stamp,marker,first,second,answer] of [
      ['pdf-0128','x5lgct','\n2 학년 20-12\n',pages([[67,159,293]],[[67,298,432]]),
        pages([[67,441,581]],[[67,582,775]]),4],
      ['pdf-0294','2yv6qd','\n05.',pages([[126,45,548]],[[126,549,585]]),
        pages([[126,45,509,459],[126,595,612]],[[126,613,648]]),2],
      ['pdf-0348','zqa9o0','\nR type 2. ',pages([[144,567,655]],[[144,660,747]]),
        pages([[144,567,618],[144,756,778]],[[145,32,104]]),null],
      ['pdf-0440','1ejm0gq','\n안구 파열에 대한',pages([[181,236,344]],[[181,344,630]]),
        pages([[181,639,742]],[[182,32,103]]),1]
    ]){
      const q=original(id,stamp),no=id+'-2';
      if(!q||items.some(x=>x.no===no))continue;
      const joined=q.bodyHtml.match(/class="source-explanation">([\s\S]+)<\/div>$/)?.[1];
      if(!joined||!q.searchText.endsWith(joined)||!joined.includes(marker))continue;
      const [solution,tail]=joined.split(marker);
      const [question,explanation]=tail.split('\n해설:\n');
      if(!explanation)continue;
      const [title,...options]=question.split(/\n[①-⑤] /);
      const shared=id==='pdf-0294'||id==='pdf-0348';
      const choices=shared?q.choices.slice():options;
      if(!shared&&choices.length!==5)continue;
      const stem=(id==='pdf-0440'?'안구 파열에 대한':'')+title.replace(/\n/g,' ');
      const next={sid:'eye',no,displayNo:Number(id.slice(4))+'-2',section:q.section,mode:q.mode,
        pdfFile:q.pdfFile,pdfName:q.pdfName,sourceDocument:q.sourceDocument,explanationPolicy:q.explanationPolicy,
        structured:true,imported:true,flag:false,manualReview:false,images:[],images_a:[],
        answer:answer?[answer]:[],answerText:answer?String.fromCodePoint(0x245f+answer):'1 6 7',
        headerHtml:'',...second,...text(stem,choices,'해설:\n'+explanation)};
      const patch={...first,...text(q.stem,q.choices,solution),importBasis:[q.stem,q.choices,q.answer]};
      if(shared){patch.sourcePair=no;next.sourcePair=id;}
      if(id==='pdf-0128'){
        Object.assign(patch,exam(2020,'2','13'));
        Object.assign(next,exam(2020,'2','12'));
      }else if(id==='pdf-0294'){
        // The same five numbered fundus photographs are used for both prompts.
        Object.assign(patch,exam(2018,'4','04'));
        Object.assign(next,exam(2018,'4','05'),{choiceMedia:{...q.choiceMedia},
          choiceMediaMissing:[],choiceMediaReview:q.choiceMediaReview});
      }else if(id==='pdf-0348'){
        // Neither R-type key is official. Preserve both printed suggestions
        // inside their respective explanations without scoring them as facts.
        const hold={manualReview:true,flag:true};
        Object.assign(patch,exam(2019,'3','R-01'),hold,{answer:[],gradingVersion:'eye-r01-review'});
        Object.assign(next,exam(2019,'3','R-02'),hold);
      }else{
        // There is no exam label between the answer box and the next prompt.
        Object.assign(patch,exam(2022,'4','11'));
        Object.assign(next,{source:'안과학 · 연도 미상',year:null,years:[],examTags:[],unnumbered:true});
      }
      Object.assign(q,patch);
      items.splice(items.indexOf(q)+1,0,next);
    }
  }

  // Reviewed against the archived scans. Guard the imported text and keep
  // its original basis so saved work and cloud revisions retain their IDs.
  const reviewEdgeImports={
    'pm~804':'1ov257x',
    'pm~805':'16okmic',
    'pm~811':'1as0i28',
    'pm~814':'gqzz4g',
    'pm~902':'1ebmqfk',
    'pm~903':'56tzdv',
    'ns~66':'1tla6j5',
    'ns~382':'n1b608',
    'ob~389':'8ujol7',
    'pm~356':'5yxxxo',
    'uro~344':'knare0',
    'an~pdf-0062':'lkcmjv',
  };
  function restoreReviewEdges(q){
    const id=q.sid+'~'+q.no, expected=reviewEdgeImports[id];
    if(!expected||q.adminCorrection||q.importBasis||
        readingId(JSON.stringify([q.sourceDocument,q.pdfPage,q.stem,q.choices,q.answer,
          q.originalQuestionText,q.originalAnswerText,q.learnerExplanation,q.recoveredExplanation,q.sourceImages]))!==expected)return q;
    const r={...q,importBasis:[q.stem,q.choices,q.answer],header:q.source,headerHtml:''};
    if(id==='an~pdf-0062'){
      // The final line of the bundled JPEG is the answer box (OCR: 담).
      return {...r,choices:[...q.choices.slice(0,4),'(복원X)'],editorialPreviousChoices:q.choices,
        questionSourceAfterAnswer:true};
    }
    const scans=[...q.sourcePages,...q.sourceAnswerPages];
    const crop=(page,top,bottom,left=0,right)=>{
      const base=scans.find(p=>p.page===page)||scans[0];
      return {...base,page,src:base.src.replace(/p\d+\.webp$/,'p'+String(page).padStart(4,'0')+'.webp'),
        rect:[left,top,right??base.size[0],bottom]};
    };
    const split=(problem,answer)=>{
      r.sourcePages=problem;r.sourceAnswerPages=answer;
      r.pdfPage=problem[0].page;r.sourceAnswerStartPage=answer[0].page;
      r.sourceImages=[];r.sourceAnswerImages=[];r.sourceMatch='tag';r.sourceCombined=false;
      r.sourcePageFallback=false;r.questionSourceAfterAnswer=false;
    };
    const changeLast=value=>{r.choices=[...q.choices.slice(0,4),value];};
    const prior=q.learnerExplanation||q.recoveredExplanation||q.originalAnswerText;
    let solution=q.originalAnswerText;
    switch(id){
      case 'pm~804':
      case 'pm~811':
      case 'pm~814':
      case 'ns~382': {
        const [choice,marker]={
          'pm~804':['조직의 구조','직업보건 기출입니다.'],
          'pm~811':['지식, 태도 및 실천 모형','건강관련행태 파트입니다.'],
          'pm~814':['결과','의료관리 – 의료의 질 파트입니다.'],
          'ns~382':[q.choices[4].split(' 사진이 정말')[0],'사진이 정말 안보입니다.']
        }[id];
        const at=q.originalQuestionText.lastIndexOf(marker);
        if(at<0)return q;
        changeLast(choice);
        solution=q.originalQuestionText.slice(at).trim()+'\n'+solution;
        if(id==='pm~804')split([crop(4,194,296)],[crop(4,296,637)]);
        if(id==='pm~811'){
          r.stem=r.stem.replace('변 화를','변화를');
          split([crop(7,783,832),crop(8,30,136)],[crop(8,136,630),crop(9,29,550)]);
        }
        if(id==='pm~814')split([crop(10,600,743)],[crop(10,743,805),crop(11,30,183)]);
        if(id==='ns~382'){
          split([crop(197,429,727)],[crop(197,727,825),crop(198,28,203)]);
          r.stem=r.stem.replace(/^9\. /,'');
          r.manualReview=true;r.flag=true;r.answerText='';
          r.questionNotice='원문에 확정된 정답이 없어 자동 채점을 보류합니다.';
        }
        break;
      }
      case 'pm~805':
        split([crop(4,642,755)],[crop(5,29,169)]);
        solution=q.learnerExplanation+'\n'+solution;
        break;
      case 'pm~902':
        changeLast('S, U2');
        split([crop(5,80,360)],[crop(5,360,761),crop(6,75,373)]);
        r.stem=q.stem.split(' (해설자:')[0].replace('위 한','위한');
        // Include the graph legend in the problem. The screening table
        // underneath the second diagram belongs to the following question.
        r.images=[];r.images_a=[];
        r.questionFigureRegions=[crop(5,141,351,70,311)];
        r.answerFigures=[crop(5,541,731,76,325),crop(6,94,221,85,275),crop(6,228,345,85,486)];
        break;
      case 'pm~903':
        split([crop(6,379,487)],[crop(6,487,774)]);
        r.images=[];r.images_a=[];r.answerFigures=[crop(6,490,765,232,512)];
        break;
      case 'ob~389':
        // The printed key and individual rationales both say 가 and 다.
        split([crop(207,368,489)],[crop(207,489,661)]);
        r.answer=[1,3];r.answerText='가, 다';r.gradingVersion='ob-389-ga-da';
        solution=solution.replace(/\n회음부 관리\s*$/,'');
        break;
      case 'ns~66': {
        // The initial block is the previous question's rationale. Its
        // reference to 23-82 is not an exam label for the following CT case.
        const lines=q.originalQuestionText.split('2학년 신경외과학 본시 25-42\n')[1]?.split('\n');
        if(!lines||lines.length!==6)return q;
        r.stem=lines[0].replace('다은과','다음과');
        r.choices=lines.slice(1).map(v=>v.replace(/^[①-⑤]\s*/,''));
        r.source=r.header='2025 2학년 신경외과학 / 42번';
        r.year=2025;r.examTags=[{year:2025,grade:'2',number:'42'}];
        r.gradingVersion='ns-66-25-42';
        r.images=[];r.questionFigureRegions=[crop(35,270,400,29,165)];
        split([crop(35,202,487)],[crop(35,487,568)]);
        solution=solution.split('\n해설자:')[0];
        break;
      }
      case 'uro~344':
        // The answer is a count, not the fourth choice.
        r.stem=q.originalQuestionText.split('\n').slice(1).join('\n');
        r.choices=[];r.answer=[];r.answerText='4개 (나, 다, 라, 사)';
        r.shortAnswer=true;r.manualReview=true;r.flag=true;r.gradingVersion='uro-344-count';
        r.questionNotice='질환의 개수를 묻는 문항입니다. 해설에서 원문 답을 확인하세요.';
        split([crop(137,62,239)],[crop(137,239,502)]);
        break;
      case 'pm~356': {
        // R-type: a common list of 21 entries followed by 22 prompts.
        // Two prompts request fewer choices than their printed keys give.
        const other=solution.match(/^\d\d- ?R\d+(?:, \d\d-R\d+)?\n.*$/gm);
        if(other?.length!==21)return q;
        const prompts=['15-R1, 14-R1\n'+q.choices[4],...other];
        const tags=prompts.map(x=>x.split('\n')[0].replace('- R','-R'));
        r.examTags=tags.flatMap(t=>t.split(', ').map(label=>{
          const [year,number]=label.split('-');
          return {year:2000+Number(year),grade:'1',number};
        }));
        r.source=r.header='2013~2016 1학년 예방의학 기말 / R형';
        r.stem='공통 답가지에서 각 문항이 요구하는 개수만큼 고르세요.\n\n'+
          prompts.map((v,i)=>tags[i]+'  '+v.split('\n')[1]).join('\n\n');
        r.choices=[];r.answer=[];r.answerText='';r.shortAnswer=true;r.manualReview=true;r.flag=true;
        r.questionNotice='공통 답가지와 22개 소문항입니다. 일부 문항은 고를 개수와 원문 정답 수가 달라 자동 채점을 보류합니다.';
        r.gradingVersion='pm-356-r-type';
        r.images=[];r.questionFigureRegions=[crop(160,448,607,51,457)];
        split([crop(160,417,639),crop(161,64,89)],
          [crop(161,89,792),crop(162,63,806),crop(163,74,522)]);
        solution='15-R1, 14-R1\n'+solution;
        break;
      }
    }
    if(q.stem!==r.stem)r.priorReading={...r.priorReading,[q.learnerPreviousQuestion?'learner-stem':'stem']:q.stem};
    if(r.choices!==q.choices)r.editorialPreviousChoices=q.choices;
    if(solution!==prior)r.priorReading={...r.priorReading,[q.learnerExplanation?'learner-explain':'source-explain']:prior};
    r.learnerExplanation=r.originalAnswerText=solution;
    delete r.recoveredExplanation;
    r.originalQuestionText=[r.stem.replaceAll(' / ','\n'),
      ...r.choices.map((s,i)=>s.match(/^[가나다라]\. /)?s:String.fromCodePoint(0x2460+i)+' '+s)].join('\n');
    return r;
  }

  function restoreExams(subjects){
    restoreBoxedExams(subjects);
    restoreEyeExams(subjects);
    restoreSurgeryExams(subjects);
    restoreExtraSurgery(subjects);
    restoreOccupationalImports(subjects);
    restoreAnesthesiaExams(subjects);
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
    q=restoreReviewedSource(q);
    q=restoreAuditedQuestion(q);
    q=restoreAdditionalSource(q);
    q=restoreVerifiedAnswers(q);
    q=restoreLineBoundary(q);
    q=restoreReviewEdges(q);
    q=restoreVerifiedOptions(q);
    q=restoreVerifiedArt(q);
    q=restoreOccupational2023(q);
    q=restoreOccupationalPages(q);
    q=restoreEmptyClips(q);
    q=alignSource(q);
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
    if(d?.answerFigure?.length&&!hiddenFigure(d.answerFigure)&&!answerFigurePage(q,d.answerFigure))return false;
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
    const beforeAnswerFigure=current.adminCorrection?.answerFigure;
    const clean=normalize({...(beforeFigure?{figure:beforeFigure}:{}),
      ...(beforeAnswerFigure?{answerFigure:beforeAnswerFigure}:{}),...patch},base.choices.length);
    if(clean.answerFigure?.length&&!hiddenFigure(clean.answerFigure)&&!answerFigurePage(base,clean.answerFigure))
      throw Error('이 문항의 해설 원문에서 그림을 선택해 주세요.');
    if(clean.figure?.length&&!hiddenFigure(clean.figure)&&!figurePage(base,clean.figure))throw Error('이 문항의 원문에서 그림을 선택해 주세요.');
    if(base.shortAnswer&&clean.choices?.length)throw Error('원문이 주관식인 문항입니다. 표는 지문에, 계산식은 해설에 입력해 주세요.');
    const figures=clean.figure?{beforeFigure:beforeFigure||[],figure:clean.figure}:{};
    if(clean.answerFigure)Object.assign(figures,{beforeAnswerFigure:beforeAnswerFigure||[],answerFigure:clean.answerFigure});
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
       JSON.stringify(beforeAnswerFigure||[])===JSON.stringify(clean.answerFigure||[]) &&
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
    // Ignore only the superseded hold still in an offline cache. A future
    // moderator can still suspend this question with a new revision.
    const supersededHold=base.questionRevision==='pm-622-key4' && correction?.revision===1 &&
      correction.answerMode==='ungraded' && readingId(JSON.stringify([correction.reason,correction.explanation]))==='18n8qtk';
    const active = correction?.enabled&&!obsolete&&!supersededHold ? correction : null;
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
  return {occupationalIndex,collapseOccupational,key, validId, reference, normalize, basis, valid, effective, categories, statuses,validFigure,hiddenFigure,figurePage,answerFigurePage,sourceQuestion,
    restoreExams, alignExamLabel, MISSING_STEM, missingPrompt, splitStatements, readingId, fixedChoices, explanationOf, comparePatch, detachedChoice, spacingDraft};
});
