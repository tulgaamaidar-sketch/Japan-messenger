const $=s=>document.querySelector(s);
let chats=[], templates=[], active=1, page='inbox', filter='all', scope='all', query='', showSearch=false;
let revision=null, revisionChat=null, aiConfigured=false;
const suggested=new Map();
let snapshot='', fetching=false, sequence=0, modalVersion=0, toastTimer;
const drafts=new Map(), modal=$('#modal');
const pageInfo={inbox:['상담 인박스','일본 고객의 문의를 확인하고, 한국어로 편하게 답변하세요.'],people:['고객 목록','상담 고객의 정보를 확인하고 이전 대화를 이어가세요.'],templates:['답변 템플릿','자주 사용하는 한국어 답변과 일본어 표현을 확인하세요.']};
const chat=()=>chats.find(c=>c.id===active);
const symbols=['🗻','🌷','🍀','🍊','🍮','☁️','🍋','🥨','🌻','🐳','🍑','🍙'];
const avatar=c=>'<span aria-hidden="true" class="avatar '+esc(c.color)+'">'+symbols[(c.id-1)%symbols.length]+'</span>';
const agencyAvatar='<span class="agency-avatar" aria-hidden="true"></span>';
let favorites=new Set();
try{favorites=new Set(JSON.parse(localStorage.getItem('mw-favorites')||'[]'))}catch{}
const channel=c=>c.line_connected||c.label==='LINE 상담'?'line':'web';
const scopeNames={all:'전체 수신함',unread:'읽지 않은 대화',favorite:'즐겨찾기',web:'웹 메신저',line:'LINE'};
const scopeMatches=(c,v)=>v==='all'||(v==='unread'?c.unread:v==='favorite'?favorites.has(c.id):channel(c)===v);
const inFolder=c=>scopeMatches(c,scope)&&(filter==='all'||(filter==='open'?!c.closed:c.closed));
const shortDate=s=>isToday(s)?timeOf(s):new Intl.DateTimeFormat('ko-KR',{month:'numeric',day:'numeric',timeZone:'Asia/Seoul'}).format(dateOf(s));
const svcIcon=v=>v==='line'?'<span class="service-icon line-icon" aria-hidden="true">•••</span>':'<span class="service-icon web-icon">'+ic('chat',13)+'</span>';
const last=c=>c.messages[c.messages.length-1];
const dateOf=s=>new Date(s*1000);
const timeOf=s=>new Intl.DateTimeFormat('ko-KR',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Seoul'}).format(dateOf(s));
const dayOf=s=>new Intl.DateTimeFormat('ko-KR',{month:'long',day:'numeric',weekday:'long',timeZone:'Asia/Seoul'}).format(dateOf(s));
const isToday=s=>dayOf(s)===dayOf(Date.now()/1000);
function notify(msg){$('#notice').textContent=msg;$('#notice').style.display='block';clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#notice').style.display='none',3000)}
async function api(path,data){const r=await fetch('/api/'+path,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{});const result=await r.json();if(!r.ok)throw Error(result.error||'요청을 처리하지 못했습니다.');return result}
function nav(){
 const pages=[['inbox','inbox','수신함'],['people','users','고객'],['templates','book','답변 템플릿']];
 const navButton=([id,icon,label],rail=false)=>`<button type="button" class="${rail?'rail-btn':'top-tab'} ${page===id?'current':''}" aria-label="${label}" title="${label}" onclick="go('${id}')">${ic(icon,rail?19:14)}${rail?'':'<span>'+label+'</span>'}</button>`;
 $('#topbar').innerHTML=`<div class="brand-area"><button class="ib mobile-menu" aria-label="수신함 메뉴" onclick="toggleMenu()">${ic('menu',18)}</button>
 <a class="agency-home" href="/">${agencyAvatar}<b>은하수 여행사</b></a></div>
 <nav class="top-tabs" aria-label="주요 메뉴">${pages.map(v=>navButton(v)).join('')}</nav>
 <div class="top-right"><button class="top-search" onclick="openSearch()" aria-label="대화 검색"><span>${ic('search',15)} 검색</span><kbd>${/Mac|iPhone|iPad/.test(navigator.platform)?'⌘':'Ctrl'} K</kbd></button>
 <span class="operator" title="은하수 관리자">${ic('head',16)}<i class="dot"></i></span></div>`;
 $('#rail').innerHTML=pages.map(v=>navButton(v,true)).join('')+`<a href="/customer" target="_blank" rel="noopener" class="rail-btn rail-end" title="고객용 메신저 열기" aria-label="고객용 메신저 열기">${ic('external',17)}</a>`;
 function menu(key,icon){
   const count=chats.filter(c=>scopeMatches(c,key)).length;
   return `<button class="menu-item ${page==='inbox'&&scope===key?'chosen':''}" onclick="chooseScope('${key}')">${icon}<span>${scopeNames[key]}</span><small>${count}</small></button>`;
 }
 $('#sidebar').innerHTML=`<h1>수신함</h1><div class="side-section">
 ${menu('all',ic('inbox',17))}${menu('unread',ic('mail',17))}${menu('favorite',ic('bookmark',17))}</div>
 <div class="side-section"><h3>채널</h3>${menu('web',svcIcon('web'))}${menu('line',svcIcon('line'))}</div>
 <div class="side-section"><h3>워크스페이스</h3><button class="menu-item" onclick="productsDialog()">상품 자료</button>${pages.slice(1).map(([id,icon,label])=>`<button class="menu-item ${page===id?'chosen':''}" onclick="go('${id}')">${ic(icon,17)}${id==='people'?'고객 목록':label}</button>`).join('')}</div>
 <div class="side-bottom"><a class="menu-item" target="_blank" rel="noopener" href="/customer">${ic('external',15)}고객용 메신저</a><div class="staff">${agencyAvatar}<div><b>은하수 관리자</b><small><i class="dot"></i>상담 워크스페이스</small></div></div></div>`;
}
function toggleMenu(){document.body.classList.remove('info-open');document.body.classList.toggle('nav-open')}
function go(p){
 page=p;document.body.classList.remove('nav-open','mobile-chat','info-open');
 document.title=(p==='inbox'?'수신함':pageInfo[p][0])+' · 은하수 여행사';
 $('#desk').hidden=p!=='inbox';$('#secondary').hidden=p==='inbox';nav();
 if(p==='inbox'){renderThreads();renderConversation()}else renderSecondary();
}
$('#info-backdrop').onclick=$('#scrim').onclick=()=>document.body.classList.remove('nav-open','info-open');
function selectInFolder(){
 const next=chat()&&inFolder(chat())?active:chats.find(inFolder)?.id;
 if(next===active)return false;
 active=next;return true;
}
function chooseScope(v){
 scope=v;filter='all';query='';showSearch=false;
 const changed=selectInFolder();go('inbox');if(changed&&active)sync(true)
}
function openSearch(){if(page!=='inbox')go('inbox');document.body.classList.remove('mobile-chat','info-open','nav-open');showSearch=true;renderThreads();$('#query').focus()}
document.addEventListener('keydown',e=>{
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&!modal.open){e.preventDefault();openSearch()}
 if(e.key==='Escape')document.body.classList.remove('info-open','nav-open');
});
function toggleFavorite(){
 const c=chat();if(!c)return;
 if(favorites.has(c.id))favorites.delete(c.id);else favorites.add(c.id);
 try{localStorage.setItem('mw-favorites',JSON.stringify([...favorites]))}catch{}
 nav();renderThreads();const button=$('#favorite');if(button){button.classList.toggle('saved',favorites.has(c.id));button.setAttribute('aria-pressed',String(favorites.has(c.id)))}
}
function threadRows(){
 const matches=chats.filter(c=>inFolder(c)&&[c.name,c.jp,c.label,last(c)?.ko,last(c)?.ja].join(' ').toLowerCase().includes(query.toLowerCase()));
 $('.list-scroll').innerHTML=matches.map(c=>`<button class="thread ${active===c.id?'sel':''}" aria-pressed="${active===c.id}" onclick="selectChat(${c.id})">
 ${avatar(c)}<span class="thread-body"><span class="thread-title"><b>${esc(c.name)}</b><time>${last(c)?shortDate(last(c).stamp):''}</time></span>
 <span class="thread-preview"><span>${last(c)?.side==='agent'?'나: ':''}${esc(last(c)?.ko||last(c)?.ja)}</span>${c.unread?'<i class="unread-dot" aria-label="안 읽음"></i>':''}</span></span></button>`).join('')||'<p class="empty">표시할 대화가 없습니다.</p>';
}
function renderThreads(){
 const prior=$('.list-scroll')?.scrollTop||0;
 $('#threads').innerHTML=`<div class="thread-top"><div class="row"><h2>${scopeNames[scope]}</h2><span class="badge">${chats.filter(c=>scopeMatches(c,scope)).length}</span><button class="ib right" aria-label="목록에서 검색" onclick="toggleSearch()">${ic('search',16)}</button></div>
 ${showSearch?`<label class="searchbox">${ic('search',14)}<input id="query" aria-label="이름 또는 문의 검색" placeholder="이름 또는 문의 검색" value="${esc(query)}" oninput="query=this.value;threadRows()"></label>`:''}
 <div class="tabs">${[['all','전체'],['open','진행 중'],['closed','종료됨']].map(([id,label])=>`<button class="tab ${id===filter?'selected':''}" onclick="setFilter('${id}')">${label}</button>`).join('')}</div></div><div class="list-scroll"></div>`;
 threadRows();$('.list-scroll').scrollTop=prior;
}
function toggleSearch(){showSearch=!showSearch;if(!showSearch)query='';renderThreads();$('#query')?.focus()}
function setFilter(v){filter=v;const changed=selectInFolder();renderThreads();if(changed){renderConversation();if(active)sync(true)}}
async function selectChat(id){active=id;if(page!=='inbox'){scope='all';filter='all';query='';showSearch=false;go('inbox')}document.body.classList.add('mobile-chat');renderThreads();renderConversation();if(chat()?.unread){try{await api('read',{id});await sync(true)}catch(e){notify(e.message)}}else await sync(true)}
const lineStates={waiting:'LINE 재시도 대기',sending:'LINE 발송 중',accepted:'LINE 접수 완료',failed:'LINE 미전송 · 무료 한도와 채널 설정 확인',uncertain:'LINE 발송 결과 확인 필요',cancelled:'LINE 발송 취소'};
function msgHtml(c,m){
 const agent=m.side==='agent', hasKo=Boolean(m.ko);
 const primary=agent||!hasKo?m.ja:m.ko;
 const attachment=m.file_key?`<a class="attachment" target="_blank" rel="noopener" href="/api/files/${encodeURIComponent(m.file_key)}">첨부 이미지 보기 ↗</a>`:'';
 return `<article class="msg ${agent?'agent':'visitor'}" data-id="${m.id}">
 ${agent?agencyAvatar:avatar(c)}<div class="message-content"><div class="byline"><b>${agent?'은하수 여행사':esc(c.name)}</b>
 ${agent?ic('head',12):''}<time>${timeOf(m.stamp)}</time>${m.from_line?'<small>LINE 수신</small>':''}</div>
 <div class="bubble"><div ${agent||!hasKo?'lang="ja"':''}>${esc(primary)}</div>${attachment}</div>
 ${agent||hasKo?`<details class="sent-original"><summary>${ic(agent?'check':'translate',12)} ${agent?(lineStates[m.line_state]||'일본어 전송'):'한국어 번역'} · 원문 보기</summary><div lang="${agent?'ko':'ja'}">${esc(agent?m.ko:m.ja)}</div></details>`:`<button class="tool" onclick="retryTranslation(${m.id},this)">${ic('translate',13)} 한국어 번역 다시 시도</button>`}
 </div></article>`;
}
function renderConversation(){
 const c=chat();
 if(!c){$('#conversation').innerHTML='<div class="empty">상담을 선택하세요.</div>';$('#inspector').innerHTML='';return}
 let previousDay='';
 const messages=c.messages.map(m=>{const day=dayOf(m.stamp);const sep=day!==previousDay?'<div class="day-sep"><span>'+(isToday(m.stamp)?'오늘, ':'')+day+'</span></div>':'';previousDay=day;return sep+msgHtml(c,m)}).join('');
 const favorite=favorites.has(c.id);
 $('#conversation').innerHTML=`<header class="conv-head row">
 <button class="ib mobile-back" aria-label="대화 목록으로" onclick="document.body.classList.remove('mobile-chat','info-open')">${ic('back',17)}</button>
 <strong class="contact-name">${esc(c.name)}</strong><button id="favorite" class="ib ${favorite?'saved':''}" title="즐겨찾기" aria-label="즐겨찾기" aria-pressed="${favorite}" onclick="toggleFavorite()">${ic('bookmark',16)}</button>
 <button class="end-chat right" onclick="statusDialog()">${ic(c.closed?'refresh':'check',14)}${c.closed?'다시 열기':'종료'}</button>
 <button class="ib inspector-toggle" aria-label="상세 정보 열기 또는 닫기" title="상세 정보" onclick="toggleInspector()">${ic('panel',17)}</button></header>
 <div class="language-strip">${ic('translate',16)}<strong>한·일 번역 상담</strong><span>한국어 <i>⇄</i> 日本語</span>${c.line_connected?'<b class="connected">LINE 연결됨</b>':''}</div>
 <div class="chatlog">${messages}</div>
 <div class="reply-area"><section class="recommend" id="recommend"></section><div class="composer">
 <div class="compose-label"><strong>${ic('chat',13)} 고객 응대</strong><span class="out-lang">${ic('translate',13)} 한국어 → 일본어</span></div>
 <textarea id="draft" maxlength="2000" aria-label="한국어 답변" placeholder="한국어로 답변을 작성하세요…"></textarea>
 <div class="compose-foot"><button class="tool" onclick="pickTemplate()">${ic('book',15)}답변 템플릿</button><button class="primary right" id="preview" onclick="preview()">${ic('send',14)} 번역 후 전송</button></div></div></div>`;
 renderInspector(c);
 const area=$('#draft');area.value=drafts.get(active)||'';area.oninput=()=>drafts.set(active,area.value);
 area.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();preview()}};
 const log=$('.chatlog');if(c.older)log.insertAdjacentHTML('afterbegin','<button class="plain" onclick="olderMessages(this)">이전 대화 보기</button>');log.scrollTop=log.scrollHeight;
 renderSuggestion(c)
}
function useDraft(text){drafts.set(active,text);$('#draft').value=text;$('#draft').focus()}
async function olderMessages(button){
 const c=chat(),first=c.messages[0];button.disabled=true;
 try{const result=await api('history?id='+c.id+'&before='+first.id+'&stamp='+first.stamp);
 if(chat()!==c)return;const height=$('.chatlog').scrollHeight;c.messages.unshift(...result.messages);c.older=result.older;renderConversation();$('.chatlog').scrollTop=$('.chatlog').scrollHeight-height
 }catch(e){notify(e.message);button.disabled=false}
}
async function retryTranslation(id,button){button.disabled=true;try{await api('retranslate',{id:active,message:id});await sync(true)}catch(e){notify(e.message);button.disabled=false}}
function renderSuggestion(c) {
 const box=$('#recommend'),m=last(c);
 if(!box)return;
 if(!m||m.side!=='customer'||c.closed){box.hidden=true;return}
 box.hidden=false;
 const key=m.id;
 const item=suggested.get(key);
 box.innerHTML='<div class="rec-heading">'+ic('sparkle',17)+'일반 추천</div><p></p>';
 const productButton=document.createElement('button');
 productButton.textContent='상품 자료로 작성';
 productButton.onclick=()=>productsDialog({id:c.id,message:key});
 box.firstChild.append(productButton);
 const label=box.querySelector('p');
 if(item?.ko){label.textContent=item.ko;const use=document.createElement('button');use.textContent='답변에 사용';use.onclick=()=>useDraft(item.ko);box.firstChild.append(use);return}
 if(!aiConfigured){label.textContent='OpenAI API 키를 연결하면 이 문의에 맞는 답변이 표시됩니다.';return}
 if(item?.error){label.textContent=item.error;const retry=document.createElement('button');retry.textContent='다시 시도';retry.onclick=()=>{suggested.delete(key);renderSuggestion(c)};box.firstChild.append(retry);return}
 label.textContent='최근 대화를 바탕으로 답변을 작성하고 있습니다…';
 if(item)return;
 suggested.set(key,{pending:true});
 api('suggest',{id:c.id,message:key}).then(r=>suggested.set(key,r)).catch(e=>suggested.set(key,{error:e.message})).finally(()=>{
 if(page==='inbox'&&chat()?.id===c.id&&last(chat())?.id===key)renderSuggestion(chat())
 });
}
function openModal(title,body){modalVersion++;modal.innerHTML='<div class="modal-head"><h2>'+esc(title)+'</h2><button class="ib" aria-label="닫기" onclick="modal.close()">'+ic('close')+'</button></div>'+body;if(!modal.open)modal.showModal()}
modal.addEventListener('click',e=>{if(e.target===modal){const b=modal.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)modal.close()}});
function toggleInspector(){
 if(matchMedia('(min-width:1160px)').matches)document.body.classList.toggle('info-collapsed');
 else document.body.classList.toggle('info-open');
 const c=chat();if(c)renderInspector(c);
}
function infoRows(rows){return '<dl class="info-rows">'+rows.map(([k,v])=>`<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')+'</dl>'}
function renderInspector(c){
 const panel=$('#inspector');
 const log=c.messages.slice(-3).reverse().map(m=>`<li><i></i><div><b>${m.side==='agent'?'관리자 답변':m.from_line?'LINE 문의':'고객 문의'}</b><small>${shortDate(m.stamp)}${isToday(m.stamp)?'':' · '+timeOf(m.stamp)}</small><p>${esc(m.ko||m.ja)}</p></div></li>`).join('');
 panel.innerHTML=`<header><b>상세 정보</b><button class="ib right" title="상세 정보 닫기" aria-label="상세 정보 닫기" onclick="toggleInspector()">${ic('panel',16)}</button></header>
 <div class="info-scroll"><section class="identity">${avatar(c)}<strong>${esc(c.name)}</strong><span lang="ja">${esc(c.jp)}</span></section>
 <section class="info-section"><h3>${ic('user',15)} 고객 정보</h3>${infoRows([['이름',esc(c.name)],['상담 언어',flag()+' 일본어']])}</section>
 <section class="info-section"><h3>${ic('chat',15)} 상담 정보</h3>${infoRows([['채널',svcIcon(channel(c))+(channel(c)==='line'?' LINE':' 웹 메신저')],['상태','<span class="state-tag '+(c.closed?'closed':'')+'"><i></i>'+(c.closed?'종료됨':'진행 중')+'</span>'],['주제','<span class="topic-tag">'+esc(c.label)+'</span>']])}</section>
 <section class="info-section"><h3>${ic('mail',15)} 답변 알림</h3><div id="notify-info" class="info-note">확인 중…</div></section>
 <section class="info-section"><h3>${ic('clock',15)} 최근 활동</h3><ul class="activity">${log}</ul></section></div>`;
 if(panel.getClientRects().length===0)return;
 const target=$('#notify-info');
 api('contact?id='+c.id).then(({contact,delivery})=>{
 if(!target.isConnected)return;
 const states={waiting:'발송 대기',sending:'발송 중',accepted:'발송사 접수',failed:'발송 실패',uncertain:'발송 결과 확인 필요',read:'상담창에서 확인'};
 target.innerHTML=contact?infoRows([['수신 채널',contact.channel==='line'?'공식 LINE':contact.channel==='email'?'이메일':'SMS'],...(contact.destination?[['연락처',esc(contact.destination)]]:[]),['인증',contact.verified?'인증 완료':'미인증'],...(delivery?[['최근 발송',esc(states[delivery]||delivery)]]:[])]):'등록된 알림 연락처가 없습니다.';
 }).catch(()=>{if(target.isConnected)target.textContent='연락처를 불러오지 못했습니다.'});
}
function statusDialog(){const c=chat();openModal('상담 상태','<p>'+esc(c.name)+' 고객과의 상담을 '+(c.closed?'다시 시작할까요?':'완료로 표시할까요?')+'</p><div class="modal-actions"><button class="plain" onclick="modal.close()">취소</button><button class="primary" id="changeStatus">'+(c.closed?'상담 다시 열기':'상담 완료')+'</button></div>');$('#changeStatus').onclick=async function(){this.disabled=true;try{await api('status',{id:c.id,closed:!c.closed});modal.close();await sync(true)}catch(e){notify(e.message);this.disabled=false}}}
function pickTemplate(){openModal('답변 템플릿',templates.map((t,i)=>'<button class="template-option" onclick="applyTemplate('+i+')"><strong>'+esc(t.title)+'</strong><p>'+esc(t.ko)+'</p></button>').join(''))}
function applyTemplate(i){modal.close();useDraft(templates[i].ko)}
async function preview(){
 const ko=$('#draft').value.trim(), c=chat();if(!ko){notify('먼저 한국어 답변을 입력해 주세요.');$('#draft').focus();return}
 openModal('일본어 답변 확인','<div class="muted">'+esc(c.name)+' 고객에게 보낼 답변</div><div class="fieldlabel">한국어 원문</div><div class="original">'+esc(ko)+'</div><div class="fieldlabel">'+flag()+'일본어 번역</div><div id="translated"><p class="loadtxt">일본어로 번역하고 있습니다…</p></div>');const version=modalVersion;
 try{const {ja}=await api('translate',{text:ko,id:c.id});if(version!==modalVersion||!modal.open)return;
 $('#translated').innerHTML='<textarea lang="ja" maxlength="4000" class="modal-input" id="japanese" aria-label="일본어 번역 수정"></textarea><div class="modal-actions"><button class="plain" onclick="modal.close()">돌아가기</button><button class="primary" id="deliver">'+ic('send',15)+(c.line_connected?'LINE으로 전송':'일본어로 전송')+'</button></div>';$('#japanese').value=ja;
 const nonce=crypto.randomUUID();$('#deliver').onclick=async function(){const finalJa=$('#japanese').value.trim();if(!finalJa){$('#japanese').focus();return}this.disabled=true;try{const sent=await api('message',{id:c.id,ko,ja:finalJa,nonce,toLine:Boolean(c.line_connected)});drafts.delete(c.id);modal.close();await sync(true);notify(lineStates[sent.lineState]||'일본어 답변을 전송했습니다.')}catch(e){this.disabled=false;notify(e.message)}}}
 catch(e){if(version===modalVersion&&modal.open)$('#translated').innerHTML='<p class="error">'+esc(e.message)+'</p><button class="plain" onclick="preview()">다시 시도</button>'}
}
function renderSecondary(){
 const people=page==='people';
 $('#secondary').innerHTML='<div class="subheading"><h2>'+(people?'전체 고객':'저장된 답변')+'</h2><span class="badge">'+(people?chats.length:templates.length)+'</span><label class="searchbox">'+ic('search',15)+'<input id="subsearch" aria-label="검색" placeholder="'+(people?'고객 검색':'템플릿 검색')+'"></label></div><div class="cards"></div>';
 function draw(){const q=$('#subsearch').value.toLowerCase();$('.cards').innerHTML=(people?chats.filter(c=>(c.name+c.jp).toLowerCase().includes(q)).map(c=>'<button class="contact-row" onclick="selectChat('+c.id+')">'+avatar(c)+'<span>'+esc(c.name)+'<small>'+esc(c.jp)+'</small></span><span class="right">'+ic('chevron',13)+'</span></button>'):templates.map((t,i)=>({...t,i})).filter(t=>(t.title+t.ko).includes(q)).map(t=>'<article class="template-card"><div class="template-top">'+ic('book',16)+esc(t.title)+'</div><p>'+esc(t.ko)+'</p><button class="plain" onclick="viewTemplate('+t.i+')">'+ic('translate',14)+'일본어 보기</button></article>')).join('')||'<div class="empty">검색 결과가 없습니다.</div>'}$('#subsearch').oninput=draw;draw()
}
function viewTemplate(i){const t=templates[i];openModal(t.title,'<div class="fieldlabel">한국어</div><div class="original">'+esc(t.ko)+'</div><div class="fieldlabel">'+flag()+'일본어</div><p lang="ja">'+esc(t.ja)+'</p>')}
async function sync(force=false){
 if(fetching&&!force)return;fetching=true;const run=++sequence;
 try{const requested=active;const suffix=(revisionChat===requested&&revision!==null)?'&rev='+revision:'';
 const data=await api('inbox?chat='+(requested||'')+suffix);if(run!==sequence||active!==requested||data.unchanged)return;
 revision=data.rev;revisionChat=requested;aiConfigured=data.aiConfigured;const next=JSON.stringify(data);if(next!==snapshot||force){const before=JSON.stringify(chat());snapshot=next;if(data.delta){
 const updated=new Map(chats.map(c=>[c.id,c]));for(const c of data.chats)updated.set(c.id,c);
 chats=[...updated.values()].sort((a,b)=>(last(b)?.stamp||0)-(last(a)?.stamp||0)||(last(b)?.id||0)-(last(a)?.id||0))
 }else chats=data.chats;templates=data.templates;if(!chat())active=chats.find(inFolder)?.id;nav();if(page==='inbox'){renderThreads();if(force||before!==JSON.stringify(chat())||!$('#draft'))renderConversation()}else renderSecondary()}}
 catch(e){if(!snapshot)$('#threads').innerHTML='<div class="empty">상담을 불러오지 못했습니다.<br><button class="plain" onclick="sync(true)">다시 시도</button></div>'}
 finally{if(run===sequence)fetching=false}
}
nav();sync();setInterval(()=>{if(!document.hidden&&page==='inbox')sync()},5000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()});
