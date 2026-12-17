const DRIVE_FOLDER_PROPERTY = "ILLUSTRATION_UPLOAD_FOLDER_ID";

interface AttachmentInput {
  name?: unknown;
  type?: unknown;
  base64?: unknown;
}

interface StoredAttachment {
  name: string;
  type: string;
  bytes: number[];
}

function attachmentInput(file: unknown): AttachmentInput {
  return file as AttachmentInput;
}

function parseAttachments_(input: unknown): StoredAttachment[] {
  if (!Array.isArray(input) || input.length > MAX_FILES) {
    throw new Error("添付は最大10ファイル、合計10 MBまでです。");
  }
  let encodedLength = 0;
  input.forEach((file) => {
    const record = attachmentInput(file);
    if (!file || typeof record.base64 !== "string") throw new Error("添付ファイルの形式が無効です。");
    encodedLength += record.base64.length;
  });
  if (encodedLength > 4 * Math.ceil(MAX_UPLOAD_BYTES / 3) + 4 * MAX_FILES) {
    throw new Error("添付は合計10 MBまでです。");
  }
  let totalBytes = 0;
  return input.map((file) => {
    const record = attachmentInput(file);
    if (typeof record.name !== "string" || !record.name.trim() || record.name.length > 255
      || /[\u0000-\u001f]/.test(record.name) || typeof record.base64 !== "string"
      || !/^[A-Za-z0-9+/]*={0,2}$/.test(record.base64) || record.base64.length % 4 !== 0) {
      throw new Error("添付ファイルの名前または形式が無効です。");
    }
    const bytes = record.base64 ? Utilities.base64Decode(record.base64) : [];
    totalBytes += bytes.length;
    if (totalBytes > MAX_UPLOAD_BYTES) throw new Error("添付は合計10 MBまでです。");
    const type = typeof record.type === "string" && /^[\w.+-]+\/[\w.+-]+$/.test(record.type)
      ? record.type
      : "application/octet-stream";
    return { name: record.name, type, bytes };
  });
}

function fileDescriptors_(files: readonly StoredAttachment[]): { name: string; type: string; hash: string }[] {
  return files.map((file) => {
    const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, file.bytes);
    return { name: file.name, type: file.type, hash: Utilities.base64EncodeWebSafe(digest) };
  });
}

function reserveDriveFileIds_(count: number): string[] {
  if (!count) return [];
  const result = Drive.Files.generateIds({ space: "drive", count });
  if (!Array.isArray(result.ids) || result.ids.length !== count) throw new Error("添付の保存準備に失敗しました。");
  return result.ids;
}

function illustrationFilename_(credit: string, originalName: string, index: number): string {
  const base = credit.replace(/[\\/:*?"<>|\u007f]/g, "_");
  const extension = originalName.match(/[^.]([.][a-z0-9]{1,20})$/i);
  return `${base}_${index + 1}${extension ? extension[1] : ""}`;
}

function saveIllustrationFiles_(ids: readonly string[], files: readonly StoredAttachment[], credit: string): string[] {
  if (!files.length) return [];
  const parent = illustrationFolder_();
  return files.map((file, index) => {
    const id = ids[index] as string;
    const name = illustrationFilename_(credit, file.name, index);
    let saved: { id: string; webViewLink?: string };
    try {
      const blob = Utilities.newBlob(file.bytes, file.type, name);
      saved = Drive.Files.create({ id, name, parents: [parent] }, blob, { fields: "id,webViewLink" });
    } catch {
      try {
        saved = Drive.Files.get(id, { fields: "id,webViewLink" });
      } catch {
        console.error("Illustration attachment upload failed");
        throw new Error("添付ファイルを保存できませんでした。時間をおいて再試行してください。");
      }
    }
    return saved.webViewLink || `https://drive.google.com/open?id=${encodeURIComponent(saved.id)}`;
  });
}

function illustrationFolder_(): string {
  const existing = props_().getProperty(DRIVE_FOLDER_PROPERTY);
  if (existing) return existing;
  const folder = Drive.Files.create({ name: `${TITLE} 添付ファイル`, mimeType: "application/vnd.google-apps.folder" });
  props_().setProperty(DRIVE_FOLDER_PROPERTY, folder.id);
  return folder.id;
}
