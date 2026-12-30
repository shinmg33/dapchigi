// Read the selected pixels locally. Recognition never writes to the question by itself.
(() => {
  'use strict';
  const fail='인식하지 못했어요. 연결을 확인하거나 범위를 좁혀 보세요.';
  async function read(image,rect,signal){
    const [x,y,w,h]=rect;
    if(w<8||h<6)throw Error('글자가 들어가도록 조금 더 넓게 선택하세요.');
    const scale=Math.min(3,2400/Math.max(w,h),Math.sqrt(3600000/(w*h)));
    const canvas=document.createElement('canvas');
    canvas.width=Math.ceil(w*scale)+32;canvas.height=Math.ceil(h*scale)+32;
    const ctx=canvas.getContext('2d',{alpha:false});
    ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(image,x,y,w,h,16,16,w*scale,h*scale);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    canvas.width=canvas.height=0;
    if(!blob)throw Error(fail);
    const bytes=await blob.arrayBuffer();
    signal?.throwIfAborted();
    return new Promise((resolve,reject)=>{
      const worker=new Worker('source-ocr-worker.js');
      const abort=()=>finish('',true);
      const timer=setTimeout(abort,60000);
      function finish(value,error){
        clearTimeout(timer);
        signal?.removeEventListener('abort',abort);
        worker.terminate();
        if(error||!value)reject(Error(error?fail:'글자를 찾지 못했어요. 다른 범위를 선택하세요.'));
        else resolve(value);
      }
      signal?.addEventListener('abort',abort,{once:true});
      worker.onerror=e=>{e.preventDefault();abort();};
      worker.onmessage=({data})=>finish(data.text,data.error);
      worker.postMessage(bytes,[bytes]);
    });
  }
  async function readPhoto(file){
    if(!file||file.size>20*1024*1024||!/^image\/(jpeg|png|webp)$/i.test(file.type))throw Error('20MB 이하의 JPG, PNG, WebP 사진을 선택하세요.');
    const bitmap=await createImageBitmap(file);
    try{return await read(bitmap,[0,0,bitmap.width,bitmap.height]);}
    finally{bitmap.close();}
  }
  // A PDF text layer can contain Latin names that the small page bitmap lost.
  // Offer it separately, only for a clearly aligned span of the same explanation.
  // The OCR version is never silently "corrected" from the bank being edited.
  function matchingText(q,text){
    const doc=new DOMParser().parseFromString(q.bodyHtml||'','text/html');
    const source=doc.querySelector('.source-explanation')?.textContent||q.originalAnswerText||'';
    if(!source||source.length>50000)return '';
    const compact=s=>s.toLowerCase().replace(/[^a-z0-9가-힣]/g,'');
    const lines=source.trim().split(/\r?\n/),scan=compact(text);
    if(scan.length<20)return '';
    const triples=s=>new Set(Array.from({length:s.length-2},(_,i)=>s.slice(i,i+3)));
    const keys=triples(scan);
    const hits=[];
    for(let i=0;i<lines.length;i++){
      const line=compact(lines[i]);
      if(line.length<10)continue;
      const grams=triples(line);
      let count=0;
      for(const gram of grams)if(keys.has(gram))count++;
      if(count>=6&&count>=grams.size*.3)hits.push(i);
    }
    if(!hits.length)return '';
    const chunk=lines.slice(hits[0],hits.at(-1)+1).join('\n');
    const flat=compact(chunk);
    if(flat===scan||flat.length<scan.length*.78||flat.length>scan.length*1.2)return '';
    const candidates=triples(flat);
    let matches=0;
    for(const key of keys)if(candidates.has(key))matches++;
    return matches>=12&&matches>=keys.size*.38?chunk:'';
  }
  function mount(host,jumps,view,sheet,q){
    const dialog=host.closest('dialog'),editor=dialog.querySelector('#rfEditor');
    const create=(tag,parent,text)=>{
      const node=document.createElement(tag);
      if(text)node.textContent=text;
      if(tag==='button')node.type='button';
      parent.append(node);return node;
    };
    const toggle=create('button',jumps,'글자 인식');
    toggle.id='rfOcr';toggle.disabled=true;toggle.title='원문 글자 인식 (OCR)';
    const bar=create('div',host),msg=create('small',bar),quick=create('button',bar);
    const compare=create('button',bar);
    let alternative='',showingExisting=false;
    bar.className='ocr-bar';msg.setAttribute('role','status');
    const panel=create('div',host),result=create('textarea',panel),actions=create('div',panel);
    panel.className='ocr-result';result.rows=4;
    result.setAttribute('aria-label','인식한 글자');result.spellcheck=false;
    const retry=create('button',actions,'다시 선택'),copy=create('button',actions,'복사'),insert=create('button',actions);
    const box=document.createElement('div');box.className='ocr-box';
    // The preview belongs to the source pane, not the correction form.
    for(const type of ['change','input'])result.addEventListener(type,e=>e.stopPropagation());
    let img,area,answer,drag,controller,field=dialog.querySelector('#rfExplanation');
    function destination(){
      const name=field.id==='rfExplanation'?'해설':field.id==='rfStem'?'발문':field.getAttribute('aria-label');
      insert.textContent=name+'에 넣기';
      insert.disabled=!field.isConnected||field.matches(':disabled')||field.readOnly||editor.hidden||!result.value.trim();
    }
    editor.addEventListener('focusin',e=>{
      if(e.target.matches('#rfExplanation,#rfStem,#rfChoices textarea')&&!e.target.readOnly){
        field=e.target;destination();
      }
    });
    result.oninput=destination;
    function cancel(){
      controller?.abort();controller=null;drag=null;
      box.remove();sheet.classList.remove('ocr-pick');host.classList.remove('ocr-open');
      toggle.setAttribute('aria-pressed','false');toggle.textContent='글자 인식';
      panel.hidden=bar.hidden=compare.hidden=true;view.hidden=false;result.value='';alternative='';
    }
    function reset(){cancel();img=area=null;toggle.disabled=true;}
    function ready(image,region,isAnswer){
      img=image;answer=isAnswer;
      if(region?.rect&&region.size?.every(v=>v>0)){
        const [x,y,r,b]=region.rect,[w,h]=region.size;
        area=[x/w,y/h,(r-x)/w,(b-y)/h];
      }
      toggle.disabled=false;
    }
    function select(message){
      compare.hidden=true;
      panel.hidden=true;view.hidden=false;bar.hidden=false;
      sheet.classList.add('ocr-pick');box.remove();drag=null;
      msg.textContent=message||'읽을 부분을 드래그하세요.';
      quick.hidden=false;quick.textContent=area?(answer?'해설 영역 읽기':'문제 영역 읽기'):'화면 읽기';
    }
    toggle.onclick=()=>{
      if(!bar.hidden){cancel();return;}
      host.classList.add('ocr-open');toggle.setAttribute('aria-pressed','true');
      toggle.textContent='인식 닫기';select();
    };
    const clamp=n=>Math.min(1,Math.max(0,n));
    function coord(x,y){
      const r=img.getBoundingClientRect();
      return [clamp((x-r.left)/r.width),clamp((y-r.top)/r.height)];
    }
    function rect(e){
      const [x,y]=coord(e.clientX,e.clientY);
      return [Math.min(x,drag.x),Math.min(y,drag.y),Math.abs(x-drag.x),Math.abs(y-drag.y)];
    }
    function draw([x,y,w,h]){
      Object.assign(box.style,{left:x*100+'%',top:y*100+'%',width:w*100+'%',height:h*100+'%'});
      sheet.append(box);
    }
    async function run(bounds){
      if(!img||controller)return;
      sheet.classList.remove('ocr-pick');quick.hidden=true;msg.textContent='글자를 읽고 있어요…';
      draw(bounds);
      const request=controller=new AbortController();
      try{
        const text=await read(img,bounds.map((v,i)=>v*(i%2?img.naturalHeight:img.naturalWidth)),request.signal);
        if(request!==controller)return;
        view.hidden=true;panel.hidden=false;result.value=text;destination();
        alternative=answer?matchingText(q,text):'';
        showingExisting=false;compare.hidden=!alternative;compare.textContent='기존 글자 보기';
        msg.textContent='인식한 글자를 확인하세요.';copy.textContent='복사';
      }catch(e){if(request===controller)select(e.message||fail);}
      finally{if(request===controller)controller=null;}
    }
    quick.onclick=()=>{
      if(area)return run(area);
      const r=view.getBoundingClientRect(),[x,y]=coord(r.left,r.top),[a,b]=coord(r.right,r.bottom);
      run([x,y,a-x,b-y]);
    };
    sheet.addEventListener('pointerdown',e=>{
      if(!e.isPrimary||e.button!==0||!sheet.classList.contains('ocr-pick'))return;
      e.preventDefault();const [x,y]=coord(e.clientX,e.clientY);
      sheet.setPointerCapture(e.pointerId);drag={id:e.pointerId,x,y};
    });
    sheet.addEventListener('pointermove',e=>{if(drag?.id===e.pointerId)draw(rect(e));});
    sheet.addEventListener('pointerup',e=>{
      if(drag?.id!==e.pointerId)return;
      const bounds=rect(e);drag=null;run(bounds);
    });
    sheet.addEventListener('lostpointercapture',()=>{if(drag){box.remove();drag=null;}});
    retry.onclick=()=>select();
    compare.onclick=()=>{
      [result.value,alternative]=[alternative,result.value];
      showingExisting=!showingExisting;
      compare.textContent=showingExisting?'OCR 결과 보기':'기존 글자 보기';
      msg.textContent=showingExisting?'기존 해설에서 찾은 부분':'인식한 글자를 확인하세요.';
      copy.textContent='복사';destination();
    };
    copy.onclick=async()=>{
      try{await navigator.clipboard.writeText(result.value);copy.textContent='복사됨';}
      catch{result.focus();result.select();msg.textContent='선택한 글자를 복사하세요.';}
    };
    insert.onclick=()=>{
      destination();if(insert.disabled)return;
      const start=field.selectionStart,end=field.selectionEnd,text=result.value;
      if(field.maxLength>=0&&field.value.length-end+start+text.length>field.maxLength){
        msg.textContent='입력 가능한 글자 수를 넘었어요.';return;
      }
      field.setRangeText(text,start,end,'end');
      field.dispatchEvent(new Event('input',{bubbles:true}));
      cancel();field.focus();field.scrollIntoView({block:'nearest'});
    };
    dialog.addEventListener('close',reset,{once:true});
    new MutationObserver(()=>{if(editor.hidden)cancel();}).observe(editor,{attributes:true,attributeFilter:['hidden']});
    reset();
    return {ready,reset,cancel};
  }
  window.SCHSourceOCR={mount,readPhoto};
})();
