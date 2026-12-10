const {test}=require('node:test');
const assert=require('node:assert/strict');
const C=require('../content-core.js');
const q={sid:'an',no:'pdf-0340',stem:'stem',choices:['one','two'],answer:[1]};
const draft={explanation:'Reviewed explanation',reason:'Wrong source',references:['https://example.com/source'],answerMode:'replace',answers:[2]};
test('Public corrections are tied to unchanged question, choices and base answer',async()=>{
 const hash=await C.basis(q),d={...draft,sid:q.sid,no:q.no,basis:hash,enabled:true,revision:1};
 assert(C.valid(d,q,hash));
 for(const patch of [{stem:'other'},{choices:['two','one']},{answer:[2]}]) assert(!C.valid(d,{...q,...patch},await C.basis({...q,...patch})));
 assert(!C.valid({...d,no:'another'},q,hash));assert(!C.valid({...d,revision:1.5},q,hash));
});
test('Changing a grading key invalidates only that key; explanation edits and withdrawal preserve base',()=>{
 const d={...draft,basis:'abc',enabled:true,revision:1};
 const result=C.effective(q,d);assert.deepEqual(result.answer,[2]);assert(result.gradingVersion.startsWith('admin-'));
 assert.equal(C.effective(q,{...d,revision:2,explanation:'edit'}).gradingVersion,result.gradingVersion);
 assert.equal(C.effective(q,{...d,answers:[1]}).gradingVersion,undefined);
 assert.deepEqual(C.effective(q,{...d,enabled:false}).answer,[1]);assert.equal(C.effective(q,null).gradingVersion,undefined);
 assert.deepEqual(q.answer,[1]);
 const revised={...q,gradingVersion:'source-review'};assert.equal(C.effective(revised,null).gradingVersion,'source-review');
});
test('Editorial drafts reject dangerous references, invalid answer choices and empty/oversized content',()=>{
 for(const patch of [{references:['javascript:alert(1)']},{references:['https://user:password@example.com']},{references:['http://example.com']},{references:Array.from({length:6},(_,n)=>`https://example.com/${n}`)},{answers:[3]},{answers:[1.5]},{answers:[]},{explanation:''},{explanation:'x'.repeat(40001)},{reason:''}]) assert.throws(()=>C.normalize({...draft,...patch},2));
 assert.deepEqual(C.normalize({...draft,answerMode:'keep',answers:[2]},2).answers,[]);
});
