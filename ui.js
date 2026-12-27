/* Shared, dependency-free presentation helpers. No study data is stored here. */
(() => {
  'use strict';
  const paths = {
    flag:'M5 21V4c5-4 9 4 15 0v11c-6 4-10-4-15 0',
    copy:'M9 8h11v13H9zM15 5V3H4v13h2',
    user:'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 7 0 0 1 16 0',
    menu:'M4 6h16M4 12h16M4 18h16', close:'m6 6 12 12M18 6 6 18',
    book:'M12 5v15M3 4c4-1 6 0 9 1 3-1 5-2 9-1v15c-4-1-6 0-9 1-3-1-5-2-9-1Z',
    bookmark:'M6 4h12v17l-6-4-6 4Z', note:'M14 3H5v18h14V8ZM14 3v6h5M8 13h8M8 17h5',
    chat:'M4 4h16v12H9l-5 4ZM8 8h8M8 12h5',
    pen:'m16 3 5 5L8 21H3v-5ZM13 6l5 5', eraser:'m13 3 8 8-10 10H6l-5-5ZM7 10l8 8M11 21h10',
    review:'M9 3h11v18H4V8ZM9 3v5H4M8 12h8M8 16h5', repeat:'m17 2 4 4-4 4M3 11V8a2 2 0 0 1 2-2h16M7 22l-4-4 4-4M21 13v3a2 2 0 0 1-2 2H3',
    refresh:'M20 7A9 9 0 0 0 4 6M20 3v5h-5M4 17a9 9 0 0 0 16 1M4 21v-5h5',
    download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5', upload:'M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5',
    install:'M8 3H4v18h16V3h-4M12 2v11m-4-4 4 4 4-4M10 18h4',
    search:'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
    settings:'M4 7h16M4 17h16M8 4v6M16 14v6', trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',
    image:'M3 3h18v18H3ZM3 16l5-5 4 4 4-5 5 6M8 7h.01',
    eliminate:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12h8',
    restore:'M8 4 3 9l5 5M3 9h11a6 6 0 0 1 0 12h-4',
    left:'m14 5-7 7 7 7', right:'m10 5 7 7-7 7', check:'m4 12 5 5L20 6'
  };
  function icon(name) {
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');svg.classList.add('ui-icon');
    const p=document.createElementNS(svg.namespaceURI,'path');p.setAttribute('d',paths[name]||paths.note);svg.append(p);return svg;
  }
  function dimensions(img) {
    const sizes=window.SCH_IMAGE_SIZES; if(!sizes||!img.getAttribute('src'))return;
    const raw=window.SCHAssets?.key(img.getAttribute('src')) || img.getAttribute('src'); let size=sizes.main[raw];
    if(!size){try{
      const url=new URL(raw,location.href), local=new URL('.',location.href);
      const relative=decodeURIComponent(url.pathname.slice(local.pathname.length));
      size=sizes.main[relative];
      const base=window.DAPCHIGI_THEORY_INDEX?.base;
      if(!size&&base){for(const prefix of [new URL(base,location.href).pathname,new URL('./kmle/',location.href).pathname]){
        if(url.pathname.startsWith(prefix))size=sizes.theory?.[decodeURIComponent(url.pathname.slice(prefix.length))];
      }}
    }catch{/* Embedded images retain their intrinsic size. */}}
    if(size){img.width=size[0];img.height=size[1];}
    img.decoding='async';
  }
  function decorate(node) {
    if(node.tagName==='IMG')dimensions(node);
    if(!node.matches?.('button,a,label,h2'))return;
    const name=node.dataset.icon||(node.matches('.memo-btn')?'note':node.matches('.bookmark-btn')?'bookmark':node.matches('.ai-ask-btn')?'chat':null);
    if(name&&!node.querySelector(':scope > svg.ui-icon'))node.prepend(icon(name));
  }
  window.SCHUI={icon,decorate,dimensions};
  document.querySelectorAll('[data-icon]').forEach(decorate);

  // Custom full-screen editors/viewers retain their existing open/close API,
  // with keyboard focus containment and background isolation.
  const overlays=[...document.querySelectorAll('#canvasModal,#lightbox')];
  let active=null,returnFocus=null,lastOutsideFocus=null;
  document.addEventListener('focusin',e=>{if(!overlays.some(x=>x.contains(e.target)))lastOutsideFocus=e.target;});
  const originalInert=new Map();
  function updateOverlay(){
    const next=overlays.filter(x=>!x.hidden).at(-1)||null;
    if(next===active)return;
    if(next&&!active)returnFocus=lastOutsideFocus;
    for(const [n,value]of originalInert)n.inert=value;originalInert.clear();
    active=next;
    if(next){
      for(const n of document.body.children){if(n===next||n.tagName==='SCRIPT')continue;originalInert.set(n,n.inert);n.inert=true;}
      if(!next.contains(document.activeElement))next.querySelector('button,[tabindex="0"],[contenteditable]')?.focus({preventScroll:true});
    }else{returnFocus?.focus?.({preventScroll:true});}
  }
  for(const overlay of overlays)new MutationObserver(updateOverlay).observe(overlay,{attributes:true,attributeFilter:['hidden']});
  document.addEventListener('keydown',event=>{
    if(!active||event.defaultPrevented||event.key!=='Tab')return;
    const focusable=[...active.querySelectorAll('button:not(:disabled),input:not(:disabled),textarea,a[href],[tabindex="0"],[contenteditable="true"]')].filter(n=>n.getClientRects().length);
    const first=focusable[0],last=focusable.at(-1);
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
  });
  const upload=document.querySelector('.canvas-upload-btn');
  upload?.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();upload.querySelector('input')?.click();}});
})();
