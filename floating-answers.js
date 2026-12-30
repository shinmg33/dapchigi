/* A compact answer dock for the question being read. Grading stays in app.js. */
(() => {
  'use strict';
  window.SCHFloatingAnswers = {
    create({itemKey, cardFor, enabled, state, select, submit, explain, preview, zoom, addElimination, paintElimination}) {
      const dock=document.getElementById('floatingAnswers');
      const title=document.getElementById('floatingQuestion');
      const minimize=document.getElementById('floatingMinimize');
      function setMinimized(value) {
        dock.classList.toggle('is-minimized',value);
        minimize.setAttribute('aria-expanded',String(!value));
        document.getElementById('floatingMinimizeLabel').textContent=value?'선지 다시 보기':'접기';
      }
      const numbers=document.getElementById('floatingNumbers');
      const choices=document.getElementById('floatingChoices');
      const toggle=document.getElementById('floatingExpand');
      const figures=document.getElementById('floatingFigures');
      const figureToggle=document.getElementById('floatingFigureToggle');
      const summary=document.getElementById('floatingSelection');
      const action=document.getElementById('floatingSubmit');
      const cards=new Map(), visible=new Set();
      let current=null, currentKey='', currentMode='', side=false, expanded=false, figuresOpen=false, frame=0, dirty=false, reserve=0;
      const schedule=()=>{if(!frame)frame=requestAnimationFrame(update);};
      const intersection=new IntersectionObserver(entries=>{
        for(const entry of entries)entry.isIntersecting?visible.add(entry.target):visible.delete(entry.target);
        schedule();
      });
      function setExpanded(value) {
        expanded=value;choices.hidden=!value;numbers.hidden=value;
        toggle.setAttribute('aria-expanded',String(value));
        toggle.textContent=value?'선지 접기':'선지 펼치기';
        if(value){
          const selected=choices.querySelector('[data-answer][aria-pressed="true"]');
          choices.scrollTop=selected?selected.offsetTop-choices.firstElementChild.offsetTop:0;
        }
      }
      function setFigures(value) {
        figuresOpen=value;figures.hidden=!value;figureToggle.setAttribute('aria-expanded',String(value));
        dock.classList.toggle('has-open-figures',value);
      }
      function hide() { dock.hidden=true; }
      function blocked() {
        return !enabled() || document.querySelector('dialog[open],#canvasModal:not([hidden]),#lightbox:not([hidden]),#chatPane:not([hidden])')
          || document.activeElement?.matches('input,textarea,select,[contenteditable="true"]')
          || (window.visualViewport?.scale||1)>1.1;
      }
      function bind(card,item,review) {
        const key=itemKey(item);
        const mode=review?'review':'answer';
        const revision=item.adminCorrection?.revision;
        const unchanged=key===currentKey&&mode===currentMode&&revision===current?.revision;
        current={card,item,revision};
        if(unchanged)return;
        currentKey=key;currentMode=mode;dock.dataset.question=key;dock.dataset.mode=mode;
        setMinimized(false);setExpanded(review&&side);setFigures(false);
        numbers.tabIndex=choices.tabIndex=review?0:-1;
        title.textContent=`${card.querySelector('.no')?.textContent||item.no+'번'} · ${state(item).subject}${review?' · 선지 대조':''}`;
        dock.setAttribute('aria-label',`${title.textContent}${review?'':' 빠른 답안 선택'}`);
        numbers.replaceChildren();choices.replaceChildren();figures.replaceChildren();
        numbers.style.setProperty('--answer-columns',Math.min(5,item.choices.length));
        const tableRegions=(item.sourceTables?.question||[]).flatMap(t=>t.region?[t.region]:[]);
        const reference=[...(item.sharedCase?.regions||[]),...(item.sharedCase?.images||[]).map(src=>({src})),
          ...tableRegions,...(item.questionFigureRegions?.length?item.questionFigureRegions:!item.hideQuestionFigures?
          (item.images||[]).filter(src=>!item.sourceTableImages?.question?.includes(src)).map(src=>({src})):[])];
        figureToggle.hidden=!reference.length;
        reference.forEach((media,index)=>{
          const button=document.createElement('button');button.type='button';button.className='floating-reference';
          button.setAttribute('aria-label',`문제 그림 ${index+1} 확대`);
          button.append(preview(media,`문제 그림 ${index+1}`));
          const label=document.createElement('span');label.textContent=`그림 ${index+1} 확대`;button.append(label);
          button.addEventListener('click',()=>zoom(media));figures.append(button);
        });
        SCHProofreading.display(item).choices.forEach((text,index)=>{
          const n=index+1;
          const media=item.choiceMedia?.[n],missing=item.choiceMediaMissing?.includes(n);
          const blank=window.DapchigiStudy.blankChoice(item,n);
          for(const [container,full] of [[numbers,false],[choices,true]]) {
            const row=document.createElement('div');row.className='floating-option'+(media?' has-media':'');
            const button=document.createElement('button');button.type='button';button.dataset.answer=String(n);
            button.className=full?'floating-choice':'floating-number';
            button.setAttribute('aria-label',`${window.SCHReviewedBank.names(item,[n])}: ${text}${missing?' · 원문 사진 미복원':''}`);button.setAttribute('aria-pressed','false');
            const number=document.createElement('span');number.className='floating-num';number.textContent=window.SCHReviewedBank.label(item,n);button.append(number);
            const body=document.createElement('span');body.className='floating-copy';body.textContent=blank?'':text;button.append(body);
            const status=document.createElement('span');status.className='floating-answer-status';status.hidden=true;button.append(status);
            if(media)button.append(preview(media,`${window.SCHReviewedBank.names(item,[n])} 선택지 그림`));
            if(missing){const note=document.createElement('span');note.className='choice-missing';note.textContent='원문 사진 미복원';button.append(note);}
            button.addEventListener('click',()=>{
              // The displayed question is the only target, even in the full list.
              if(dock.hidden||blocked()||currentKey!==key||cardFor(item)!==current?.card||state(item).answered||state(item).revealed)return;
              select(item,n);schedule();
            });
            row.append(button);
            if(!review&&!blank)addElimination(row,item,n);
            if(media){
              const enlarge=document.createElement('button');enlarge.type='button';enlarge.className='floating-zoom';enlarge.textContent='확대';
              enlarge.setAttribute('aria-label',`${window.SCHReviewedBank.names(item,[n])} 선택지 그림 확대`);enlarge.addEventListener('click',()=>zoom(media));row.append(enlarge);
            }
            container.append(row);
          }
        });
      }
      function update() {
        frame=0;
        if(dirty){for(const card of cards.keys())if(!card.isConnected){cards.delete(card);visible.delete(card);intersection.unobserve(card);}dirty=false;}
        // Reserve a side column as soon as an explanation opens, not in response
        // to scrolling. The reading column retains its width and scroll position.
        const sideLayout=Boolean(enabled()&&innerWidth>=1200&&document.querySelector('#list .explain'));
        document.body.classList.toggle('has-answer-reference',sideLayout);
        const viewport=window.visualViewport;
        const top=Math.max(document.getElementById('topbar').getBoundingClientRect().bottom,viewport?.offsetTop||0);
        const bottom=(viewport?.offsetTop||0)+(viewport?.height||innerHeight);
        const height=bottom-top;
        if(blocked()||height<260){hide();return;}
        const anchor=top+Math.min(140,height*.3);
        // Only visible cards are measured; long lists keep content-visibility's benefit.
        const candidates=[...visible].filter(card=>card.isConnected).map(card=>({card,rect:card.getBoundingClientRect()}))
          .filter(({rect})=>rect.bottom>anchor&&rect.top<bottom-120).sort((a,b)=>a.rect.top-b.rect.top);
        const candidate=candidates.find(({rect})=>rect.top<=anchor)||candidates[0];
        if(!candidate){hide();return;}
        const {card,rect}=candidate,item=cards.get(card), list=card.querySelector(':scope > .choices');
        if(!item||!item.choices.length||!list){hide();return;}
        const bounds=list.getBoundingClientRect(), value=state(item);
        const review=Boolean(value.answered||value.revealed);
        const explanation=card.querySelector(':scope > .explain')?.getBoundingClientRect();
        const long=bounds.bottom-rect.top>height-150;
        const inQuestion=bounds.bottom>top+48;
        const fullyVisible=bounds.top>=top+8&&bounds.bottom<=bottom-16;
        if(review){
          // Even short questions need their choices back while a long explanation
          // is in view. Never expose answers from a different, unrevealed card.
          if(!explanation||explanation.top>=bottom-80||explanation.bottom<=top||bounds.top>=top+8){hide();return;}
        }else if(!long||!inQuestion||(fullyVisible&&!dock.contains(document.activeElement))){hide();return;}
        const wasSide=side;
        side=review&&sideLayout;
        bind(card,item,review);
        if(side!==wasSide)setExpanded(side);
        dock.dataset.placement=side?'side':'bottom';
        if(side){
          const left=document.querySelector('main').getBoundingClientRect().right;
          dock.style.setProperty('--reference-left',`${left}px`);
          dock.style.setProperty('--reference-width',`${Math.min(320,innerWidth-left-24)}px`);
          dock.style.setProperty('--reference-top',`${top+16}px`);
          dock.style.setProperty('--reference-height',`${height-32}px`);
        }
        for(const button of dock.querySelectorAll('[data-answer]')){
          const n=Number(button.dataset.answer),selected=value.selected.includes(n);
          const correct=review&&item.answer.includes(n),wrong=review&&selected&&item.answer.length>0&&!correct;
          const pressed=String(selected);
          if(button.getAttribute('aria-pressed')!==pressed)button.setAttribute('aria-pressed',pressed);
          if(!review)paintElimination(button.parentElement,item,n);
          button.disabled=review||window.DapchigiStudy.blankChoice(item,n)||button.parentElement.classList.contains('is-eliminated');
          button.classList.toggle('is-correct',correct);button.classList.toggle('is-wrong',wrong);
          const label=button.querySelector('.floating-answer-status');
          const text=review?[correct?'정답':'',selected?'내 선택':'',wrong?'오답':''].filter(Boolean).join(' · '):'';
          if(label.textContent!==text)label.textContent=text;
          label.hidden=!text;
          button.setAttribute('aria-label',`${window.SCHReviewedBank.names(item,[n])}: ${item.choices[n-1]}${item.choiceMediaMissing?.includes(n)?' · 원문 사진 미복원':''}${text?' · '+text:''}`);
        }
        const count=value.selected.length, needed=window.DapchigiStudy.answerCount(item);
        let message=needed>1?`${count}/${needed}개 선택`:count?`${window.SCHReviewedBank.names(item,value.selected)} 선택`:'선지를 고른 뒤 제출';
        const letters=item.choiceLabels && needed>1;
        if(letters)message=`${count}개 선택 · 2개 이상 고르기`;
        if(!needed)message=count?`${window.SCHReviewedBank.names(item,value.selected)} 선택 · 원문 확인`:'원문 해설로 답 확인';
        if(review)message=`${needed?'정답 '+window.SCHReviewedBank.names(item,item.answer):'원문 해설로 답 확인'} · ${count?'내 선택 '+window.SCHReviewedBank.names(item,value.selected):'선택 기록 없음'}`;
        if(summary.textContent!==message)summary.textContent=message;
        action.hidden=review;
        action.textContent=needed?'답안 제출':'해설 확인';
        action.disabled=letters?count<2:Boolean(needed&&(needed>1?count!==needed:!count));
        dock.hidden=false;
        // Keep the largest reserved space during this page visit, avoiding a
        // scroll/show/hide feedback loop at the document's bottom.
        if(!side)reserve=Math.max(reserve,dock.getBoundingClientRect().height+16);
        document.documentElement.style.setProperty('--answer-dock-space',`${reserve}px`);
      }
      minimize.addEventListener('click',()=>{setMinimized(!dock.classList.contains('is-minimized'));schedule();});
      toggle.addEventListener('click',()=>{setExpanded(!expanded);schedule();});
      figureToggle.addEventListener('click',()=>{setFigures(!figuresOpen);schedule();});
      dock.addEventListener('keydown',e=>{if(e.key==='Escape'&&(expanded||figuresOpen)){e.preventDefault();e.stopPropagation();setExpanded(false);setFigures(false);toggle.focus({preventScroll:true});schedule();}});
      action.addEventListener('click',()=>{
        if(dock.hidden||blocked()||!current||cardFor(current.item)!==current.card||action.disabled)return;
        const item=current.item;
        if(state(item).answered||state(item).revealed)return;
        item.answer.length?submit(item):explain(item);
        setExpanded(false);hide();schedule();
        const target=cardFor(item)?.querySelector('.result,.explain');
        if(target){target.setAttribute('tabindex','-1');target.focus({preventScroll:true});target.scrollIntoView({block:'start',behavior:'instant'});}
      });
      addEventListener('scroll',schedule,{passive:true});addEventListener('resize',schedule,{passive:true});
      const viewport=window.visualViewport;
      viewport?.addEventListener('resize',schedule,{passive:true});viewport?.addEventListener('scroll',schedule,{passive:true});
      document.addEventListener('focusin',schedule);document.addEventListener('focusout',()=>setTimeout(schedule,0));
      document.getElementById('list').addEventListener('load',schedule,true);
      const resize=new ResizeObserver(schedule);resize.observe(document.getElementById('list'));resize.observe(dock);
      const changes=new MutationObserver(()=>{dirty=true;schedule();});
      changes.observe(document.getElementById('list'),{childList:true});
      for(const node of document.querySelectorAll('#studyControls,#appSettings,#canvasModal,#lightbox,#chatPane,dialog,body'))changes.observe(node,{attributes:true,attributeFilter:['hidden','open','class']});
      document.fonts?.ready.then(schedule);
      return {register(card,item){
        cards.set(card,item);
        if(currentKey===itemKey(item)&&visible.has(current?.card))visible.add(card);
        intersection.observe(card);dirty=true;schedule();
      },refresh:schedule};
    }
  };
})();
