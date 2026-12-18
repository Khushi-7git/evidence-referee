import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGnaniTtsPayload,
  GnaniSerialQueue,
  parseGnaniSttJson,
  runWithGnaniRetries,
} from './gnani.ts';

test('buildGnaniTtsPayload matches exact timbre-v3.0 Shivani en-IN 24kHz WAV spec', () => {
  const payload = buildGnaniTtsPayload('  Walk me through your last invoice issue.  ');
  assert.deepEqual(payload, {
    text: 'Walk me through your last invoice issue.',
    model: 'timbre-v3.0',
    voice: 'Shivani',
    language: 'en-IN',
    audio_config: {
      sample_rate: 24000,
      encoding: 'linear_pcm',
      container: 'wav',
      num_channels: 1,
      sample_width: 2,
    },
  });
});

test('parseGnaniSttJson reads transcript and truncated flag cleanly', () => {
  assert.deepEqual(parseGnaniSttJson({ transcript: ' Hello ji ', truncated: true }), {
    transcript: 'Hello ji',
    truncated: true,
  });
  assert.deepEqual(parseGnaniSttJson({ transcript: 'Exact words' }), {
    transcript: 'Exact words',
    truncated: false,
  });
});

test('GnaniSerialQueue runs strictly one request at a time in FIFO order', async () => {
  const queue = new GnaniSerialQueue();
  let active = 0;
  let maxActive = 0;
  const order: number[] = [];

  const task = (id: number) =>
    queue.enqueue(async () => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 15));
      order.push(id);
      active--;
      return id;
    });

  const results = await Promise.all([task(1), task(2), task(3)]);
  assert.equal(maxActive, 1);
  assert.deepEqual(order, [1, 2, 3]);
  assert.deepEqual(results, [1, 2, 3]);
});

test('runWithGnaniRetries retries twice on 429 or 503 with delay', async () => {
  let calls = 0;
  const slept: number[] = [];
  const res = await runWithGnaniRetries(
    async () => {
      calls++;
      if (calls === 1) return { status: 429, ok: false };
      if (calls === 2) return { status: 503, ok: false };
      return { status: 200, ok: true, data: 'ok' };
    },
    {
      retryDelaysMs: [10, 20],
      sleepFn: async (ms) => {
        slept.push(ms);
      },
    },
  );
  assert.equal(calls, 3);
  assert.deepEqual(slept, [10, 20]);
  assert.equal(res.ok, true);
  assert.equal(res.data, 'ok');
});

test('runWithGnaniRetries stops immediately on 403 and switches to text without raw error', async () => {
  let calls = 0;
  const res = await runWithGnaniRetries(
    async () => {
      calls++;
      return { status: 403, ok: false };
    },
    {
      retryDelaysMs: [10, 20],
      sleepFn: async () => {},
    },
  );
  assert.equal(calls, 1);
  assert.equal(res.ok, false);
  assert.equal(res.switchToText, true);
  assert.doesNotMatch(res.userMessage ?? '', /403|key|api_key|forbidden/i);
});
