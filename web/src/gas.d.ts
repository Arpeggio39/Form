declare var TITLE: string;
declare var MAX_FILES: number;
declare var MAX_UPLOAD_BYTES: number;

interface ScriptProperties {
  getProperty(key: string): string | null;
  setProperty(key: string, value: string): ScriptProperties;
}

interface ScriptLock {
  waitLock(timeoutInMillis: number): void;
  releaseLock(): void;
}

interface ScriptCache {
  get(key: string): string | null;
  put(key: string, value: string, expirationInSeconds: number): void;
  remove(key: string): void;
}

interface SheetRange {
  getValues(): unknown[][];
  setValue(value: unknown): void;
  setValues(values: unknown[][]): void;
  setNumberFormat(format: string): SheetRange;
  createTextFinder(findText: string): TextFinder;
}

interface TextFinder {
  matchEntireCell(match: boolean): TextFinder;
  findNext(): { getRow(): number } | null;
}

interface Sheet {
  getLastRow(): number;
  getRange(row: number, column: number): SheetRange;
  getRange(row: number, column: number, numRows: number): SheetRange;
  getRange(row: number, column: number, numRows: number, numColumns: number): SheetRange;
  getRange(a1Notation: string): SheetRange;
  appendRow(row: unknown[]): void;
  setFrozenRows(rows: number): void;
  hideSheet(): void;
}

interface Spreadsheet {
  getSheetByName(name: string): Sheet | null;
  insertSheet(name: string): Sheet;
}

interface HtmlOutput {
  setTitle(title: string): HtmlOutput;
  addMetaTag(name: string, content: string): HtmlOutput;
  getContent(): string;
}

interface HtmlTemplate {
  evaluate(): HtmlOutput;
}

interface HttpResponse {
  getResponseCode(): number;
  getContentText(): string;
}

interface BlobSource {
  name?: string;
}

declare const PropertiesService: {
  getScriptProperties(): ScriptProperties;
};

declare const LockService: {
  getScriptLock(): ScriptLock;
};

declare const CacheService: {
  getScriptCache(): ScriptCache;
};

declare const HtmlService: {
  createHtmlOutputFromFile(filename: string): HtmlOutput;
  createTemplateFromFile(filename: string): HtmlTemplate;
  createHtmlOutput(html: string): HtmlOutput;
};

declare const ScriptApp: {
  getService(): { getUrl(): string | null };
};

declare const MailApp: {
  sendEmail(message: { to: string; subject: string; body: string }): void;
};

declare const SpreadsheetApp: {
  openById(id: string): Spreadsheet;
  flush(): void;
};

declare const UrlFetchApp: {
  fetch(url: string, params?: {
    method?: string;
    contentType?: string;
    headers?: Record<string, string>;
    payload?: string | object;
    muteHttpExceptions?: boolean;
  }): HttpResponse;
};

declare namespace Utilities {
  const DigestAlgorithm: { SHA_256: string };
  function computeDigest(algorithm: string, value: string | number[]): number[];
  function base64EncodeWebSafe(data: number[] | string): string;
  function base64Decode(data: string): number[];
  function computeHmacSha256Signature(value: string, key: string): number[];
  function getUuid(): string;
  function newBlob(data: number[], contentType: string, name: string): BlobSource;
  function formatString(template: string, ...values: number[]): string;
}

declare const Drive: {
  Files: {
    generateIds(resource: { space: string; count: number }): { ids?: string[] };
    create(
      resource: { id?: string; name: string; parents?: string[]; mimeType?: string },
      mediaData?: BlobSource,
      optionalArgs?: { fields: string },
    ): { id: string; webViewLink?: string };
    get(fileId: string, optionalArgs: { fields: string }): { id: string; webViewLink?: string };
  };
};

declare const console: {
  error(message: string): void;
};
