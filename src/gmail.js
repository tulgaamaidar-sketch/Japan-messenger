export function gmailReady(env){
  return Boolean(env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET && env.GMAIL_REFRESH_TOKEN &&
    /^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(env.GMAIL_FROM));
}

function encode(text){
  const bytes=new TextEncoder().encode(text);
  let binary='';
  for(const byte of bytes)binary+=String.fromCharCode(byte);
  return btoa(binary);
}

export async function sendGmail(env,to,subject,body){
  if(!gmailReady(env)||!/^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(to))return new Response(null,{status:400});
  const token=await fetch('https://oauth2.googleapis.com/token',{
    method:'POST',signal:AbortSignal.timeout(10000),
    body:new URLSearchParams({client_id:env.GMAIL_CLIENT_ID,client_secret:env.GMAIL_CLIENT_SECRET,
      refresh_token:env.GMAIL_REFRESH_TOKEN,grant_type:'refresh_token'})
  });
  if(!token.ok)return token;
  const {access_token}=await token.json();
  if(!access_token)return new Response(null,{status:401});
  const message=['From: '+env.GMAIL_FROM,'To: '+to,'Subject: =?UTF-8?B?'+encode(subject)+'?=',
    'MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',
    encode(body).match(/.{1,76}/g).join('\r\n')].join('\r\n');
  const raw=encode(message).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  return fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{
    method:'POST',signal:AbortSignal.timeout(12000),
    headers:{Authorization:'Bearer '+access_token,'Content-Type':'application/json'},body:JSON.stringify({raw})
  });
}
