/* Presentation groups keep the original subject/question keys for every record. */
(function(root){
  'use strict';
  const sets=[
    {id:'lm',title:'진단검사의학',parts:['lm2','lm3','lm4']},
    {id:'path_bucheon',title:'부천 병리학',parts:['path']},
    {id:'path_cheonan',title:'천안 병리학',parts:['path_cheonan1','path_cheonan2']}
  ];
  const members=sets.flatMap(g=>g.parts);
  const viewId=(sid,position,section)=>{
    if(sid==='pathology'){
      if(/^path_cheonan[12]-|^(?:pdf|photo)-/.test(position))return 'path_cheonan';
      if(/^path-/.test(position))return 'path_bucheon';
      return /^천안 병리학/.test(section)?'path_cheonan':'path_bucheon';
    }
    return sets.find(g=>g.parts.includes(sid))?.id||sid;
  };
  // Existing comments are indexed under the old combined board.
  const boardId=sid=>['path_bucheon','path_cheonan'].includes(viewId(sid))?'pathology':viewId(sid);
  function positions(subjects,source){
    const result={...source};
    for(const id of ['path','path_cheonan1','path_cheonan2','pathology']){
      const value=source[id];
      if(!value)continue;
      const q=find(subjects,id,value);
      if(!q)continue;
      const view=viewId(q.sid);
      if(!source[view])result[view]=cursor(q,view);
    }
    return result;
  }
  const cursor=(q,view)=>members.includes(q.sid)||(q.alsoIn && q.alsoIn===view)?`${q.sid}-${q.no}`:String(q.no);
  // Course terms are independent of the year and grade printed on an exam.
  const terms=[
    {label:'3학년 2학기',ids:['pedi','em','og','ob','su','ps','pm','path_bucheon','path_cheonan','ent','derm','uro','ns','rm','cs','an','eye','lm','os']},
    {label:'3학년 1학기',ids:['neuro']}
  ];
  const unique=subjects=>[...new Set(subjects.flatMap(s=>s.items))];
  const number=q=>q.displayNo || String(q.no).replace(/^pdf-0*/,'');
  // A grouped view has its own array. Keep existing display numbers stable
  // whether the page restorations run before or after the group is built.
  const groupedViews=new WeakMap();
  function numberSplit(parent,item){
    item.displayNo=number(parent)+'-'+item.no.split('-').at(-1);
  }
  function insertSplit(source,parent,extra){
    for(const view of groupedViews.get(source)||[]){
      if(!view.members)continue;
      const i=view.items.indexOf(parent);
      if(i<0)continue;
      for(const item of extra)numberSplit(parent,item);
      view.items.splice(i+1,0,...extra);
    }
  }
  function group(source){
    // The original combined preventive-medicine export lost its final five
    // headings. Restore only those mislabeled rows, preserving source IDs.
    const sections=[[505,'의료이용'],[527,'지역사회보건'],[543,'건강증진과 보건교육'],
      [554,'임상예방의학과 건강진단'],[558,'국제보건']];
    for(const s of source)for(const q of s.items){
      q.sid=s.id;
      if(!s.compiledBankSchema && s.id==='pm' && q.section==='치료순응도' && q.no>=498 && q.no<=558){
        q.section=sections.find(([end])=>q.no<=end)[1];
      }
    }
    const result=[];
    for(const s of source){
      const group=sets.find(g=>g.parts.includes(s.id));
      if(!group){result.push(s);continue;}
      if(result.some(r=>r.id===group.id))continue;
      const parts=group.parts.map(id=>source.find(p=>p.id===id)).filter(Boolean);
      const rows = parts.flatMap(p => p.items);
      // New exams keep their printed numbers and source-specific cursors.
      // Appending them to the grouped view preserves the older combined numbering.
      const added = rows.filter(q => q.intakeKind);
      const merged={id:group.id,title:group.title,hasPdf:false,members:parts.map(p=>p.id),
        items:added.length ? rows.filter(q => !q.intakeKind).concat(added) : rows};
      let serial=0;
      for(const q of merged.items){
        if(q.intakeKind)continue;
        if(q.reviewSplit){
          const parent=merged.items.find(p=>p.sid===q.sid&&String(p.no)===q.splitFrom);
          if(parent){numberSplit(parent,q);continue;}
        }
        const part=q.examVariant;
        if(!part || part.index===1) serial++;
        q.displayNo=part ? `${serial}-${part.index}` : String(serial);
      }
      const bucheon=result.findIndex(s=>s.id==='path_bucheon');
      if(group.id==='path_cheonan'&&bucheon>=0)result.splice(bucheon+1,0,merged);
      else result.push(merged);
    }
    for (const s of result) {
      s.term=terms.find(t=>t.ids.includes(s.id))?.label || '기타';
    }
    // Only the view contains additional references. Never change the storage list.
    for (const q of unique(result)) {
      if (!q.alsoIn) continue;
      const i=result.findIndex(s=>s.id===q.alsoIn);
      if(i>=0) result[i]={...result[i],items:[...result[i].items,q]};
    }
    groupedViews.set(source,result);
    return result;
  }
  function find(subjects,sid,position){
    const subject=subjects.find(s=>s.id===viewId(sid,position));
    return subject?.items.find(q=>cursor(q,subject.id)===position || ((q.sid===sid || sid==='pathology') && String(q.no)===String(position)));
  }
  function completion(subject,progress){
    const total=subject.items.length,solved=subject.items.filter(q=>Boolean(progress[q.sid]?.[q.no])).length;
    return {total,solved,percent:total?solved/total*100:0};
  }
  const api={insertSplit,members,viewId,boardId,positions,cursor,number,group,find,completion,unique};
  if(typeof module==='object'&&module.exports)module.exports=api;
  root.SCHSubjects=api;
  if(root.DAPCHIGI)api.subjects=group(root.DAPCHIGI.subjects);
})(globalThis);
