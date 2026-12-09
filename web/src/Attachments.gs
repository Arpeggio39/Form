const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const DRIVE_FOLDER_PROPERTY = 'ILLUSTRATION_UPLOAD_FOLDER_ID';

function parseAttachments_(input) {
  if (!Array.isArray(input) || input.length > MAX_FILES) {
    throw new Error('添付は最大10ファイル、合計10 MBまでです。');
  }
  let encodedLength = 0;
  input.forEach(function (file) {
    if (!file || typeof file.base64 !== 'string') throw new Error('添付ファイルの形式が無効です。');
    encodedLength += file.base64.length;
  });
  if (encodedLength > 4 * Math.ceil(MAX_UPLOAD_BYTES / 3) + 4 * MAX_FILES) {
    throw new Error('添付は合計10 MBまでです。');
  }
  let totalBytes = 0;
  return input.map(function (file) {
    if (typeof file.name !== 'string' || !file.name.trim() || file.name.length > 255 ||
        /[\u0000-\u001f]/.test(file.name) || !/^[A-Za-z0-9+/]*={0,2}$/.test(file.base64) ||
        file.base64.length % 4 !== 0) {
      throw new Error('添付ファイルの名前または形式が無効です。');
    }
    const bytes = file.base64 ? Utilities.base64Decode(file.base64) : [];
    totalBytes += bytes.length;
    if (totalBytes > MAX_UPLOAD_BYTES) throw new Error('添付は合計10 MBまでです。');
    const type = typeof file.type === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(file.type)
      ? file.type : 'application/octet-stream';
    return {name: file.name, type, bytes};
  });
}

function fileDescriptors_(files) {
  return files.map(function (file) {
    const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, file.bytes);
    return {name: file.name, type: file.type, hash: Utilities.base64EncodeWebSafe(digest)};
  });
}

function reserveDriveFileIds_(count) {
  if (!count) return [];
  const result = driveRequest_(DRIVE_API + '/files/generateIds?space=drive&count=' + count, {});
  if (!Array.isArray(result.ids) || result.ids.length !== count) throw new Error('添付の保存準備に失敗しました。');
  return result.ids;
}

function saveIllustrationFiles_(ids, files) {
  if (!files.length) return [];
  const parent = illustrationFolder_();
  return files.map(function (file, index) {
    const id = ids[index];
    const boundary = 'illustration_' + Utilities.getUuid().replace(/-/g, '');
    const metadata = JSON.stringify({id, name: file.name, parents: [parent]});
    const header = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
      metadata + '\r\n--' + boundary + '\r\nContent-Type: ' + file.type + '\r\n\r\n';
    const footer = '\r\n--' + boundary + '--\r\n';
    const payload = Utilities.newBlob(header).getBytes().concat(file.bytes, Utilities.newBlob(footer).getBytes());
    const result = driveRequest_(DRIVE_UPLOAD_API + '/files?uploadType=multipart&fields=id,webViewLink', {
      method: 'post', contentType: 'multipart/related; boundary=' + boundary, payload
    }, true) || driveRequest_(DRIVE_API + '/files/' + encodeURIComponent(id) + '?fields=id,webViewLink', {});
    return result.webViewLink || 'https://drive.google.com/open?id=' + encodeURIComponent(result.id);
  });
}

function illustrationFolder_() {
  const existing = props_().getProperty(DRIVE_FOLDER_PROPERTY);
  if (existing) return existing;
  const result = driveRequest_(DRIVE_API + '/files?fields=id', {
    method: 'post', contentType: 'application/json',
    payload: JSON.stringify({name: TITLE + ' 添付ファイル', mimeType: 'application/vnd.google-apps.folder'})
  });
  props_().setProperty(DRIVE_FOLDER_PROPERTY, result.id);
  return result.id;
}

function driveRequest_(url, options, allowConflict) {
  const response = UrlFetchApp.fetch(url, Object.assign({}, options, {
    headers: {Authorization: 'Bearer ' + ScriptApp.getOAuthToken()},
    muteHttpExceptions: true
  }));
  const status = response.getResponseCode();
  if (status === 409 && allowConflict) return null;
  if (status < 200 || status >= 300) {
    console.error('Illustration storage: Drive API HTTP ' + status);
    throw new Error('添付ファイルを保存できませんでした。主催者にお問い合わせください。');
  }
  return JSON.parse(response.getContentText());
}

function checkIllustrationStorage_() {
  locked_(function () {
    const id = illustrationFolder_();
    driveRequest_(DRIVE_API + '/files/' + encodeURIComponent(id) + '?fields=id', {});
  });
}
