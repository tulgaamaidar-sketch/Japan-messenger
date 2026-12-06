import {catalog,productAction} from './products.js';
import {gmailReady} from './gmail.js';
import { generate, previous, ServiceError } from './ai.js';
import {lineWebhook,lineReady,startLine,pendingLine,confirmLine} from './line.js';
import {contactInfo,saveContact,verifyContact,markSeen,redeem,deliverDue,deliver} from './notifications.js';
import templates from './templates.json' with {type:'json'};

const json = (data, status=200, headers={}) => Response.json(data,{status,headers:{'Cache-Control':'no-store',...headers}});
const fail = (message,status=400) => {throw new ServiceError(message,status)};
const now = () => Math.floor(Date.now()/1000);
const sql = (db,query,...args) => db.prepare(query).bind(...args);
const cookieName = 'mw_guest';
function session(request) {
  return (request.headers.get('Cookie') || '').split(/;\s*/).find(entry=>entry.startsWith(cookieName+'='))?.slice(cookieName.length+1) || '';
}
function requireText(data,key,max=2000) {
  const value=data[key];
  if (typeof value!=='string' || !value.trim() || value.trim().length>max) fail('입력한 내용을 확인해 주세요.');
  return value.trim();
}
function integer(value) {
  const n=Number(value);
  if (!Number.isSafeInteger(n) || n<=0) fail('잘못된 요청입니다.');
  return n;
}
async function isAdmin(request,env) {
  if (!env.ADMIN_PASSWORD) return env.PREVIEW_MODE==='1';
  const digest=value=>crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  const expected='Basic '+btoa(String.fromCharCode(...new TextEncoder().encode('admin:'+env.ADMIN_PASSWORD)));
  const [a,b]=await Promise.all([digest(expected),digest(request.headers.get('Authorization')||'')]);
  return crypto.subtle.timingSafeEqual(a,b);
}
const authRequired=()=>json({error:'관리자 로그인이 필요합니다.'},401,{'WWW-Authenticate':'Basic realm="Milkyway Travel", charset="UTF-8"'});
const msgFields='id,chat,side,ko,ja,stamp,file_key,file_type,line_message_id IS NOT NULL AS from_line,line_state';
async function inbox(db,url,env) {
  const revision=(await db.prepare('SELECT revision FROM inbox_revision WHERE id=1').first()).revision;
  if (url.searchParams.get('rev')===String(revision)) return json({unchanged:true});
  const since=Number(url.searchParams.get('rev'));
  const delta=url.searchParams.has('rev')&&Number.isSafeInteger(since)&&since>=0&&since<=revision;
  const {results:chats}=await sql(db,`SELECT c.id,c.name,c.jp,c.initial,c.color,c.label,c.topic,c.unread,c.closed,
    EXISTS(SELECT 1 FROM reply_contacts WHERE chat=c.id AND channel='line' AND verified_at IS NOT NULL) AS line_connected,
    m.line_message_id IS NOT NULL AS from_line,m.line_state,m.id AS mid,m.side,m.ko,m.ja,m.stamp,m.file_key,m.file_type FROM chats c
    LEFT JOIN messages m ON m.id=(SELECT id FROM messages WHERE chat=c.id ORDER BY stamp DESC,id DESC LIMIT 1)
    ${delta?'WHERE c.revision>?':''} ORDER BY m.stamp DESC,m.id DESC`,...(delta?[since]:[])).all();
  const active=Number(url.searchParams.get('chat'))||chats[0]?.id;
  const messages=chats.some(c=>c.id===active)?(await sql(db,`SELECT ${msgFields} FROM messages WHERE chat=? ORDER BY stamp DESC,id DESC LIMIT 51`,active).all()).results:[];
  return json({rev:revision,delta,aiConfigured:Boolean(env.OPENAI_API_KEY),templates,chats:chats.map(row=>{
    const {mid,side,ko,ja,stamp,file_key,file_type,from_line,line_state,...contact}=row;
    return {...contact,older:contact.id===active&&messages.length>50,
      messages:contact.id===active?messages.slice(0,50).reverse():(mid?[{id:mid,chat:contact.id,side,ko,ja,stamp,file_key,file_type,from_line,line_state}]:[])};
  })});
}
async function guestState(request,env,url) {
  const token=session(request);
  const chat=token?await sql(env.DB,'SELECT id,jp FROM chats WHERE token=?',token).first():null;
  const headers=token?{}:{'Set-Cookie':cookieName+'='+crypto.randomUUID()+'; Path=/; HttpOnly; SameSite=Lax'+(url.protocol==='https:'?'; Secure':'')};
  if (!chat) return json({name:'',messages:[]},200,headers);
  const after=Number(url.searchParams.get('after'))||0;
  const rows=await sql(env.DB,'SELECT id,side,ja,stamp,file_key,file_type FROM messages WHERE chat=? AND id>? ORDER BY id LIMIT 100',chat.id,after).all();
  return json({name:chat.jp,messages:rows.results});
}
async function receive(request,env) {
  const token=session(request);
  if (!token) fail('相談画面を再読み込みしてください。',409);
  if (Number(request.headers.get('Content-Length'))>5*1024*1024+32768) fail('ファイルは5MB以下にしてください。',413);
  let data;
  if ((request.headers.get('Content-Type')||'').startsWith('multipart/form-data')) data=Object.fromEntries(await request.formData());
  else data=await readJSON(request);
  const ja=requireText(data,'text'),nonce=requireText(data,'nonce',128);
  const chat=await sql(env.DB,'SELECT id,jp FROM chats WHERE token=?',token).first();
  if (chat && await sql(env.DB,'SELECT id FROM messages WHERE chat=? AND nonce=?',chat.id,nonce).first()) return json({ok:true});
  const name=chat?chat.jp:requireText(data,'name',40);
  const file=data.file;
  let type=null,key=null;
  if(file) {
    if (!(file instanceof File) || !file.size || file.size>5*1024*1024) fail('画像は5MB以下にしてください。',413);
    const signature=new Uint8Array(await file.slice(0,8).arrayBuffer());
    if ([137,80,78,71,13,10,26,10].every((b,i)=>b===signature[i])) type='image/png';
    else if(signature[0]===255 && signature[1]===216 && signature[2]===255) type='image/jpeg';
    else fail('JPEGまたはPNGの画像を選択してください。');
    key=crypto.randomUUID();
  }
  let ko='';
  try { ko=await generate(env,'ko',ja,chat?await previous(env.DB,chat.id):[]); }
  catch(error) { if(!(error instanceof ServiceError)) throw error; }
  if(key) await env.FILES.put(key,file.stream(),{httpMetadata:{contentType:type}});
  let stored;
  try {
    const result=await env.DB.batch([
      sql(env.DB,"INSERT OR IGNORE INTO chats(name,jp,initial,color,label,token) VALUES(?,?,?,'sage','고객 문의',?)",name,name,[...name][0],token),
      sql(env.DB,`INSERT OR IGNORE INTO messages(chat,side,ko,ja,stamp,nonce,file_key,file_type)
        SELECT id,'customer',?,?,?,?,?,? FROM chats WHERE token=?`,ko,ja,now(),nonce,key,type,token),
      sql(env.DB,'UPDATE chats SET unread=1, closed=0 WHERE token=? AND (unread=0 OR closed=1)',token)
    ]);
    stored=result[1].meta.changes>0;
  } catch(e) { if(key) await env.FILES.delete(key); throw e; }
  if(key&&!stored) await env.FILES.delete(key);
  return json({ok:true});
}
async function readJSON(request) {
  if (!(request.headers.get('Content-Type')||'').startsWith('application/json')) fail('JSON required',415);
  const body=await request.text();
  if (body.length>32000) fail('메시지가 너무 깁니다.',413);
  try {return JSON.parse(body)} catch {fail('잘못된 요청입니다.')}
}
async function suggestion(env,id,mid) {
  const db=env.DB;
  const current=await sql(db,'SELECT id,side,ja,stamp FROM messages WHERE chat=? ORDER BY stamp DESC,id DESC LIMIT 1',id).first();
  if(current?.id!==mid||current.side!=='customer') fail('새 고객 문의를 확인해 주세요.',409);
  const cached=await sql(db,'SELECT ko FROM suggestions WHERE message=?',mid).first();
  if(cached?.ko) return json({ko:cached.ko});
  if(!env.OPENAI_API_KEY) fail('OpenAI API 키 설정이 필요합니다.',503);
  const lease=crypto.randomUUID();
  const claim=await sql(db,`INSERT INTO suggestions VALUES(?,'',?,?)
    ON CONFLICT(message) DO UPDATE SET lease=excluded.lease, until=excluded.until WHERE ko='' AND until<?`,mid,lease,now()+60,now()).run();
  if(!claim.meta.changes) fail('다른 상담 화면에서 추천 답변을 준비 중입니다. 잠시 후 다시 확인해 주세요.',409);
  try {
    const ko=await generate(env,'suggest',current.ja,await previous(db,id,current));
    await sql(db,'UPDATE suggestions SET ko=?,lease=NULL,until=NULL WHERE message=? AND lease=?',ko,mid,lease).run();
    return json({ko});
  } catch(e) { await sql(db,'DELETE FROM suggestions WHERE message=? AND lease=?',mid,lease).run(); throw e; }
}
async function adminPost(path,data,env) {
  const db=env.DB, id=integer(data.id);
  if (!await sql(db,'SELECT id FROM chats WHERE id=?',id).first()) fail('상담을 찾을 수 없습니다.',404);
  switch(path) {
    case '/api/suggest': return suggestion(env,id,integer(data.message));
    case '/api/polish':
    case '/api/translate':
    case '/api/back': {
      // Older clients send "default". Reject overrides before making a billable request.
      if(data.model!==undefined&&data.model!=='default'&&data.model!=='gpt-6.2-sol')
        fail('GPT-6.2 Sol만 사용할 수 있습니다. 화면을 새로고침해 주세요.');
      const task=path==='/api/polish'?'polish':path==='/api/back'?'back':'ja';
      const input=requireText(data,'text',task==='back'?4000:2000);
      // The reverse translation must not see the intended Korean wording.
      const result=await generate(env,task,input,task==='back'?[]:await previous(db,id));
      return json({[task==='ja'?'ja':'ko']:result});
    }
    case '/api/retranslate': {
      const item=await sql(db,"SELECT id,ja,ko,stamp FROM messages WHERE id=? AND chat=? AND side='customer'",integer(data.message),id).first();
      if(!item) fail('문의를 찾을 수 없습니다.',404);
      if(!item.ko){
        const ko=await generate(env,'ko',item.ja,await previous(db,id,item));
        await sql(db,"UPDATE messages SET ko=? WHERE id=? AND ko=''",ko,item.id).run();
      }
      break;
    }
    case '/api/message': {
      const nonce=requireText(data,'nonce',128);
      const results=await db.batch([
        sql(db,`INSERT OR IGNORE INTO messages(chat,side,ko,ja,stamp,nonce)
          SELECT id,'agent',?,?,?,? FROM chats WHERE id=? AND
          ((label<>'LINE 상담' AND ?=0) OR EXISTS(SELECT 1 FROM reply_contacts WHERE chat=chats.id AND channel='line' AND verified_at IS NOT NULL))`,
          requireText(data,'ko'),requireText(data,'ja',4000),now(),nonce,id,data.toLine?1:0),
        sql(db,'UPDATE chats SET unread=0,closed=0 WHERE changes()>0 AND id=? AND (unread=1 OR closed=1)',id),
        sql(db,"SELECT id,line_state FROM messages WHERE chat=? AND nonce=? AND side='agent'",id,nonce)
      ]);
      const saved=results[2].results[0];
      if(!saved)fail('수신 채널을 확인해 주세요. LINE 연결이 해제되었거나 이미 사용한 메시지입니다.',409);
      if(!saved.line_state)return json({ok:true});
      if(saved.line_state==='waiting')await deliver(env,saved.id,now());
      const latest=await sql(db,'SELECT line_state FROM messages WHERE id=?',saved.id).first();
      return json({ok:true,lineState:latest.line_state});
    }
    case '/api/status':await sql(db,'UPDATE chats SET closed=? WHERE id=?',data.closed?1:0,id).run();break;
    case '/api/read':await sql(db,'UPDATE chats SET unread=0 WHERE id=? AND unread=1',id).run();break;
    default:fail('Not found',404);
  }
  return json({ok:true});
}
async function route(request,env,ctx) {
  const url=new URL(request.url),path=url.pathname;
  if(path==='/api/line/webhook' && request.method==='POST')return lineWebhook(env,request,ctx);
  if(path.startsWith('/api/guest/')){
    const origin=request.headers.get('Origin');
    if(origin && origin!==url.origin)fail('Forbidden',403);
    if(path==='/api/guest/resume'&&request.method==='POST'){
      const token=await redeem(env.DB,(await readJSON(request)).key);
      return json({ok:true},200,{'Set-Cookie':cookieName+'='+token+'; Path=/; HttpOnly; SameSite=Lax'+(url.protocol==='https:'?'; Secure':'')});
    }
    const guest=await sql(env.DB,'SELECT id FROM chats WHERE token=?',session(request)).first();
    if(!guest)fail('最初のメッセージを送信してからご登録ください。',404);
    if(path==='/api/guest/contact' && request.method==='GET')return json({contact:await contactInfo(env.DB,guest.id),emailReady:gmailReady(env),lineReady:lineReady(env),pairing:await pendingLine(env,guest.id)});
    if(request.method!=='POST')fail('Method not allowed',405);
    const data=await readJSON(request);
    switch(path){
      case '/api/guest/line/start':return json(await startLine(env,guest.id,data));
      case '/api/guest/line/confirm':return json(await confirmLine(env,guest.id,data));
      case '/api/guest/contact':return json(await saveContact(env,guest.id,data,request.headers.get('CF-Connecting-IP')||'local'));
      case '/api/guest/verify':return json(await verifyContact(env.DB,guest.id,data.code));
      case '/api/guest/remove-contact':
        await env.DB.batch([sql(env.DB,'DELETE FROM reply_contacts WHERE chat=?',guest.id),sql(env.DB,'DELETE FROM line_pairings WHERE chat=?',guest.id)]);
        return json({ok:true});
      case '/api/guest/seen':await markSeen(env.DB,guest.id,data.message);return json({ok:true});
      default:fail('Not found',404);
    }
  }
  if(path==='/api/guest') {
    if(request.method==='GET')return guestState(request,env,url);
    if(request.method==='POST') {
      const origin=request.headers.get('Origin');
      if(origin&&origin!==url.origin)fail('Forbidden',403);
      return receive(request,env);
    }
    fail('Method not allowed',405);
  }
  if(path.startsWith('/api/files/') && request.method==='GET') {
    const key=path.split('/').pop();
    const row=await sql(env.DB,'SELECT c.token FROM messages m JOIN chats c ON m.chat=c.id WHERE m.file_key=?',key).first();
    if(!row || !(row.token && session(request)===row.token || await isAdmin(request,env)))fail('Not found',404);
    const object=await env.FILES.get(key);
    if(!object) fail('Not found',404);
    return new Response(object.body,{headers:{'Content-Type':object.httpMetadata.contentType,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
  }
  if(path==='/'||path==='/index.html'||path.startsWith('/api/')){
    if(!await isAdmin(request,env))return authRequired();
    if(path==='/api/products'){
      if(request.method==='GET')return json(await catalog(env.DB));
      if(request.method!=='POST')fail('Method not allowed',405);
      if((request.headers.get('Origin')&&request.headers.get('Origin')!==url.origin)||request.headers.get('Content-Type')?.split(';')[0]!=='application/json')fail('Forbidden',403);
      return json(await productAction(env,await readJSON(request)));
    }
    if(path==='/api/contact'&&request.method==='GET'){
      const chat=integer(url.searchParams.get('id'));
      const contact=await contactInfo(env.DB,chat);
      const last=await sql(env.DB,'SELECT state FROM reply_deliveries WHERE chat=? ORDER BY message DESC LIMIT 1',chat).first();
      return json({contact,delivery:last?.state||null});
    }
    if(path==='/api/inbox'&&request.method==='GET')return inbox(env.DB,url,env);
    if(path==='/api/history'&&request.method==='GET'){
      const id=integer(url.searchParams.get('id')), before=integer(url.searchParams.get('before'));
      const stamp=Number(url.searchParams.get('stamp'));
      const result=await sql(env.DB,`SELECT ${msgFields} FROM messages WHERE chat=? AND (stamp,id)<(?,?) ORDER BY stamp DESC,id DESC LIMIT 51`,id,stamp,before).all();
      return json({messages:result.results.slice(0,50).reverse(),older:result.results.length>50});
    }
    if(request.method==='POST'&&path.startsWith('/api/'))return adminPost(path,await readJSON(request),env);
    if(path.startsWith('/api/'))fail('Not found',404);
  }
  if(path==='/customer')url.pathname='/customer.html';
  if(path==='/')url.pathname='/index.html';
  return env.ASSETS.fetch(new Request(url,request));
}
export default {scheduled(event,env,ctx){ctx.waitUntil(deliverDue(env));},async fetch(request,env,ctx){
  try {return await route(request,env,ctx)} catch(e) {
    if(e instanceof ServiceError)return json({error:e.message},e.status);
    console.error('Request failed',e.name);
    return json({error:'처리하지 못했습니다. 잠시 후 다시 시도해 주세요.'},503);
  }
}};
