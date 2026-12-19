const {test}=require('node:test');
const assert=require('node:assert/strict');
const create=require('../concept-notebook.js');
function browser(){
  const data=new Map();
  const page=Object.assign(new EventTarget(),{CustomEvent,localStorage:{
    getItem:key=>data.get(key)??null,
    setItem:(key,value)=>data.set(key,value),
    removeItem:key=>data.delete(key)
  }});
  return {data,page,store:create(page)};
}
const card={id:'pm:42:a',sid:'pm',title:'예방의학',text:'읽기 카드 본문',years:[2024,2025],anchor:'42'};
const theory={id:'kmle:circulation/4173',sid:'circulation',title:'고혈압',text:'순환기 · 고혈압'};
test('review snapshots survive reload and leave question progress intact',()=>{
  const {data,page,store}=browser(),events=[];
  data.set('dapchigi.progress.v1','untouched');
  page.addEventListener('sch:concept-change',e=>events.push(e.detail));
  assert.equal(store.state(card.id),null);
  assert.equal(store.mark(card,'read'),true);
  assert.equal(store.state(card.id),'read');
  assert.deepEqual(store.reviews(),[]);
  assert.ok(store.mark(card,'review')&&store.mark(theory,'review'));
  const reopened=create(page);
  assert.deepEqual(reopened.get(card.id),card);
  assert.deepEqual(reopened.reviews().map(x=>x.id),[theory.id,card.id]);
  assert.ok(reopened.mark(theory,null));
  assert.ok(store.mark(card,'read'));
  assert.deepEqual(create(page).reviews(),[]);
  assert.equal(data.get('dapchigi.progress.v1'),'untouched');
  assert.deepEqual(events.at(-1),{id:card.id,state:'read'});
});
test('a first sign-in keeps guest cards and later accounts stay separate',()=>{
  const {data,page,store}=browser();
  const login=uid=>{data.set('dapchigi.sync.owner',uid);page.dispatchEvent(new Event('dapchigi:remote'));};
  store.mark(card,'review');
  login('first');assert.equal(store.state(card.id),'review');
  login('second');assert.deepEqual(store.reviews(),[]);
  store.mark(theory,'review');
  login('first');assert.deepEqual(store.reviews(),[card]);
  assert.equal(store.state(theory.id),null);
});
test('invalid entries and failed writes cannot replace a saved review',()=>{
  const {page,store}=browser();
  assert.equal(store.mark({},'review'),false);
  assert.equal(store.mark(card,'unknown'),false);
  store.mark(card,'review');
  page.localStorage.setItem=()=>{throw Error('quota');};
  assert.equal(store.mark(card,'read'),false);
  assert.equal(store.state(card.id),'review');
});
