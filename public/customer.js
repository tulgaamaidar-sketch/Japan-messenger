const $=s=>document.querySelector(s);
Object.assign(icons,{
 bolt:'<path fill="currentColor" stroke="none" d="M13 1 3 14h7l-1 9 12-14h-7l1-8Z"/>',
 plane:'<path fill="currentColor" stroke="none" d="M2 3h20L13 22l-2.8-9.2L18 6l-9.4 5.3Z"/>',
 phone:'<path fill="currentColor" stroke="none" d="M6 2.7q1.3-.8 2.1.5l2.2 4.6q.5 1-.3 1.8l-1.7 1.6q1.4 3 4.6 4.6l1.7-1.8q.8-.7 1.8-.2l4.4 2.2q1.4.6.6 2.2l-1.3 2q-1.2 1.8-4.3 1C9.6 19.5 4.4 14.4 2.9 8.4q-.9-3.1.9-4.3Z"/>',
 home:'<path fill="currentColor" stroke="none" d="M2.8 10.4 11 3a1.5 1.5 0 0 1 2 0l8.2 7.4v9a1.6 1.6 0 0 1-1.6 1.6H14v-7h-4v7H4.4a1.6 1.6 0 0 1-1.6-1.6Z"/>',
 talk:'<path stroke-width="2" d="M20 16.2A9 9 0 1 0 16.2 20l5 1.2Z"/><path stroke-width="2.5" d="M8 12h.01M12 12h.01M16 12h.01"/>',
 gear:'<path stroke-width="2.1" d="m10 2-.6 2.4-1.8.8-2.2-1.1-2.2 2.7 1.3 2-.6 1.7-2 .7v2.7l2.3.7.7 1.7-1.1 2 2.4 2.3 2-1.1 1.7.7.6 2h3l.6-2 1.8-.8 2 1 2.3-2.3-1.1-2 .7-1.8 2.2-.6v-3l-2.2-.6-.7-1.8 1-2-2.4-2.3-2 1.1-1.7-.7L13.5 2Z"/><circle cx="12" cy="12" r="3.7" stroke-width="2"/>',
 bell:'<path d="M5 10a7 7 0 0 1 14 0v4l2 3H3l2-3ZM10 20q2 3 4 0"/>',
 clip:'<path d="m20 11-9 9a6 6 0 0 1-8.5-8.5l9-9a4 4 0 0 1 5.7 5.7l-9 9a2 2 0 0 1-2.8-2.8l8-8"/>',
 smile:'<circle cx="12" cy="12" r="9"/><path d="M8 14q4 5 8 0M9 9h.01M15 9h.01" stroke-width="2"/>',
 up:'<path d="M12 21V3m-7 7 7-7 7 7" stroke-width="2"/>'
});
for(const el of document.querySelectorAll('[data-icon]'))el.innerHTML=ic(el.dataset.icon,21);

