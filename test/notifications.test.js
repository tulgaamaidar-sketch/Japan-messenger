import test from 'node:test';
import {createHmac} from 'node:crypto';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {build} from 'esbuild';
import {Miniflare} from 'miniflare';

test('verified contacts, offline replies, read suppression, resume, retries and revocation',async t=>{
  const bundled=await build({stdin:{contents:`
    import worker from './src/worker.js';
    export default {async fetch(req,env){
      if(new URL(req.url).pathname==='/test-clock'){
        let work;worker.scheduled({},env,{waitUntil:p=>work=p});await work;return new Response('ok');
      }
      return worker.fetch(req,env);
    }};
  `,resolveDir:process.cwd()},bundle:true,write:false,format:'esm'});
  const notifications=[],translations=[];
  let aiOnline=true;
  let throttleNext=false;
  let quota=200,usage=0;
  const lineCalls=[];
  const lineSecret='test-channel-secret';
  const runtime=new Miniflare({modules:true,script:bundled.outputFiles[0].text,compatibilityDate:'2025-06-01',d1Databases:['DB'],r2Buckets:['FILES'],
    bindings:{OPENAI_API_KEY:'synthetic',LINE_CHANNEL_SECRET:lineSecret,LINE_CHANNEL_ACCESS_TOKEN:'mock-line-token',LINE_OFFICIAL_ID:'@test-travel',ADMIN_PASSWORD:'test',PUBLIC_BASE_URL:'https://travel.example',GMAIL_CLIENT_ID:'client',GMAIL_CLIENT_SECRET:'secret',GMAIL_REFRESH_TOKEN:'refresh',GMAIL_FROM:'support@example.test'},
    outboundService:async req=>{
      if(req.url==='https://api.openai.com/v1/responses'){
        const input=JSON.parse((await req.json()).input);
        translations.push(input.current);
        if(!aiOnline)return new Response('',{status:503});
        return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:'내일 몇 시에 만나나요?'}]}]});
      }
      if(req.url==='https://api-data.line.me/v2/bot/message/1234/content'){
        return new Response(new Uint8Array([137,80,78,71,13,10,26,10]),{headers:{'Content-Type':'image/png'}});
      }
      if(req.url.endsWith('/bot/info'))return Response.json({basicId:'@test-travel'});
      if(req.url.endsWith('/message/quota'))return Response.json({type:'limited',value:quota});
      if(req.url.endsWith('/quota/consumption'))return Response.json({totalUsage:usage});
      if(req.url.startsWith('https://api.line.me/v2/bot/message/')){
        assert.equal(req.headers.get('authorization'),'Bearer mock-line-token');
        const data=await req.json(),retry=req.headers.get('X-Line-Retry-Key');
        lineCalls.push({url:req.url,data,retry});
        if(throttleNext){throttleNext=false;return new Response('',{status:429})}
        if(retry&&lineCalls.some(c=>c!==lineCalls.at(-1)&&c.retry===retry))return new Response('',{status:409,headers:{'X-Line-Accepted-Request-Id':'test-accepted'}});
        return Response.json({});
      }
      if(req.url==='https://oauth2.googleapis.com/token'){
        assert.equal(new URLSearchParams(await req.text()).get('refresh_token'),'refresh');
        return Response.json({access_token:'mock-gmail'});
      }
      assert.equal(req.url,'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
      assert.equal(req.headers.get('authorization'),'Bearer mock-gmail');
      const mime=Buffer.from((await req.json()).raw,'base64url').toString();
      assert.match(mime,/From: support@example.test/);
      assert.match(mime,/To: guest[01]@example.test/);
      if(throttleNext){throttleNext=false;return new Response('',{status:429})}
      notifications.push({body:Buffer.from(mime.split('\r\n\r\n')[1],'base64').toString()});
      return Response.json({id:'synthetic'},{status:201});
    }
  });
  t.after(()=>runtime.dispose());
  const db=await runtime.getD1Database('DB');
  for(const name of (await readdir('migrations')).sort()){
    const script=await readFile('migrations/'+name,'utf8');
    await db.batch(script.match(/CREATE TRIGGER[\s\S]*?END;|(?:CREATE (?!TRIGGER)|ALTER |DROP |INSERT )[\s\S]*?;/g).map(s=>db.prepare(s)));
  }
  const send=(path,data,headers={})=>runtime.dispatchFetch('https://travel.example'+path,{headers:{...headers,...(data?{'Content-Type':'application/json'}:{})},method:data?'POST':'GET',body:data?JSON.stringify(data):undefined});
  const admin={Authorization:'Basic '+Buffer.from('admin:test').toString('base64')};
  async function check(response,status=200){const r=await response,body=await r.json();assert.equal(r.status,status,JSON.stringify(body));return body}
  async function dispatch(){await db.prepare('UPDATE reply_deliveries SET due=unixepoch()-1').run();assert.equal((await send('/test-clock')).status,200)}
  const guests=[];
  for(const n of [0,1]){
    const cookie=(await send('/api/guest')).headers.get('Set-Cookie').split(';')[0],headers={cookie};
    await check(send('/api/guest',{name:'ゲスト',text:'予約できますか？',nonce:crypto.randomUUID()},headers));
    const chat=(await db.prepare('SELECT id FROM chats WHERE token=?').bind(cookie.split('=')[1]).first()).id;
    const data={channel:'email',destination:'guest'+n+'@example.test',consent:true};
    const contact=(action,body)=>send('/api/guest/'+action,body,headers);
    const reply=async text=>{
      const msg={id:chat,nonce:crypto.randomUUID(),ko:'답변',ja:text};
      await check(send('/api/message',msg,admin));await check(send('/api/message',msg,admin));
      return (await db.prepare('SELECT id FROM messages WHERE chat=? AND nonce=?').bind(chat,msg.nonce).first()).id;
    };
    await check(contact('contact',{...data,consent:false}),400);
    await check(contact('contact',data));const code=notifications.at(-1).body.match(/\b(\d{6})\b/)[1];
    await check(contact('contact',{...data,channel:'sms',destination:'09000000000'}),400);
    await check(contact('contact',data),429);
    await reply('認証前です。');
    assert.equal(await db.prepare('SELECT count(*) AS n FROM reply_deliveries WHERE chat=?').bind(chat).first('n'),0);
    await check(contact('verify',{code:code==='000000'?'111111':'000000'}),400);
    await check(contact('verify',{code}));
    const read=await reply('画面で確認しました。');
    await check(contact('seen',{message:read}));let count=notifications.length;await dispatch();assert.equal(notifications.length,count);
    const expected='明日の集合時間は午前9時です。';
    await reply(expected);throttleNext=true;await dispatch();assert.equal(notifications.length,count);
    await dispatch();assert.equal(notifications.length,count+1);
    assert.ok(notifications.at(-1).body.includes(expected));
    const key=notifications.at(-1).body.match(/https:\/\/travel\.example\/customer#reply=([a-f0-9]{64})/)[1];
    const recovery=await send('/api/guest/resume',{key});assert.equal(recovery.status,200);
    const recovered=recovery.headers.get('Set-Cookie').split(';')[0];
    assert.equal((await check(send('/api/guest',null,{cookie:recovered}))).messages.at(-1).ja,expected);
    await check(send('/api/guest/resume',{key}),410);
    const queued=await reply('通知停止後に配信しません。');
    await check(contact('remove-contact',{}));await dispatch();assert.equal(notifications.length,count+1);
    assert.equal(await db.prepare('SELECT state FROM reply_deliveries WHERE message=?').bind(queued).first(),null);
    guests.push(headers);
  }
  const owner=guests[0],other=guests[1];
  const user='U'+'a'.repeat(32);
  const chat=await db.prepare('SELECT id FROM chats WHERE token=?').bind(owner.cookie.split('=')[1]).first('id');
  async function webhook(events,valid=true){
    const body={events},signature=createHmac('sha256',valid?lineSecret:'wrong').update(JSON.stringify(body)).digest('base64');
    return send('/api/line/webhook',body,{'x-line-signature':signature});
  }
  assert.equal((await webhook([])).status,200);
  await check(send('/api/guest/line/start',{consent:false},owner),400);
  const pairing=await check(send('/api/guest/line/start',{consent:true},owner));
  assert.ok(pairing.url.startsWith('https://line.me/R/oaMessage/%40test-travel/?'));
  assert.equal((await check(send('/api/guest/line/start',{consent:true},owner))).ticket,pairing.ticket);
  const event={type:'message',source:{type:'user',userId:user},message:{type:'text',text:pairing.text},replyToken:'synthetic'};
  assert.equal((await webhook([event],false)).status,403);assert.equal(lineCalls.length,0);
  assert.equal((await webhook([{...event,source:{type:'group',userId:user}}])).status,200);assert.equal(lineCalls.length,0);
  assert.equal((await webhook([event])).status,200);
  const code=lineCalls[0].data.messages[0].text.match(/\d{6}/)[0];
  const verification={ticket:pairing.ticket,code};
  await check(send('/api/guest/line/confirm',verification,other),400);
  await check(send('/api/guest/line/confirm',{...verification,code:code==='000000'?'111111':'000000'},owner),400);
  await check(send('/api/guest/line/confirm',verification,owner));
  await check(send('/api/guest/line/confirm',verification,owner),400);
  const linked=await check(send('/api/guest/contact',null,owner));
  assert.equal(linked.contact.channel,'line');assert.ok(linked.contact.verified);assert.equal(linked.contact.destination,null);
  async function lineReply(text){await check(send('/api/message',{id:chat,ko:'답변',ja:text,nonce:crypto.randomUUID()},admin));
    return db.prepare('SELECT MAX(id) AS id FROM messages WHERE chat=?').bind(chat).first('id')}
  // The initial attempt happens inside the normal send endpoint, before any timer.
  const seen=await lineReply('既読です。');
  assert.equal(lineCalls.length,2);
  await check(contactSeen(seen));await dispatch();assert.equal(lineCalls.length,2);
  function contactSeen(id){return send('/api/guest/seen',{message:id},owner)}
  throttleNext=true;
  const unread=await lineReply('ご集合は午前9時です。');
  await check(contactSeen(unread));await dispatch();
  assert.equal(lineCalls.length,4);
  assert.equal(lineCalls.at(-1).url,'https://api.line.me/v2/bot/message/push');
  assert.equal(lineCalls.at(-1).data.to,user);assert.ok(lineCalls.at(-1).data.messages[0].text.includes('ご集合は午前9時です。'));
  assert.equal(lineCalls[2].retry,lineCalls[3].retry);assert.match(lineCalls[2].retry,/^[0-9a-f-]{36}$/);
  assert.equal(await db.prepare('SELECT line_state FROM messages WHERE id=?').bind(unread).first('line_state'),'accepted');
  const returnKey=lineCalls.at(-1).data.messages[0].text.match(/#reply=([a-f0-9]{64})/)[1];
  assert.equal((await send('/api/guest/resume',{key:returnKey})).status,200);
  const question='明日は何時に集合しますか？';
  const incoming={type:'message',source:event.source,timestamp:Date.now(),message:{id:'123',type:'text',text:question}};
  await check(send('/api/status',{id:chat,closed:true},admin));
  assert.equal((await webhook([incoming])).status,200);
  const updated=(await check(send('/api/inbox?chat='+chat,null,admin))).chats.find(c=>c.id===chat);
  assert.equal(updated.closed,0);assert.equal(updated.unread,1);assert.equal(updated.line_connected,1);
  const answer=updated.messages.find(m=>m.from_line);
  assert.equal(answer.ja,question);assert.equal(answer.ko,'내일 몇 시에 만나나요?');
  await check(send('/api/read',{id:chat},admin));await webhook([incoming]);
  assert.equal(await db.prepare('SELECT unread FROM chats WHERE id=?').bind(chat).first('unread'),0);
  assert.equal(translations.filter(t=>t===question).length,1);
  const newcomer={type:'user',userId:'U'+'b'.repeat(32)};
  const first={...incoming,source:newcomer,message:{id:'456',type:'text',text:'初めてです。'}};
  aiOnline=false;
  const parallel=await Promise.all([webhook([first]),webhook([first])]);parallel.forEach(r=>assert.equal(r.status,200));
  const newChat=await db.prepare("SELECT chat FROM reply_contacts WHERE destination=?").bind(newcomer.userId).first('chat');
  assert.ok(newChat&&newChat!==chat);
  const original=await db.prepare('SELECT id,ja,ko FROM messages WHERE chat=?').bind(newChat).all();
  assert.equal(original.results.length,1);assert.equal(original.results[0].ko,'');assert.equal(original.results[0].ja,'初めてです。');
  aiOnline=true;await check(send('/api/retranslate',{id:newChat,message:original.results[0].id},admin));
  const image={...first,message:{id:'1234',type:'image',contentProvider:{type:'line'}}};
  assert.equal((await webhook([image])).status,200);
  const file=await db.prepare("SELECT file_key FROM messages WHERE line_message_id='1234'").first('file_key');
  assert.ok(file);
  assert.equal((await send('/api/files/'+file,null,admin)).status,200);
  const sent=await check(send('/api/message',{id:newChat,toLine:true,ko:'안녕하세요',ja:'こんにちは。',nonce:'direct-reply'},admin));
  assert.equal(sent.lineState,'accepted');assert.equal(lineCalls.at(-1).data.to,newcomer.userId);
  const count=lineCalls.length;
  await check(send('/api/message',{id:newChat,toLine:true,ko:'안녕하세요',ja:'こんにちは。',nonce:'direct-reply'},admin));assert.equal(lineCalls.length,count);
  for(const [limit,used] of [[200,200],[5000,0],[200,-1]]){
    quota=limit;usage=used;
    const blocked=await check(send('/api/message',{id:newChat,toLine:true,ko:'제한',ja:'制限',nonce:crypto.randomUUID()},admin));
    assert.equal(blocked.lineState,'failed');assert.equal(lineCalls.length,count);
  }
  const blockedAt=Date.now();
  assert.equal((await webhook([{type:'unfollow',source:event.source,timestamp:blockedAt}])).status,200);
  assert.equal((await check(send('/api/guest/contact',null,owner))).contact,null);
  await check(send('/api/message',{id:chat,toLine:true,ko:'안내',ja:'ご案内',nonce:'stale'},admin),409);
  await webhook([{...incoming,timestamp:blockedAt-1000,message:{type:'text',id:'blocked',text:'過去のメッセージ'}}]);
  assert.equal(await db.prepare("SELECT id FROM messages WHERE line_message_id='blocked'").first(),null);
  await dispatch();assert.equal(lineCalls.length,count);
  await check(send('/api/guest/contact',null,{}),404);
  await check(send('/api/guest/contact',{channel:'sms',destination:'09000000000',consent:true},{...guests[0],Origin:'https://elsewhere.example'}),403);
});
