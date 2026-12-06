import {receiveLine} from './line-inbox.js';
import {ServiceError} from './ai.js';

const utf8=new TextEncoder();
const dbQuery=(env,sql,...args)=>env.DB.prepare(sql).bind(...args);
const badCode=()=>new ServiceError('コードが正しくないか、連携の有効期限が切れています。',400);
const hex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
const secretKey=(env,use)=>crypto.subtle.importKey('raw',utf8.encode(env.LINE_CHANNEL_SECRET),{name:'HMAC',hash:'SHA-256'},false,[use]);
const codeHash=(ticket,code)=>crypto.subtle.digest('SHA-256',utf8.encode(ticket+':'+code)).then(hex);
export function lineReady(env){
  try{return Boolean(env.LINE_CHANNEL_SECRET&&env.LINE_CHANNEL_ACCESS_TOKEN&&/^@[\w.-]+$/.test(env.LINE_OFFICIAL_ID)&&new URL(env.PUBLIC_BASE_URL).protocol==='https:');}
  catch{return false;}
}
async function checkOfficialId(env){
  const r=await fetch('https://api.line.me/v2/bot/info',{
    headers:{Authorization:'Bearer '+env.LINE_CHANNEL_ACCESS_TOKEN},signal:AbortSignal.timeout(6000)
  });
  const bot=r.ok?await r.json():{};
  if(![bot.basicId,bot.premiumId].includes(env.LINE_OFFICIAL_ID))
    throw new ServiceError('公式LINEのアカウントを確認できません。ウェブ相談をご利用ください。',503);
}
function pairingDetails(env,ticket){
  const text='連携 '+ticket;
  return {ticket,text,account:env.LINE_OFFICIAL_ID,url:'https://line.me/R/oaMessage/'+encodeURIComponent(env.LINE_OFFICIAL_ID)+'/?'+encodeURIComponent(text)};
}
export async function pendingLine(env,chat){
  if(!lineReady(env))return null;
  const row=await dbQuery(env,'SELECT ticket FROM line_pairings WHERE chat=? AND expires>unixepoch() AND attempts<5',chat).first();
  return row?pairingDetails(env,row.ticket):null;
}
export async function startLine(env,chat,data){
  if(!lineReady(env))throw new ServiceError('公式LINEは準備中です。',503);
  if(data.consent!==true)throw new ServiceError('返信通知の利用に同意してください。',400);
  await checkOfficialId(env);
  const ticket=crypto.randomUUID().replaceAll('-','');
  // Reuse a still-valid pairing when the customer switches apps or taps twice.
  const row=await dbQuery(env,`INSERT INTO line_pairings(chat,ticket,expires,consent_at) VALUES(?,?,unixepoch()+600,unixepoch())
    ON CONFLICT(chat) DO UPDATE SET ticket=excluded.ticket,expires=excluded.expires,consent_at=excluded.consent_at,
    recipient=NULL,code_hash=NULL,attempts=0 WHERE expires<=unixepoch() OR attempts>=5 RETURNING ticket`,chat,ticket).first();
  return row?pairingDetails(env,row.ticket):pendingLine(env,chat);
}
export async function confirmLine(env,chat,{ticket,code}){
  if(!lineReady(env)||typeof ticket!=='string'||!/^[0-9a-f]{32}$/.test(ticket)||typeof code!=='string'||!/^\d{6}$/.test(code))throw badCode();
  const hash=await codeHash(ticket,code);
  const condition='chat=? AND ticket=? AND code_hash=? AND attempts<5 AND expires>unixepoch()';
  const result=await env.DB.batch([
    dbQuery(env,`DELETE FROM reply_contacts WHERE channel='line' AND chat<>? AND destination=(
      SELECT recipient FROM line_pairings WHERE ${condition})`,chat,chat,ticket,hash),
    dbQuery(env,`INSERT INTO reply_contacts(chat,channel,destination,consent_at,generation,verified_at)
      SELECT chat,'line',recipient,consent_at,?,unixepoch() FROM line_pairings WHERE ${condition}
      ON CONFLICT(chat) DO UPDATE SET channel='line',destination=excluded.destination,consent_at=excluded.consent_at,
      generation=excluded.generation,verified_at=excluded.verified_at,challenge=NULL,code_hash=NULL,code_until=NULL,tries=0`,
      crypto.randomUUID(),chat,ticket,hash),
    dbQuery(env,'DELETE FROM line_pairings WHERE '+condition,chat,ticket,hash),
    dbQuery(env,'UPDATE line_pairings SET attempts=attempts+1 WHERE chat=? AND ticket=? AND recipient IS NOT NULL',chat,ticket)
  ]);
  if(!result[1].meta.changes)throw badCode();
  return {status:'verified'};
}

