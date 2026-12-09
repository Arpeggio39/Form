function beginLogin(challenge){
 if(!/^[A-Za-z0-9_-]{43}$/.test(challenge||''))throw new Error('ブラウザの確認に失敗しました。');
 const state=random_();const redirect=config_('WEB_APP_URL');
 write_('oauth:'+hash_(state),{challenge:challenge,expires:Date.now()+600000,status:'waiting'},600);
 return {state:state,url:'https://discord.com/oauth2/authorize?client_id='+encodeURIComponent(config_('DISCORD_CLIENT_ID'))+'&response_type=code&scope=identify%20email&redirect_uri='+encodeURIComponent(redirect)+'&state='+encodeURIComponent(state)+'&prompt=consent'};
}
function callback_(p){
 if(!/^[a-f0-9]{64}$/.test(p.state||''))throw new Error('state');
 const key='oauth:'+hash_(p.state);
 const pending=locked_(function(){const a=read_(key);if(!a||a.status!=='waiting'||a.expires<Date.now())throw new Error('state');a.status='processing';write_(key,a,600);return a;});
 if(p.error){cache_().remove(key);throw new Error('denied');}
 if(p.iss&&p.iss!=='https://discord.com')throw new Error('issuer');
 const r=UrlFetchApp.fetch('https://discord.com/api/oauth2/token',{method:'post',payload:{client_id:config_('DISCORD_CLIENT_ID'),client_secret:config_('DISCORD_CLIENT_SECRET'),grant_type:'authorization_code',code:p.code,redirect_uri:config_('WEB_APP_URL')},muteHttpExceptions:true});
 if(r.getResponseCode()!==200)throw new Error('token exchange');
 const token=JSON.parse(r.getContentText());
 try{
 if(!['identify','email'].every(x=>(token.scope||'').split(' ').includes(x)))throw new Error('scope');
 const u=UrlFetchApp.fetch('https://discord.com/api/v10/users/@me',{headers:{Authorization:'Bearer '+token.access_token},muteHttpExceptions:true});
 if(u.getResponseCode()!==200)throw new Error('identity');
 const user=JSON.parse(u.getContentText());if(!/^\d{15,22}$/.test(user.id||''))throw new Error('id');
 if(user.verified!==true||typeof user.email!=='string'||!/^.+@.+\..+$/.test(user.email)) {pending.status='failed';write_(key,pending,600);throw new Error('verified email');} pending.user={id:user.id,username:user.username,displayName:user.global_name||user.username,email:user.email};pending.status='ready';write_(key,pending,600);
 }finally{try{UrlFetchApp.fetch('https://discord.com/api/oauth2/token/revoke',{method:'post',payload:{client_id:config_('DISCORD_CLIENT_ID'),client_secret:config_('DISCORD_CLIENT_SECRET'),token:token.access_token,token_type_hint:'access_token'},muteHttpExceptions:true});}catch(ignore){}}
}
function finishLogin(state,verifier){return locked_(function(){
 if(!/^[a-f0-9]{64}$/.test(state||'')||!/^[a-f0-9]{64}$/.test(verifier||''))throw new Error('ログイン情報が無効です。');
 const key='oauth:'+hash_(state),a=read_(key);if(!a||a.expires<Date.now())throw new Error('ログインの有効期限が切れました。');
 if(hash_(verifier)!==a.challenge)throw new Error('ログインを開始したブラウザで操作してください。');
 if(a.status==='failed')throw new Error('Discordでメールアドレスを認証してから、ログインしてください。');if(a.status!=='ready')return {pending:true};
 cache_().remove(key);const session=random_(),csrf=random_();write_('session:'+hash_(session),{user:a.user,csrf:csrf,expires:Date.now()+7200000},7200);
 return {session:session,csrf:csrf,user:{id:a.user.id,username:a.user.username,displayName:a.user.displayName}};
});}
function auth_(token,csrf){if(!/^[a-f0-9]{64}$/.test(token||''))throw new Error('Discordログインが必要です。');const s=read_('session:'+hash_(token));if(!s||s.expires<Date.now()||s.csrf!==csrf)throw new Error('ログインの有効期限が切れました。再ログインしてください。');return s;}
function getSubmission(token,csrf){const s=auth_(token,csrf);const id=random_();write_('ticket:'+hash_(id),{uid:s.user.id,session:hash_(token)},7200);return {id:id};}
function logout(token,csrf){auth_(token,csrf);cache_().remove('session:'+hash_(token));return true;}
