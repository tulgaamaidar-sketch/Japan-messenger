function reviewNumbers(text){
  return (text.normalize('NFKC').replace(/(\d),(?=\d{3}(?:\D|$))/g,'$1')
    .match(/\d+(?:\.\d+)?/g)||[]).sort().join('|');
}

function preview(){
  const c=chat(),original=$('#draft').value.trim();
  if(!original){notify('먼저 한국어 답변을 입력해 주세요.');$('#draft').focus();return}
  openModal('답변 검토',
    '<div class="reply-review"><small>'+esc(c.name)+' · 고객에게는 일본어만 전송됩니다.</small>'+
    '<details><summary>입력한 한국어 보기</summary><p>'+esc(original)+'</p></details>'+
    '<div class="review-model"><b id="review-model">GPT-6.2 Sol</b><button class="plain" id="switch-model">Astra로 다시 작성 · 비용 증가</button></div>'+
    '<label>다듬은 한국어<textarea id="polished" rows="3" maxlength="2000"></textarea></label>'+
    '<label>고객에게 보낼 일본어<textarea lang="ja" id="japanese" rows="4" maxlength="4000"></textarea></label>'+
    '<strong>한국어로 다시 읽기</strong><p id="meaning"></p>'+
    '<p id="review-status" role="status" aria-live="polite"></p>'+
    '<div class="modal-actions"><button class="plain" id="review-back">돌아가기</button>'+
    '<button class="primary" id="refresh-review"></button>'+
    '<button class="primary" id="deliver">'+(c.line_connected?'LINE으로 전송':'일본어로 전송')+'</button></div></div>');
  const version=modalVersion,live=()=>modal.open&&modalVersion===version;
  const ko=$('#polished'),ja=$('#japanese'),meaning=$('#meaning'),status=$('#review-status');
  const refresh=$('#refresh-review'),send=$('#deliver'),toggle=$('#switch-model'),back=$('#review-back');
  const nonce=crypto.randomUUID();
  let model='default',busy=false,submitting=false,locked=false;
  const value=el=>el.value.trim();
  function update(){
    const ready=Boolean(value(ko)&&value(ja)&&meaning.textContent);
    ko.readOnly=busy||locked;ja.readOnly=busy||locked||!value(ko);
    toggle.disabled=busy||locked;back.disabled=submitting;
    refresh.hidden=ready;refresh.disabled=busy;
    refresh.textContent=!value(ko)?'한국어부터 다시 작성':!value(ja)?'일본어로 번역':'역번역 갱신';
    send.hidden=!ready;send.disabled=busy||!ready;
    if(ready){
      const numbers=[original,value(ko),value(ja),meaning.textContent].map(reviewNumbers);
      status.textContent=new Set(numbers).size>1?
        '숫자 표기가 달라졌습니다. 날짜, 인원, 금액과 통화를 원문과 대조해 주세요.':
        '금액, 날짜, 예약 확정 여부를 확인한 뒤 전송해 주세요.';
    }
  }
  ko.oninput=()=>{ja.value='';meaning.textContent='';status.textContent='수정한 한국어를 다시 번역해 주세요.';update()};
  ja.oninput=()=>{meaning.textContent='';status.textContent='수정한 일본어의 의미를 다시 확인해 주세요.';update()};
  async function run(){
    if(busy||locked)return;
    busy=true;update();
    const ask=(path,text)=>api(path,{id:c.id,text,model});
    try{
      if(!value(ko)){
        status.textContent='한국어 문장을 다듬고 있습니다…';
        ko.value=(await ask('polish',original)).ko;
        if(!live())return;
      }
      if(!value(ja)){
        status.textContent='일본어 상담 표현으로 번역하고 있습니다…';
        ja.value=(await ask('translate',value(ko))).ja;
        if(!live())return;
      }
      status.textContent='일본어 답변의 의미를 확인하고 있습니다…';
      meaning.textContent=(await ask('back',value(ja))).ko;
    }catch(e){status.textContent=e.message}
    finally{busy=false;if(live())update()}
  }
  refresh.onclick=run;
  toggle.onclick=()=>{
    model=model==='default'?'astra':'default';
    $('#review-model').textContent=model==='astra'?'GPT-6.2 Astra':'GPT-6.2 Sol';
    toggle.textContent=model==='astra'?'Sol로 다시 작성':'Astra로 다시 작성 · 비용 증가';
    ko.value=ja.value=meaning.textContent='';
    run();
  };
  back.onclick=()=>modal.close();
  send.onclick=async()=>{
    if(busy||!meaning.textContent||!value(ja)||!value(ko))return;
    busy=submitting=locked=true;update();status.textContent='전송 중입니다…';
    const prevent=e=>e.preventDefault();
    modal.addEventListener('cancel',prevent);
    try{
      const sent=await api('message',{id:c.id,ko:value(ko),ja:value(ja),nonce,toLine:Boolean(c.line_connected)});
      drafts.delete(c.id);if(live())modal.close();await sync(true);
      notify(lineStates[sent.lineState]||'일본어 답변을 전송했습니다.');
    }catch(e){
      busy=submitting=false;update();status.textContent=e.message+' 전송 기록을 확인해 주세요. 같은 버튼으로 다시 시도하면 중복 저장을 방지합니다.';
    }finally{modal.removeEventListener('cancel',prevent)}
  };
  run();
}
