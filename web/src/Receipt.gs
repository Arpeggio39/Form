function mailReceipt_(ledger,index){
 const v=ledger.getRange(index,1,1,9).getValues()[0];if(!v[5])return '対象外';if(v[6]!=='未送信')return String(v[6]||'要確認');
 ledger.getRange(index,7).setValue('送信中');SpreadsheetApp.flush();
 try{ MailApp.sendEmail({to:String(v[5]),subject:TITLE+' 受付番号 '+String(v[2]),body: 'HPイラスト募集への送信を受け付けました。\n\n受付番号：'+String(v[2])});
 ledger.getRange(index,7,1,2).setValues([['送信済み',new Date()]]);SpreadsheetApp.flush();return '送信済み';
 }catch(e){ledger.getRange(index,7).setValue('送信失敗・要確認');ledger.getRange(index,9).setValue(String(e.message||e).slice(0,500));SpreadsheetApp.flush();return '送信失敗・要確認';}
}

function notifyReceipt_(ledger, index) {
  const row = ledger.getRange(index, 1, 1, 14).getValues()[0];
  const mailStatus = mailReceipt_(ledger, index);
  const dmStatus = sendReceiptDm_(ledger, index, row);
  return {dmStatus, mailStatus};
}

function sendReceiptDm_(ledger, index, row) {
  const status = String(row[9] || '');
  if (!status) return '旧受付';
  if (status === 'DM送信済み') return '送信済み';
  if (status === 'DM送信不可' || status === 'メールへ切替') return '送信不可';
  if (status !== '未送信') return '要確認';

  ledger.getRange(index, 10).setValue('DM送信中');
  SpreadsheetApp.flush();
  try {
    const content = TITLE + '\n\n送信を受け付けました。\n受付番号：' + String(row[2]);
    const delivered = relayDm_(String(row[1]), content, hash_(String(row[0])).slice(0, 25));
    ledger.getRange(index, 10, 1, 5).setValues([
      ['DM送信済み', new Date(), "'" + delivered.channelId, "'" + delivered.messageId, '']
    ]);
    SpreadsheetApp.flush();
    return '送信済み';
  } catch (error) {
    const message = String(error.message || error);
    const safe = /^DM relay HTTP \d+( \/ Discord \d+)?( \/ code \d+)?$/.test(message)
      ? message : 'DM通知の通信または設定のエラー';
    ledger.getRange(index, 10).setValue('DM送信不可');
    ledger.getRange(index, 14).setValue(safe);
    SpreadsheetApp.flush();
    return '送信不可';
  }
}

function relayDm_(recipientId,content,nonce){
 const url=config_('DM_RELAY_URL');if(!/^https:\/\/[a-z0-9.-]+\.workers\.dev\/dm$/.test(url))throw new Error('DM通知URLの設定が無効です。');
 const raw=JSON.stringify({recipientId:recipientId,content:content,nonce:nonce}).replace(/[\u0080-\uffff]/g,c=>'\\u'+('0000'+c.charCodeAt(0).toString(16)).slice(-4)),timestamp=String(Date.now());
 const signature=Utilities.computeHmacSha256Signature(timestamp+'\n'+raw,config_('DM_RELAY_SECRET')).map(b=>('0'+((b+256)%256).toString(16)).slice(-2)).join('');
 const r=UrlFetchApp.fetch(url,{method:'post',contentType:'application/json',headers:{'X-Arpeggio-Timestamp':timestamp,'X-Arpeggio-Signature':signature},payload:raw,muteHttpExceptions:true});let result={};try{result=JSON.parse(r.getContentText());}catch(ignore){}
 if(r.getResponseCode()!==200)throw new Error('DM relay HTTP '+r.getResponseCode()+(typeof result.discordStatus==='number'?' / Discord '+result.discordStatus:'')+(typeof result.discordCode==='number'?' / code '+result.discordCode:''));
 if(!/^\d{15,22}$/.test(result.channelId||'')||!/^\d{15,22}$/.test(result.messageId||''))throw new Error('DM通知の応答が無効です。');return result;
}
