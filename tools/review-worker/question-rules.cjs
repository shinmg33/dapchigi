'use strict';
// Keep this compiler in step with tools/discussion_keys.py. The input is parsed
// bank data. Neither the site nor the API supplies executable rule fragments.
const project='projects/dapchigi-shinmg33';
const release=project+'/releases/cloud.firestore';
const rulesets=project+'/rulesets';
const limit=256*1024;
const separator=' ||\n        ';
const marker='function realQuestion(key) { return ';
function check(ok,message){if(!ok)throw Error(message);}

// Prefix tree with identical suffixes grouped into one character class.
// All input is restricted to ASCII, where '-' sorts first in a character class.
function regex(words){
  const children=new Map(),groups=new Map();
  let optional=false;
  for(const word of words){
    if(!word){optional=true;continue;}
    if(!children.has(word[0]))children.set(word[0],[]);
    children.get(word[0]).push(word.slice(1));
  }
  for(const c of [...children.keys()].sort()){
    const suffix=regex(children.get(c));
    groups.set(suffix,(groups.get(suffix)||'')+c);
  }
  if(!groups.size)return '';
  const branches=[];
  for(const [suffix,chars] of groups){
    const digits=/^[0-9]{4,}$/.test(chars)&&chars.at(-1)-chars[0]===chars.length-1;
    const symbol=chars.length===1?chars:'['+(digits?chars[0]+'-'+chars.at(-1):chars)+']';
    branches.push(symbol+suffix);
  }
  const value=branches.join('|');
  return (branches.length>1||optional?'('+value+')':value)+(optional?'?':'');
}
function pattern(data){
  check(Array.isArray(data?.subjects)&&data.subjects.length>0,'Missing question bank');
  const clauses=[],seen=new Set();
  let size=0,count=0;
  for(const subject of data.subjects){
    const sid=subject?.id;
    check(typeof sid==='string'&&/^[a-z0-9_]{1,60}$/.test(sid)&&!seen.has(sid),'Invalid subject ID');
    seen.add(sid);
    check(Array.isArray(subject.items)&&subject.items.length>0,'Empty subject');
    count+=subject.items.length;
    check(count<=100000,'Question bank too large');
    const ids=new Set();
    for(const q of subject.items){
      check((typeof q?.no==='string'||Number.isSafeInteger(q?.no))&&
        (q.sid===undefined||q.sid===sid),'Invalid question');
      const id=String(q.no);
      check(/^[a-z0-9_-]{1,60}$/.test(id)&&!ids.has(id),'Invalid or duplicate question ID');
      ids.add(id);
    }
    function emit(numbers){
      const part='^'+sid+'~'+regex(numbers)+'$';
      if(part.length>4096||(part.match(/\(/g)||[]).length>=100){
        const mid=Math.floor(numbers.length/2);
        check(mid>0,'Question ID cannot be compiled');
        emit(numbers.slice(0,mid));
        emit(numbers.slice(mid));
        return;
      }
      const clause="key.matches('"+part+"')";
      size+=clause.length+(clauses.length?separator.length:0);
      check(size<=limit,'Question rules too large');
      clauses.push(clause);
    }
    emit([...ids].sort());
  }
  check(data.count===undefined||data.count===count,'Question count mismatch');
  return clauses.join(separator);
}

function normalize(content){
  check(typeof content==='string'&&Buffer.byteLength(content)<=limit,'Invalid rules source');
  return content.replace(/\r\n/g,'\n').trim();
}
function rules(text,data){
  const template=normalize(text);
  const start=template.indexOf(marker);
  const end=template.indexOf(';',start);
  check(start>=0&&start===template.lastIndexOf(marker)&&end>start&&template.startsWith('; }',end),
    'Invalid local rule template');
  const content=template.slice(0,start+marker.length)+pattern(data)+template.slice(end);
  check(Buffer.byteLength(content)<=limit,'Question rules too large');
  return content;
}

async function syncRules(call,template,data,confirm,previous=data,beforePatch){
  check(typeof confirm==='function','Missing release check');
  check(beforePatch===undefined||typeof beforePatch==='function','Invalid snapshot callback');
  const candidates=Array.isArray(previous)?previous:[previous];
  check(candidates.length<=2,'Too many previous question banks');
  const target=rules(template,data);
  function valid(name){
    check(typeof name==='string'&&name.startsWith(rulesets+'/')&&
      /^[a-zA-Z0-9_-]{1,128}$/.test(name.slice(rulesets.length+1)),'Unexpected ruleset');
    return name;
  }
  async function active(){return valid((await call('GET',release))?.rulesetName);}
  async function current(){
    const id=await active();
    const files=(await call('GET',id))?.source?.files;
    check(Array.isArray(files)&&files.length===1&&typeof files[0]?.name==='string'&&files[0].name,
      'Cannot verify the active rules');
    return {id,name:files[0].name,content:normalize(files[0].content)};
  }
  async function guard(id){
    check(await confirm()!==false,'question-release');
    check(await active()===id,'Active rules changed during synchronization');
  }
  const base=await current();
  if(base.content===target){
    await guard(base.id);
    return 'already current';
  }
  // An exact previous-bank match is mandatory. Do not import rules from a
  // remote checkout or preserve manual changes by copying live source text.
  const matched=candidates.find(bank=>bank!==data&&base.content===rules(template,bank));
  check(matched,'Unexpected live rules');
  await guard(base.id);
  const source={files:[{name:base.name,content:target}]};
  const next=valid((await call('POST',rulesets,{source}))?.name);
  check(next!==base.id,'Unexpected compiled ruleset');
  // The previous and pending banks must survive a process stop at PATCH.
  // Check the live version and release again after any disk writes.
  if(beforePatch)check(await beforePatch(matched)!==false,'Question snapshot failed');
  await guard(base.id);
  // A lost PATCH acknowledgement need not mean the change failed. Only
  // accept the verified target, never blindly issue a second write.
  let error;
  try{await call('PATCH',release,{release:{name:release,rulesetName:next}});}
  catch(cause){error=cause;}
  const live=await current();
  if(error&&live.id!==next)throw error;
  check(live.id===next&&live.content===target,'Question rules not verified');
  await guard(next);
  return 'published and verified';
}
module.exports={pattern,rules,syncRules};
