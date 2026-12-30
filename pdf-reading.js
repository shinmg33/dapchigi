/* Display-only PDF repairs. Offsets always address the original strings. */
((root)=>{
  'use strict';
  const marker=/^(?:[-–—•●◦▪▫‣◆◇■□▶▸►➢➤➔⮚➝⇨🡸🡪🡺✓✔★※ü]|[→←⇒↔↑↓↳⟶]|->|=>|[①-⑳])$/u;
  const list=/^(?:[①-⑳•●◦▪▫‣◆◇■□▶▸►➢➤➔⮚➝⇨🡸🡪🡺✓✔★※ü→←⇒↔↑↓↳⟶]|[-–—+]\s|->|=>|[0-9]{1,2}[.)]\s|\([0-9]{1,2}\)|[가-하ㄱ-ㅎA-Za-z][.)]\s)/u;
  const heading=/^(?:\[|【|<[^>]+>|#{1,4}\s|(?:정\s*답|답안?|해\s*설|풀이|출처|참고(?:자료|문헌)?|reference|answer|explanation)(?:\s*[:：.)]|\s*$)|[^:：\n]{1,20}[:：]\s)/iu;
  const tail=/^(?:한다|하다|된다|있다|없다|아니다|있을|있는|하는|하여|또는|그리고|수\s|합니다|됩니다|이다|다\.|것이다|것으로|때문|때문에|않는다|않다|것이|것을|것은|위해|있습니다|없습니다|입니다)(?:\s|[.!?,)]|$)/u;
  function continuation(a,b){
    if(!a||!b||marker.test(b)||list.test(b)||heading.test(b)||a.includes('|')||b.includes('|')||
       /(?:\t| {3,}\S+ {3,})/.test(a+b)||/^(?:정\s*답|답안?|해\s*설|풀이|answer|explanation)\s*[:：.]?\s*(?:[①-⑳\d, ]+번?)?$/iu.test(a))return false;
    if(/^[.,!?;:，。%)\]}]/u.test(b))return !marker.test(a);
    if(/[.!?。？！:：]$/.test(a)||/^\[.*\]$/.test(a)||/^[0-9]+$/.test(b))return false;
    if(/(?:[=<>≥≤±→←⇒↔⟶,，(]|->|=>)$/.test(a))return true;
    if(/\([^()]*$/.test(a)&&/^[^()]*\)/.test(b))return true;
    if((a.length>=12||/(?:할|알|될|볼) 수$/.test(a))&&tail.test(b))return true;
    if(a.length>=20&&/(?:해야|하며|하며,|으로|하고|되는|하는|있고|위해|대한|에서|인해|지만|보다|때문에|거나|할 수|될 수|같은|이를|등의|과의|것을|것은|것이|의한|하면|에는|없이|같이|또는|따라|[^가-힣](?:and|of|in|the|with|or|vs))$/i.test(a))return true;
    // Very long, unfinished PDF rows. Do not turn short labels or table rows into prose.
    return a.length>=52&&/\s/.test(a)&&!/^(?:https?:|www\.)/i.test(a)&&
      !/(?:있음|없음|나타남|가능|아니다|필요|함|됨|이다|한다|된다|있다|없다|합니다|입니다|습니다)$/.test(a)&&
      !/^(?:[A-Z][a-z]+(?: [A-Za-z]+){0,2}|[가-힣]{1,6})$/.test(b);
  }
  function ranges(text){
    const spans=[];
    // Bind the mark to the first character, without making the whole bullet unbreakable.
    const breaks=Array.from(text.matchAll(/[ \t]*\r?\n(?:[ \t]*\r?\n)*[ \t]*/gu));
    let start=0;
    for(let i=0;i<breaks.length;i++){
      const m=breaks[i],end=m.index+m[0].length;
      const left=text.slice(start,m.index).trim(),right=text.slice(end,breaks[i+1]?.index).trim();
      if(marker.test(left)&&right&&!marker.test(right)&&(!list.test(right)||/^[•●◦▪▫‣]$/.test(left))&&
          !(/^[①-⑳]$/.test(left)&&/^(?:정답|답|해설|풀이)/.test(right))){
        spans.push([m.index-left.length,end+String.fromCodePoint(right.codePointAt(0)).length,'source-bullet-lead']);
      }else if(m[0].split('\n').length===2&&continuation(left,right)){
        spans.push([m.index,end,/^[.,!?;:，。%)\]}]/u.test(right)||/[(\[]$/.test(left)?'pdf-tight':'pdf-space']);
      }
      start=end;
    }
    return spans;
  }
  const circle='①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
  function duplicateHeader(text,answer){
    // Hide only an exact, complete numeric key. A differing key, free response
    // or qualification must stay readable. Preserve textContent for old marks.
    let offset=0;
    for(let n=0;n<4;n++){
      const rest=text.slice(offset);
      const label=rest.match(/^[ \t]*(?:원문\s*해설|해\s*설|풀이|explanation|solution)[ \t]*[:：]?[ \t]*(?:\r?\n|$)/i);
      if(label){offset+=label[0].length;continue;}
      const key=rest.match(/^[ \t]*(?:원문\s*)?(?:정\s*답|답안?|answer|key)\s*[:：.)][ \t]*([①-⑳\d]+(?:[ \t]*(?:[,，、·]|및)[ \t]*[①-⑳\d]+)*)[ \t]*번?[.)]?[ \t]*(?:\r?\n|$)/i);
      if(!key||!answer?.length)break;
      const ids=key[1].split(/\s*(?:[,，、·]|및)\s*/).map(t=>circle.includes(t)&&t.length===1?circle.indexOf(t)+1:Number(t));
      if(ids.length!==answer.length||new Set(ids).size!==ids.length||!ids.every(x=>answer.includes(x)))break;
      offset+=key[0].length;
    }
    return offset;
  }

  // Previously flattened image tables. Geometry refers to the local source
  // pages. Reject stale mappings if content, images or page identity changes.
  const plates={
    'os~pdf-0065':{length:908,count:13,regions:[
      [354,354,39,[43,696,688,1010],'IA/IB/IC 로 나뉨.'],
      [354,354,40,[40,34,693,658],'IA/IB/IC 로 나뉨.'],
      [354,354,41,[40,34,688,616],'IA/IB/IC 로 나뉨.'],
      [557,708,41,[40,720,704,841],'aggressive\nMultiple layer'],
      [708,839,42,[40,34,704,586],'Osteoid osteoma\n']
    ]},
    'os~pdf-0165':{length:1119,count:13,regions:[
      [182,201,98,[40,943,687,972],'Cervical Myelopathy'],
      [202,895,99,[40,35,691,963],'1. (rapid) Grip'],
      [896,1069,100,[40,35,691,417],'그림 기출\n목을']
    ]},
    'os~pdf-0227':{length:884,count:3,regions:[
      [302,884,132,[40,35,705,680],'위 사진에서 측면사진상']
    ]},
    'os~pdf-0255':{length:793,count:3,regions:[
      [669,793,150,[40,35,697,758],'수업자료에 있는 사진들']
    ]},
    'os~pdf-0282':{length:958,count:8,regions:[
      [10,659,168,[40,89,697,955],'ACL 진단\nLachman'],
      [660,958,169,[40,35,697,350],'Valgus/Varus\n']
    ]},
    'os~pdf-0296':{length:1840,count:4,regions:[
      [65,65,176,[40,35,700,539],'퀴즈와 동일함.'],
      [515,910,176,[40,734,710,929],'< AO/ASIF Class'],
      [911,1143,177,[40,35,710,141],'③\nType C']
    ]},
    'os~pdf-0325':{length:1901,count:5,regions:[
      [746,1357,197,[42,36,698,892],'; lat. & ant.']
    ]},
    'os~pdf-0328':{length:562,count:3,regions:[
      [263,263,199,[485,347,682,463],'나선상 골절'],
      [478,562,199,[40,544,345,749],'병적골절\n→']
    ]}
  };
  function originalTables(q,text,pages,images){
    const plate=plates[q.sid+'~'+q.no];
    if(!plate||text.length!==plate.length||images.length!==plate.count||q.sourceTables?.explanation?.length||
       !images.every(src=>src.startsWith('assets/img/imported/'+q.sid+'/'+q.no+'-a-figure-')))return;
    const layouts=[];
    for(const [start,end,page,rect,anchor] of plate.regions){
      const src=pages?.[page-1];
      if(!src||src!=='assets/sources/'+q.sid+'/p'+String(page).padStart(4,'0')+'.webp'||
        !(start===end?text.slice(0,start).endsWith(anchor):text.slice(start,end).startsWith(anchor)))return;
      layouts.push({mode:'source',start,end,plate:true,region:{src,page,size:[745,1053],rect}});
    }
    return layouts;
  }
  // Keep raw UTF-16 lengths (including surrogate pairs) available to the
  // highlight walker. Never replace a letter inside words such as Müller.
  const glyphs={'🡪':'→','🡺':'→','🡸':'←','⇨':'⇒','ü':'✓','->':'→','<-':'←','=>':'⇒','<->':'↔'};
  const glyphPattern=/[🡪🡺🡸⇨]|(?<=^|\n)ü(?=\s)|(?<!\S)(?:<->|->|<-|=>)(?!\S)/gmu;
  function symbols(host){
    if(!/[🡪🡺🡸⇨ü]|->|<-|=>/u.test(host.textContent))return;
    const walker=document.createTreeWalker(host,NodeFilter.SHOW_TEXT);
    const nodes=[];
    for(let n=walker.nextNode();n;n=walker.nextNode()){
      if(!n.parentElement.closest('.sch-formula,pre,code,.table-retained-text,[hidden],.pdf-original-label'))nodes.push(n);
    }
    for(const n of nodes){
      const t=n.nodeValue, parts=[];
      let pos=0;
      for(const m of t.matchAll(glyphPattern)){
        const glyph=document.createElement('span'),raw=document.createElement('span');
        glyph.className='pdf-glyph';
        glyph.dataset.symbol=glyphs[m[0]];
        raw.hidden=true;raw.textContent=m[0];glyph.append(raw);
        parts.push(t.slice(pos,m.index),glyph);
        pos=m.index+m[0].length;
      }
      if(pos)n.replaceWith(...parts,t.slice(pos));
    }
  }
  const api={ranges,duplicateHeader,originalTables,symbols};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.SCHPdfReading=api;
})(globalThis);