const shell=$('.guest-shell'),log=$('#messages'),input=$('#text'),photo=$('#photo');
const inWidget=window.parent!==window;
let lastId=0,ready=false,widgetVisible=!inWidget;
let resuming=new URLSearchParams(location.hash.slice(1)).has('reply');
let pending=false,nonce=null,profile='',activeFetch=null,photoUrl='',opened=false;
const view=()=>shell.dataset.view;
function welcome(unread){
 if(profile)$('#welcome-copy').textContent=unread
   ?'担当者から返信が届いています。チャットを開いてご確認ください。'
   :'おかえりなさい！前回のご相談の続きや、新しいご質問をこちらからお送りください。';
}
function bottom(){
 log.scrollTop=log.scrollHeight;
 $('#new-reply').hidden=true;
 $('nav [data-go=chat]').classList.remove('unread');
 welcome(false);
}
function show(page){
 if(!['home','chat','settings'].includes(page))return;
 shell.dataset.view=page;
 for(const panel of document.querySelectorAll('.page'))panel.hidden=panel.id!==page;
 for(const tab of document.querySelectorAll('nav button')){
   if(tab.dataset.go===page)tab.setAttribute('aria-current','page');
   else tab.removeAttribute('aria-current');
 }
 if(page==='chat'){
   if(!opened||$('nav [data-go=chat]').classList.contains('unread'))bottom();
   opened=true;
   resize();
   window.dispatchEvent(new Event('guest-render'));
 }
}
for(const button of document.querySelectorAll('[data-go]'))button.onclick=()=>{
 show(button.dataset.go);
 const target=view()==='chat'?$('.chat-head button'):$('nav [aria-current]');
 target.focus({preventScroll:true});
};
$('#chat-notify').onclick=()=>profile?$('#contact-open').click():show('settings');
$('#new-reply').onclick=bottom;
log.addEventListener('scroll',()=>{if(log.scrollHeight-log.clientHeight-log.scrollTop<28)$('#new-reply').hidden=true});
window.addEventListener('message',e=>{
 if(e.origin!==location.origin||e.source!==parent||e.data?.type!=='mw-visibility')return;
 widgetVisible=Boolean(e.data.open);
 if(widgetVisible){update();window.dispatchEvent(new Event('guest-render'))}
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&widgetVisible)update()});

