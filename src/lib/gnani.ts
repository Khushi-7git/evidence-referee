/**
 * Gnani (Vachana TTS & Prisma STT) server integration primitives:
 * - Strictly serial server-side queue (one Gnani request at a time)
 * - 2 retries with delay on 429 or 503
 * - Clean fallback signal on 403 or other failures (never leaks raw errors or API key)
 */

export const GNANI_TTS_ENDPOINT = 'https://api.vachana.ai/api/v1/tts/inference';
export const GNANI_STT_ENDPOINT = 'https://api.vachana.ai/stt/v3';

export interface GnaniTtsRequestBody {
  text: string;
  model: 'timbre-v3.0';
  voice: 'Shivani';
  language: 'en-IN';
  audio_config: {
    sample_rate: 24000;
    encoding: 'linear_pcm';
    container: 'wav';
    num_channels: 1;
    sample_width: 2;
  };
}

export function buildGnaniTtsPayload(text: string): GnaniTtsRequestBody {
  return {
    text: text.trim().slice(0, 600),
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
  };
}

export function parseGnaniSttJson(payload: unknown): {
  transcript: string;
  truncated: boolean;
} {
  if (!payload || typeof payload !== 'object') {
    return { transcript: '', truncated: false };
  }
  const obj = payload as Record<string, unknown>;
  const rawTranscript = typeof obj.transcript === 'string' ? obj.transcript : '';
  return {
    transcript: rawTranscript.trim(),
    truncated: obj.truncated === true,
  };
}

export class GnaniSerialQueue {
  private tail: Promise<unknown> = Promise.resolve();

  enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.tail.then(() => task(), () => task());
    this.tail = run.catch(() => {});
    return run;
  }
}

export interface GnaniRequestResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  switchToText?: boolean;
  userMessage?: string;
}

const DEFAULT_RETRY_DELAYS_MS = [800, 1600];

export function isRetryableGnaniStatus(status: number): boolean {
  return status === 429 || status === 503;
}

export async function runWithGnaniRetries<T>(
  attemptFn: () => Promise<{ status: number; ok: boolean; data?: T }>,
  options?: {
    retryDelaysMs?: number[];
    sleepFn?: (ms: number) => Promise<void>;
  },
): Promise<GnaniRequestResult<T>> {
  const delays = options?.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  const sleep =
    options?.sleepFn ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));

  let lastStatus = 0;

  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      const result = await attemptFn();
      lastStatus = result.status;

      if (result.ok) {
        return {
          ok: true,
          status: result.status,
          data: result.data,
        };
      }

      if (isRetryableGnaniStatus(result.status) && attempt < delays.length) {
        await sleep(delays[attempt]);
        continue;
      }

      return {
        ok: false,
        status: result.status,
        switchToText: true,
        userMessage:
          result.status === 429 || result.status === 503
            ? 'Voice service is temporarily busy. Switching to the text box — your existing answers are safe.'
            : 'Voice service is unavailable right now. Please type your answer in the text box below.',
      };
    } catch {
      if (attempt < delays.length) {
        await sleep(delays[attempt]);
        continue;
      }
      return {
        ok: false,
        status: lastStatus || 502,
        switchToText: true,
        userMessage:
          'Voice service could not be reached. Please type your answer in the text box below.',
      };
    }
  }

  return {
    ok: false,
    status: lastStatus || 503,
    switchToText: true,
    userMessage: 'Voice service is unavailable right now. Please use the text box below.',
  };
}
