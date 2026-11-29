import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchWithTimeout } from '../src/lib/client-api.ts';

test('stalled requests abort and return a useful retry message', async () => {
  const originalFetch = globalThis.fetch;
  let aborted = false;
  try {
    globalThis.fetch = async (_url, options) =>
      new Promise((_resolve, reject) => {
        options!.signal!.addEventListener(
          'abort',
          () => {
            aborted = true;
            reject(new DOMException('Aborted', 'AbortError'));
          },
          { once: true },
        );
      });
    await assert.rejects(fetchWithTimeout('/api/test', {}, 5), /took too long.*try again/i);
    assert.equal(aborted, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('completed requests preserve their response and do not turn network failures into timeouts', async () => {
  const originalFetch = globalThis.fetch;
  try {
    const response = Response.json({ saved: true });
    globalThis.fetch = async () => response;
    assert.equal(await fetchWithTimeout('/api/test', {}, 100), response);
    globalThis.fetch = async () => {
      throw new Error('Network offline');
    };
    await assert.rejects(fetchWithTimeout('/api/test', {}, 100), /Network offline/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
