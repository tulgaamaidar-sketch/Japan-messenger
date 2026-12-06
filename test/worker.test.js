import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { Miniflare } from 'miniflare';

test('bilingual conversation, recommendation reuse, guarded attachments and incremental reads',async t=>{
  const bundled=await build({entryPoints:['src/worker.js'],bundle:true,write:false,format:'esm'});
  const calls=[];
  let unavailable=false;
  const runtime=new Miniflare({
    modules:true,script:bundled.outputFiles[0].text,compatibilityDate:'2026-06-01',
    d1Databases:['DB'],r2Buckets:['FILES'],
    bindings:{OPENAI_MODEL:'gpt-6.2-astra',ADMIN_PASSWORD:'test-password',OPENAI_API_KEY:'synthetic-key'},
    outboundService:async req=>{
      assert.equal(req.url,'https://api.openai.com/v1/responses');
      assert.equal(req.headers.get('Authorization'),'Bearer synthetic-key');
      const body=await req.json();assert.equal(body.store,false);assert.equal(body.model,'gpt-6.2-sol');calls.push(body);
      if(unavailable)return new Response('',{status:429});
      const text=body.instructions.includes('IN KOREAN')?'예약 번호를 알려주시겠어요?':
        body.instructions.includes('current Korean')?'ご予約番号をお知らせいただけますでしょうか。':'예약을 확인하고 싶습니다.';
      return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text}]}]});
    }
  });
  t.after(()=>runtime.dispose());
  const db=await runtime.getD1Database('DB');
  for(const f of ['0001_inbox','0002_changed_chats','0003_guest_cursor','0004_reply_notifications','0005_line','0006_line_chat','0007_products']){
    const migration=await readFile('migrations/'+f+'.sql','utf8');
    const statements=migration.match(/CREATE TRIGGER[\s\S]*?END;|(?:CREATE (?!TRIGGER)|ALTER |DROP |INSERT )[\s\S]*?;/g);
    await db.batch(statements.map(s=>db.prepare(s)));
  }
  const authorization='Basic '+Buffer.from('admin:test-password').toString('base64');
  const send=(path,options)=>runtime.dispatchFetch('https://desk.test'+path,options);
  const admin=(path,data)=>send(path,{method:data?'POST':'GET',headers:{authorization,'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined});
  assert.equal((await send('/api/inbox')).status,401);
  const cookie=(await send('/api/guest')).headers.get('Set-Cookie').split(';')[0];
  const form=new FormData();form.set('name','試験');form.set('text','予約を確認したいです。');form.set('nonce','test-1');
  form.set('file',new Blob([new Uint8Array([137,80,78,71,13,10,26,10,0])],{type:'image/png'}),'sample.png');
  assert.equal((await send('/api/guest',{method:'POST',headers:{cookie},body:form})).status,200);
  const inbox=await (await admin('/api/inbox')).json(),id=inbox.chats[0].id,m=inbox.chats[0].messages[0];
  assert.equal(m.ko,'예약을 확인하고 싶습니다.');
  const file='/api/files/'+m.file_key;
  assert.equal((await send(file)).status,404);assert.equal((await send(file,{headers:{cookie}})).status,200);
  assert.deepEqual(await (await admin('/api/inbox?rev='+inbox.rev)).json(),{unchanged:true});
  const suggestion=await (await admin('/api/suggest',{id,message:m.id})).json();
  assert.equal(suggestion.ko,'예약 번호를 알려주시겠어요?');
  await admin('/api/suggest',{id,message:m.id});assert.equal(calls.length,2);
  const {ja}=await (await admin('/api/translate',{id,text:suggestion.ko})).json();
  assert.equal(JSON.parse(calls.at(-1).input).history[0].text,'予約を確認したいです。');
  assert.equal((await send('/api/products')).status,401);
  assert.equal((await (await admin('/api/products')).json()).products.length,9);
  const product={action:'save',title:'송영',source:'승인 요금표',facts:'2인 합계 15000엔',valid_until:'2099-12-31'};
  const saved=await (await admin('/api/products',product)).json();
  const draft={action:'draft',id,message:m.id,product:saved.id,version:1};
  const answer=await (await admin('/api/products',draft)).json();
  assert.ok(answer.ko);assert.equal(answer.product.source,product.source);
  assert.equal(JSON.parse(calls.at(-1).input).current.product.facts,product.facts);
  await admin('/api/products',{...product,product:saved.id,version:1,valid_until:'2000-01-01'});
  assert.equal((await admin('/api/products',{...draft,version:2})).status,409);
  assert.equal((await admin('/api/products',draft)).status,409);
  assert.ok(calls.every(call=>call.model==='gpt-6.2-sol'));
  const polished=await (await admin('/api/polish',{id,text:'예약 확인 부탁해요'})).json();
  assert.ok(polished.ko);
  const edited='12月18日の料金は確認中です。';
  const beforeRejected=calls.length;
  for(const path of ['/api/polish','/api/translate','/api/back']){
    for(const model of ['astra','gpt-6.2-astra']){
      assert.equal((await admin(path,{id,text:edited,model})).status,400);
    }
  }
  assert.equal(calls.length,beforeRejected);
  const reverse=await (await admin('/api/back',{id,text:edited,model:'default'})).json();
  assert.ok(reverse.ko);
  assert.equal(calls.at(-1).model,'gpt-6.2-sol');
  assert.deepEqual(JSON.parse(calls.at(-1).input),{history:[],current:edited});
  assert.equal((await admin('/api/back',{id,text:edited,model:'unknown'})).status,400);
  assert.equal((await send('/api/polish',{method:'POST'})).status,401);
  await admin('/api/translate',{id,text:polished.ko});
  assert.equal(calls.at(-1).model,'gpt-6.2-sol');
  const outgoing={id,ko:suggestion.ko,ja,nonce:'test-agent'};
  await admin('/api/message',outgoing);await admin('/api/message',outgoing);
  const guest=await (await send('/api/guest?after='+m.id,{headers:{cookie}})).json();
  assert.equal(guest.messages.length,1);assert.equal(guest.messages[0].ja,ja);
  const changed=await (await admin('/api/inbox?chat='+id+'&rev='+inbox.rev)).json();
  assert.equal(changed.delta,true);assert.equal(changed.chats.length,1);
  unavailable=true;
  await send('/api/guest',{method:'POST',headers:{cookie,'Content-Type':'application/json'},body:JSON.stringify({text:'金曜の午後です。',nonce:'test-2'})});
  const latest=(await (await admin('/api/inbox')).json()).chats[0].messages.at(-1);
  assert.equal(latest.ko,'');assert.equal(latest.ja,'金曜の午後です。');
  unavailable=false;assert.equal((await admin('/api/retranslate',{id,message:latest.id})).status,200);
});
