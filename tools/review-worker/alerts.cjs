'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const panel='https://shinmg33.github.io/dapchigi/admin.html#reviewQueue';
function allowed(endpoint){
  try{
    const u=new URL(endpoint);
    return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&!u.hash&&u.pathname.length>1&&
      (/^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/.test(u.hostname));
  }catch{return false;}
}
function keys(webpush){
  const dir=path.join(process.env.LOCALAPPDATA||os.homedir(),'SCH-review');
  const file=path.join(dir,'push.json');
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  if(!fs.existsSync(file))fs.writeFileSync(file,JSON.stringify(webpush.generateVAPIDKeys()),{flag:'wx',mode:0o600});
  return JSON.parse(fs.readFileSync(file,'utf8'));
}
async function setup(db){
  const webpush=require('web-push'), pair=keys(webpush);
  webpush.setVapidDetails('https://shinmg33.github.io/dapchigi/',pair.publicKey,pair.privateKey);
  await db.doc('reviewControl/public').set({key:pair.publicKey});
  const {SCH_DOT_ADDRESS:to,SCH_DOT_FROM:from,SCH_DOT_PASSWORD:pass}=process.env;
  const dot=/^[\w.+-]+@(?:[\w-]+\.)?dotmail\.com$/i.test(to)&&/^[\w.+-]+@gmail\.com$/i.test(from)&&pass;
  if(to&&!dot)throw Error('dot-config');
  return async()=>{
    // Alerts contain no report contents, private instructions, or identifiers.
    if(dot)try{
      const mail=require('nodemailer').createTransport({host:'smtp.gmail.com',port:465,secure:true,
        auth:{user:from,pass},connectionTimeout:12000,socketTimeout:20000});
      await mail.sendMail({from,to,subject:'SCH library 판단 요청',text:
        '자동 처리할 수 없는 제보가 있습니다. ChatGPT에서 저에게 관리자 검토가 필요하다고 한 번만 알리고, 직접 확인할 링크를 보여 주세요. '+panel+
        ' 수정 없이 안내할지, 검토 방향을 지정할지 제가 관리 화면에서 결정합니다. 대신 게시하거나 회신하지 마세요.'});
      return true;
    }catch{console.warn('Dot delivery failed. Trying web push.');}
    let delivered=false;
    for(const doc of (await db.collection('reviewDevices').get()).docs){
      const {endpoint,uid}=doc.data();
      if(!allowed(endpoint)||!uid||uid.includes('/')||(await db.doc('admins/'+uid).get()).data()?.active!==true)continue;
      try{
        // VAPID authenticates a payload-free wakeup. The service worker supplies the static text.
        await webpush.sendNotification({endpoint},null,{TTL:21600,timeout:12000});
        delivered=true;
      }catch(e){if([404,410].includes(e.statusCode))await doc.ref.delete();}
    }
    if(!delivered)console.warn('Decision waiting in admin.html. Check notification setup.');
    return delivered;
  };
}
module.exports={allowed,setup};
