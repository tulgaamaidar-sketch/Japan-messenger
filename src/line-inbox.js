import {generate,previous} from './ai.js';

const statement=(db,sql,...args)=>db.prepare(sql).bind(...args);
const mediaLabels={
  image:['写真','사진'],sticker:['スタンプ','스티커'],video:['動画','동영상'],
  audio:['音声メッセージ','음성 메시지'],file:['ファイル','파일'],location:['位置情報','위치 정보']
};

async function loadImage(env,id,row){
  const response=await fetch('https://api-data.line.me/v2/bot/message/'+encodeURIComponent(id)+'/content',{
    headers:{Authorization:'Bearer '+env.LINE_CHANNEL_ACCESS_TOKEN},signal:AbortSignal.timeout(12000)
  });
  const mime=response.headers.get('Content-Type')?.split(';')[0];
  const limit=5*1024*1024;
  if(!response.ok||!['image/jpeg','image/png'].includes(mime)||+response.headers.get('Content-Length')>limit||!response.body)return;
  const reader=response.body.getReader(),chunks=[];
  let bytes=0;
  while(true){
    const part=await reader.read();if(part.done)break;
    bytes+=part.value.length;if(bytes>limit){await reader.cancel();return}
    chunks.push(part.value);
  }
  if(!bytes)return;
  const key=crypto.randomUUID();
  await env.FILES.put(key,new Blob(chunks),{httpMetadata:{contentType:mime}});
  try{
    await statement(env.DB,'UPDATE messages SET file_key=?,file_type=? WHERE id=?',key,mime,row.id).run();
  }catch(error){await env.FILES.delete(key);throw error;}
}

async function enrich(env,message,row){
  try{
    if(message.type==='image'&&message.contentProvider?.type==='line')await loadImage(env,message.id,row);
    if(message.type==='text'){
      const ko=await generate(env,'ko',message.text,await previous(env.DB,row.chat,row));
      await statement(env.DB,"UPDATE messages SET ko=? WHERE id=? AND ko=''",ko,row.id).run();
    }
  }catch{
    // The original is already in the inbox. Text translation can be retried there.
  }
}

export async function receiveLine(env,event,ctx){
  const {message,source}=event;
  if(typeof message.id!=='string'||!message.id||!Number.isFinite(event.timestamp))return;
  const db=env.DB, recipient=source.userId, stamp=Math.floor(event.timestamp/1000);
  const isText=message.type==='text';
  if(isText&&(typeof message.text!=='string'||!message.text.trim()))return;
  const label=mediaLabels[message.type]||['メッセージ','메시지'];
  const ja=isText?message.text:'[LINE '+label[0]+']'+(message.type==='location'?' '+[message.title,message.address].filter(Boolean).join(' '):'');
  const ko=isText?'':'[LINE '+label[1]+']';
  const token=crypto.randomUUID();
  // One transaction chooses the verified web thread or creates the first LINE-only thread.
  // A globally unique provider message ID survives redelivery even after relinking.
  const fresh="NOT EXISTS(SELECT 1 FROM messages WHERE line_message_id=?)";
  const route="SELECT chat FROM reply_contacts WHERE channel='line' AND destination=? AND verified_at IS NOT NULL ORDER BY verified_at DESC,chat DESC LIMIT 1";
  const result=await db.batch([
    statement(db,`INSERT INTO chats(name,jp,initial,color,label,token)
      SELECT 'LINE 고객 '||(SELECT COALESCE(MAX(id),0)+1 FROM chats),'LINEのお客様','L','sage','LINE 상담',?
      WHERE ${fresh} AND NOT EXISTS(${route}) AND NOT EXISTS
        (SELECT 1 FROM line_disconnects WHERE recipient=? AND last_block_ms>=?)`,token,message.id,recipient,recipient,event.timestamp),
    statement(db,`INSERT INTO reply_contacts(chat,channel,destination,consent_at,generation,verified_at)
      SELECT id,'line',?,?,?,? FROM chats WHERE token=?`,recipient,stamp,crypto.randomUUID(),stamp,token),
    statement(db,`INSERT OR IGNORE INTO messages(chat,side,ko,ja,stamp,line_message_id)
      SELECT chat,'customer',?,?,?,? FROM reply_contacts WHERE channel='line' AND destination=?
        AND verified_at IS NOT NULL AND (verified_at<=? OR EXISTS(SELECT 1 FROM chats WHERE id=reply_contacts.chat AND label='LINE 상담'))
        AND NOT EXISTS(SELECT 1 FROM line_disconnects WHERE recipient=? AND last_block_ms>=?)
        ORDER BY verified_at DESC,chat DESC LIMIT 1 RETURNING id,chat,stamp`,
      ko,ja,stamp,message.id,recipient,stamp,recipient,event.timestamp),
    statement(db,`UPDATE chats SET unread=1,closed=0 WHERE changes()>0 AND id=
      (SELECT chat FROM messages WHERE line_message_id=?) AND (unread=0 OR closed=1)`,message.id)
  ]);
  const saved=result[2].results[0];
  if(saved){
    const work=enrich(env,message,saved);
    if(ctx)ctx.waitUntil(work);else await work;
  }
}
