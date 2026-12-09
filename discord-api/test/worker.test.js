import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../src/worker.js';

test('health is available without credentials', async () => {
  const response = await worker.fetch(new Request('https://worker.example/health'), {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
});

test('DM requests require a valid signature', async () => {
  const response = await worker.fetch(
    new Request('https://worker.example/dm', { method: 'POST', body: '{}' }),
    { DISCORD_BOT_TOKEN: 'test', RELAY_SECRET: 'test' },
  );
  assert.equal(response.status, 401);
});
