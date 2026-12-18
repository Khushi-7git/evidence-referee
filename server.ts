import 'dotenv/config';
import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import fs from 'node:fs';
import multer from 'multer';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import {
  buildGnaniTtsPayload,
  GNANI_STT_ENDPOINT,
  GNANI_TTS_ENDPOINT,
  GnaniSerialQueue,
  parseGnaniSttJson,
  runWithGnaniRetries,
} from './src/lib/gnani.ts';
import { ensureInterviewLinkInEmailBody } from './src/lib/emailInvite.ts';
import {
  extractParticipantAnswersOnly,
  MAX_FIXED_QUESTIONS,
  MAX_TRANSCRIPT_LENGTH,
  type InterviewTurn,
} from './src/lib/interview.ts';
import {
  EMPTY_AI_USAGE,
  MAX_ANALYZE_TRANSCRIPT_CHARS,
  mergeAiUsage,
  splitTranscriptIntoChunks,
  verifyQuotesAgainstTranscript,
  type AiUsageStats,
  type RawGeminiFinding,
} from './src/lib/referee.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL_NAME = 'gemini-3.5-flash-lite';

function loadFirebaseProjectId(): string | null {
  try {
    const raw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    return typeof parsed.projectId === 'string' &&
      parsed.projectId.trim() &&
      parsed.projectId !== 'remixed-project-id'
      ? parsed.projectId.trim()
      : null;
  } catch {
    return null;
  }
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();

function getAdminAuth() {
  if (!FIREBASE_PROJECT_ID) return null;
  const adminApp = getApps().length
    ? getApp()
    : initializeApp({ projectId: FIREBASE_PROJECT_ID });
  return getAuth(adminApp);
}

async function verifyFounderBearerToken(req: Request): Promise<{ uid: string; emailVerified: boolean } | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;

  const adminAuth = getAdminAuth();
  if (!adminAuth) return null;

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.uid || decoded.email_verified !== true) {
      return null;
    }
    return { uid: decoded.uid, emailVerified: true };
  } catch {
    return null;
  }
}

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
      timeout: 25000,
    },
  });
}

function createAudioGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
      timeout: 30000,
    },
  });
}

const audioAi = createAudioGeminiClient();

function getGnaniApiKey(): string | null {
  const key = process.env.GNANI_API_KEY?.trim();
  if (!key || key === 'MY_GNANI_API_KEY') {
    return null;
  }
  return key;
}

const gnaniQueue = new GnaniSerialQueue();
const TTS_CACHE_DIR = path.join(os.tmpdir(), 'evidence-referee-gnani-tts');
try {
  fs.mkdirSync(TTS_CACHE_DIR, { recursive: true });
} catch {
  // Ignore temp dir init error; memory cache still works
}

interface CachedTtsEntry {
  textHash: string;
  wavBuffer: Buffer;
}

const ttsMemoryCache = new Map<string, CachedTtsEntry>();

interface RuntimeStudyMeta {
  ownerId: string;
  assumption: string;
  questions: string[];
  maxResponses: number;
  submissionCount: number;
}

const runtimeStudyRegistry = new Map<string, RuntimeStudyMeta>();
const submittedIdsRegistry = new Set<string>();

interface ProcessedSubmissionCache {
  status: 'Ready for review' | 'Failed';
  verified?: RawGeminiFinding[];
  rejected?: Array<RawGeminiFinding & { rejectionReason: string }>;
  usage?: AiUsageStats;
  error?: string;
}

const processedSubmissionCache = new Map<string, ProcessedSubmissionCache>();
const inFlightProcessing = new Map<string, Promise<ProcessedSubmissionCache>>();

function hashText(text: string): string {
  return crypto.createHash('sha256').update(text.trim()).digest('hex').slice(0, 16);
}

function sanitizeTokenParam(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const clean = raw.trim();
  return /^[a-zA-Z0-9_-]{8,64}$/.test(clean) ? clean : '';
}

function getTtsDiskPath(token: string, qIndex: number, textHash: string): string {
  const safeName = `${token}_q${qIndex}_${textHash}.wav`;
  return path.join(TTS_CACHE_DIR, safeName);
}

function readCachedTtsAudio(token: string, qIndex: number, expectedHash?: string): CachedTtsEntry | null {
  const key = `${token}:${qIndex}`;
  const mem = ttsMemoryCache.get(key);
  if (mem && (!expectedHash || mem.textHash === expectedHash)) {
    return mem;
  }

  if (expectedHash) {
    try {
      const filePath = getTtsDiskPath(token, qIndex, expectedHash);
      if (fs.existsSync(filePath)) {
        const buf = fs.readFileSync(filePath);
        const entry = { textHash: expectedHash, wavBuffer: buf };
        ttsMemoryCache.set(key, entry);
        return entry;
      }
    } catch {
      // Ignore cache disk read issues
    }
  } else {
    try {
      const prefix = `${token}_q${qIndex}_`;
      const files = fs.readdirSync(TTS_CACHE_DIR);
      const match = files.find((f) => f.startsWith(prefix) && f.endsWith('.wav'));
      if (match) {
        const buf = fs.readFileSync(path.join(TTS_CACHE_DIR, match));
        const extractedHash = match.slice(prefix.length, -4);
        const entry = { textHash: extractedHash, wavBuffer: buf };
        ttsMemoryCache.set(key, entry);
        return entry;
      }
    } catch {
      // Ignore cache disk read issues
    }
  }

  return null;
}

function writeCachedTtsAudio(token: string, qIndex: number, textHash: string, wavBuffer: Buffer) {
  const key = `${token}:${qIndex}`;
  ttsMemoryCache.set(key, { textHash, wavBuffer });
  try {
    const filePath = getTtsDiskPath(token, qIndex, textHash);
    fs.writeFileSync(filePath, wavBuffer);
  } catch {
    // Memory cache remains populated even if disk write fails
  }
}

