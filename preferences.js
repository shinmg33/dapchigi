/* Only portable study choices belong in the account journal. */
(function(root){
  'use strict';
  const FIELDS=['subject','section','year','progressYear','yearMode','grade','sort','view','filter','scopeAll','query','reveal','hlColor','floatingAnswers','shortcuts'];
  const enums={yearMode:['since','exact'],sort:['default','qnum'],view:['list','single'],filter:['all','A','flag','unsolved','wrong','twice','saved','ink'],hlColor:['yellow','green','pink']};
  function valid(sid,name,value){
    if(sid==='position')return /^[a-z0-9_]{1,60}$/.test(name)&&typeof value==='string'&&/^[a-zA-Z0-9_-]{1,60}$/.test(value);
    if(sid!=='app'||!FIELDS.includes(name))return false;
    if(name==='shortcuts')return root.SCHStudyTools?.valid(value) ?? false;
    if(enums[name])return enums[name].includes(value);
    if(name==='scopeAll'||name==='reveal'||name==='floatingAnswers')return typeof value==='boolean';
    if(typeof value!=='string')return false;
    if(name==='subject')return /^[a-z0-9_]{1,60}$/.test(value);
    if(name==='year'||name==='progressYear')return value===''||/^20\d{2}$/.test(value)||/^19\d{2}$/.test(value);
    if(name==='grade')return value===''||/^[1-6]$/.test(value);
    return value.length<=(name==='query'?500:300);
  }
  function clean(map={}){
    const result={app:{},position:{}};
    for(const sid of ['app','position'])for(const [name,value]of Object.entries(map[sid]||{}))if(valid(sid,name,value))result[sid][name]=value;
    return result;
  }
  function fromLegacy(prefs={}){
    const app={};for(const name of FIELDS)if(valid('app',name,prefs[name]))app[name]=prefs[name];
    return clean({app,position:prefs.pos});
  }
  function patch(map,changes={},positions={}){
    const next=clean(map);
    for(const [name,value]of Object.entries(changes))if(valid('app',name,value))next.app[name]=value;
    for(const [name,value]of Object.entries(positions))if(valid('position',name,value))next.position[name]=value;
    return next;
  }
  const api={FIELDS,valid,clean,fromLegacy,patch};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  root.DapchigiPreferences=api;
})(typeof globalThis!=='undefined'?globalThis:window);
