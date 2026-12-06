const $=s=>document.querySelector(s);
$('#mark').innerHTML=logo();$('#send').innerHTML=ic('send',14)+'送信';
let history=[],lastId=0,ready=false,widgetVisible=true;
window.addEventListener('message',e=>{if(e.origin===location.origin&&e.source===parent&&e.data?.type==='mw-visibility'){widgetVisible=Boolean(e.data.open);if(widgetVisible)update()}});
let version='',pending=false,nonce=null;
let resuming=new URLSearchParams(location.hash.slice(1)).has('reply');
async function update(){
 if(resuming)return;
 try{const response=await fetch('/api/guest?after='+lastId);if(!response.ok)throw Error();const state=await response.json();ready=true;for(const m of state.messages){if(m.id>lastId){history.push(m);lastId=m.id}}state.messages=history;const next=JSON.stringify(state);if(next===version)return;version=next;
 if(state.name){window.dispatchEvent(new Event('guest-ready'));$('#name').value=state.name;$('#name').required=false;$('#namefield').hidden=true}
 $('#messages').innerHTML='<div class="guest-welcome"><strong>銀河旅行社</strong><p>お問い合わせありがとうございます。<br>ご旅行に関するご質問をお聞かせください。</p></div>'+state.messages.map(m=>'<div class="msg '+(m.side==='customer'?'agent':'')+'"><div class="byline">'+esc(m.side==='customer'?state.name:'銀河旅行社')+'<time>'+new Date(m.stamp*1000).toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'})+'</time></div><div class="bubble">'+esc(m.ja)+(m.file_key?'<a class="attachment" target="_blank" rel="noopener" href="/api/files/'+encodeURIComponent(m.file_key)+'">添付画像を見る ↗</a>':'')+'</div>'+(m.side==='agent'?'<span class="read-marker" data-reply="'+m.id+'"></span>':'')+'</div>').join('');
 $('#messages').scrollTop=$('#messages').scrollHeight;window.dispatchEvent(new Event('guest-render'));
 }catch{if(!version)$('#feedback').textContent='接続を確認しています…'}
}
$('#guestform').onsubmit=async e=>{e.preventDefault();const text=$('#text').value.trim(),name=$('#name').value.trim();if(pending||!text||!name)return;if(!ready){await update();if(!ready)return}pending=true;nonce??=crypto.randomUUID();$('#send').disabled=true;$('#text').readOnly=true;$('#feedback').textContent='送信しています…';
 try{const form=new FormData();form.set('name',name);form.set('text',text);form.set('nonce',nonce);const file=$('#photo').files[0];if(file){if(file.size>5*1024*1024){$('#feedback').textContent='画像は5MB以下にしてください。';return}form.set('file',file)}const r=await fetch('/api/guest',{method:'POST',body:form});if(!r.ok)throw Error();$('#photo').value='';$('#text').value='';nonce=null;$('#feedback').textContent='送信しました。';await update()}
 catch{$('#feedback').textContent='送信できませんでした。もう一度お試しください。'}
 finally{pending=false;$('#send').disabled=false;$('#text').readOnly=false;$('#text').focus()}};
$('#text').addEventListener('input',()=>nonce=null);update();setInterval(()=>{if(!document.hidden&&widgetVisible&&lastId)update()},15000);
