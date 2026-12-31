// The answer text stays in the open form until an explicit submission.
(()=>{
  'use strict';
  const $=id=>document.getElementById(id);
  const dialog=$('examSurvey'),form=$('examSurveyForm'),open=$('surveyOpen'),send=$('surveySend');
  if(!dialog||!window.DAPCHIGI_CLOUD?.databaseURL||typeof firebase==='undefined'||!firebase.apps?.length||
      !firebase.database||location.protocol==='file:')return;
  const auth=firebase.auth(),db=firebase.database(),key='examSurvey2026';
  const inputs=[$('surveyFeature'),$('surveyInconvenience')];
  const prefix='dapchigi.survey.exam2026.';
  let who=null,revision=0,sending=false,answered=false,signingIn=false,offered=false;
  const sessionKey=()=>prefix+(who?.uid||'guest');
  function read(){
    try{return localStorage.getItem(sessionKey());}catch{return null;}
  }
  function remember(value){
    try{localStorage.setItem(sessionKey(),value);}catch{/* Server-side duplicate check stays active. */}
  }
  function message(text='',error=false){
    $('surveyFeedback').textContent=text;
    $('surveyFeedback').toggleAttribute('data-error',error);
  }
  function controls(){
    form.hidden=answered;
    $('surveyThanks').hidden=!answered;
    open.hidden=answered;
    send.disabled=signingIn||sending;
    send.textContent=signingIn?'로그인 중…':sending?'제출 중…':who?'제출하기':'Google로 로그인';
    for(const input of inputs)input.readOnly=sending;
  }
  function done(){
    answered=true;
    sending=false;
    remember('sent');
    form.reset();
    controls();
    if(dialog.open)$('surveyFinish').focus({preventScroll:true});
  }
  function display(){
    if(answered||dialog.open)return;
    offered=true;
    controls();
    dialog.showModal();
    dialog.scrollTop=0;
  }
  function dismiss(){
    if(!answered)remember('later');
    dialog.close();
  }
  $('surveyDismiss').onclick=$('surveyLater').onclick=$('surveyFinish').onclick=dismiss;
  dialog.oncancel=e=>{e.preventDefault();dismiss();};
  open.onclick=display;
  window.addEventListener('storage',e=>{
    if(e.key!==sessionKey())return;
    if(e.newValue==='sent')done();
    else if(e.newValue==='later'&&!sending&&!inputs.some(x=>x.value))dialog.close();
  });

  const ref=user=>db.ref(key).child(user.uid);
  // Only read the receipt, including when this account moves to a new device.
  async function submitted(user){
    return (await ref(user).child('submittedAt').get()).exists();
  }
  auth.onAuthStateChanged(async user=>{
    const rev=++revision,previous=who;
    if(previous&&previous.uid!==user?.uid){
      form.reset();
      dialog.close();
      offered=false;
    }
    who=user;
    sending=false;
    answered=read()==='sent';
    message();
    controls();
    if(answered){if(dialog.open)dialog.close();return;}
    if(who?.emailVerified&&navigator.onLine){
      try{
        const exists=await submitted(who);
        if(rev!==revision)return;
        if(exists){done();return;}
      }catch{ /* A failed lookup must not record a submission. */ }
    }
    if(rev!==revision||answered||offered||read()==='later'||document.querySelector('dialog[open]'))return;
    display();
  });
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    if(sending||signingIn||answered)return;
    if(!navigator.onLine)return message('인터넷에 연결한 후 다시 시도해 주세요.',true);
    if(!who){
      signingIn=true;controls();message();
      try{
        const provider=new firebase.auth.GoogleAuthProvider();
        provider.setCustomParameters({prompt:'select_account'});
        await auth.signInWithPopup(provider);
      }catch{message('로그인을 완료한 뒤 제출해 주세요.',true);}
      finally{signingIn=false;controls();}
      return;
    }
    if(!who.emailVerified||auth.currentUser?.uid!==who.uid)return message('인증된 Google 계정으로 로그인해 주세요.',true);
    const [feature,inconvenience]=inputs.map(x=>x.value.trim());
    if(!feature&&!inconvenience){
      message('한 문항 이상 작성해 주세요.',true);
      inputs[0].focus();
      return;
    }
    const user=who,rev=revision;
    const current=()=>rev===revision&&auth.currentUser?.uid===user.uid;
    sending=true;controls();message();
    const slow=setTimeout(()=>{if(current()&&sending)message('서버 확인 중입니다. 창을 닫아도 됩니다.');},8000);
    try{
      await ref(user).set({feature,inconvenience,submittedAt:firebase.database.ServerValue.TIMESTAMP});
      if(current())done();
    }catch{
      if(!current())return;
      try{if(await submitted(user)){if(current())done();return;}}catch{}
      if(current())message('제출하지 못했습니다. 작성한 내용은 그대로 두었어요. 다시 시도해 주세요.',true);
    }finally{
      clearTimeout(slow);
      if(current()){sending=false;controls();}
    }
  });
})();

