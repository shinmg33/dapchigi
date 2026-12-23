// One request, one selected provider. No stored credentials, URL keys or implicit retries.
(function(root){
  'use strict';
  const endpoints={
    gemini:'https://generativelanguage.googleapis.com/v1beta',
    sch:'https://factchat-cloud.mindlogic.ai/v1/gateway',
    openai:'https://api.openai.com/v1',
    openrouter:'https://openrouter.ai/api/v1',
    anthropic:'https://api.anthropic.com/v1'
  };

  class TutorError extends Error {
    constructor(message,status=0){super(message);this.status=status;}
  }

  function normalizeBase(value){
    const input=String(value||'').trim();
    const invalid=()=>{throw new TutorError('공개 HTTPS API 주소를 입력하세요. 계정 정보, 쿼리, #은 사용할 수 없어요.');};
    if(!/^https:\/\/[^/@]+(?:\/|$)/i.test(input)||/[\s\\?#\u0000-\u001f]/.test(input))invalid();
    let url;
    try{url=new URL(input);}catch{invalid();}
    const host=url.hostname.replace(/\.$/,'');
    if(url.username||url.password||!host.includes('.')||/(^|\.)(localhost|local|internal|home\.arpa)$/.test(host)||
       /^(?:0|10|127|169\.254|172\.(?:1[6-9]|2\d|3[01])|192\.168|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./.test(host))invalid();
    const path=url.pathname.replace(/\/+$/,'').replace(/\/chat\/completions$/i,'').replace(/\/+$/,'');
    return url.origin+path;
  }

  function connect({provider,baseUrl,key}){
    if(provider!=='custom'&&!Object.hasOwn(endpoints,provider))throw new TutorError('AI 제공사를 선택해 주세요.');
    const base=provider==='custom'?normalizeBase(baseUrl):endpoints[provider];
    const secret=String(key||'').trim();
    if(!secret||/[\u0000-\u001f\u007f]/.test(secret))throw new TutorError('선택한 제공사의 API 키를 입력해 주세요.');
    let headers;
    if(provider==='gemini')headers={'x-goog-api-key':secret};
    else if(provider==='anthropic')headers={
      'x-api-key':secret,'anthropic-version':'2026-10-21','anthropic-dangerous-direct-browser-access':'true'
    };
    else headers={Authorization:'Bearer '+secret};
    return {base,headers};
  }

  function failure(status,vision){
    const input=vision?'이 모델의 이미지 입력 지원 여부와 첨부 크기를 확인해 주세요.':'모델 이름과 요청 길이를 확인해 주세요.';
    const message={
      400:input,401:'API 키가 올바르지 않거나 만료됐어요.',402:'API 잔액 또는 결제 설정을 확인해 주세요.',
      403:'이 계정에 해당 API 또는 모델 사용 권한이 없어요.',
      404:vision?'모델 또는 이미지 입력 경로를 찾지 못했어요. 모델과 주소를 확인해 주세요.':'API 주소와 모델 이름을 확인해 주세요.',
      413:'전송 용량을 초과했어요. 그림 수나 질문 길이를 줄여 주세요.',
      415:'선택한 모델에서 이 입력 형식을 지원하지 않아요.',422:input,
      429:'사용 한도 또는 요청 횟수를 초과했어요. 잔여량을 확인하고 잠시 뒤 시도해 주세요.',
      503:'모델이 혼잡해요. 잠시 후 다시 시도해 주세요.'
    }[status];
    return new TutorError(message||'AI 제공사가 요청을 처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.',status);
  }

  async function request(options,path,body,read){
    const {base,headers}=connect(options);
    const {signal}=options;
    const init={method:body?'POST':'GET',headers,signal,redirect:'error',cache:'no-store',
      credentials:'omit',referrerPolicy:'no-referrer'};
    if(body){
      headers['Content-Type']='application/json';
      init.body=JSON.stringify(body);
    }
    try{
      signal?.throwIfAborted();
      const response=await fetch(base+path,init);
      if(!response.ok)throw failure(response.status,!!options.images?.length);
      return await read(response);
    }catch(e){
      if(e instanceof TutorError)throw e;
      if(signal?.aborted||e?.name==='AbortError'||e?.name==='TimeoutError')
        throw new TutorError('요청 시간이 초과되었거나 취소됐어요. 다시 시도해 주세요.');
      if(e instanceof SyntaxError)throw new TutorError('AI 응답 형식을 읽지 못했어요. API 주소와 모델을 확인해 주세요.');
      throw new TutorError('연결할 수 없어요. 인터넷 상태와 API 주소, 제공사의 브라우저 직접 연결 허용 여부(CORS)를 확인해 주세요.');
    }
  }

  async function models(options){
    const {provider}=options;
    const list=await request(options,provider==='sch'?'/models/':'/models',null,r=>r.json());
    const rows=list?.data?.models??list?.data??list?.models??list;
    if(!Array.isArray(rows))throw new TutorError('모델 목록을 읽지 못했어요. 모델 이름을 직접 입력해 주세요.');
    const ids=rows.filter(row=>provider!=='gemini'||row?.supportedGenerationMethods?.includes('generateContent'))
      .map(row=>typeof row==='string'?row:row?.id??row?.model_id??row?.model??row?.name)
      .filter(id=>typeof id==='string'&&id.trim()&&id.length<=256&&!/[\u0000-\u001f\u007f]/.test(id))
      .map(id=>provider==='gemini'?id.trim().replace(/^models\//,''):id.trim());
    return [...new Set(ids)].sort();
  }

  function imageParts(provider,images){
    const parts=[];
    for(const img of images){
      const {data,mimeType,label}=img||{};
      if(!/^image\/(?:jpeg|png|webp)$/.test(mimeType)||typeof data!=='string'||!data||!/^[A-Za-z0-9+/]+=*$/.test(data))
        throw new TutorError('그림을 읽을 수 없어요. 첨부를 확인해 주세요.');
      if(label)parts.push(provider==='gemini'?{text:String(label)}:{type:'text',text:String(label)});
      if(provider==='gemini')parts.push({inlineData:{mimeType,data}});
      else if(provider==='anthropic')parts.push({type:'image',source:{type:'base64',media_type:mimeType,data}});
      else parts.push({type:'image_url',image_url:{url:'data:'+mimeType+';base64,'+data}});
    }
    return parts;
  }

  function extractGemini(chunk){
    if(chunk?.error)throw failure(Number(chunk.error.code)||500,false);
    const parts=chunk?.candidates?.[0]?.content?.parts||[];
    return parts.filter(part=>!part.thought&&typeof part.text==='string').map(part=>part.text).join('');
  }

  async function geminiReply(response,onText){
    if(response.headers?.get('content-type')?.includes('application/json')||!response.body?.getReader){
      return extractGemini(await response.json());
    }
    const reader=response.body.getReader(),decoder=new TextDecoder();
    let buffer='',reply='';
    // A network chunk may split an event, a CRLF pair, or a single Korean character.
    function consume(line){
      if(!line.startsWith('data:'))return;
      const raw=line.slice(5).trim();
      if(!raw||raw==='[DONE]')return;
      const delta=extractGemini(JSON.parse(raw));
      if(delta){reply+=delta;onText?.(reply);}
    }
    try{
      while(true){
        const {value,done}=await reader.read();
        buffer+=decoder.decode(value,{stream:!done});
        if(done){consume(buffer);break;}
        const lines=buffer.split('\n');
        buffer=lines.pop();
        for(const line of lines)consume(line);
      }
    }finally{reader.releaseLock();}
    return reply;
  }

  function textContent(parts){
    if(typeof parts==='string')return parts;
    return Array.isArray(parts)?parts.filter(p=>p?.type==='text'||!p?.type).map(p=>p?.text).filter(t=>typeof t==='string').join('\n'):'';
  }

  async function send(options){
    const {provider,model,history=[],system='',text='',images=[],onText}=options;
    if(typeof model!=='string'||!model.trim())throw new TutorError('모델 이름을 입력하거나 목록에서 선택해 주세요.');
    const prior=history.filter(h=>(h?.role==='user'||h?.role==='model')&&typeof h.text==='string'&&h.text.trim());
    const attachments=imageParts(provider,images);
    let reply;
    if(provider==='gemini'){
      const contents=prior.map(h=>({role:h.role,parts:[{text:h.text}]}));
      contents.push({role:'user',parts:[...attachments,{text}]});
      const path='/models/'+encodeURIComponent(model.trim())+':streamGenerateContent?alt=sse';
      reply=await request(options,path,{systemInstruction:{parts:[{text:system}]},contents},r=>geminiReply(r,onText));
    }else{
      const claude=provider==='anthropic';
      const messages=prior.map(h=>({role:h.role==='model'?'assistant':'user',content:h.text}));
      const prompt={type:'text',text};
      const content=!attachments.length?text:claude?[...attachments,prompt]:[prompt,...attachments];
      messages.push({role:'user',content});
      if(!claude&&system)messages.unshift({role:'system',content:system});
      const body={model:model.trim(),messages,stream:false};
      if(claude){body.system=system;body.max_tokens=4096;}
      const data=await request(options,claude?'/messages':'/chat/completions',body,r=>r.json());
      if(data?.error)throw failure(Number(data.error.code)||400,!!images.length);
      reply=textContent(claude?data?.content:data?.choices?.[0]?.message?.content);
    }
    if(!reply.trim())throw new TutorError('텍스트 답변이 없어요. 모델이 이 입력을 지원하는지 확인해 주세요.');
    return reply.trim();
  }

  const api=Object.freeze({normalizeBase,models,send});
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.SCHTutorAPI=api;
})(globalThis);