async function synthesizeWithGnani(text: string): Promise<{
  ok: boolean;
  wavBuffer?: Buffer;
  switchToText?: boolean;
  userMessage?: string;
}> {
  const apiKey = getGnaniApiKey();
  if (!apiKey) {
    return {
      ok: false,
      switchToText: true,
      userMessage: 'Voice playback is unavailable. Read the question on screen.',
    };
  }

  const body = buildGnaniTtsPayload(text);

  const result = await gnaniQueue.enqueue(() =>
    runWithGnaniRetries<Buffer>(async () => {
      const resp = await fetch(GNANI_TTS_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key-ID': apiKey,
        },
        body: JSON.stringify(body),
      });

      if (!resp.ok) {
        return { status: resp.status, ok: false };
      }

      const arr = await resp.arrayBuffer();
      const buf = Buffer.from(arr);
      if (buf.byteLength < 44) {
        return { status: 502, ok: false };
      }
      return { status: resp.status, ok: true, data: buf };
    }),
  );

  if (!result.ok || !result.data) {
    return {
      ok: false,
      switchToText: true,
      userMessage: result.userMessage ?? 'Voice playback is unavailable. Please read the question below.',
    };
  }

  return { ok: true, wavBuffer: result.data };
}

function extractTokenUsage(interaction: {
  usage?: {
    total_input_tokens?: number;
    total_output_tokens?: number;
    total_tokens?: number;
  };
}): AiUsageStats {
  const inputTokens = Number(interaction.usage?.total_input_tokens ?? 0);
  const outputTokens = Number(interaction.usage?.total_output_tokens ?? 0);
  const fallbackTotal = inputTokens + outputTokens;
  const totalTokens = Number(interaction.usage?.total_tokens ?? fallbackTotal);
  return {
    calls: 1,
    inputTokens: Number.isFinite(inputTokens) && inputTokens > 0 ? Math.floor(inputTokens) : 0,
    outputTokens: Number.isFinite(outputTokens) && outputTokens > 0 ? Math.floor(outputTokens) : 0,
    totalTokens: Number.isFinite(totalTokens) && totalTokens > 0 ? Math.floor(totalTokens) : 0,
  };
}

function classifyServerGeminiError(err: unknown, fallbackMessage: string): {
  statusCode: number;
  code: 'RATE_LIMIT' | 'TIMEOUT' | 'API_KEY_ERROR' | 'API_ERROR';
  error: string;
  retryable: boolean;
} {
  const rawMessage = err instanceof Error ? err.message : fallbackMessage;
  const lower = rawMessage.toLowerCase();
  const rawStatus =
    typeof (err as { status?: unknown })?.status === 'number'
      ? (err as { status: number }).status
      : typeof (err as { statusCode?: unknown })?.statusCode === 'number'
        ? (err as { statusCode: number }).statusCode
        : 0;

  if (
    rawStatus === 429 ||
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    lower.includes('quota')
  ) {
    return {
      statusCode: 429,
      code: 'RATE_LIMIT',
      error: 'Gemini API rate limit reached (HTTP 429). Wait a few seconds and click Retry.',
      retryable: true,
    };
  }

  if (
    rawStatus === 504 ||
    (err instanceof Error && err.name === 'TimeoutError') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('deadline_exceeded')
  ) {
    return {
      statusCode: 504,
      code: 'TIMEOUT',
      error: 'Gemini API request timed out before finishing. Click Retry to try again.',
      retryable: true,
    };
  }

  if (
    rawStatus === 401 ||
    rawStatus === 403 ||
    lower.includes('permission_denied') ||
    lower.includes('api_key_invalid')
  ) {
    return {
      statusCode: 503,
      code: 'API_KEY_ERROR',
      error:
        'Server AI credentials were rejected or lack permission. Check Settings > Secrets and click Retry.',
      retryable: true,
    };
  }

  const statusCode = rawStatus >= 400 ? rawStatus : 502;
  return {
    statusCode,
    code: 'API_ERROR',
    error: 'Analysis could not complete cleanly right now. Please click Retry.',
    retryable: true,
  };
}

const ANALYSIS_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      description:
        'List of question-and-answer evidence items extracted from the interview transcript.',
      items: {
        type: 'object',
        properties: {
          question: {
            type: 'string',
            description: 'The interviewer question or prompt that preceded the interviewee answer.',
          },
          quote: {
            type: 'string',
            description:
              'EXACT word-for-word substring copied verbatim from the interviewee response in the transcript. Never paraphrase, edit punctuation, or use ellipses.',
          },
          tag: {
            type: 'string',
            enum: ['Strong', 'Weak', 'Discounted'],
            description:
              'Strong = concrete past behaviour, money spent, or real commitment; Weak = compliments, hypotheticals, or future promises; Discounted = answer to a leading, biased, or pitching question.',
          },
          reason: {
            type: 'string',
            description:
              'Concise 1-2 sentence explanation of why this quote belongs to that evidence tag relative to the assumption.',
          },
        },
        required: ['question', 'quote', 'tag', 'reason'],
      },
    },
  },
  required: ['findings'],
};

