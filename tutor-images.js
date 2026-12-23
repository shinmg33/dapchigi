// Tutor attachments use the current card's image layers, never a screenshot of
// the page or a source document. Decode, crop and re-encode locally before upload.
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(root,require('./content-core.js'));
  else root.SCHTutorImages=factory(root,root.SCHContentCore);
})(globalThis,(root,C)=>{
  'use strict';
  const asset=/^assets\/(?:sources|img)\/(?:[\w-]+\/)*[\w-]+\.(?:png|webp|jpe?g|gif|tmp)$/i;
  const maxBytes=16*1024*1024,maxPixels=42000000;
  const cropped=d=>Array.isArray(d?.rect)&&Array.isArray(d.size)&&
    d.rect.length===4&&d.size.length===2&&d.rect.every(Number.isFinite)&&d.size.every(v=>Number.isFinite(v)&&v>0)&&
    d.rect[0]>=0&&d.rect[1]>=0&&d.rect[2]<=d.size[0]&&d.rect[3]<=d.size[1]&&
    d.rect[2]>d.rect[0]&&d.rect[3]>d.rect[1];
  const coords=d=>d.rect.map((v,i)=>v/d.size[i%2]);
  function allowed(d){
    if(typeof d?.src!=='string'||!asset.test(d.src))return false;
    if(!d.src.startsWith('assets/sources/'))return d.rect==null||cropped(d);
    return cropped(d)&&coords(d).some((v,i)=>v!==(i<2?0:1));
  }
  function overlap(a,b){
    if(a.src!==b?.src)return false;
    if(!a.rect||!cropped(b))return true;
    const [l,t,r,d]=coords(a),[x,y,z,w]=coords(b);
    return l<z&&x<r&&t<w&&y<d;
  }
  function contains(page,d){
    if(!cropped(page)||page.src!==d.src||!d.rect)return false;
    const [l,t,r,b]=coords(page),[x,y,z,w]=coords(d);
    return l<=x&&t<=y&&z<=r&&w<=b;
  }
  function collect(q,{solution=false}={}){
    if(!q)return [];
    const result=[],seen=new Set(),edit=q.adminCorrection;
    const original=edit&&root.SCHContent?.originals?.get(C.key(q.sid,q.no));
    const noIndependentMedia=q.questionSourceAfterAnswer||q.sourceCombined||q.sourcePageFallback;
    const answerCrop=edit?.answerFigure?.length?C.answerFigurePage(q,edit.answerFigure):null;
    const answers=[...(q.sourceAnswerPages||[]),...(q.answerFigures||[]),
      ...(q.sourceTables?.explanation||[]).map(t=>t.region),answerCrop].filter(Boolean);
    const answerFiles=new Set([...(q.images_a||[]),...(q.sourceImages||[]),...(q.sourceAnswerImages||[]),...(q.sourceTableImages?.explanation||[])]);
    function add(raw,label,answer=false,userCrop=false){
      if(!raw)return;
      const media=typeof raw==='string'?(root.SCHFigure?.annotated(q,answer,raw)||{src:raw}):raw;
      if(!allowed(media))return;
      if(!solution){
        if(answer||noIndependentMedia||answerFiles.has(media.src)||answerFiles.has(raw)||
          /-a-/.test(media.src)||answers.some(b=>overlap(media,b)))return;
        // Community edits can point anywhere on a published page. For an
        // independent solution require a known, separate question boundary.
        if(userCrop&&(!q.sourcePages?.some(p=>contains(p,media))||
          siblings(media.src).some(p=>p.key!==C.key(q.sid,q.no)&&overlap(media,p.r))))return;
      }
      const id=media.src+'|'+(media.rect?coords(media).join(','):'');
      if(seen.has(id))return;
      seen.add(id);
      const d={src:media.src,side:answer?'answer':'question',label};
      if(media.rect){d.rect=media.rect.slice();d.size=media.size.slice();}
      result.push(d);
    }
    function many(entries,name,answer=false){
      (entries||[]).forEach((src,i)=>add(src,name+' '+(i+1),answer));
    }
    function tables(answer){
      const field=answer?'explanation':'question';
      let rows=q.sourceTables?.[field]||[];
      if(answer&&rows.length&&root.SCHMath)rows=root.SCHMath.layouts(q,'explanation',C.explanationOf(q),rows);
      many(rows.filter(t=>!t.hiddenRows?.length).map(t=>t.region),answer?'해설 표':'문제 표',answer);
    }
    many(q.sharedCase?.images,'공통 자료');
    many(q.sharedCase?.regions,'공통 그림');
    if(!edit?.stem||original?.stem===q.stem)tables(false);
    const corrected=C.figurePage(q,edit?.figure);
    if(corrected)add(corrected,'문제 그림',false,!!edit?.figure?.length);
    else if(!edit?.figure?.length){
      if(q.questionFigureRegions?.length)many(q.questionFigureRegions,'문제 그림');
      else if(!q.hideQuestionFigures)many(q.images?.filter(s=>!q.sourceTableImages?.question?.includes(s)),'문제 그림');
    }
    q.choices?.forEach((_,i)=>add(q.choiceMedia?.[i+1],(i+1)+'번 보기'));
    if(solution){
      if(answerCrop)add(answerCrop,'해설 그림',true);
      else if(!edit?.answerFigure?.length){
        if(!edit?.explanation||original&&C.explanationOf(original)===edit.explanation)tables(true);
        many(q.images_a?.filter(s=>!q.sourceTableImages?.explanation?.includes(s)),'해설 그림',true);
        many(q.answerFigures,'해설 자료',true);
      }
    }
    return result;
  }

  // Only expose explicit, separate page segments as opt-in source attachments.
  // A shared PDF page is common, but the chosen segment must not cover another item.
  let bankIndex;
  function siblings(src){
    const bank=root.SCHContent?.originals;
    if(!bank)return [];
    if(bankIndex?.bank!==bank||bankIndex.size!==bank.size){
      const pages=new Map();
      for(const [key,item] of bank){
        for(const r of [...(item.sourcePages||[]),...(item.sourceAnswerPages||[])]){
          if(!cropped(r))continue;
          if(!pages.has(r.src))pages.set(r.src,[]);
          pages.get(r.src).push({key,r});
        }
      }
      bankIndex={bank,size:bank.size,pages};
    }
    return bankIndex.pages.get(src)||[];
  }
  function sources(q){
    if(!q||q.questionSourceAfterAnswer||q.sourcePageFallback||q.sourceCombined)return [];
    const doc=root.DAPCHIGI?.sourceDocuments?.[q.sourceDocument]?.pages;
    const key=C.key(q.sid,q.no),list=[];
    for(const answer of [false,true]){
      const side=answer?'answer':'question';
      const pages=answer?q.sourceAnswerPages:q.sourcePages;
      const opposite=answer?q.sourcePages:q.sourceAnswerPages;
      const figure=answer?q.adminCorrection?.answerFigure:q.adminCorrection?.figure;
      if(C.hiddenFigure(figure)||(!answer&&q.hideQuestionFigures))continue;
      for(const r of pages||[]){
        if(!cropped(r)||!allowed(r)||!r.src.startsWith('assets/sources/')||doc?.[r.page-1]!==r.src)continue;
        if(opposite?.some(p=>overlap(r,p))||list.some(p=>overlap(r,p)))continue;
        if(siblings(r.src).some(p=>p.key!==key&&overlap(r,p.r)))continue;
        list.push({side,src:r.src,rect:r.rect.slice(),size:r.size.slice(),
          label:(answer?'해설':'문제')+' 원문 '+r.page+'쪽'+(pages.length>1?' · '+(pages.indexOf(r)+1):'')});
      }
    }
    return list;
  }

  const isFile=value=>typeof File==='function'&&value instanceof File;
  function check(signal){
    if(signal?.aborted)throw signal.reason||new DOMException('취소됨','AbortError');
  }
  async function source(value,signal){
    check(signal);
    let blob;
    if(isFile(value))blob=value;
    else{
      if(!allowed(value))throw Error('첨부할 수 없는 그림 경로 또는 영역입니다.');
      const url=new URL(root.SCHAssets?.path(value.src)||value.src,root.location.href);
      if(url.origin!==root.location.origin||!/^https?:$/.test(url.protocol))throw Error('앱의 그림만 불러올 수 있어요.');
      const response=await fetch(url,{signal,redirect:'error',credentials:'omit',referrerPolicy:'no-referrer'});
      if(!response.ok)throw Error('그림을 불러오지 못했어요. 연결을 확인해 주세요.');
      blob=await response.blob();
    }
    check(signal);
    if(blob.size>maxBytes)throw Error('그림 한 장은 16MB 이하로 첨부해 주세요.');
    // Check file signatures as well as the MIME type. Never pass an SVG,
    // HTML error page, filename, EXIF, or the original bytes to the provider.
    const sig=String.fromCharCode(...new Uint8Array(await blob.slice(0,12).arrayBuffer()));
    if(!/^(?:\xff\xd8\xff|\x89PNG\r\n\x1a\n|GIF8[79]a|RIFF[\s\S]{4}WEBP)/.test(sig)||
       /svg|html/i.test(blob.type))throw Error('JPG, PNG, WebP 또는 GIF 그림을 선택해 주세요.');
    return blob;
  }
  function bounds(d,width,height){
    if(!width||!height||width*height>maxPixels)throw Error('그림이 너무 커요. 해상도를 낮춰 주세요.');
    if(d.rect==null)return [0,0,width,height];
    if(!cropped(d))throw Error('그림 영역을 확인해 주세요.');
    const [left,top,right,bottom]=coords(d);
    const x=Math.ceil(left*width),y=Math.ceil(top*height);
    const w=Math.floor(right*width)-x,h=Math.floor(bottom*height)-y;
    if(w<1||h<1)throw Error('선택한 그림 영역이 너무 작아요.');
    return [x,y,w,h];
  }
  async function resize(value,signal,small){
    const blob=await source(value,signal);
    check(signal);
    let image,objectURL,cut,canvas;
    try{
      if(typeof createImageBitmap==='function')image=await createImageBitmap(blob);
      else{
        image=new Image();
        image.src=objectURL=URL.createObjectURL(blob);
        await image.decode();
      }
      check(signal);
      const [x,y,w,h]=bounds(value,image.width,image.height);
      // Keep outside (potentially solution) pixels out of the resize filter.
      if(value.rect){
        cut=document.createElement('canvas');cut.width=w;cut.height=h;
        cut.getContext('2d').drawImage(image,x,y,w,h,0,0,w,h);
      }
      const scale=Math.min(1,(small?240:1600)/Math.max(w,h));
      canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
      const ctx=canvas.getContext('2d',{alpha:false});
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(cut||image,0,0,canvas.width,canvas.height);
      for(const quality of small?[.75]:[.91,.78,.62,.5]){
        const url=canvas.toDataURL('image/jpeg',quality);
        if(url.startsWith('data:image/jpeg;base64,')&&url.length<=2*1024*1024)return url;
      }
      throw Error('그림을 줄이지 못했어요. 더 작은 이미지를 선택해 주세요.');
    }finally{
      image?.close?.();
      if(objectURL)URL.revokeObjectURL(objectURL);
      if(canvas)canvas.width=0;
      if(cut)cut.width=0;
    }
  }
  async function encode(value,{signal}={}){
    const url=await resize(value,signal,false);
    return {data:url.slice(url.indexOf(',')+1),mimeType:'image/jpeg',label:isFile(value)?'첨부 이미지':value.label};
  }
  const preview=(value,{signal}={})=>resize(value,signal,true);
  return {collect,sources,encode,preview,bounds};
});
