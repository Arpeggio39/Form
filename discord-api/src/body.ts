const MAX_BODY_BYTES = 8192;

export type BodyResult =
  | { ok: true; raw: string }
  | { ok: false; status: 400 | 413; error: "bad_request" | "too_large" };

export async function readRawBody(request: Request): Promise<BodyResult> {
  if (Number(request.headers.get("Content-Length") || 0) > MAX_BODY_BYTES) {
    return { ok: false, status: 413, error: "too_large" };
  }
  try {
    const reader = request.body?.getReader();
    if (!reader) return { ok: false, status: 400, error: "bad_request" };
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      size += item.value.length;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        return { ok: false, status: 413, error: "too_large" };
      }
      chunks.push(item.value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    return { ok: true, raw: new TextDecoder().decode(bytes) };
  } catch {
    return { ok: false, status: 400, error: "bad_request" };
  }
}