async function runParticipantAnswerAnalysis(input: {
  submissionId: string;
  assumption: string;
  participantName: string;
  transcript: string;
  qaTurns: InterviewTurn[];
  forceRetry?: boolean;
}): Promise<ProcessedSubmissionCache> {
  const cacheKey = `${input.submissionId}:${hashText(
    `${input.assumption.trim()}|${input.participantName.trim()}|${input.transcript}`,
  )}`;

  if (input.forceRetry) {
    processedSubmissionCache.delete(cacheKey);
  } else {
    const cached = processedSubmissionCache.get(cacheKey);
    if (cached && cached.status === 'Ready for review') {
      return cached;
    }
  }

  const existingPromise = inFlightProcessing.get(cacheKey);
  if (existingPromise) {
    return existingPromise;
  }

  const work = (async (): Promise<ProcessedSubmissionCache> => {
    const ai = createGeminiClient();
    if (!ai) {
      const fail: ProcessedSubmissionCache = {
        status: 'Failed',
        error: 'AI analysis service is unavailable on the server. Click Retry after checking server secrets.',
      };
      console.warn('[process-submission] missing GEMINI_API_KEY configuration');
      processedSubmissionCache.set(cacheKey, fail);
      return fail;
    }

    const participantAnswersOnly = extractParticipantAnswersOnly(
      input.transcript,
      input.qaTurns,
      input.participantName,
    );

    if (!participantAnswersOnly.trim()) {
      const fail: ProcessedSubmissionCache = {
        status: 'Failed',
        error: 'No participant answer text was found to tag.',
      };
      processedSubmissionCache.set(cacheKey, fail);
      return fail;
    }

    const systemInstruction = `You are Evidence Referee, a strict customer-discovery analyst trained on The Mom Test.
Your job is to inspect a customer interview and extract evidence items strictly from the PARTICIPANT'S answers (never quote the interviewer).

Language & Hinglish support:
- Interviews may be in English, Hindi, or code-mixed Hinglish (Romanized Hindi + English or Devanagari + English, e.g. "Last month humne ₹4,000 pay kiya", "bahut achha hai bhai, try karenge").
- Understand Hinglish nuances accurately: polite praise or vague "dekh lenge / try karenge / achha lag raha hai" is "Weak", whereas past action, money paid, hours spent, or workarounds ("har Friday 2 ghante Excel mein lagte hain", "₹5,000 freelancer ko diye") is "Strong".

Classification rules for "tag":
1. "Strong": Concrete past behaviour (what they actually did recently, hours spent, workarounds built), real money spent, or a concrete current commitment.
2. "Weak": Compliments, vague hypotheticals, or future promises.
3. "Discounted": Any answer prompted by a leading, pitching, or closed confirmation question.

CRITICAL VERBATIM QUOTE RULE:
- "quote" MUST be copied character-for-character, word-for-word directly from the PARTICIPANT ANSWERS section below, in the EXACT original language/script (NEVER translate Hinglish or Hindi quotes into English).
- Do NOT quote the interviewer question, fix grammar, paraphrase, or insert "...".
- Every quote is programmatically checked word-for-word against the participant answers only and rejected if it does not match.`;

    const qaContext =
      input.qaTurns.length > 0
        ? input.qaTurns
            .map((t, i) => {
              const qText = typeof t.question === 'string' ? t.question : '';
              const base = `Q${i + 1} (Interviewer): ${qText}\nA${i + 1} (${input.participantName}): ${t.answer}`;
              return t.followUpQuestion && t.followUpAnswer
                ? `${base}\nFollow-up (Interviewer): ${t.followUpQuestion}\nFollow-up Answer (${input.participantName}): ${t.followUpAnswer}`
                : base;
            })
            .join('\n\n')
        : input.transcript;

    const answerChunks = splitTranscriptIntoChunks(participantAnswersOnly, 12000, 4);
    const collectedRawFindings: unknown[] = [];
    let parsedChunkCount = 0;
    let totalUsage: AiUsageStats = { ...EMPTY_AI_USAGE };

    try {
      for (let idx = 0; idx < answerChunks.length; idx++) {
        const chunkText = answerChunks[idx];
        const partLabel =
          answerChunks.length > 1
            ? ` (Segment ${idx + 1} of ${answerChunks.length})`
            : '';

        const prompt = `Founder Assumption:
"${input.assumption.trim()}"

Participant: ${input.participantName.trim()}

Full Q&A Context (for checking whether a question was leading):
"""
${qaContext.slice(0, 14000)}
"""

PARTICIPANT ANSWERS ONLY${partLabel} (copy "quote" strictly word-for-word from here, without translating):
"""
${chunkText}
"""

Extract 1 to 6 evidence items as JSON.`;

        const interaction = await ai.interactions.create({
          model: MODEL_NAME,
          system_instruction: systemInstruction,
          input: prompt,
          store: false,
          generation_config: {
            thinking_level: 'low',
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: ANALYSIS_RESPONSE_SCHEMA,
          },
        });

        totalUsage = mergeAiUsage(totalUsage, extractTokenUsage(interaction));
        const rawText = interaction.output_text?.trim();
        if (!rawText) {
          continue;
        }
        try {
          const parsed = JSON.parse(rawText) as { findings?: unknown[] };
          parsedChunkCount += 1;
          if (Array.isArray(parsed.findings)) {
            collectedRawFindings.push(...parsed.findings);
          }
        } catch {
          // Ignore malformed chunk JSON if other chunks succeeded
        }
      }

      if (parsedChunkCount === 0) {
        const fail: ProcessedSubmissionCache = {
          status: 'Failed',
          error: 'Tagging returned no valid structured output. Click Retry.',
        };
        console.warn('[process-submission] no valid JSON chunks parsed');
        processedSubmissionCache.set(cacheKey, fail);
        return fail;
      }

      const { verified, rejected } = verifyQuotesAgainstTranscript(
        collectedRawFindings,
        participantAnswersOnly,
      );

      // Deduplicate identical verbatim quotes across segments
      const seenQuotes = new Set<string>();
      const dedupedVerified = verified.filter((item) => {
        const key = item.quote.replace(/\s+/g, ' ').trim().toLowerCase();
        if (seenQuotes.has(key)) return false;
        seenQuotes.add(key);
        return true;
      });

      const ready: ProcessedSubmissionCache = {
        status: 'Ready for review',
        verified: dedupedVerified,
        rejected,
        usage: totalUsage,
      };
      processedSubmissionCache.set(cacheKey, ready);
      return ready;
    } catch (err) {
      const classified = classifyServerGeminiError(err, 'Failed to tag participant transcript.');
      console.warn(
        `[process-submission] analysis error status=${classified.statusCode} code=${classified.code}`,
      );
      const fail: ProcessedSubmissionCache = {
        status: 'Failed',
        error: classified.error,
      };
      processedSubmissionCache.set(cacheKey, fail);
      return fail;
    } finally {
      inFlightProcessing.delete(cacheKey);
    }
  })();

  inFlightProcessing.set(cacheKey, work);
  return work;
}

