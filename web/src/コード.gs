const TITLE = 'HPイラスト募集';
const MAX_FILES = 10;
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

function props_(){return PropertiesService.getScriptProperties();}
function hash_(s){return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,s)).replace(/=+$/,'');}
function random_(){return Utilities.computeHmacSha256Signature(Utilities.getUuid()+Utilities.getUuid(),config_('DISCORD_CLIENT_SECRET')).map(function(b){return ('0'+((b+256)%256).toString(16)).slice(-2);}).join('');}
function locked_(fn){const l=LockService.getScriptLock();l.waitLock(30000);try{return fn();}finally{l.releaseLock();}}
function config_(key){const v=props_().getProperty(key);if(!v)throw new Error('管理者による設定が完了していません。');return v;}
function cache_(){return CacheService.getScriptCache();}
function read_(k){const v=cache_().get(k);return v?JSON.parse(v):null;}
function write_(k,v,ttl){cache_().put(k,JSON.stringify(v),ttl);}
function doGet(e) {
  const params = (e && e.parameter) || {};
  if (params.view === 'privacy') {
    return HtmlService.createHtmlOutputFromFile('Privacy').setTitle('個人情報の取り扱い')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  }
  let html = HtmlService.createHtmlOutputFromFile('Form').getContent();
  if (params.code || params.error) {
    try {
      callback_(params);
      html = html.replace("const RETURN_STATE = '';", "const RETURN_STATE = " + JSON.stringify(params.state) + ";");
    } catch (err) {
      html = html.replace("const RETURN_ERROR = '';", "const RETURN_ERROR = '認証できませんでした。もう一度ログインしてください。';");
    }
  }
  return HtmlService.createHtmlOutput(html).setTitle(TITLE)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