async function handleEvent(env,event,ctx){
  const recipient=event.source?.userId;
  if(event.mode==='standby'||event.source?.type!=='user'||!/^U[0-9a-f]{32}$/.test(recipient||''))return;
  if(event.type==='unfollow'){
    const stamp=Math.floor(event.timestamp/1000);
    if(!Number.isFinite(stamp))return;
    await env.DB.batch([
      dbQuery(env,`INSERT INTO line_disconnects VALUES(?,?) ON CONFLICT(recipient)
        DO UPDATE SET last_block_ms=MAX(last_block_ms,excluded.last_block_ms)`,recipient,event.timestamp),
      dbQuery(env,"DELETE FROM reply_contacts WHERE channel='line' AND destination=? AND verified_at<=?",recipient,stamp),
      dbQuery(env,'DELETE FROM line_pairings WHERE recipient=? AND consent_at<=?',recipient,stamp)
    ]);
    return;
  }
  if(event.type!=='message'||!event.message)return;
  const match=event.message.type==='text'&&/^連携 ([0-9a-f]{32})$/.exec(event.message.text?.trim());
  if(!match)return receiveLine(env,event,ctx);
  if(!event.replyToken)return;
  const ticket=match[1];
  const key=await secretKey(env,'sign');
  const signature=await crypto.subtle.sign('HMAC',key,utf8.encode(ticket+':'+recipient));
  const code=String(new DataView(signature).getUint32(0)%1000000).padStart(6,'0');
  const row=await dbQuery(env,`UPDATE line_pairings SET recipient=?,code_hash=? WHERE ticket=?
    AND expires>unixepoch() AND attempts<5 AND (recipient IS NULL OR recipient=?) RETURNING chat`,
    recipient,await codeHash(ticket,code),ticket,recipient).first();
  if(!row)return;
  const response=await fetch('https://api.line.me/v2/bot/message/reply',{
    method:'POST',headers:{Authorization:'Bearer '+env.LINE_CHANNEL_ACCESS_TOKEN,'Content-Type':'application/json'},
    body:JSON.stringify({replyToken:event.replyToken,messages:[{type:'text',text:'銀河旅行社の確認コードは '+code+' です。ご自身の相談画面に戻り、10分以内に入力してください。コードは他の方に知らせないでください。'}]}),
    signal:AbortSignal.timeout(10000)
  });
  if(!response.ok&&!(response.status===400&&event.deliveryContext?.isRedelivery))throw new ServiceError('LINE verification reply failed',503);
}
export async function lineWebhook(env,request,ctx){
  if(!env.LINE_CHANNEL_SECRET||!env.LINE_CHANNEL_ACCESS_TOKEN)throw new ServiceError('LINE is not configured',503);
  const signature=request.headers.get('x-line-signature')||'';
  if(!/^[A-Za-z0-9+/]{43}=$/.test(signature))throw new ServiceError('Invalid signature',403);
  const raw=await request.arrayBuffer();
  if(!await crypto.subtle.verify('HMAC',await secretKey(env,'verify'),Uint8Array.from(atob(signature),c=>c.charCodeAt(0)),raw))throw new ServiceError('Invalid signature',403);
  const body=JSON.parse(new TextDecoder().decode(raw));
  if(!Array.isArray(body.events))throw new ServiceError('Invalid LINE events',400);
  for(const event of body.events)await handleEvent(env,event,ctx);
  return new Response('OK');
}

export async function pushLine(env,to,body,returnKey){
  // Match the verified Communication plan. Fail closed on plan changes or bad config.
  const limit=Number(env.LINE_FREE_LIMIT??200);
  if(![200,500].includes(limit))return new Response(null,{status:403});
  const read=async suffix=>{
    const r=await fetch('https://api.line.me/v2/bot/message/quota'+suffix,{
      headers:{Authorization:'Bearer '+env.LINE_CHANNEL_ACCESS_TOKEN},signal:AbortSignal.timeout(6000)
    });
    if(!r.ok)throw new Error('LINE quota unavailable');
    return r.json();
  };
  await checkOfficialId(env);
  const quota=await read('');
  if(quota.type!=='limited'||quota.value!==limit)return new Response(null,{status:403});
  const {totalUsage}=await read('/consumption');
  if(!Number.isSafeInteger(totalUsage)||totalUsage<0||totalUsage>=limit)return new Response(null,{status:403});

  // LINE expects a UUID retry key. Use the stable random key already assigned to this delivery.
  const key=returnKey.replace(/^reply-/,'');
  const uuid=key.slice(0,8)+'-'+key.slice(8,12)+'-4'+key.slice(13,16)+'-8'+key.slice(17,20)+'-'+key.slice(20,32);
  return fetch('https://api.line.me/v2/bot/message/push',{
    method:'POST',headers:{Authorization:'Bearer '+env.LINE_CHANNEL_ACCESS_TOKEN,'Content-Type':'application/json','X-Line-Retry-Key':uuid},
    body:JSON.stringify({to,messages:[{type:'text',text:body}]}),signal:AbortSignal.timeout(12000)
  });
}
