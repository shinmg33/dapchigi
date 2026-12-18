// Mounted only by the isolated pilot preview, never included in release assets.
(() => {
  'use strict';
  if (window.DAPCHIGI_CLOUD || !document.querySelector('#topbar')) return;
  const portable = window.SCH_PILOT_REPLAY;
  const paths = {
    send: 'M3 10 21 3l-7 18-3-8-8-3Zm8 3L21 3',
    review: 'M18 10.5a7.5 7.5 0 1 0-15 0 7.5 7.5 0 1 0 15 0Zm-2 5.5 5 5M7 10.5h7M7 7.5h4',
    write: 'M14 5 19 10M4 20l5-1 12-12a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L5 15l-1 5ZM13 21h7',
    draft: 'M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10l-6 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM8 11l3 3 5-6',
    check: 'm5 12 4 4L19 6', arrow: 'm9 6 6 6-6 6', close: 'M6 6l12 12M6 18 18 6',
    replay: 'M3 4v6h6M3.7 9a8.5 8.5 0 1 1 0 6',
    time: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-5v5l3 2',
    next: 'M4 12h16m-6-6 6 6-6 6', alert: 'M12 4v9m0 5v1',
  };
  const icon = key => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + paths[key] + '"/></svg>';
  const stages = [
    ['received','접수','send'],['review','AI 검토','review'],['write','작성','write'],['draft','수정안','draft']
  ];
  const labels = {
    ready: ['가상 제보', '오탈자를 제보해 볼까요?', '시험용 해설 사본에만 오탈자를 넣었어요.', 'send'],
    received: ['접수 완료', '제보를 받았어요', '검토를 시작하면 상단에서 알려드릴게요.', 'send'],
    waiting: ['검토 대기', '검토를 기다리고 있어요', 'CLI 연결이 끊겨 별도 검토 작업을 기다리고 있어요.', 'time'],
    review: ['AI 검토 중', 'AI가 해설을 확인하고 있어요', '제보하신 표현과 기존 해설을 대조하고 있어요.', 'review'],
    write: ['수정안 작성 중', '수정안을 작성하고 있어요', '바뀌는 표현과 답변을 정리하고 있어요.', 'write'],
    draft: ['수정안 도착', '수정안이 도착했어요', '관리자가 확인한 뒤에만 문항에 반영돼요.', 'draft'],
    error: ['확인 필요', '검토가 중단됐어요', '', 'alert'],
  };
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.id = 'pilotChip';
  chip.setAttribute('aria-haspopup','dialog');
  chip.setAttribute('aria-controls','pilotDetail');
  chip.setAttribute('aria-expanded','false');
  chip.hidden = true;
  chip.innerHTML = '<span class="rp-glyph"></span><span class="rp-subject"></span><strong></strong>' +
    '<span class="rp-meter" aria-hidden="true"><i></i><i></i><i></i><i></i></span>' + icon('arrow');
  const panel = document.createElement('dialog');
  panel.id = 'pilotDetail';
  panel.setAttribute('aria-labelledby','rpTitle');
  panel.innerHTML = `
    <div class="rp-wrap">
      <header><span class="rp-type"></span><span class="rp-mode"></span>
        <button type="button" id="rpClose" aria-label="제보 내역 닫기" autofocus>${icon('close')}</button>
      </header>
      <div class="rp-intro"><h2 id="rpTitle"></h2><p id="rpHint"></p></div>
      <ol class="rp-track">${stages.map(([,label])=>'<li><span></span><b>'+label+'</b><time></time></li>').join('')}</ol>
      <section class="rp-note">
        <h3>내 제보</h3><p id="rpMessage"></p>
      </section>
      <section class="rp-reply" hidden>
        <h3>${icon('draft')} AI 답변 초안</h3>
        <div class="rp-change"><del></del>${icon('next')}<ins></ins></div>
        <p id="rpReply"></p>
      </section>
      <p id="rpSync" hidden></p>
      <footer><button id="rpAgain" type="button">${icon('replay')}다시 보기</button>
      <button id="rpAction" type="button"></button></footer>
    </div>`;
  const live = document.createElement('span');
  live.className = 'rp-announcement';
  live.setAttribute('role','status');
  live.setAttribute('aria-atomic','true');
  document.querySelector('#topbar .brand').after(chip);
  document.body.append(panel,live);
  const $ = sel=>panel.querySelector(sel);
  const timeFormat = new Intl.DateTimeFormat('ko-KR', {hour:'2-digit', minute:'2-digit', second:'2-digit',
    hourCycle:'h23', timeZone:'Asia/Seoul'});
  let current, saved, timer, poll, sending=false, playing=false, offline=false, opener;
  function render(state) {
    current = state;
    const {stage, events, draft, mode} = state;
    const isReady = stage === 'ready', done = stage === 'draft';
    const [badge, title, hint, symbol] = labels[stage];
    const idx = stages.findIndex(([id])=>id === stage);
    const tip = stage === 'error' ? state.error : hint;
    const recording = playing || mode === 'replay';
    const caption = recording ? '재생' : mode === 'cloud-handoff' ? 'Cloud 수동 전달' :
      mode === 'handoff' ? '세션 위임' : '로컬 CLI';
    const label = offline ? '연결 확인 중' : isReady && recording ? '가상 제보 체험' : badge;
    const subject = state.case.question;
    chip.hidden = false;
    chip.dataset.stage = panel.dataset.stage = offline ? 'error' : stage;
    chip.querySelector('.rp-glyph').innerHTML = icon(offline ? 'time' : symbol);
    chip.querySelector('.rp-subject').textContent = (recording ? '재생 · ' : '테스트 · ') + subject;
    chip.querySelector('strong').textContent = label;
    chip.setAttribute('aria-label', caption + ' · ' + subject + ' · ' + label + ' · 제보 내역 열기');
    const notice = subject + ', ' + label;
    if (live.textContent !== notice) live.textContent = notice;
    $('.rp-type').textContent = subject + ' · ' + state.case.category;
    $('.rp-mode').textContent = '가상 제보  /  ' + caption;
    $('#rpTitle').textContent = title;
    $('#rpHint').textContent = isReady && recording ? '저장된 예시로 제보 과정을 재생해요. 구독 사용량은 들지 않아요.' : tip;
    $('#rpMessage').textContent = state.case.message;
    $('.rp-track').hidden = isReady;
    panel.querySelectorAll('.rp-track li').forEach((step,i)=>{
      const [id,,glyph] = stages[i], event = events.find(e=>e.stage === id);
      const active = i === idx && !done;
      if(active) step.setAttribute('aria-current','step');
      else step.removeAttribute('aria-current');
      const type = active ? 'active' : event ? 'passed' : 'later';
      step.className = chip.querySelectorAll('.rp-meter i')[i].className = type;
      step.querySelector('span').innerHTML = icon(event && !active && i<3 ? 'check' : glyph);
      step.querySelector('time').textContent = event ? timeFormat.format(new Date(event.at)) : '';
    });
    $('.rp-reply').hidden = !done;
    $('del').textContent = draft?.before || '';
    $('ins').textContent = draft?.after || '';
    $('#rpReply').textContent = draft?.reply || '';
    $('#rpSync').hidden = !offline;
    $('#rpSync').textContent = offline ? '마지막으로 확인한 상태예요. 연결을 다시 시도하고 있어요.' : '';
    $('#rpAgain').hidden = !done;
    $('#rpAction').disabled = sending || (isReady && offline);
    $('#rpAction').textContent = isReady ? (recording ? '제보 과정 재생' : '가상 제보 보내기') :
      done || stage === 'error' ? '확인' : '접고 문제 풀기';
    if (done && !playing) saved = state;
  }
  function open(trigger) {
    opener = trigger;
    chip.setAttribute('aria-expanded','true');
    panel.showModal();
    panel.scrollTop=0;
  }
  chip.onclick = ()=>open(chip);
  $('#rpClose').onclick = ()=>panel.close();
  panel.onclose = ()=>{
    chip.setAttribute('aria-expanded','false');
    (opener?.isConnected ? opener : chip).focus({preventScroll:true});
  };
  panel.onclick = e=>{ if(e.target === panel) panel.close(); };
  function replay() {
    clearTimeout(timer);
    clearTimeout(poll);
    playing=true;
    const sequence = saved.events.filter(e=>stages.some(([id])=>id===e.stage));
    function advance(n) {
      const stage = sequence[n].stage;
      render({...saved, stage, events: sequence.slice(0,n+1), draft:stage==='draft' ? saved.draft : null});
      if(n < sequence.length-1) timer=setTimeout(()=>advance(n+1), 2700);
    }
    advance(0);
  }
  $('#rpAgain').onclick = ()=>{ replay(); $('#rpClose').focus(); };
  async function refresh(post=false) {
    clearTimeout(poll);
    try {
      const res = await fetch('/_report/' + (post?'start':'state'),
        {method:post?'POST':'GET',headers:{'X-SCH-Pilot':'1'}, cache:'no-store'});
      if (!res.ok && res.status!==409) throw Error();
      const state = await res.json();
      offline = false;
      sending = false;
      if (!playing && (current?.stage!==state.stage || chip.dataset.stage!==state.stage)) render(state);
      if (!['ready','draft','error'].includes(state.stage)) poll=setTimeout(refresh,450);
    } catch {
      sending = false;
      offline = true;
      if (current) render(current);
      poll=setTimeout(refresh,2200);
    }
  }
  $('#rpAction').onclick=async ()=>{
    if (current.stage!=='ready') return panel.close();
    if (sending || offline) return;
    if (portable) replay();
    else {
      sending=true;
      $('#rpAction').disabled=true;
      await refresh(true);
    }
    if (current.stage!=='ready') $('#rpClose').focus();
  };
  if (portable) {
    saved=portable;
    render({...saved, stage:'ready', events:[], draft:null});
  } else {
    const reports=window.SCHReport;
    const show=reports.open;
    reports.open=(q, trigger)=>q.sid==='ob' && String(q.no)==='115' && current ? open(trigger) : show(q,trigger);
    refresh();
  }
})();
