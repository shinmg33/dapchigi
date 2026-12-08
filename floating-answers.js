/* A compact answer dock for the question being read. Grading stays in app.js. */
(() => {
  'use strict';
  window.SCHFloatingAnswers = {
    create({enabled, state, select, submit, explain, preview, zoom}) {
      const dock=document.getElementById('floatingAnswers');
      const title=document.getElementById('floatingQuestion');
      const numbers=document.getElementById('floatingNumbers');
      const choices=document.getElementById('floatingChoices');
      const toggle=document.getElementById('floatingExpand');
      const figures=document.getElementById('floatingFigures');
      const figureToggle=document.getElementById('floatingFigureToggle');
      const summary=document.getElementById('floatingSelection');
      const action=document.getElementById('floatingSubmit');
      const cards=new Map(), visible=new Set();
      let current=null, currentKey='', expanded=false, figuresOpen=false, frame=0, dirty=false, reserve=0;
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
          const selected=choices.querySelector('[aria-pressed="true"]');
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
      function bind(card,item) {
        const key=`${item.sid}:${item.no}`;
        current={card,item};
        if(key===currentKey)return;
        currentKey=key;dock.dataset.question=key;setExpanded(false);setFigures(false);
        title.textContent=`${card.querySelector('.no')?.textContent||item.no+'번'} · ${state(item).subject}`;
        dock.setAttribute('aria-label',`${title.textContent} 빠른 답안 선택`);
        numbers.replaceChildren();choices.replaceChildren();figures.replaceChildren();
        numbers.style.setProperty('--answer-columns',Math.min(5,item.choices.length));
        const reference=item.questionFigureRegions?.length?item.questionFigureRegions:!item.hideQuestionFigures?(item.images||[]).map(src=>({src})):[];
        figureToggle.hidden=!reference.length;
        reference.forEach((media,index)=>{
          const button=document.createElement('button');button.type='button';button.className='floating-reference';
          button.setAttribute('aria-label',`문제 그림 ${index+1} 확대`);
          button.append(preview(media,`문제 그림 ${index+1}`));
          const label=document.createElement('span');label.textContent=`그림 ${index+1} 확대`;button.append(label);
          button.addEventListener('click',()=>zoom(media));figures.append(button);
        });
        item.choices.forEach((text,index)=>{
          const n=index+1;
          const media=item.choiceMedia?.[n],missing=item.choiceMediaMissing?.includes(n);
          for(const [container,full] of [[numbers,false],[choices,true]]) {
            const row=document.createElement('div');row.className='floating-option'+(media?' has-media':'');
            const button=document.createElement('button');button.type='button';button.dataset.answer=String(n);
            button.className=full?'floating-choice':'floating-number';
            button.setAttribute('aria-label',`${n}번: ${text}${missing?' · 원문 사진 미복원':''}`);button.setAttribute('aria-pressed','false');
            const number=document.createElement('span');number.className='floating-num';number.textContent=String(n);button.append(number);
            const body=document.createElement('span');body.className='floating-copy';body.textContent=text;button.append(body);
            if(media)button.append(preview(media,`${n}번 선택지 그림`));
            if(missing){const note=document.createElement('span');note.className='choice-missing';note.textContent='원문 사진 미복원';button.append(note);}
            button.addEventListener('click',()=>{
              // The displayed question is the only target, even in the full list.
              if(dock.hidden||blocked()||!current?.card.isConnected||currentKey!==key||state(item).answered||state(item).revealed)return;
              select(item,n);schedule();
            });
            row.append(button);
            if(media){
              const enlarge=document.createElement('button');enlarge.type='button';enlarge.className='floating-zoom';enlarge.textContent='확대';
              enlarge.setAttribute('aria-label',`${n}번 선택지 그림 확대`);enlarge.addEventListener('click',()=>zoom(media));row.append(enlarge);
            }
            container.append(row);
          }
        });
      }
      function update() {
        frame=0;
        if(dirty){for(const card of cards.keys())if(!card.isConnected){cards.delete(card);visible.delete(card);intersection.unobserve(card);}dirty=false;}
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
        const long=bounds.bottom-rect.top>height-150;
        const inQuestion=bounds.bottom>top+48;
        const fullyVisible=bounds.top>=top+8&&bounds.bottom<=bottom-16;
        if(!long||!inQuestion||value.answered||value.revealed||(fullyVisible&&!dock.contains(document.activeElement))){hide();return;}
        bind(card,item);
        for(const button of dock.querySelectorAll('[data-answer]')){
          const pressed=String(value.selected.includes(Number(button.dataset.answer)));
          if(button.getAttribute('aria-pressed')!==pressed)button.setAttribute('aria-pressed',pressed);
        }
        const count=value.selected.length, needed=item.answer.length;
        let message=needed>1?`${count}/${needed}개 선택`:count?`${value.selected.join(', ')}번 선택`:'선지를 고른 뒤 제출';
        if(!needed)message=count?`${value.selected.join(', ')}번 선택 · 원문 확인`:'원문 해설로 답 확인';
        if(summary.textContent!==message)summary.textContent=message;
        action.textContent=needed?'답안 제출':'해설 확인';
        action.disabled=Boolean(needed&&(needed>1?count!==needed:!count));
        dock.hidden=false;
        // Keep the largest reserved space during this page visit, avoiding a
        // scroll/show/hide feedback loop at the document's bottom.
        if(!expanded)reserve=Math.max(reserve,dock.getBoundingClientRect().height+16);
        document.documentElement.style.setProperty('--answer-dock-space',`${reserve}px`);
      }
      toggle.addEventListener('click',()=>{setExpanded(!expanded);schedule();});
      figureToggle.addEventListener('click',()=>{setFigures(!figuresOpen);schedule();});
      dock.addEventListener('keydown',e=>{if(e.key==='Escape'&&(expanded||figuresOpen)){e.preventDefault();e.stopPropagation();setExpanded(false);setFigures(false);toggle.focus({preventScroll:true});schedule();}});
      action.addEventListener('click',()=>{
        if(dock.hidden||blocked()||!current?.card.isConnected||action.disabled)return;
        const item=current.item;
        if(state(item).answered||state(item).revealed)return;
        item.answer.length?submit(item):explain(item);
        setExpanded(false);hide();schedule();
        const target=document.getElementById(`q${item.no}`)?.querySelector('.result,.explain');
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
        if(currentKey===`${item.sid}:${item.no}`&&visible.has(current?.card))visible.add(card);
        intersection.observe(card);dirty=true;schedule();
      },refresh:schedule};
    }
  };
})();
