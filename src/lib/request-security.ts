import { AppError } from './service.ts';

export async function readJsonRequest(req: Request) {
  let validOrigin = false;
  try {
    const origin = new URL(req.headers.get('origin') || '');
    const expected = process.env.APP_ORIGIN;
    validOrigin =
      ['http:', 'https:'].includes(origin.protocol) &&
      origin.origin === req.headers.get('origin') &&
      (expected
        ? origin.origin === new URL(expected).origin
        : origin.host === req.headers.get('host'));
  } catch {
    /* Reject missing, opaque, or malformed origins. */
  }
  if (!validOrigin || req.headers.get('sec-fetch-site') === 'cross-site')
    throw new AppError('Request origin is not allowed.', 403);
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
    throw new AppError('Send a JSON request.', 415);
  const reader = req.body?.getReader();
  if (!reader) throw new AppError('Invalid request.');
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 20000) {
        await reader.cancel();
        throw new AppError('Request is too large.', 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let data;
  try {
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new AppError('Invalid JSON.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data))
    throw new AppError('Invalid request.');
  return data as Record<string, any>;
}
