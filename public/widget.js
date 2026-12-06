// Load this script on a Japanese platform page served from the same origin.
(()=>{
 if(document.getElementById('milkyway-messenger'))return;
 const origin=new URL(document.currentScript.src).origin;
 const host=document.createElement('div');host.id='milkyway-messenger';document.body.appendChild(host);
 const shadow=host.attachShadow({mode:'open'});
 shadow.innerHTML='<style>:host{position:fixed;bottom:18px;right:18px;z-index:9999}button{display:block;margin:9px 0 0 auto;border:0;border-radius:24px;color:white;background:#81394c;padding:13px 18px;box-shadow:0 4px 18px #35212b29;font:600 14px sans-serif;cursor:pointer}iframe{display:block;border:1px solid #dedbd5;border-radius:14px;background:white;width:min(385px,calc(100vw - 38px));height:min(580px,calc(100dvh - 98px));box-shadow:0 12px 40px #30262b30}iframe[hidden]{display:none}</style><iframe title="銀河旅行社 お問い合わせ" hidden></iframe><button aria-expanded="false">旅行のご相談</button>';
 const frame=shadow.querySelector('iframe'),btn=shadow.querySelector('button');
 btn.onclick=()=>{frame.hidden=!frame.hidden;if(!frame.src)frame.src=origin+'/customer';frame.contentWindow?.postMessage({type:'mw-visibility',open:!frame.hidden},origin);btn.setAttribute('aria-expanded',String(!frame.hidden));btn.textContent=frame.hidden?'旅行のご相談':'閉じる'};
})();