const stamp=new Intl.DateTimeFormat('ja-JP',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
function renderMessage(m){
 const mine=m.side==='customer',item=document.createElement('div');
 item.className='msg'+(mine?' mine':'');
 const url=m.file_key?'/api/files/'+encodeURIComponent(m.file_key):'';
 const image=url?'<a class="attachment" target="_blank" rel="noopener" href="'+url+'"><img loading="lazy" src="'+url+'" alt="添付画像を開く"></a>':'';
 const author=mine?esc(profile):'<span class="guide" aria-hidden="true"></span>モンゴリア銀河旅行社';
 item.innerHTML='<div class="bubble">'+esc(m.ja)+image+'</div><div class="byline">'+author+'<time>'+stamp.format(m.stamp*1000)+'</time></div>'+(mine?'':'<span class="read-marker" data-reply="'+m.id+'"></span>');
 log.append(item);
}
async function loadMessages(){
 try{
   let more;
   do{
     const response=await fetch('/api/guest?after='+lastId);
     if(!response.ok)throw Error();
     const state=await response.json();
     ready=true;
     $('#connection').textContent='日本語でご相談いただけます';
     if(state.name&&!profile){
       profile=state.name;
       $('#profile-name').textContent=profile;
       $('#start-label').textContent='チャットを続ける';
       $('#contact-open').hidden=false;
       window.dispatchEvent(new Event('guest-ready'));
     }
     const nearBottom=log.scrollHeight-log.clientHeight-log.scrollTop<65;
     let added=false,reply=false;
     for(const m of state.messages){
       if(m.id<=lastId)continue;
       lastId=m.id;added=true;
       reply=m.side==='agent';
       renderMessage(m);
     }
     if(added){
       let read=0;
       try{read=Number(sessionStorage.getItem('mw-read'))}catch{}
       const unread=reply&&lastId>read;
       welcome(unread);
       if(view()!=='chat')$('nav [data-go=chat]').classList.toggle('unread',unread);
       else if(nearBottom||!reply)bottom();
       else $('#new-reply').hidden=false;
       window.dispatchEvent(new Event('guest-render'));
     }
     more=added&&state.messages.length===100;
   }while(more);
 }catch{
   $('#connection').textContent='接続を確認しています…';
 }
}
function update(){
 if(resuming)return;
 if(!activeFetch)activeFetch=loadMessages().finally(()=>{activeFetch=null});
 return activeFetch;
}
const feedback=message=>$('#feedback').textContent=message;
function resize(){
 input.style.height='auto';
 input.style.height=(input.scrollHeight+1)+'px';
 $('#send').disabled=pending||(!input.value.trim()&&!photo.files.length);
}
function changed(){nonce=null;feedback('');resize()}
input.addEventListener('input',changed);
function toggleEmoji(open){
 $('#emoji-list').hidden=!open;
 $('#emoji').setAttribute('aria-expanded',String(open));
}
for(const symbol of ['😊','☺️','😄','😂','🥰','😍','😌','🥹','👍','🙏','🙇','👋','❤️','✨','🌸','☀️','🐴','🐪','🏕️','🌌','📷','✈️','🇲🇳','🇯🇵']){
 const b=document.createElement('button');b.type='button';b.textContent=symbol;
 b.onclick=()=>{
   if(pending||input.value.length-input.selectionEnd+input.selectionStart+symbol.length>input.maxLength)return;
   input.setRangeText(symbol,input.selectionStart,input.selectionEnd,'end');
   toggleEmoji(false);changed();input.focus();
 };
 $('#emoji-list').append(b);
}
$('#emoji').onclick=()=>toggleEmoji($('#emoji-list').hidden);
$('#guestform').onkeydown=e=>{if(e.key==='Escape'&&!$('#emoji-list').hidden){toggleEmoji(false);$('#emoji').focus()}};
$('#attach').onclick=()=>photo.click();
function previewPhoto(){
 if(photoUrl)URL.revokeObjectURL(photoUrl);
 const file=photo.files[0],preview=$('#photo-preview');
 preview.hidden=!file;
 photoUrl=file?URL.createObjectURL(file):'';
 if(file)preview.querySelector('img').src=photoUrl;
 else preview.querySelector('img').removeAttribute('src');
 preview.querySelector('span').textContent=file?.name||'';
 changed();
}
photo.onchange=()=>{
 const file=photo.files[0];
 if(file&&(file.size>5*1024*1024||!['image/jpeg','image/png'].includes(file.type))){
   photo.value='';previewPhoto();feedback('5MB以下のJPEGまたはPNG画像を選んでください。');return;
 }
 previewPhoto();
};
$('#remove-photo').onclick=()=>{photo.value='';previewPhoto()};

const nameDialog=$('#name-dialog');
$('#name-close').onclick=()=>nameDialog.close();
$('#name-form').onsubmit=e=>{
 e.preventDefault();
 if(!$('#name').value.trim()){$('#name').focus();return}
 nameDialog.close();
 sendMessage();
};
$('#guestform').onsubmit=async e=>{
 e.preventDefault();
 if(pending)return;
 if(!ready){await update();if(!ready){feedback('接続を確認して、もう一度お試しください。');return}}
 if(!profile&&!$('#name').value.trim()){nameDialog.showModal();return}
 sendMessage();
};
async function sendMessage(){
 const file=photo.files[0],text=input.value.trim()||(file?'写真を送信しました。':'');
 if(pending||!text)return;
 pending=true;nonce??=crypto.randomUUID();
 toggleEmoji(false);input.readOnly=true;
 for(const el of document.querySelectorAll('.tools button,#remove-photo,#photo'))el.disabled=true;
 feedback('送信しています…');
 try{
   const form=new FormData();
   form.set('name',profile||$('#name').value.trim());
   form.set('text',text);form.set('nonce',nonce);
   if(file)form.set('file',file);
   const r=await fetch('/api/guest',{method:'POST',body:form});
   if(!r.ok)throw Error();
   photo.value='';input.value='';previewPhoto();
   if(activeFetch)await activeFetch;
   await update();bottom();
   if(!profile){ready=false;feedback('送信しました。履歴を読み込んでいます。')}
 }catch{feedback('送信を確認できませんでした。もう一度お試しください。')}
 finally{
   pending=false;input.readOnly=false;
   for(const el of document.querySelectorAll('.tools button,#remove-photo,#photo'))el.disabled=false;
   resize();
 }
}
if(location.hash==='#chat')show('chat');
resize();update();
setInterval(()=>{if(!document.hidden&&widgetVisible&&(lastId||!ready))update()},15000);
