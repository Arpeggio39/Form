function mailReceipt_(ledger: Sheet, index: number): string {
  const row = ledger.getRange(index, 1, 1, 9).getValues()[0] as unknown[];
  const email = row[5];
  if (!email) return "対象外";
  if (row[6] !== "未送信") return String(row[6] || "要確認");
  ledger.getRange(index, 7).setValue("送信中");
  SpreadsheetApp.flush();
  try {
    MailApp.sendEmail({
      to: String(email),
      subject: `${TITLE} 受付番号 ${String(row[2])}`,
      body: `HPイラスト募集への送信を受け付けました。\n\n受付番号：${String(row[2])}`,
    });
    ledger.getRange(index, 7, 1, 2).setValues([["送信済み", new Date()]]);
    SpreadsheetApp.flush();
    return "送信済み";
  } catch (error) {
    const thrown = error as { message?: unknown };
    ledger.getRange(index, 7).setValue("送信失敗・要確認");
    ledger.getRange(index, 9).setValue(String(thrown.message || error).slice(0, 500));
    SpreadsheetApp.flush();
    return "送信失敗・要確認";
  }
}

function notifyReceipt_(ledger: Sheet, index: number): { dmStatus: string; mailStatus: string } {
  const row = ledger.getRange(index, 1, 1, 14).getValues()[0] as unknown[];
  const mailStatus = mailReceipt_(ledger, index);
  const dmStatus = sendReceiptDm_(ledger, index, row);
  return { dmStatus, mailStatus };
}

function sendReceiptDm_(ledger: Sheet, index: number, row: unknown[]): string {
  const status = String(row[9] || "");
  if (!status) return "旧受付";
  if (status === "DM送信済み") return "送信済み";
  if (status === "DM送信不可" || status === "メールへ切替") return "送信不可";
  if (status !== "未送信") return "要確認";

  ledger.getRange(index, 10).setValue("DM送信中");
  SpreadsheetApp.flush();
  try {
    const content = `${TITLE}\n\n送信を受け付けました。\n受付番号：${String(row[2])}`;
    const delivered = relayDm_(String(row[1]), content, hash_(String(row[0])).slice(0, 25));
    ledger.getRange(index, 10, 1, 5).setValues([
      ["DM送信済み", new Date(), `'${delivered.channelId}`, `'${delivered.messageId}`, ""],
    ]);
    SpreadsheetApp.flush();
    return "送信済み";
  } catch (error) {
    const thrown = error as { message?: unknown };
    const message = String(thrown.message || error);
    const safe = /^DM relay HTTP \d+( \/ Discord \d+)?( \/ code \d+)?$/.test(message)
      ? message
      : "DM通知の通信または設定のエラー";
    ledger.getRange(index, 10).setValue("DM送信不可");
    ledger.getRange(index, 14).setValue(safe);
    SpreadsheetApp.flush();
    return "送信不可";
  }
}

function relayDm_(recipientId: string, content: string, nonce: string): { channelId: string; messageId: string } {
  const url = config_("DM_RELAY_URL");
  if (!/^https:\/\/[a-z0-9.-]+\.workers\.dev\/dm$/.test(url)) throw new Error("DM通知URLの設定が無効です。");
  const raw = JSON.stringify({ recipientId, content, nonce }).replace(/[\u0080-\uffff]/g, (character) => {
    return `\\u${`0000${character.charCodeAt(0).toString(16)}`.slice(-4)}`;
  });
  const timestamp = String(Date.now());
  const signature = Utilities.computeHmacSha256Signature(`${timestamp}\n${raw}`, config_("DM_RELAY_SECRET")).map((byte) => {
    return (`0${((byte + 256) % 256).toString(16)}`).slice(-2);
  }).join("");
  const response = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: { "X-Arpeggio-Timestamp": timestamp, "X-Arpeggio-Signature": signature },
    payload: raw,
    muteHttpExceptions: true,
  });
  let result: { discordStatus?: unknown; discordCode?: unknown; channelId?: string; messageId?: string } = {};
  try {
    result = JSON.parse(response.getContentText()) as typeof result;
  } catch {
    // A non-JSON relay body still reports the HTTP status below.
  }
  if (response.getResponseCode() !== 200) {
    throw new Error(`DM relay HTTP ${response.getResponseCode()}${typeof result.discordStatus === "number" ? ` / Discord ${result.discordStatus}` : ""}${typeof result.discordCode === "number" ? ` / code ${result.discordCode}` : ""}`);
  }
  if (!/^\d{15,22}$/.test(result.channelId || "") || !/^\d{15,22}$/.test(result.messageId || "")) {
    throw new Error("DM通知の応答が無効です。");
  }
  return { channelId: result.channelId || "", messageId: result.messageId || "" };
}
