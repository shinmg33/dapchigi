/* Keep the account gate and permissions on the owning page. Never forward
   a local editor token through a URL. */
(() => {
  'use strict';
  const nav=document.getElementById('bankNav');
  const catalog=document.getElementById('catalog');
  const local=location.hostname==='127.0.0.1'&&!window.DAPCHIGI_CLOUD&&sessionStorage.getItem('sch.bank.editor.session');
  const tasks=[
    ['reports','제보 검수·정정','admin.html','정정을 게시하면 학생 화면에 바로 반영됩니다. 이전 판은 정정 이력에서 확인할 수 있습니다.'],
    ['bank','문항 검색·편집','bank-editor.html', '계정에 저장한 편집안은 관리자에게만 보입니다. 미니PC 문항집에 반영한 뒤 별도로 공개합니다.'],
    ['exams','시험지 검토·등록','bank-editor.html?task=exams','계정 검토함에서 이어서 검토하고 이 시험지를 검증하세요. 등록한 시험지는 미니PC에 저장되며 공개 배포는 별도입니다.']
  ];
  const links=document.createElement('div'),info=document.createElement('p');
  links.className='task-links';
  info.className='task-info';info.setAttribute('role','status');
  nav.replaceChildren(links,info);
  function render(){
    const task=!catalog?'reports':new URLSearchParams(location.search).get('task')==='exams'?'exams':'bank';
    if(catalog){
      catalog.dataset.task=task;
      catalog.querySelector('h1').textContent=task==='exams'?'시험지 검토·등록':'표준 문항집';
    }
    for(const [id,label,href,desc] of tasks){
      let a=links.querySelector('[data-task="'+id+'"]');
      if(!a){
        a=document.createElement('a');a.dataset.task=id;a.textContent=label;a.href=href;
        if(id==='reports'&&local)a.href='https://shinmg33.github.io/dapchigi/admin.html';
        if(catalog&&id!=='reports')a.onclick=e=>{
          if(e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
          e.preventDefault();
          if(a.href!==location.href)history.pushState(null,'',href);
          render();nav.scrollIntoView({block:'start'});
        };
        links.append(a);
      }
      if(task===id){
        a.setAttribute('aria-current','page');
        info.textContent=local&&id==='bank'?'저장하면 이 PC의 표준 문항집에 반영됩니다. 학생용 앱 공개는 별도입니다.':desc;
      }else a.removeAttribute('aria-current');
    }
  }
  render();
  window.addEventListener('popstate',render);
})();
