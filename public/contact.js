(()=>{
  const dialog=$('#contact-dialog'), form=$('#contact-form'), status=$('#contact-status');
  let contact=null, loaded=false, loading=false, acknowledged=0, acknowledging=false;
  let emailReady=false,lineReady=false,pairing=null;
  async function request(path,data){
    const response=await fetch('/api/guest/'+path,data===undefined?{}:{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
    });
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'しばらくしてからもう一度お試しください。');
    return result;
  }
  function display(){
    form.elements.method.forEach(option=>{
      const available=option.value==='line'?lineReady:emailReady;
      option.closest('label').hidden=!available&&contact?.channel!==option.value;
    });
    dialog.querySelector('.contact-copy').textContent='登録した連絡先は、このご相談の返信通知と本人確認に使用します。通知が届かない場合は、チャットで返信をご確認ください。';
    $('#notify-label').textContent=contact?.verified?'通知設定済み':'返信通知';
    $('#contact-title').textContent=contact?.verified?'返信通知を設定済み':contact?'連絡先を保存済み・未確認':'返信通知を受け取る';
    $('#contact-summary').textContent=contact?(contact.channel==='line'?'銀河旅行社 公式LINE':contact.destination):'サイトを離れたあとも、LINE・メールで返信を受け取れます。';
    if(loaded&&!contact)$('#contact-summary').textContent=lineReady&&emailReady?'LINEまたはメールで返信通知を設定できます。':lineReady?'LINEで返信通知を設定できます。':emailReady?'メールで返信通知を設定できます。':'通知は準備中です。この画面で返信をご確認ください。';
    $('#contact-open').textContent=contact?'設定':'登録する';
  }
  async function refresh(){
    const state=await request('contact');contact=state.contact;pairing=state.pairing;emailReady=state.emailReady;lineReady=state.lineReady;loaded=true;display();
  }
  async function activate(){
    $('#contact-card').hidden=false;
    if(loaded||loading)return;
    loading=true;try{await refresh()}catch{}finally{loading=false}
  }
  function format(){
    const method=form.elements.method.value,line=method==='line',field=$('#destination');
    const linked=line&&contact?.channel==='line'&&contact.verified;
    $('#destination-field').hidden=line;field.disabled=line;
    field.type='email';field.autocomplete='email';field.placeholder='name@example.jp';
    field.value=contact?.channel===method?contact.destination||'':'';
    $('#line-info').hidden=!line;
    $('#line-info').textContent=!lineReady?'公式LINEはただいま準備中です。':linked?'公式LINEと連携済みです。':'担当者の返信が公式LINEに届きます。LINEで送ったメッセージもこの相談に届きます。';
    $('#save-contact').hidden=Boolean(linked);
    $('#save-contact').disabled=line?!lineReady:!emailReady;
    if(!line&&!emailReady){$('#line-info').hidden=false;$('#line-info').textContent='メール通知は準備中です。'}
    $('#save-contact').textContent=line?'同意してLINEと連携':contact?.channel===method&&!contact.verified?'確認コードを送信':'同意して登録';
    $('#line-steps').hidden=!(line&&pairing);
    if(line&&pairing){$('#line-chat').href=pairing.url;$('#line-account').textContent=pairing.account;$('#line-ticket').textContent=pairing.text}
    $('#code-form').hidden=line?!pairing:!(contact?.channel===method&&contact.awaiting_code);
    $('#contact-code').value='';
    $('#remove-contact').hidden=!contact&&!pairing;
    $('#consent').closest('label').hidden=Boolean(linked);
  }
  form.addEventListener('change',e=>{if(e.target.name==='method'){status.textContent='';$('#consent').checked=contact?.channel===form.elements.method.value;format()}});
  $('#contact-open').onclick=async()=>{
    await refresh().catch(()=>{});
    form.elements.method.value=pairing||contact?.channel==='line'?'line':contact?.channel==='email'?'email':lineReady?'line':'email';format();
    $('#consent').checked=Boolean(contact||pairing);
    status.textContent=contact?.verified?'現在の通知先は確認済みです。':'';
    dialog.showModal();
  };
  $('#contact-close').onclick=()=>dialog.close();
  async function submit(button,action){
    button.disabled=true;status.textContent='';
    try{await action()}catch(e){status.textContent=e.message}finally{button.disabled=false}
  }
  form.onsubmit=e=>{
    e.preventDefault();submit($('#save-contact'),async()=>{
      if(form.elements.method.value==='line'){
        pairing=await request('line/start',{consent:$('#consent').checked});format();
        status.textContent='連携メッセージは10分間有効です。';return;
      }
      const result=await request('contact',{channel:form.elements.method.value,destination:$('#destination').value,consent:$('#consent').checked});
      await refresh();$('#remove-contact').hidden=false;$('#code-form').hidden=result.status!=='code';
      status.textContent={code:'確認コードを送りました。10分以内にご入力ください。',verified:'この通知先は確認済みです。',
        unconfigured:'連絡先を保存しました。現在、通知の配信準備中です。配信開始後に確認コードをお受け取りください。'}[result.status];
      $('#save-contact').textContent='確認コードを再送';
      if(result.status==='code')$('#contact-code').focus();
    });
  };
  $('#code-form').onsubmit=e=>{
    e.preventDefault();submit(e.currentTarget.querySelector('button'),async()=>{
      const code=$('#contact-code').value.trim();
      if(form.elements.method.value==='line')await request('line/confirm',{ticket:pairing?.ticket,code});
      else await request('verify',{code});
      await refresh();format();$('#code-form').hidden=true;
      $('#save-contact').textContent='同意して登録';status.textContent=contact?.channel==='line'?'設定しました。LINEのトークから直接ご返信いただけます。':'設定しました。未読の返信をこの連絡先にお届けします。';
    });
  };
  $('#remove-contact').onclick=e=>submit(e.currentTarget,async()=>{
    await request('remove-contact',{});contact=null;pairing=null;loaded=true;display();form.reset();format();
    $('#remove-contact').hidden=true;$('#code-form').hidden=true;$('#save-contact').textContent='同意して登録';status.textContent='通知を停止し、連絡先を削除しました。';
  });
  window.addEventListener('guest-ready',activate);
  if(ready&&profile)activate();

  // A fetched reply counts as read only after its end is visible in the open messenger.
  async function seen(){
    if(view()!=='chat'||acknowledging||document.hidden||!widgetVisible||document.querySelector('dialog[open]'))return;
    const log=$('#messages'),bounds=log.getBoundingClientRect();
    if(!log.offsetHeight)return;
    let latest=acknowledged;
    for(const marker of log.querySelectorAll('.read-marker')){
      const rect=marker.getBoundingClientRect();
      if(rect.bottom>=bounds.top&&rect.bottom<=Math.min(bounds.bottom,innerHeight))latest=Math.max(latest,Number(marker.dataset.reply));
    }
    if(latest===acknowledged)return;
    acknowledging=true;
    try{
      await request('seen',{message:latest});acknowledged=latest;
      if(latest===lastId)welcome(false);
      try{sessionStorage.setItem('mw-read',String(latest))}catch{}
    }catch{}finally{acknowledging=false}
  }
  const observe=()=>requestAnimationFrame(seen);
  window.addEventListener('guest-render',observe);$('#messages').addEventListener('scroll',observe,{passive:true});
  document.addEventListener('visibilitychange',observe);window.addEventListener('message',observe);
  dialog.addEventListener('close',observe);setInterval(seen,15000);

  const token=new URLSearchParams(location.hash.slice(1)).get('reply');
  if(token){
    const resume=$('#resume-dialog');
    window.history.replaceState(null,'',location.pathname+location.search);
    resume.showModal();
    resume.addEventListener('close',()=>{resuming=false;update()});
    $('#resume-cancel').onclick=()=>resume.close();
    $('#resume-open').onclick=async e=>{
      e.target.disabled=true;
      try{
        await request('resume',{key:token});
        window.history.replaceState(null,'',location.pathname+location.search+'#chat');
        location.reload();
      }
      catch(err){$('#resume-status').textContent=err.message;e.target.disabled=false}
    };
  }
})();
