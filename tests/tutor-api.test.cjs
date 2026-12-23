'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const API=require('../tutor-api.js');

const pic={data:'ZmFrZQ==',mimeType:'image/jpeg',label:'문제 그림 ①'};
const sample={
  key:'fake-key-for-tests',model:'test-model',text:'그림을 읽어 줘',system:'학습 지시',
  history:[{role:'user',text:'이전 질문'},{role:'model',text:'이전 답',extra:'unused'}],images:[pic]
};
function fake(t,respond){
  return t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(init.credentials,'omit');
    assert.equal(init.redirect,'error');
    assert.equal(init.cache,'no-store');
    assert.equal(init.referrerPolicy,'no-referrer');
    assert.ok(!url.includes(sample.key)&&!init.body?.includes(sample.key));
    return respond(url,init,init.body&&JSON.parse(init.body));
  });
}
const chat=()=>Response.json({choices:[{message:{content:'응답'}}]});

test('custom gateway keeps explicit HTTPS paths and rejects local hosts, URL keys and credentials',()=>{
  assert.equal(API.normalizeBase(' https://API.Example.org:443/tenant/v1/chat/completions/ '),'https://api.example.org/tenant/v1');
  assert.equal(API.normalizeBase('https://example.org:8443/api/'),'https://example.org:8443/api');
  for(const address of ['','http://example.org','https://a:b@example.org','https://@example.org','https://example.org?key=value',
    'https://example.org/#','data:text/plain,hi','https://LOCALHOST./chat/completions','https://a.localhost','https://[::1]',
    'https://127.1','https://10.1.1.1:8080','https://192.168.1.5','https://0x7f000001','https://169.254.169.254','https://example.org\\@test.org'])
    assert.throws(()=>API.normalizeBase(address),/HTTPS/);
});

for(const [provider,prefix] of [
  ['openai','https://api.openai.com/v1'],['openrouter','https://openrouter.ai/api/v1'],
  ['sch','https://factchat-cloud.mindlogic.ai/v1/gateway'],['custom','https://api.example.org/foo/v1']
]){
  test(provider+' chat sends inline data to the selected destination, preserving text-only requests',async t=>{
    const mock=fake(t,(url,init,body)=>{
      assert.equal(url,prefix+'/chat/completions');
      assert.equal(init.headers.Authorization,'Bearer '+sample.key);
      assert.equal(init.method,'POST');
      assert.equal(body.model,sample.model);
      assert.equal(body.stream,false);
      assert.deepEqual(body.messages.slice(0,-1),[
        {role:'system',content:sample.system},{role:'user',content:'이전 질문'},{role:'assistant',content:'이전 답'}
      ]);
      const expected=mock.mock.callCount()===0?[
        {type:'text',text:sample.text},{type:'text',text:pic.label},
        {type:'image_url',image_url:{url:'data:image/jpeg;base64,'+pic.data}}
      ]:sample.text;
      assert.deepEqual(body.messages.at(-1),{role:'user',content:expected});
      return chat();
    });
    const opts={...sample,provider,baseUrl:'https://api.example.org/foo/v1'};
    assert.equal(await API.send(opts),'응답');
    assert.equal(await API.send({...opts,images:[]}),'응답');
    assert.equal(mock.mock.callCount(),2);
  });
}

test('Claude Messages uses native image blocks, top-level system and visible text only',async t=>{
  fake(t,(url,init,body)=>{
    assert.equal(url,'https://api.anthropic.com/v1/messages');
    assert.equal(init.headers['x-api-key'],sample.key);
    assert.equal(init.headers['anthropic-dangerous-direct-browser-access'],'true');
    assert.ok(init.headers['anthropic-version']&&body.max_tokens>0);
    assert.equal(body.system,sample.system);
    assert.equal(body.messages.length,3);
    assert.deepEqual(body.messages.at(-1).content,[
      {type:'text',text:pic.label},
      {type:'image',source:{type:'base64',media_type:'image/jpeg',data:pic.data}},
      {type:'text',text:sample.text}
    ]);
    return Response.json({content:[{type:'thinking',text:'제외'},{type:'text',text:'가'},{type:'text',text:'나'}]});
  });
  assert.equal(await API.send({...sample,provider:'anthropic'}),'가\n나');
});

