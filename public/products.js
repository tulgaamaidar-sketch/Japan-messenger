// Product drafts are deliberately separate from cached general suggestions.
async function productsDialog(target=null){
  openModal('상품 자료','<p>자료를 불러오는 중입니다…</p>');
  const version=modalVersion;
  try{
    const {products,today}=await api('products');
    if(version!==modalVersion||!modal.open)return;
    openModal(target?'상품을 선택해 답변 작성':'상품 자료 관리',
      '<div class="catalog"><p>승인된 상품 설명과 요금표를 등록하세요. 선택한 자료와 최근 대화만 AI에 전달됩니다.</p>'+
      '<button class="primary" id="new-product">상품 등록</button>'+
      '<input id="product-search" placeholder="상품명 또는 출처 검색" aria-label="상품 검색"><section></section><p role="status"></p></div>');
    const list=modal.querySelector('.catalog section'),search=$('#product-search');
    $('#new-product').onclick=()=>editProduct({},target);
    function draw(){
      list.replaceChildren();
      for(const p of products.filter(p=>(p.title+' '+p.source).toLowerCase().includes(search.value.trim().toLowerCase()))){
        const row=document.createElement('article'),expired=p.valid_until<today;
        row.innerHTML='<strong>'+esc(p.title)+'</strong><small>'+esc(p.source)+' · '+esc(p.valid_until)+(expired?' 만료':'까지')+'</small><button class="plain">자료 보기 및 수정</button>';
        row.querySelector('button').onclick=async()=>{
          const v=modalVersion;
          try{const full=await api('products',{action:'read',product:p.id});if(v===modalVersion&&modal.open)editProduct(full,target)}
          catch(e){notify(e.message)}
        };
        if(target&&!expired){
          const draft=document.createElement('button');draft.className='primary';draft.textContent='이 자료로 작성';
          draft.onclick=async()=>{
            const v=modalVersion,old=draft.textContent;
            draft.disabled=true;draft.textContent='작성 중…';
            try{
              const result=await api('products',{action:'draft',...target,product:p.id,version:p.version});
              if(v!==modalVersion||!modal.open)return;
              openModal('상품 답변 검토','<div class="catalog"><strong>'+esc(p.title)+'</strong><small>'+esc(p.source)+' · '+esc(p.valid_until)+'까지</small><details><summary>참고한 상품 자료 보기</summary><p>'+esc(result.product.facts)+'</p></details><p>'+esc(result.ko)+'</p><small>적용 날짜와 요금, 예약 가능 여부를 확인해 주세요.</small><button class="primary" id="use-product">답변란에 넣기</button></div>');
              $('#use-product').onclick=()=>{
                if(chat()?.id!==target.id||last(chat())?.id!==target.message)return notify('최신 문의에서 다시 작성해 주세요.');
                modal.close();useDraft(result.ko);
              };
            }catch(e){if(v===modalVersion)modal.querySelector('[role=status]').textContent=e.message}
            finally{draft.disabled=false;draft.textContent=old}
          };
          row.append(draft);
        }
        list.append(row);
      }
      if(!list.childElementCount)list.textContent=products.length?'일치하는 상품이 없습니다.':'등록된 상품이 없습니다.';
    }
    search.oninput=draw;draw();
  }catch(e){if(version===modalVersion)modal.textContent=e.message}
}
function editProduct(p,target){
  openModal(p.id?'상품 수정':'상품 등록','<form class="catalog">'+
    '<label>상품명<input required name="title" maxlength="100"></label>'+
    '<label>출처<input required name="source" maxlength="500" placeholder="사이트 주소 또는 문서명과 페이지"></label>'+
    '<label>자료 사용 기한 (한국·일본 시간)<input type="date" required name="valid_until"></label>'+
    '<label>승인된 상품 내용<textarea required name="facts" rows="9" maxlength="12000" placeholder="원문에서 적용 날짜, 통화, 인원별 요금, 포함 사항과 취소 조건을 붙여 넣으세요. 개인정보는 제외하세요."></textarea></label>'+
    '<p role="status"></p><button type="button" class="plain">목록</button><button class="primary">저장</button></form>');
  const form=modal.querySelector('form'),v=modalVersion;
  for(const k of ['title','source','valid_until','facts'])form.elements.namedItem(k).value=p[k]||'';
  form.querySelector('.plain').onclick=()=>productsDialog(target);
  form.onsubmit=async e=>{
    e.preventDefault();const button=form.querySelector('.primary');button.disabled=true;
    try{await api('products',{action:'save',product:p.id,version:p.version,...Object.fromEntries(new FormData(form))});
      if(v===modalVersion&&modal.open)productsDialog(target)
    }catch(err){form.querySelector('[role=status]').textContent=err.message}
    finally{button.disabled=false}
  };
}
