// Embed on a page served from the same origin as the customer messenger.
(()=>{
 if(document.getElementById('milkyway-messenger'))return;
 const origin=new URL(document.currentScript.src).origin;
 const host=document.createElement('div');
 host.id='milkyway-messenger';
 document.body.appendChild(host);
 const shadow=host.attachShadow({mode:'open'});
 shadow.innerHTML=`<style>
 :host{position:fixed;bottom:calc(18px + env(safe-area-inset-bottom,0px));right:18px;z-index:9999}
 button{display:flex;align-items:center;justify-content:center;gap:9px;margin-left:auto;border:0;border-radius:28px;color:#241629;background:#f693d8;padding:0 20px;height:52px;box-shadow:0 5px 20px #25122d29;font:700 14px system-ui,sans-serif;cursor:pointer}
 button[aria-expanded=true]{margin-top:10px;background:#fff;width:50px;height:50px;color:#484852;padding:0}
 button[aria-expanded=true] .open,button[aria-expanded=false] .close{display:none}
 iframe{display:block;border:0;border-radius:25px;background:#f6f6f8;width:min(430px,calc(100vw - 36px));height:min(720px,calc(100vh - 104px));height:min(720px,calc(100dvh - 104px - env(safe-area-inset-bottom,0px)));box-shadow:0 15px 48px #17132130,0 1px 5px #17132112}
 iframe[hidden]{display:none}
 @media(max-width:500px){
   :host{bottom:calc(10px + env(safe-area-inset-bottom,0px));right:10px}
   iframe{width:calc(100vw - 20px);height:calc(100vh - 82px);height:calc(100dvh - 82px - env(safe-area-inset-bottom,0px));border-radius:22px}
   button[aria-expanded=true]{width:44px;height:44px;margin-top:8px}
 }
 </style>
 <iframe id="panel" title="モンゴリア銀河旅行社 お問い合わせ" hidden></iframe>
 <button aria-controls="panel" aria-expanded="false" aria-label="旅行のご相談">
   <svg class="open" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M20 16.2A9 9 0 1 0 16.2 20l5 1.2Z"/><path d="M8 12h.01M12 12h.01M16 12h.01"/></svg>
   <span class="open">旅行のご相談</span>
   <svg class="close" width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12m0-12L6 18"/></svg>
 </button>`;
 const frame=shadow.querySelector('iframe'),btn=shadow.querySelector('button');
 const notify=()=>frame.contentWindow?.postMessage({type:'mw-visibility',open:!frame.hidden},origin);
 frame.addEventListener('load',notify);
 btn.onclick=()=>{
   frame.hidden=!frame.hidden;
   if(!frame.src)frame.src=origin+'/customer';
   btn.setAttribute('aria-expanded',String(!frame.hidden));
   btn.setAttribute('aria-label',frame.hidden?'旅行のご相談':'チャットを閉じる');
   notify();
 };
})();