const uploadWav = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 8 * 1024 * 1024, // 8 MB max per 28s clip, memory-only (never stored)
    files: 1,
  },
});

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  // Founder registers study runtime metadata (assumption, maxResponses, questions) and caches fixed-question Gnani TTS once
  app.post('/api/studies/:token/prepare-tts', async (req: Request, res: Response) => {
    const founder = await verifyFounderBearerToken(req);
    if (!founder) {
      res.status(401).json({ error: 'Founder Google sign-in required.' });
      return;
    }

    const token = sanitizeTokenParam(req.params.token);
    if (!token) {
      res.status(400).json({ error: 'Invalid study token.' });
      return;
    }

    const { questions, assumption, maxResponses } = req.body ?? {};
    const safeQuestions = Array.isArray(questions)
      ? questions
          .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
          .map((q) => q.trim().slice(0, 500))
          .slice(0, MAX_FIXED_QUESTIONS)
      : [];

    if (safeQuestions.length === 0) {
      res.status(400).json({ error: 'At least one fixed question is required.' });
      return;
    }

    const existingMeta = runtimeStudyRegistry.get(token);
    if (existingMeta && existingMeta.ownerId !== founder.uid) {
      res.status(403).json({ error: 'You do not own this study.' });
      return;
    }

    runtimeStudyRegistry.set(token, {
      ownerId: founder.uid,
      assumption: typeof assumption === 'string' ? assumption.trim().slice(0, 500) : existingMeta?.assumption ?? '',
      questions: safeQuestions,
      maxResponses:
        typeof maxResponses === 'number' && maxResponses >= 1 && maxResponses <= 100
          ? Math.floor(maxResponses)
          : existingMeta?.maxResponses ?? 20,
      submissionCount: existingMeta?.submissionCount ?? 0,
    });

    let cachedCount = 0;
    let ttsAvailable = true;

    for (let i = 0; i < safeQuestions.length; i++) {
      const qText = safeQuestions[i];
      const qHash = hashText(qText);
      const already = readCachedTtsAudio(token, i, qHash);
      if (already) {
        cachedCount++;
        continue;
      }
      const synth = await synthesizeWithGnani(qText);
      if (synth.ok && synth.wavBuffer) {
        writeCachedTtsAudio(token, i, qHash, synth.wavBuffer);
        cachedCount++;
      } else {
        ttsAvailable = false;
        break;
      }
    }

    res.json({
      cachedCount,
      totalQuestions: safeQuestions.length,
      ttsAvailable,
    });
  });

  // Serves cached Gnani TTS binary WAV audio for a study question (never calls Gnani repeatedly for cached fixed questions)
  app.get('/api/interview/:token/question-audio/:index', async (req: Request, res: Response) => {
    const token = sanitizeTokenParam(req.params.token);
    const idx = Number.parseInt(String(req.params.index), 10);
    if (!token || !Number.isInteger(idx) || idx < 0 || idx >= MAX_FIXED_QUESTIONS) {
      res.status(400).json({ switchToText: true, error: 'Invalid question audio request.' });
      return;
    }

    const queryText = typeof req.query.text === 'string' ? req.query.text.trim().slice(0, 500) : '';
    const reg = runtimeStudyRegistry.get(token);
    const questionText = reg?.questions[idx] || queryText;
    const expectedHash = questionText ? hashText(questionText) : undefined;

    const cached = readCachedTtsAudio(token, idx, expectedHash);
    if (cached) {
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(cached.wavBuffer);
      return;
    }

    if (!questionText) {
      res.status(404).json({ switchToText: true, error: 'Audio unavailable. Read the question below.' });
      return;
    }

    const synth = await synthesizeWithGnani(questionText);
    if (!synth.ok || !synth.wavBuffer) {
      res.status(503).json({
        switchToText: true,
        error: synth.userMessage ?? 'Voice playback is unavailable. Read the question on screen.',
      });
      return;
    }

    writeCachedTtsAudio(token, idx, hashText(questionText), synth.wavBuffer);
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(synth.wavBuffer);
  });

  // Gnani Speech-to-Text for participant 16 kHz mono WAV clip (memory-only, never stored after transcription)
  app.post(
    '/api/interview/:token/transcribe',
    uploadWav.single('audio_file'),
    async (req: Request, res: Response) => {
      const token = sanitizeTokenParam(req.params.token);
      if (!token) {
        res.status(400).json({ switchToText: true, error: 'Invalid interview link.' });
        return;
      }

      const file = req.file;
      if (!file || !file.buffer || file.buffer.byteLength < 44) {
        res.status(400).json({
          switchToText: true,
          error: 'No valid WAV audio was received. Please record again or use Type instead.',
        });
        return;
      }

      // Enforce 16 kHz mono WAV container header check (WebM is never accepted)
      const riffHeader = file.buffer.subarray(0, 4).toString('ascii');
      const waveHeader = file.buffer.subarray(8, 12).toString('ascii');
      if (riffHeader !== 'RIFF' || waveHeader !== 'WAVE') {
        res.status(400).json({
          switchToText: true,
          error: 'Audio must be 16 kHz mono WAV format. Use Type instead if needed.',
        });
        return;
      }

      const apiKey = getGnaniApiKey();
      if (!apiKey) {
        res.status(503).json({
          switchToText: true,
          error: 'Voice transcription is unavailable right now. Please use the Type instead box below.',
        });
        return;
      }

      // Copy buffer into request closure; multer memory buffer is garbage-collected immediately after response
      const wavBytes = new Uint8Array(file.buffer);
      const result = await gnaniQueue.enqueue(() =>
        runWithGnaniRetries<{ transcript: string; truncated: boolean }>(async () => {
          const form = new FormData();
          form.append('audio_file', new Blob([wavBytes], { type: 'audio/wav' }), 'clip.wav');
          form.append('language_code', 'en-IN,hi-IN');
          form.append('model', 'prisma-v3.0');
          form.append('format', 'codemix');

          const resp = await fetch(GNANI_STT_ENDPOINT, {
            method: 'POST',
            headers: {
              'X-API-Key-ID': apiKey,
            },
            body: form,
          });

          if (!resp.ok) {
            return { status: resp.status, ok: false };
          }

          const json = await resp.json().catch(() => null);
          if (!json) {
            return { status: 502, ok: false };
          }

          return {
            status: resp.status,
            ok: true,
            data: parseGnaniSttJson(json),
          };
        }),
      );

      if (!result.ok || !result.data) {
        res.status(result.status >= 400 ? result.status : 503).json({
          switchToText: true,
          error:
            result.userMessage ??
            'Voice transcription is unavailable right now. Please type your answer below.',
        });
        return;
      }

      res.json({
        transcript: result.data.transcript,
        truncated: result.data.truncated,
      });
    },
  );

  // Server-mediated participant submission endpoint:
  // validates payload, prevents duplicate submissionId, enforces server maxResponses cap when known,
  // triggers automatic post-submit tagging on participant answers only (without exposing assumption/tags to participant).
  app.post('/api/interview/:token/submit', async (req: Request, res: Response) => {
    const token = sanitizeTokenParam(req.params.token);
    if (!token) {
      res.status(400).json({ error: 'Invalid interview link.' });
      return;
    }

    const {
      submissionId,
      participantName,
      consentAccepted,
      consentAcceptedAt,
      transcript,
      qaTurns,
    } = req.body ?? {};

    const cleanSubId = sanitizeTokenParam(submissionId);
    if (!cleanSubId) {
      res.status(400).json({ error: 'Invalid submission identifier.' });
      return;
    }

    if (submittedIdsRegistry.has(cleanSubId)) {
      res.status(409).json({
        error: 'This interview response was already submitted.',
        alreadySubmitted: true,
      });
      return;
    }

    if (consentAccepted !== true || typeof consentAcceptedAt !== 'string') {
      res.status(400).json({ error: 'Participant consent agreement is required.' });
      return;
    }

    if (typeof participantName !== 'string' || participantName.trim().length === 0) {
      res.status(400).json({ error: 'Participant nickname is required.' });
      return;
    }

    if (typeof transcript !== 'string' || transcript.trim().length === 0) {
      res.status(400).json({ error: 'Transcript cannot be empty.' });
      return;
    }
    if (transcript.trim().length > MAX_TRANSCRIPT_LENGTH) {
      res.status(400).json({
        error: `Transcript exceeds the ${MAX_TRANSCRIPT_LENGTH.toLocaleString()} character limit. Trim a few lines before submitting.`,
      });
      return;
    }

    const reg = runtimeStudyRegistry.get(token);
    if (reg && reg.submissionCount >= reg.maxResponses) {
      res.status(403).json({
        error: 'This study has reached its maximum number of responses.',
      });
      return;
    }

    submittedIdsRegistry.add(cleanSubId);
    if (reg) {
      reg.submissionCount += 1;
    }

    const safeTurns: InterviewTurn[] = Array.isArray(qaTurns)
      ? qaTurns
          .filter((t): t is InterviewTurn => Boolean(t && typeof t.answer === 'string'))
          .slice(0, 10)
      : [];

    // If founder's assumption is registered on server runtime, kick off automatic post-submit tagging asynchronously
    // without blocking or exposing assumption/tags/verdict to participant!
    if (reg && reg.assumption.trim().length >= 3) {
      void runParticipantAnswerAnalysis({
        submissionId: cleanSubId,
        assumption: reg.assumption,
        participantName: participantName.trim(),
        transcript: transcript.trim(),
        qaTurns: safeTurns,
      });
    }

    res.json({
      accepted: true,
      submissionId: cleanSubId,
      status: 'Processing',
    });
  });

  // Founder-authenticated post-submit processor: runs automatic Gemini tagging + verbatim participant-answer check,
  // idempotently returning cached result if already triggered, or retrying if status was Failed.
  app.post('/api/interview/:token/process-submission', async (req: Request, res: Response) => {
    const founder = await verifyFounderBearerToken(req);
    if (!founder) {
      res.status(401).json({ error: 'Founder Google sign-in required.' });
      return;
    }

    const token = sanitizeTokenParam(req.params.token);
    if (!token) {
      res.status(400).json({ error: 'Invalid study token.' });
      return;
    }

    const { submissionId, assumption, participantName, transcript, qaTurns, forceRetry } =
      req.body ?? {};
    const cleanSubId = sanitizeTokenParam(submissionId);
    if (!cleanSubId) {
      res.status(400).json({ error: 'Invalid submission identifier.' });
      return;
    }

    if (typeof assumption !== 'string' || assumption.trim().length < 3) {
      res.status(400).json({ error: 'Study assumption is required before processing.' });
      return;
    }
    if (typeof participantName !== 'string' || typeof transcript !== 'string') {
      res.status(400).json({ error: 'Transcript payload is incomplete.' });
      return;
    }

    const safeTurns: InterviewTurn[] = Array.isArray(qaTurns)
      ? qaTurns
          .filter((t): t is InterviewTurn => Boolean(t && typeof t.answer === 'string'))
          .slice(0, 10)
      : [];

    const outcome = await runParticipantAnswerAnalysis({
      submissionId: cleanSubId,
      assumption: assumption.trim(),
      participantName: participantName.trim() || 'Participant',
      transcript,
      qaTurns: safeTurns,
      forceRetry: forceRetry === true,
    });

    res.json(outcome);
  });

  // Existing Evidence Referee analysis route (for pasted transcripts)
  app.post('/api/analyze', async (req: Request, res: Response) => {
    const { assumption, intervieweeName, transcript } = req.body ?? {};

    if (typeof assumption !== 'string' || assumption.trim().length === 0) {
      res.status(400).json({ error: 'Assumption is required before analyzing a transcript.' });
      return;
    }
    if (typeof intervieweeName !== 'string' || intervieweeName.trim().length === 0) {
      res.status(400).json({ error: 'Interviewee name is required.' });
      return;
    }
    if (typeof transcript !== 'string' || transcript.trim().length === 0) {
      res.status(400).json({ error: 'Interview transcript cannot be empty.' });
      return;
    }
    if (transcript.length > MAX_ANALYZE_TRANSCRIPT_CHARS) {
      res.status(400).json({
        error: `Transcript is too long (${transcript.length.toLocaleString()} chars; max ${MAX_ANALYZE_TRANSCRIPT_CHARS.toLocaleString()}). Split it into two sessions or trim notes first.`,
      });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'AI analysis service is not configured on the server. Check Settings > Secrets and try again.',
      });
      return;
    }

    const systemInstruction = `You are Evidence Referee, a strict customer-discovery analyst trained on The Mom Test.
Your job is to inspect a customer interview transcript against a founder's assumption and extract every substantive Q&A evidence item.

Language & Hinglish support:
- Transcripts may be in English, Hindi, or code-mixed Hinglish (Romanized Hindi + English or Devanagari + English, e.g. "Haan bhai, last month ₹5,000 kharch kiya" or "bahut achha idea hai, try karenge").
- Apply The Mom Test accurately across English and Hinglish: polite encouragement or future promises ("zaroor try karenge", "sounds great") are "Weak"; past workarounds, concrete hours spent, or money already paid are "Strong".

Classification rules for "tag":
1. "Strong": Concrete past behaviour (what they actually did recently, hours spent, workarounds built), real money spent, or a concrete current commitment (e.g. paid trial, hired someone, signed contract).
2. "Weak": Compliments ("sounds great", "love it"), vague hypotheticals ("I could see us using that"), or future promises ("let me know when it launches", "we would definitely buy").
3. "Discounted": Any answer prompted by a leading, pitching, or closed confirmation question (e.g., "Wouldn't X save you time?", "Do you think $49 is fair?", "If we built X, would you buy it?").

CRITICAL VERBATIM QUOTE RULE:
- "quote" MUST be copied character-for-character, word-for-word directly from the interviewee's words in the transcript, in the EXACT original language/script (NEVER translate Hinglish or Hindi quotes into English).
- Do NOT fix grammar, change numbers, paraphrase, summarize, stitch separate sentences together, or insert "...".
- Every quote will be verified programmatically against the raw transcript string and rejected if it does not match word for word.`;

    const chunks = splitTranscriptIntoChunks(transcript, 12000, 7);
    const collectedRawFindings: unknown[] = [];
    let parsedChunkCount = 0;
    let totalUsage: AiUsageStats = { ...EMPTY_AI_USAGE };

    try {
      for (let idx = 0; idx < chunks.length; idx++) {
        const segment = chunks[idx];
        const segmentHeading =
          chunks.length > 1
            ? `Transcript (Segment ${idx + 1} of ${chunks.length}):`
            : 'Transcript:';

        const prompt = `Founder Assumption:
"${assumption.trim()}"

Interviewee: ${intervieweeName.trim()}

${segmentHeading}
"""
${segment}
"""

Extract ${chunks.length > 1 ? '1 to 5' : '2 to 6'} key evidence items from this transcript segment as JSON.`;

        const interaction = await ai.interactions.create({
          model: MODEL_NAME,
          system_instruction: systemInstruction,
          input: prompt,
          store: false,
          generation_config: {
            thinking_level: 'low',
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: ANALYSIS_RESPONSE_SCHEMA,
          },
        });

        totalUsage = mergeAiUsage(totalUsage, extractTokenUsage(interaction));
        const rawText = interaction.output_text?.trim();
        if (!rawText) {
          if (chunks.length === 1) {
            res.status(502).json({
              error: 'Gemini returned an empty response. Please try analyzing the transcript again.',
            });
            return;
          }
          continue;
        }

        try {
          const parsed = JSON.parse(rawText) as { findings?: unknown[] };
          parsedChunkCount += 1;
          if (Array.isArray(parsed.findings)) {
            collectedRawFindings.push(...parsed.findings);
          }
        } catch {
          if (chunks.length === 1) {
            res.status(502).json({
              error: 'Gemini returned invalid JSON output. Please try again.',
            });
            return;
          }
        }
      }

      if (parsedChunkCount === 0) {
        res.status(502).json({
          error: 'Gemini could not parse any segments of the transcript. Please click Retry.',
        });
        return;
      }

      const { verified, rejected } = verifyQuotesAgainstTranscript(collectedRawFindings, transcript);

      const seenVerified = new Set<string>();
      const dedupedVerified = verified.filter((item) => {
        const key = item.quote.replace(/\s+/g, ' ').trim().toLowerCase();
        if (seenVerified.has(key)) return false;
        seenVerified.add(key);
        return true;
      });

      res.json({
        model: MODEL_NAME,
        verified: dedupedVerified,
        rejected,
        usage: totalUsage,
      });
    } catch (err: unknown) {
      const classified = classifyServerGeminiError(err, 'Failed to analyze transcript with Gemini.');
      res.status(classified.statusCode).json({
        error: classified.error,
        code: classified.code,
        retryable: classified.retryable,
      });
    }
  });

  app.post('/api/followup-questions', async (req: Request, res: Response) => {
    const { assumption, summaryText } = req.body ?? {};

    if (typeof assumption !== 'string' || assumption.trim().length === 0) {
      res.status(400).json({ error: 'Enter a founder assumption before generating follow-up questions.' });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'AI analysis service is not configured on the server. Check Settings > Secrets and try again.',
      });
      return;
    }

    const schema = {
      type: 'object',
      properties: {
        questions: {
          type: 'array',
          description: 'Exactly 3 non-leading customer discovery follow-up questions.',
          items: {
            type: 'object',
            properties: {
              question: {
                type: 'string',
                description:
                  'An open-ended, non-leading question focused on concrete past behaviour, workflow, or spend.',
              },
              targetSignal: {
                type: 'string',
                description: 'Short explanation of what evidence gap or behaviour this question tests.',
              },
            },
            required: ['question', 'targetSignal'],
          },
        },
      },
      required: ['questions'],
    };

    const systemInstruction = `You are Evidence Referee, an expert in non-leading customer discovery interviews (The Mom Test).
Generate exactly 3 non-leading follow-up questions for the founder's next interviews.
Rules for every question:
- Must ask about specific past behaviour, recent events, workarounds, or real money/time spent.
- NEVER pitch a solution, mention a product idea, or imply a desired answer.
- NEVER ask hypotheticals ("Would you use...", "Could you see yourself...", "How much would you pay...").
- NEVER use leading phrasing ("Wouldn't it be easier...", "Don't you hate...", "Do you think X is helpful?").`;

    const prompt = `Founder Assumption:
"${assumption.trim()}"

Current Evidence Context:
${typeof summaryText === 'string' && summaryText.trim() ? summaryText.trim() : 'No interviews analyzed yet.'}

Return 3 distinct, non-leading follow-up questions as JSON.`;

    try {
      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        system_instruction: systemInstruction,
        input: prompt,
        store: false,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Gemini returned an empty response for follow-up questions.' });
        return;
      }

      const parsed = JSON.parse(rawText) as {
        questions?: Array<{ question?: unknown; targetSignal?: unknown }>;
      };

      const questions = Array.isArray(parsed.questions)
        ? parsed.questions
            .filter(
              (q) =>
                q &&
                typeof q.question === 'string' &&
                q.question.trim().length > 0 &&
                typeof q.targetSignal === 'string',
            )
            .slice(0, 3)
            .map((q) => ({
              question: String(q.question).trim(),
              targetSignal: String(q.targetSignal).trim(),
            }))
        : [];

      if (questions.length < 3) {
        res.status(502).json({ error: 'Could not generate 3 follow-up questions. Please retry.' });
        return;
      }

      const usage = extractTokenUsage(interaction);
      res.json({ questions, usage });
    } catch (err: unknown) {
      const classified = classifyServerGeminiError(err, 'Failed to generate follow-up questions.');
      res.status(classified.statusCode).json({
        error: classified.error,
        code: classified.code,
        retryable: classified.retryable,
      });
    }
  });

  // Fallback TTS endpoint for preview mode (routes through Gnani when configured, else Gemini TTS)
  app.post('/api/tts', async (req: Request, res: Response) => {
    const { text } = req.body ?? {};
    if (typeof text !== 'string' || text.trim().length === 0) {
      res.status(400).json({ error: 'Text is required for speech playback.' });
      return;
    }

    if (getGnaniApiKey()) {
      const gnaniTts = await synthesizeWithGnani(text);
      if (gnaniTts.ok && gnaniTts.wavBuffer) {
        res.json({
          audioBase64: gnaniTts.wavBuffer.toString('base64'),
          mimeType: 'audio/wav',
        });
        return;
      }
      res.status(503).json({
        switchToText: true,
        error: gnaniTts.userMessage ?? 'Voice playback is unavailable. Read the question on screen.',
      });
      return;
    }

    const client = audioAi ?? createAudioGeminiClient();
    if (!client) {
      res.status(503).json({
        switchToText: true,
        error: 'Voice playback is not configured right now.',
      });
      return;
    }

    try {
      const interaction = await client.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: text.trim().slice(0, 600),
            annotations: [
              {
                type: 'speech_metadata',
                style: 'Warm, calm, neutral customer researcher asking a clear interview question',
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language: 'en-US',
              voice: 'Kore',
            },
          ],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ switchToText: true, error: 'Audio synthesis returned empty output.' });
        return;
      }

      res.json({
        audioBase64: audio.data,
        mimeType: audio.mime_type || 'audio/wav',
        usage: extractTokenUsage(interaction),
      });
    } catch (err: unknown) {
      const classified = classifyServerGeminiError(err, 'Failed to synthesize question audio.');
      res.status(classified.statusCode).json({
        switchToText: true,
        error: classified.error,
        code: classified.code,
        retryable: classified.retryable,
      });
    }
  });

  app.post('/api/interview-followup', async (req: Request, res: Response) => {
    const { question, answer } = req.body ?? {};
    if (typeof question !== 'string' || question.trim().length === 0) {
      res.status(400).json({ error: 'Fixed question text is required.' });
      return;
    }
    if (typeof answer !== 'string' || answer.trim().length === 0) {
      res.status(400).json({ error: 'Participant answer is required.' });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'AI service is not configured on the server.',
      });
      return;
    }

    const schema = {
      type: 'object',
      properties: {
        shouldFollowUp: {
          type: 'boolean',
          description:
            'True only when one neutral follow-up would uncover missing concrete past details, tools, time, or spend; false if the answer is already specific.',
        },
        followUpQuestion: {
          type: 'string',
          description:
            'One short, non-leading, neutral clarifying question about past facts or workflow (empty string if shouldFollowUp is false).',
        },
      },
      required: ['shouldFollowUp', 'followUpQuestion'],
    };

    const systemInstruction = `You are a neutral customer research interviewer conducting a structured discovery interview.
Given one fixed interview question and the participant's answer (which may be in English, Hindi, or code-mixed Hinglish), decide whether to ask ONE brief neutral follow-up question.

Strict neutrality rules:
- NEVER mention a product, pitch an idea, or hint at any solution.
- NEVER reveal or test a hidden hypothesis or express agreement/praise.
- NEVER ask hypotheticals ("Would you use...", "Would you pay...").
- If the answer is vague, future-focused, or lacks concrete past details (in English or Hinglish), ask ONE neutral fact-finding follow-up (e.g. "Could you walk me through the specific steps you took last time?" or "Roughly how much time or budget went into that workaround?").
- If the answer already includes clear concrete past details, set shouldFollowUp to false and followUpQuestion to "".`;

    try {
      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        system_instruction: systemInstruction,
        input: `Fixed question: "${question.trim().slice(0, 500)}"\nParticipant answer: "${answer.trim().slice(0, 6000)}"\nRespond with JSON.`,
        store: false,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
      });

      const raw = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(raw) as {
        shouldFollowUp?: unknown;
        followUpQuestion?: unknown;
      };

      const cleanFollowUp =
        typeof parsed.followUpQuestion === 'string' ? parsed.followUpQuestion.trim() : '';
      const shouldFollowUp = Boolean(parsed.shouldFollowUp) && cleanFollowUp.length > 0;

      res.json({
        shouldFollowUp,
        followUpQuestion: shouldFollowUp ? cleanFollowUp : '',
        usage: extractTokenUsage(interaction),
      });
    } catch (err: unknown) {
      const classified = classifyServerGeminiError(
        err,
        'Failed to evaluate neutral follow-up question.',
      );
      res.status(classified.statusCode).json({
        error: classified.error,
        code: classified.code,
        retryable: classified.retryable,
      });
    }
  });

  // Drafts a neutral customer-interview invite email using Gemini (never receives recipient emails, assumption, or pass mark)
  app.post('/api/interview-invite-draft', async (req: Request, res: Response) => {
    const founder = await verifyFounderBearerToken(req);
    if (!founder) {
      res.status(401).json({ error: 'Founder Google sign-in required.' });
      return;
    }

    const { productArea, founderName, interviewLink, studyTitle } = req.body ?? {};
    const cleanArea = typeof productArea === 'string' ? productArea.trim().slice(0, 140) : '';
    const cleanFounder = typeof founderName === 'string' ? founderName.trim().slice(0, 80) : '';
    const cleanLink = typeof interviewLink === 'string' ? interviewLink.trim().slice(0, 350) : '';
    const cleanTitle = typeof studyTitle === 'string' ? studyTitle.trim().slice(0, 140) : '';

    if (cleanArea.length < 2) {
      res.status(400).json({ error: 'Enter the product area before drafting an invite.' });
      return;
    }
    if (cleanFounder.length < 1) {
      res.status(400).json({ error: 'Enter your name before drafting an invite.' });
      return;
    }
    if (!/^https?:\/\/\S+/.test(cleanLink)) {
      res.status(400).json({ error: 'A valid interview link URL is required.' });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'AI email drafting service is unavailable on the server. Check Settings > Secrets and try again.',
      });
      return;
    }

    const schema = {
      type: 'object',
      properties: {
        subject: {
          type: 'string',
          description: 'A short, friendly, non-salesy email subject line (max 70 characters).',
        },
        body: {
          type: 'string',
          description:
            'A short, friendly plain-text invite email (~70-120 words) including the exact interviewLink verbatim, expected time (~3 minutes), a note that an AI interviewer records the answers, and signed off by founderName.',
        },
      },
      required: ['subject', 'body'],
    };

    const systemInstruction = `You write short, warm, neutral customer discovery email invitations following The Mom Test.
Mandatory requirements:
1. Write a short, friendly subject line and a concise plain-text email body (~70-120 words).
2. Include the EXACT interview link URL verbatim in the email body.
3. Clearly mention that it takes about 3 minutes.
4. Clearly note that an AI interviewer conducts the short chat and records the answers so the founder can learn from them.
5. Sign off naturally with the founder's name.

Strict neutrality & privacy rules:
- NEVER reveal any assumption, hypothesis, or pass mark.
- NEVER pitch a product, solution, feature, or launch.
- NEVER suggest what answer is wanted or ask leading questions.
- NEVER address a recipient by email or invent recipient names (the email is sent via BCC to multiple contacts).`;

    const prompt = `Product / Topic Area: ${cleanArea}
Study Title: ${cleanTitle || cleanArea}
Founder Name: ${cleanFounder}
Exact Interview Link (copy verbatim): ${cleanLink}

Draft the subject and plain-text email body as JSON.`;

    try {
      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        system_instruction: systemInstruction,
        input: prompt,
        store: false,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Gemini returned an empty email draft. Click Regenerate.' });
        return;
      }

      const parsed = JSON.parse(rawText) as { subject?: unknown; body?: unknown };
      const rawSubject = typeof parsed.subject === 'string' ? parsed.subject.trim() : '';
      const rawBody = typeof parsed.body === 'string' ? parsed.body.trim() : '';

      if (!rawSubject || !rawBody) {
        res.status(502).json({ error: 'Email draft was incomplete. Click Regenerate.' });
        return;
      }

      const { body: verifiedBody, wasAutoInserted } = ensureInterviewLinkInEmailBody(
        rawBody,
        cleanLink,
      );

      res.json({
        subject: rawSubject.slice(0, 160),
        body: verifiedBody,
        linkAutoInserted: wasAutoInserted,
        usage: extractTokenUsage(interaction),
      });
    } catch (err: unknown) {
      const classified = classifyServerGeminiError(err, 'Failed to draft interview invite email.');
      res.status(classified.statusCode).json({
        error: classified.error,
        code: classified.code,
        retryable: classified.retryable,
      });
    }
  });

  const isProduction = process.env.NODE_ENV === 'production';

  if (isProduction) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Evidence Referee server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
