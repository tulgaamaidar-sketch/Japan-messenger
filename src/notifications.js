import {lineReady,pushLine} from './line.js';
import {ServiceError} from './ai.js';

const clock = () => Math.floor(Date.now()/1000);
const stmt = (db,sql,...values) => db.prepare(sql).bind(...values);
const error = (message,status=400) => {throw new ServiceError(message,status)};
const timeout = () => AbortSignal.timeout(12000);

function destination(channel,input) {
  if(typeof input!=='string') error('通知先を入力してください。');
  let value=input.normalize('NFKC').trim();
  if(channel==='email' && value.length<=254 && /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/.test(value))
    return value.slice(0,value.indexOf('@'))+value.slice(value.indexOf('@')).toLowerCase();
  if(channel==='sms'){
    value=value.replace(/[\s()-]/g,'');
    if(/^0[6789]0\d{8}$/.test(value)) value='+81'+value.slice(1);
    if(/^\+[1-9]\d{7,14}$/.test(value)) return value;
  }
  error(channel==='sms'?'携帯電話番号をご確認ください。海外の番号は国番号から入力してください。':'メールアドレスをご確認ください。');
}

function configured(env,channel) {
  try {if(new URL(env.PUBLIC_BASE_URL).protocol!=='https:')return false;} catch{return false;}
  if(channel==='line')return lineReady(env);
  return channel==='email'?Boolean(env.RESEND_API_KEY&&env.EMAIL_FROM):
    Boolean(env.TWILIO_ACCOUNT_SID&&env.TWILIO_AUTH_TOKEN&&env.TWILIO_FROM);
}

async function digest(value){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
}

async function send(env,channel,to,subject,body,key){
  if(channel==='line')return pushLine(env,to,body,key);
  if(channel==='email'){
    return fetch('https://api.resend.com/emails',{
      method:'POST',signal:timeout(),headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':key},
      body:JSON.stringify({from:env.EMAIL_FROM,to:[to],subject,text:body})
    });
  }
  return fetch('https://api.twilio.com/2010-04-01/Accounts/'+encodeURIComponent(env.TWILIO_ACCOUNT_SID)+'/Messages.json',{
    method:'POST',signal:timeout(),headers:{Authorization:'Basic '+btoa(env.TWILIO_ACCOUNT_SID+':'+env.TWILIO_AUTH_TOKEN)},
    body:new URLSearchParams({To:to,From:env.TWILIO_FROM,Body:body})
  });
}

export async function contactInfo(db,chat){
  return stmt(db,`SELECT channel,CASE WHEN channel='line' THEN NULL ELSE destination END AS destination,verified_at AS verified,(code_hash IS NOT NULL AND code_until>unixepoch() AND tries<5) AS awaiting_code FROM reply_contacts WHERE chat=?`,chat).first();
}

// Store only hashes for the short-lived verification counters.
async function takeLimit(db,key,limit,period){
  const id=await digest(key);
  const time=clock();
  const row=await stmt(db,`INSERT INTO verification_limits VALUES(?,1,?)
    ON CONFLICT(key) DO UPDATE SET count=CASE WHEN expires<=? THEN 1 ELSE count+1 END,
    expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END
    WHERE expires<=? OR count<? RETURNING count`,id,time+period,time,time,time,limit).first();
  if(!row) error('送信回数の上限に達しました。時間をおいてお試しください。',429);
}

export async function saveContact(env,chat,data,ip){
  if(data.consent!==true)error('返信通知の利用に同意してください。');
  const channel=data.channel;
  const to=destination(channel,data.destination);
  const old=await contactInfo(env.DB,chat);
  if(old?.verified&&old.destination===to&&old.channel===channel)return {status:'verified'};
  await takeLimit(env.DB,'chat:'+chat,1,60);
  const enabled=configured(env,channel);
  if(enabled){
    await takeLimit(env.DB,'to:'+to,5,86400);
    await takeLimit(env.DB,'ip:'+ip,15,3600);
  }
  const challenge=crypto.randomUUID();
  const random=crypto.getRandomValues(new Uint32Array(1))[0];
  const code=String(random%1000000).padStart(6,'0');
  const hash=enabled?await digest(challenge+':'+code):null;
  await env.DB.batch([stmt(env.DB,`INSERT INTO reply_contacts(chat,channel,destination,consent_at,generation,challenge,code_hash,code_until)
    VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(chat) DO UPDATE SET channel=excluded.channel,
    destination=excluded.destination,consent_at=excluded.consent_at,generation=excluded.generation,
    verified_at=NULL,challenge=excluded.challenge,code_hash=excluded.code_hash,code_until=excluded.code_until,tries=0`,
    chat,channel,to,clock(),crypto.randomUUID(),challenge,hash,clock()+600),stmt(env.DB,'DELETE FROM line_pairings WHERE chat=?',chat)]);
  if(!enabled)return {status:'unconfigured'};
  let response;
  try {response=await send(env,channel,to,'銀河旅行社｜返信通知の確認コード',
    '銀河旅行社の確認コードは '+code+' です（10分間有効）。お心当たりがない場合は、このメッセージを破棄してください。','verify-'+challenge);}
  catch {error('確認コードを送信できませんでした。1分後に再送してください。',503);}
  if(!response.ok)error('確認コードを送信できませんでした。通知先をご確認のうえ、1分後に再送してください。',503);
  return {status:'code'};
}

