const APP_ID='1571887931096834168';
function json(data,status=200){return Response.json(data,{status,headers:{'Cache-Control':'no-store'}})}
function equalHex(a,b){if(typeof a!=='string'||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0}
async function signature(secret,data){const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(data))),b=>b.toString(16).padStart(2,'0')).join('')}
export default {async fetch(request,env){
 const url=new URL(request.url);
 if(url.pathname==='/health'&&request.method==='GET')return json({ok:true});
 if(url.pathname!=='/dm'||request.method!=='POST')return json({error:'not_found'},404);
 if(!env.RELAY_SECRET||!env.DISCORD_BOT_TOKEN)return json({error:'not_configured'},503);
 const timestamp=request.headers.get('X-Arpeggio-Timestamp')||'',provided=request.headers.get('X-Arpeggio-Signature')||'';
 if(!/^\d{13}$/.test(timestamp)||Math.abs(Date.now()-Number(timestamp))>60000||!/^[a-f0-9]{64}$/.test(provided))return json({error:'unauthorized'},401);
 if(Number(request.headers.get('Content-Length')||0)>8192)return json({error:'too_large'},413);
 let raw;try{const reader=request.body?.getReader();if(!reader)return json({error:'bad_request'},400);const chunks=[];let size=0;while(true){const item=await reader.read();if(item.done)break;size+=item.value.length;if(size>8192){await reader.cancel();return json({error:'too_large'},413)}chunks.push(item.value)}const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}raw=new TextDecoder().decode(bytes)}catch{return json({error:'bad_request'},400)}
 const expected=await signature(env.RELAY_SECRET,timestamp+'\n'+raw);if(!equalHex(provided,expected))return json({error:'unauthorized'},401);
 let input;try{input=JSON.parse(raw)}catch{return json({error:'invalid_json'},400)}
 if(typeof input.recipientId!=='string'||!/^\d{15,22}$/.test(input.recipientId)||typeof input.content!=='string'||!input.content||input.content.length>2000||typeof input.nonce!=='string'||!/^[A-Za-z0-9_-]{1,25}$/.test(input.nonce))return json({error:'invalid_payload'},400);
 const headers={'Authorization':'Bot '+env.DISCORD_BOT_TOKEN,'Content-Type':'application/json','User-Agent':'DiscordBot (https://discord.com/developers/applications/'+APP_ID+', 1.0)'};
 async function discord(path,body){const response=await fetch('https://discord.com/api/v10/'+path,{method:'POST',headers,body:JSON.stringify(body)});let data={};try{data=await response.json()}catch{}
 if(!response.ok)return {ok:false,status:response.status,code:typeof data.code==='number'?data.code:null};return {ok:true,data}}
 try{
 const channel=await discord('users/@me/channels',{recipient_id:input.recipientId});if(!channel.ok)return json({error:'discord_rejected',discordStatus:channel.status,discordCode:channel.code},channel.status===429?429:502);
 if(!/^\d{15,22}$/.test(channel.data.id||''))return json({error:'invalid_discord_response'},502);
 const message=await discord('channels/'+channel.data.id+'/messages',{content:input.content,allowed_mentions:{parse:[]},nonce:input.nonce,enforce_nonce:true});if(!message.ok)return json({error:'discord_rejected',discordStatus:message.status,discordCode:message.code},message.status===429?429:502);
 if(!/^\d{15,22}$/.test(message.data.id||''))return json({error:'invalid_discord_response'},502);
 return json({channelId:channel.data.id,messageId:message.data.id});
 }catch{return json({error:'delivery_unconfirmed'},502)}
}};
