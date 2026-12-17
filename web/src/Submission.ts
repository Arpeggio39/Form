const ILLUSTRATION_SHEET = "HPイラスト応募";
const ILLUSTRATION_LEDGER = "_HPイラスト送信管理";

interface SavedEntry {
  timestamp: string;
  userId: string;
  username: string;
  displayName: string;
  credit: string;
  receipt: string;
  id: string;
  attachments: { name: string; type: string; hash: string }[];
  fileIds: string[];
}

interface IntakeSheets {
  sheet: Sheet;
  ledger: Sheet;
}

function submitEntry(
  token: string,
  csrf: string,
  id: string,
  data: { credit?: unknown; attachments?: unknown } | null,
): { receipt: string; duplicate: boolean; dmStatus: string; mailStatus: string } {
  const session = auth_(token, csrf);
  if (!/^[a-f0-9]{64}$/.test(id || "")) throw new Error("送信IDが無効です。");
  return locked_(() => {
    const spreadsheet = SpreadsheetApp.openById(config_("SPREADSHEET_ID"));
    const intake = illustrationSheets_(spreadsheet);
    const found = findEntry_(intake.ledger, "A:A", id);
    if (found) {
      const record = intake.ledger.getRange(found.getRow(), 1, 1, 5).getValues()[0] as unknown[];
      if (record[1] !== session.user.id) throw new Error("送信情報が無効です。");
      if (record[3] !== "完了") {
        const saved = JSON.parse(record[4] as string) as SavedEntry;
        const attachments = parseAttachments_(data && data.attachments);
        if (JSON.stringify(fileDescriptors_(attachments)) !== JSON.stringify(saved.attachments)) {
          throw new Error("送信を再試行するには、最初と同じファイルを選択してください。");
        }
        finishEntry_(intake, found.getRow(), saved, attachments);
      }
      return Object.assign({ receipt: String(record[2]), duplicate: true }, notifyReceipt_(intake.ledger, found.getRow()));
    }

    const ticket = read_(`ticket:${hash_(id)}`) as { uid?: string; session?: string } | null;
    if (!ticket || ticket.uid !== session.user.id || ticket.session !== hash_(token)) {
      throw new Error("フォームの有効期限が切れました。再ログインしてください。");
    }
    const submitted = data as { credit?: unknown; attachments?: unknown };
    const credit = credit_(submitted && submitted.credit);
    const attachments = parseAttachments_(submitted.attachments);
    const saved: SavedEntry = {
      timestamp: new Date().toISOString(),
      userId: session.user.id,
      username: session.user.username,
      displayName: session.user.displayName,
      credit,
      receipt: nextReceipt_(),
      id,
      attachments: fileDescriptors_(attachments),
      fileIds: reserveDriveFileIds_(attachments.length),
    };
    intake.ledger.appendRow([
      id, saved.userId, `'${saved.receipt}`, "保存中", JSON.stringify(saved),
      cell_(session.user.email), "未送信", "", "", "未送信",
    ]);
    SpreadsheetApp.flush();
    const index = intake.ledger.getLastRow();
    finishEntry_(intake, index, saved, attachments);
    return Object.assign({ receipt: saved.receipt, duplicate: false }, notifyReceipt_(intake.ledger, index));
  });
}

function finishEntry_(intake: IntakeSheets, index: number, saved: SavedEntry, attachments: readonly StoredAttachment[]): void {
  if (!findEntry_(intake.sheet, "H:H", saved.id)) {
    const urls = saveIllustrationFiles_(saved.fileIds, attachments, saved.credit);
    intake.sheet.appendRow([
      new Date(saved.timestamp), saved.userId, cell_(saved.username), cell_(saved.displayName),
      cell_(saved.credit), urls.join("\n"), `'${saved.receipt}`, saved.id,
    ]);
    SpreadsheetApp.flush();
  }
  intake.ledger.getRange(index, 4).setValue("完了");
  SpreadsheetApp.flush();
}

function illustrationSheets_(spreadsheet: Spreadsheet): IntakeSheets {
  const sheet = spreadsheet.getSheetByName(ILLUSTRATION_SHEET) || spreadsheet.insertSheet(ILLUSTRATION_SHEET);
  if (!sheet.getLastRow()) {
    sheet.getRange("B:H").setNumberFormat("@");
    sheet.getRange("A:A").setNumberFormat("yyyy/mm/dd hh:mm:ss");
    sheet.appendRow(["受付日時", "DiscordユーザーID", "Discordユーザー名", "Discord表示名", "クレジット", "添付ファイル", "受付番号", "送信識別ID"]);
    sheet.setFrozenRows(1);
  }
  const ledger = spreadsheet.getSheetByName(ILLUSTRATION_LEDGER) || spreadsheet.insertSheet(ILLUSTRATION_LEDGER);
  if (!ledger.getLastRow()) {
    ledger.getRange("A:G").setNumberFormat("@");
    ledger.getRange("I:J").setNumberFormat("@");
    ledger.getRange("L:N").setNumberFormat("@");
    ledger.appendRow(["送信識別ID", "Discord ID", "受付番号", "保存状態", "保存データ", "メール", "メール状態", "メール送信日時", "メール詳細", "DM状態", "DM送信日時", "DMチャンネルID", "DMメッセージID", "DM詳細"]);
    ledger.hideSheet();
  }
  return { sheet, ledger };
}

function findEntry_(sheet: Sheet, column: string, id: string): { getRow(): number } | null {
  return sheet.getRange(column).createTextFinder(id).matchEntireCell(true).findNext();
}

function credit_(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.length > 200 || /[\u0000-\u001f]/.test(value)) {
    throw new Error("クレジットを200文字以内で入力してください。");
  }
  return value.trim();
}

function cell_(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function nextReceipt_(): string {
  const last = Number(config_("LAST_RECEIPT"));
  if (!Number.isSafeInteger(last) || last < 0 || last === Number.MAX_SAFE_INTEGER) {
    throw new Error("受付番号の設定が無効です。");
  }
  props_().setProperty("LAST_RECEIPT", String(last + 1));
  return Utilities.formatString("%02d", last + 1);
}