export async function verifyContact(db,chat,code){
  if(typeof code!=='string'||!/^\d{6}$/.test(code))error('6桁の確認コードを入力してください。');
  const row=await stmt(db,'SELECT challenge FROM reply_contacts WHERE chat=?',chat).first();
  if(!row?.challenge) error('確認コードを再送してください。');
  const hash=await digest(row.challenge+':'+code);
  const result=await stmt(db,`UPDATE reply_contacts SET tries=tries+1,
    verified_at=CASE WHEN code_hash=? THEN unixepoch() ELSE NULL END,
    code_hash=CASE WHEN code_hash=? THEN NULL ELSE code_hash END
    WHERE chat=? AND challenge=? AND code_hash IS NOT NULL AND verified_at IS NULL
    AND code_until>unixepoch() AND tries<5 RETURNING verified_at`,hash,hash,chat,row.challenge).first();
  if(!result?.verified_at)error('コードが正しくないか、有効期限が切れています。');
  return {status:'verified'};
}

export async function markSeen(db,chat,message){
  if(!Number.isSafeInteger(message)||message<1)error('Invalid message');
  await stmt(db,`UPDATE reply_deliveries SET state='read' WHERE chat=? AND message<=?
    AND state='waiting' AND NOT EXISTS (SELECT 1 FROM reply_contacts WHERE chat=reply_deliveries.chat AND channel='line')
    AND EXISTS (SELECT 1 FROM messages WHERE id=? AND chat=? AND side='agent')`,
    chat,message,message,chat).run();
}

export async function redeem(db,key){
  if(typeof key!=='string'||!/^[0-9a-f]{64}$/.test(key))error('このリンクはご利用いただけません。',410);
  const row=await stmt(db,`UPDATE reply_deliveries SET redeemed=1 WHERE return_key=? AND redeemed=0 AND expires>unixepoch()
    AND EXISTS(SELECT 1 FROM reply_contacts c WHERE c.chat=reply_deliveries.chat AND c.generation=reply_deliveries.generation AND c.verified_at IS NOT NULL)
    RETURNING chat`,key).first();
  if(!row)error('リンクの有効期限が切れているか、すでに使用されています。',410);
  return (await stmt(db,'SELECT token FROM chats WHERE id=?',row.chat).first()).token;
}

export async function deliver(env,id,at){
  const db=env.DB,lease=crypto.randomUUID();
  const job=await stmt(db,`UPDATE reply_deliveries SET state='sending',lease=?,due=?,attempts=attempts+1
    WHERE message=? AND state='waiting' AND due<=? RETURNING chat,generation,return_key,attempts,expires`,lease,at+120,id,at).first();
  if(!job)return;
  const contact=await stmt(db,`SELECT c.channel,c.destination,m.ja FROM reply_contacts c JOIN messages m ON m.chat=c.chat
    WHERE c.chat=? AND c.generation=? AND c.verified_at IS NOT NULL AND m.id=?`,job.chat,job.generation,id).first();
  if(!contact)return;
  let state='failed';
  if(configured(env,contact.channel)&&job.expires>at){
    const link=new URL('/customer',env.PUBLIC_BASE_URL);link.hash='reply='+job.return_key;
    const chars=Array.from(contact.ja);
    const text=contact.channel==='sms'&&chars.length>60?chars.slice(0,60).join('')+'…':contact.ja;
    const body=contact.channel==='line'?text+'\n\nこのトークでそのままご返信いただけます。\n相談履歴：'+link.href:'銀河旅行社より返信が届きました。\n\n'+text+'\n\n返信を確認・相談を続ける\n'+link.href;
    try{
      const res=await send(env,contact.channel,contact.destination,'銀河旅行社｜ご相談への返信',body,'reply-'+job.return_key);
      const accepted=res.ok||(contact.channel==='line'&&res.status===409&&res.headers.has('x-line-accepted-request-id'));
      state=accepted?'accepted':res.status===429?'waiting':res.status>=500?(contact.channel!=='sms'?'waiting':'uncertain'):'failed';
    }catch{state=contact.channel!=='sms'?'waiting':'uncertain';}
  }
  if(state==='waiting'&&job.attempts>=6)state='failed';
  await stmt(db,'UPDATE reply_deliveries SET state=?,due=?,lease=NULL WHERE message=? AND lease=?',
    state,at+60*2**Math.min(job.attempts,6),id,lease).run();
}

export async function deliverDue(env){
  const db=env.DB,at=clock();
  // Email requests share a provider idempotency key. SMS acceptance may be ambiguous after a crash.
  await stmt(db,`UPDATE reply_deliveries SET state=CASE WHEN attempts<6 AND expires>? AND
    EXISTS(SELECT 1 FROM reply_contacts c WHERE c.chat=reply_deliveries.chat AND c.channel IN ('email','line')) THEN 'waiting' ELSE 'uncertain' END,
    lease=NULL WHERE state='sending' AND due<=?`,at+6*86400,at).run();
  const {results}=await stmt(db,"SELECT message FROM reply_deliveries WHERE state='waiting' AND due<=? ORDER BY due LIMIT 6",at).all();
  await Promise.all(results.map(row=>deliver(env,row.message,at)));
  await stmt(db,'DELETE FROM verification_limits WHERE key IN (SELECT key FROM verification_limits WHERE expires<? LIMIT 100)',at).run();
}