test('Gemini streams Korean over byte boundaries with an unterminated final event',async t=>{
  const event=text=>'data: '+JSON.stringify({candidates:[{content:{parts:[{text:'제외',thought:true},{text}]}}]});
  const stream=new TextEncoder().encode(event('안녕')+'\r\n\r\n'+event('하세요'));
  const updates=[];
  fake(t,(url,init,body)=>{
    assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/models/test-model:streamGenerateContent?alt=sse');
    assert.equal(init.headers['x-goog-api-key'],sample.key);
    assert.deepEqual(body.systemInstruction.parts,[{text:sample.system}]);
    assert.deepEqual(body.contents[1],{role:'model',parts:[{text:'이전 답'}]});
    assert.deepEqual(body.contents[2].parts,[{text:pic.label},{inlineData:{mimeType:pic.mimeType,data:pic.data}},{text:sample.text}]);
    return new Response(new ReadableStream({start(controller){
      for(const b of stream)controller.enqueue(Uint8Array.of(b));
      controller.close();
    }}),{headers:{'Content-Type':'text/event-stream'}});
  });
  assert.equal(await API.send({...sample,provider:'gemini',onText:text=>updates.push(text)}),'안녕하세요');
  assert.deepEqual(updates,['안녕','안녕하세요']);
});

test('list requests are isolated from chat data and return unique model IDs',async t=>{
  fake(t,(url,init)=>{
    assert.equal(init.method,'GET');
    assert.equal(init.body,undefined);
    if(url.endsWith('/models/'))return Response.json({data:{models:[{model_id:'sch-1'}]}});
    if(url.includes('generativelanguage.googleapis.com')){
      assert.equal(init.headers['x-goog-api-key'],sample.key);
      return Response.json({models:[{name:'models/gemini-ok',supportedGenerationMethods:['generateContent']},{name:'other'}]});
    }
    assert.ok(url.endsWith('/models'));
    return Response.json({data:[{id:'b'},{id:'a'},{id:'b'},{id:''},null]});
  });
  for(const provider of ['openai','openrouter','anthropic','custom','sch','gemini']){
    const ids=await API.models({...sample,provider,baseUrl:'https://api.example.org/v1'});
    assert.deepEqual(ids,provider==='sch'?['sch-1']:provider==='gemini'?['gemini-ok']:['a','b']);
  }
});

test('failed or unsupported vision replies never retry as text or expose upstream errors',async t=>{
  const mock=fake(t,()=>Response.json({error:{message:sample.key+' '+sample.text}},{status:400}));
  for(const provider of ['gemini','sch','openai','anthropic','openrouter','custom']){
    await assert.rejects(API.send({...sample,provider,baseUrl:'https://api.example.org/v1'}),e=>
      e.status===400&&e.message.includes('이미지')&&!e.message.includes(sample.key)&&!e.message.includes(sample.text));
  }
  assert.equal(mock.mock.callCount(),6);
});

test('malformed settings, cancellation and missing attachments never start a request',async t=>{
  const mock=fake(t,chat);
  const opts={...sample,provider:'openai'};
  for(const patch of [{provider:'bad'},{provider:'custom',baseUrl:'http://not-allowed'},{key:''},{model:''},
    {images:[{data:'',mimeType:'image/jpeg'}]},{images:[{data:'https://example.org',mimeType:'image/jpeg'}]},
    {signal:AbortSignal.abort()}])await assert.rejects(API.send({...opts,...patch}));
  assert.equal(mock.mock.callCount(),0);
});

test('network and unparseable JSON failures are sanitized',async t=>{
  const mock=fake(t,()=>{throw new Error(sample.key);});
  await assert.rejects(API.send({...sample,provider:'openai'}),e=>!e.message.includes(sample.key)&&e.status===0);
  mock.mock.mockImplementation(()=>new Response(sample.key+' '+sample.text));
  await assert.rejects(API.send({...sample,provider:'custom',baseUrl:'https://api.example.org/v1'}),e=>
    !e.message.includes(sample.key)&&!e.message.includes(sample.text));
});
