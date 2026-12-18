export type EvidenceTag = 'Strong' | 'Weak' | 'Discounted';

export type ReviewStatus = 'pending' | 'accepted' | 'changed';

export interface RawGeminiFinding {
  question: string;
  quote: string;
  tag: EvidenceTag;
  reason: string;
}

export interface RejectedFinding {
  id: string;
  question: string;
  quote: string;
  tag: EvidenceTag;
  reason: string;
  rejectionReason: string;
}

export interface EvidenceFinding {
  id: string;
  transcriptId: string;
  intervieweeName: string;
  question: string;
  quote: string;
  tag: EvidenceTag;
  originalTag: EvidenceTag;
  reason: string;
  reviewStatus: ReviewStatus;
  changeReason?: string;
}

export interface AiUsageStats {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface InterviewTranscript {
  id: string;
  intervieweeName: string;
  transcript: string;
  createdAt: string;
  findings: EvidenceFinding[];
  rejectedFindings: RejectedFinding[];
  aiUsage?: AiUsageStats;
}

export interface AccuracyMismatch {
  findingId: string;
  transcriptId: string;
  intervieweeName: string;
  question: string;
  quote: string;
  userTag: EvidenceTag;
  aiOriginalTag: EvidenceTag;
  aiReason: string;
}

export interface AccuracyReport {
  totalQuotes: number;
  labeledCount: number;
  unlabeledCount: number;
  matchesCount: number;
  mismatchCount: number;
  matchRatePercent: number;
  mismatches: AccuracyMismatch[];
}

export interface FormattedApiError {
  title: string;
  message: string;
  isRateLimit: boolean;
}

export interface TagChangeLogEntry {
  id: string;
  timestamp: string;
  transcriptId: string;
  findingId: string;
  intervieweeName: string;
  quoteSnippet: string;
  fromTag: EvidenceTag;
  toTag: EvidenceTag;
  reason: string;
}

export interface PassMark {
  requiredSupporters: number;
  targetInterviews: number;
}

export type VerdictStatus = 'not_started' | 'in_progress' | 'passed' | 'failed';

export interface VerdictSummary {
  status: VerdictStatus;
  interestedCount: number;
  supportingInterviews: number;
  totalInterviews: number;
  requiredSupporters: number;
  targetInterviews: number;
  acceptedStrongCount: number;
  pendingStrongCount: number;
  strongCount: number;
  weakCount: number;
  discountedCount: number;
  rejectedCount: number;
  pendingReviewCount: number;
  overrideCount: number;
  maxPossibleSupporters: number;
}

export type VerdictMetricKey =
  | 'supporting_interviewees'
  | 'total_interviewees'
  | 'accepted_strong'
  | 'pending_strong'
  | 'weak'
  | 'discounted'
  | 'rejected';

export interface VerdictDrilldownItem {
  id: string;
  intervieweeName: string;
  question: string;
  quote: string;
  tag: EvidenceTag | 'Rejected';
  counted: boolean;
  why: string;
}

export type DecisionChoice = 'Go' | 'Pivot' | 'Stop';

export interface FounderDecision {
  choice: DecisionChoice;
  reason: string;
  timestamp: string;
}

const VALID_TAGS: ReadonlySet<string> = new Set(['Strong', 'Weak', 'Discounted']);

export function isValidEvidenceTag(value: unknown): value is EvidenceTag {
  return typeof value === 'string' && VALID_TAGS.has(value);
}

/**
 * Normalizes CRLF line endings to LF for cross-platform string matching without altering words or punctuation.
 */
function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n/g, '\n');
}

/**
 * Collapses runs of whitespace (spaces, tabs, newlines) into a single space while preserving every character,
 * word, and punctuation mark verbatim. Used only as a secondary match when a pasted transcript wraps lines.
 */
function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Checks whether `quote` appears word-for-word in `transcript`.
 * Rejects empty quotes, paraphrased quotes, altered punctuation, or skipped words.
 */
export function isQuoteVerbatimInTranscript(quote: string, transcript: string): boolean {
  if (typeof quote !== 'string' || typeof transcript !== 'string') {
    return false;
  }

  const trimmedQuote = normalizeLineEndings(quote).trim();
  if (trimmedQuote.length === 0) {
    return false;
  }

  // Require at least one Unicode letter or digit (supports Hinglish/Devanagari + English) so punctuation-only snippets fail.
  if (!/[\p{L}\p{N}]/u.test(trimmedQuote)) {
    return false;
  }

  const normalizedTranscript = normalizeLineEndings(transcript);
  if (normalizedTranscript.includes(trimmedQuote)) {
    return true;
  }

  const collapsedQuote = collapseWhitespace(trimmedQuote);
  const collapsedTranscript = collapseWhitespace(normalizedTranscript);
  return collapsedQuote.length > 0 && collapsedTranscript.includes(collapsedQuote);
}

export const MAX_ANALYZE_TRANSCRIPT_CHARS = 80_000;
export const DEFAULT_TRANSCRIPT_CHUNK_CHARS = 12_000;

/**
 * Splits a very long transcript into bounded chunks along paragraph or line boundaries
 * (falling back to word boundaries for single huge paragraphs) so Gemini analyzes
 * long interviews reliably without missing later sections or timing out.
 */
export function splitTranscriptIntoChunks(
  transcript: string,
  maxChunkChars = DEFAULT_TRANSCRIPT_CHUNK_CHARS,
  maxChunks = 8,
): string[] {
  const normalized = normalizeLineEndings(transcript).trim();
  if (!normalized) return [];
  const baseLimit = Math.max(500, Math.floor(maxChunkChars));
  if (normalized.length <= baseLimit) {
    return [normalized];
  }

  const safeLimit = Math.max(
    baseLimit,
    Math.ceil(normalized.length / Math.max(1, Math.floor(maxChunks))) + 200,
  );

  const lines = normalized.split('\n');
  const rawChunks: string[] = [];
  let current = '';

  const pushPiece = (piece: string) => {
    const trimmed = piece.trim();
    if (trimmed) rawChunks.push(trimmed);
  };

  for (const line of lines) {
    if (line.length > safeLimit) {
      if (current.trim()) {
        pushPiece(current);
        current = '';
      }
      let remaining = line;
      while (remaining.length > safeLimit) {
        let splitAt = remaining.lastIndexOf(' ', safeLimit);
        if (splitAt < Math.floor(safeLimit * 0.4)) {
          splitAt = safeLimit;
        }
        pushPiece(remaining.slice(0, splitAt));
        remaining = remaining.slice(splitAt).trimStart();
      }
      if (remaining.trim()) {
        current = remaining;
      }
      continue;
    }

    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length > safeLimit && current.trim()) {
      pushPiece(current);
      current = line;
    } else {
      current = candidate;
    }
  }

  if (current.trim()) {
    pushPiece(current);
  }

  return rawChunks;
}

/**
 * Finds the exact start and end character offsets of a verbatim quote in the original transcript
 * for highlighting, or null if not found.
 */
export function findQuoteRangeInTranscript(
  quote: string,
  transcript: string,
): { start: number; end: number } | null {
  if (!isQuoteVerbatimInTranscript(quote, transcript)) {
    return null;
  }

  const normalizedQuote = normalizeLineEndings(quote).trim();
  const normalizedTranscript = normalizeLineEndings(transcript);
  const directIdx = normalizedTranscript.indexOf(normalizedQuote);
  if (directIdx !== -1) {
    return { start: directIdx, end: directIdx + normalizedQuote.length };
  }

  // Build regex escaping special characters, replacing whitespace runs with \s+
  const escaped = normalizedQuote
    .split(/\s+/)
    .map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\s+');
  const match = new RegExp(escaped).exec(normalizedTranscript);
  if (match && match.index !== undefined) {
    return { start: match.index, end: match.index + match[0].length };
  }

  return null;
}

export interface VerificationResult {
  verified: RawGeminiFinding[];
  rejected: Array<RawGeminiFinding & { rejectionReason: string }>;
}

/**
 * Enforces rule 4 in code: rejects any quote not found word-for-word in the transcript.
 * Also filters malformed entries lacking required fields or valid tags.
 */
export function verifyQuotesAgainstTranscript(
  rawFindings: unknown[],
  transcript: string,
): VerificationResult {
  const verified: RawGeminiFinding[] = [];
  const rejected: Array<RawGeminiFinding & { rejectionReason: string }> = [];

  if (!Array.isArray(rawFindings)) {
    return { verified, rejected };
  }

  for (const item of rawFindings) {
    if (!item || typeof item !== 'object') {
      continue;
    }

    const record = item as Record<string, unknown>;
    const question = typeof record.question === 'string' ? record.question.trim() : '';
    const quote = typeof record.quote === 'string' ? record.quote.trim() : '';
    const reason = typeof record.reason === 'string' ? record.reason.trim() : '';
    const tag: EvidenceTag = isValidEvidenceTag(record.tag) ? record.tag : 'Weak';

    if (!quote) {
      rejected.push({
        question: question || 'Unspecified question',
        quote: '',
        tag,
        reason,
        rejectionReason: 'Empty quote returned by model.',
      });
      continue;
    }

    if (!isQuoteVerbatimInTranscript(quote, transcript)) {
      rejected.push({
        question: question || 'Unspecified question',
        quote,
        tag,
        reason,
        rejectionReason: 'Quote not found word for word in the transcript.',
      });
      continue;
    }

    verified.push({
      question: question || 'Interview question',
      quote,
      tag,
      reason: reason || 'No rationale provided.',
    });
  }

  return { verified, rejected };
}

export function validatePassMark(passMark: PassMark): string | null {
  if (!Number.isInteger(passMark.targetInterviews) || passMark.targetInterviews < 1) {
    return 'Target interviews must be at least 1.';
  }
  if (!Number.isInteger(passMark.requiredSupporters) || passMark.requiredSupporters < 1) {
    return 'Required supporters must be at least 1.';
  }
  if (passMark.requiredSupporters > passMark.targetInterviews) {
    return 'Required supporters cannot exceed total target interviews.';
  }
  return null;
}

/**
 * Only a Strong finding explicitly accepted (or confirmed via override to Strong) counts toward the pass mark.
 */
export function isAcceptedStrongFinding(finding: EvidenceFinding): boolean {
  return (
    finding.tag === 'Strong' &&
    (finding.reviewStatus === 'accepted' || finding.reviewStatus === 'changed')
  );
}

export function doesTranscriptSupportAssumption(transcript: InterviewTranscript): boolean {
  return transcript.findings.some((finding) => isAcceptedStrongFinding(finding));
}

export function doesTranscriptHaveActiveTags(transcript: InterviewTranscript): boolean {
  return transcript.findings.some(
    (f) => f.tag === 'Strong' || f.tag === 'Weak' || f.tag === 'Discounted',
  );
}

export function computeVerdict(
  transcripts: InterviewTranscript[],
  passMark: PassMark,
  overrideCount = 0,
): VerdictSummary {
  const totalInterviews = transcripts.length;
  let interestedCount = 0;
  let supportingInterviews = 0;
  let acceptedStrongCount = 0;
  let pendingStrongCount = 0;
  let strongCount = 0;
  let weakCount = 0;
  let discountedCount = 0;
  let rejectedCount = 0;
  let pendingReviewCount = 0;

  for (const t of transcripts) {
    if (doesTranscriptHaveActiveTags(t)) {
      interestedCount += 1;
    }
    if (doesTranscriptSupportAssumption(t)) {
      supportingInterviews += 1;
    }
    rejectedCount += t.rejectedFindings.length;
    for (const f of t.findings) {
      if (f.tag === 'Strong') {
        strongCount += 1;
        if (isAcceptedStrongFinding(f)) {
          acceptedStrongCount += 1;
        } else {
          pendingStrongCount += 1;
        }
      } else if (f.tag === 'Weak') {
        weakCount += 1;
      } else if (f.tag === 'Discounted') {
        discountedCount += 1;
      }

      if (f.reviewStatus === 'pending') {
        pendingReviewCount += 1;
      }
    }
  }

  const remainingSlots = Math.max(0, passMark.targetInterviews - totalInterviews);
  const maxPossibleSupporters = supportingInterviews + remainingSlots;

  let status: VerdictStatus = 'in_progress';
  if (totalInterviews === 0) {
    status = 'not_started';
  } else if (supportingInterviews >= passMark.requiredSupporters) {
    status = 'passed';
  } else if (
    totalInterviews >= passMark.targetInterviews ||
    maxPossibleSupporters < passMark.requiredSupporters
  ) {
    status = 'failed';
  }

  return {
    status,
    interestedCount,
    supportingInterviews,
    totalInterviews,
    requiredSupporters: passMark.requiredSupporters,
    targetInterviews: passMark.targetInterviews,
    acceptedStrongCount,
    pendingStrongCount,
    strongCount,
    weakCount,
    discountedCount,
    rejectedCount,
    pendingReviewCount,
    overrideCount,
    maxPossibleSupporters,
  };
}

export function formatEvidenceHeadline(verdict: VerdictSummary): string {
  const { interestedCount, supportingInterviews, requiredSupporters } = verdict;
  const secondSentence =
    supportingInterviews < requiredSupporters
      ? `Only ${supportingInterviews} showed evidence.`
      : `${supportingInterviews} showed evidence.`;
  return `${interestedCount} sounded interested. ${secondSentence}`;
}

export function explainFindingCountDecision(finding: EvidenceFinding): {
  counted: boolean;
  why: string;
} {
  if (isAcceptedStrongFinding(finding)) {
    const confirmation =
      finding.reviewStatus === 'changed'
        ? `Founder changed tag from ${finding.originalTag} to Strong${finding.changeReason ? ` (${finding.changeReason})` : ''}.`
        : 'Founder accepted this Strong tag.';
    return {
      counted: true,
      why: `Counted: ${confirmation} ${finding.reason}`,
    };
  }

  if (finding.tag === 'Strong') {
    return {
      counted: false,
      why: `Did not count yet: Tagged Strong (${finding.reason}), but still pending founder acceptance.`,
    };
  }

  if (finding.tag === 'Weak') {
    return {
      counted: false,
      why: `Did not count: Tagged Weak — compliments, opinions, or future promises do not support the assumption. ${finding.reason}`,
    };
  }

  return {
    counted: false,
    why: `Did not count: Tagged Discounted — answer to a leading question is excluded from evidence support. ${finding.reason}`,
  };
}

export function buildVerdictDrilldown(
  metric: VerdictMetricKey,
  transcripts: InterviewTranscript[],
): VerdictDrilldownItem[] {
  const items: VerdictDrilldownItem[] = [];

  for (const t of transcripts) {
    const intervieweeSupports = doesTranscriptSupportAssumption(t);

    if (metric === 'supporting_interviewees' && !intervieweeSupports) {
      continue;
    }

    if (metric === 'rejected') {
      for (const rej of t.rejectedFindings) {
        items.push({
          id: rej.id,
          intervieweeName: t.intervieweeName,
          question: rej.question,
          quote: rej.quote || '(empty quote)',
          tag: 'Rejected',
          counted: false,
          why: `Did not count: ${rej.rejectionReason}`,
        });
      }
      continue;
    }

    for (const f of t.findings) {
      if (metric === 'accepted_strong' && !isAcceptedStrongFinding(f)) continue;
      if (metric === 'pending_strong' && !(f.tag === 'Strong' && !isAcceptedStrongFinding(f))) {
        continue;
      }
      if (metric === 'weak' && f.tag !== 'Weak') continue;
      if (metric === 'discounted' && f.tag !== 'Discounted') continue;

      const decision = explainFindingCountDecision(f);
      items.push({
        id: f.id,
        intervieweeName: f.intervieweeName,
        question: f.question,
        quote: f.quote,
        tag: f.tag,
        counted: decision.counted,
        why: decision.why,
      });
    }

    if (metric === 'total_interviewees') {
      for (const rej of t.rejectedFindings) {
        items.push({
          id: rej.id,
          intervieweeName: t.intervieweeName,
          question: rej.question,
          quote: rej.quote || '(empty quote)',
          tag: 'Rejected',
          counted: false,
          why: `Did not count: ${rej.rejectionReason}`,
        });
      }
    }
  }

  return items;
}

export function createFounderDecision(
  choice: DecisionChoice | null,
  reason: string,
  timestamp = new Date().toISOString(),
): { ok: true; decision: FounderDecision } | { ok: false; error: string } {
  if (!choice) {
    return { ok: false, error: 'Select Go, Pivot, or Stop before saving your decision.' };
  }
  const trimmed = reason.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: 'Enter a reason explaining your Go / Pivot / Stop decision.' };
  }
  return {
    ok: true,
    decision: {
      choice,
      reason: trimmed,
      timestamp,
    },
  };
}

export function acceptFindingTag(finding: EvidenceFinding): EvidenceFinding {
  if (finding.reviewStatus === 'changed') {
    return finding;
  }
  return {
    ...finding,
    reviewStatus: 'accepted',
  };
}

export interface TagChangeResult {
  ok: true;
  updatedFinding: EvidenceFinding;
  logEntry: TagChangeLogEntry;
}

export interface TagChangeError {
  ok: false;
  error: string;
}

export function changeFindingTag(
  finding: EvidenceFinding,
  newTag: EvidenceTag,
  reason: string,
  timestamp = new Date().toISOString(),
  logId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
): TagChangeResult | TagChangeError {
  const trimmedReason = reason.trim();
  if (newTag === finding.tag) {
    return {
      ok: false,
      error: 'Select a different tag before saving a change.',
    };
  }
  if (trimmedReason.length === 0) {
    return {
      ok: false,
      error: 'A reason is required whenever you change a tag.',
    };
  }

  const snippet =
    finding.quote.length > 96 ? `${finding.quote.slice(0, 93).trimEnd()}...` : finding.quote;

  const updatedFinding: EvidenceFinding = {
    ...finding,
    tag: newTag,
    reviewStatus: 'changed',
    changeReason: trimmedReason,
  };

  const logEntry: TagChangeLogEntry = {
    id: logId,
    timestamp,
    transcriptId: finding.transcriptId,
    findingId: finding.id,
    intervieweeName: finding.intervieweeName,
    quoteSnippet: snippet,
    fromTag: finding.tag,
    toTag: newTag,
    reason: trimmedReason,
  };

  return {
    ok: true,
    updatedFinding,
    logEntry,
  };
}

export const EMPTY_AI_USAGE: AiUsageStats = {
  calls: 0,
  inputTokens: 0,
  outputTokens: 0,
  totalTokens: 0,
};

export function normalizeAiUsage(raw?: Partial<AiUsageStats> | null): AiUsageStats {
  if (!raw || typeof raw !== 'object') {
    return { ...EMPTY_AI_USAGE };
  }
  const calls = typeof raw.calls === 'number' && Number.isFinite(raw.calls) ? Math.max(0, Math.floor(raw.calls)) : 0;
  const inputTokens =
    typeof raw.inputTokens === 'number' && Number.isFinite(raw.inputTokens)
      ? Math.max(0, Math.floor(raw.inputTokens))
      : 0;
  const outputTokens =
    typeof raw.outputTokens === 'number' && Number.isFinite(raw.outputTokens)
      ? Math.max(0, Math.floor(raw.outputTokens))
      : 0;
  const rawTotal =
    typeof raw.totalTokens === 'number' && Number.isFinite(raw.totalTokens)
      ? Math.max(0, Math.floor(raw.totalTokens))
      : inputTokens + outputTokens;

  return {
    calls,
    inputTokens,
    outputTokens,
    totalTokens: rawTotal,
  };
}

export function mergeAiUsage(
  existing: AiUsageStats | undefined,
  delta?: Partial<AiUsageStats> | null,
): AiUsageStats {
  const base = normalizeAiUsage(existing);
  const inc = normalizeAiUsage(delta);
  return {
    calls: base.calls + inc.calls,
    inputTokens: base.inputTokens + inc.inputTokens,
    outputTokens: base.outputTokens + inc.outputTokens,
    totalTokens: base.totalTokens + inc.totalTokens,
  };
}

export function computeTotalAiUsage(
  transcripts: InterviewTranscript[],
  extraUsage?: AiUsageStats,
): AiUsageStats {
  let total = normalizeAiUsage(extraUsage);
  for (const t of transcripts) {
    total = mergeAiUsage(total, t.aiUsage);
  }
  return total;
}

/**
 * Compares the founder's self-labeled tags against the AI's original tag (`finding.originalTag`)
 * across all verified findings and returns match rate plus detailed mismatches.
 */
export function computeAccuracyReport(
  transcripts: InterviewTranscript[],
  userLabels: Record<string, EvidenceTag>,
): AccuracyReport {
  let totalQuotes = 0;
  let labeledCount = 0;
  let matchesCount = 0;
  const mismatches: AccuracyMismatch[] = [];

  for (const t of transcripts) {
    for (const f of t.findings) {
      totalQuotes += 1;
      const userTag = userLabels[f.id];
      if (!isValidEvidenceTag(userTag)) {
        continue;
      }

      labeledCount += 1;
      if (userTag === f.originalTag) {
        matchesCount += 1;
      } else {
        mismatches.push({
          findingId: f.id,
          transcriptId: t.id,
          intervieweeName: f.intervieweeName,
          question: f.question,
          quote: f.quote,
          userTag,
          aiOriginalTag: f.originalTag,
          aiReason: f.reason,
        });
      }
    }
  }

  const unlabeledCount = Math.max(0, totalQuotes - labeledCount);
  const mismatchCount = labeledCount - matchesCount;
  const matchRatePercent = labeledCount > 0 ? Math.round((matchesCount / labeledCount) * 100) : 0;

  return {
    totalQuotes,
    labeledCount,
    unlabeledCount,
    matchesCount,
    mismatchCount,
    matchRatePercent,
    mismatches,
  };
}

export function formatApiError(
  status: number,
  rawError?: string,
  context?: string,
): FormattedApiError {
  const cleanRaw = typeof rawError === 'string' ? rawError.trim() : '';
  const lower = cleanRaw.toLowerCase();
  const isRateLimit =
    status === 429 ||
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    lower.includes('quota');

  if (isRateLimit) {
    const scope = context ? ` while ${context}` : '';
    return {
      title: 'Rate limit reached (HTTP 429)',
      message: `Gemini API rate limit or quota reached${scope}. Wait a few seconds, then click Retry.`,
      isRateLimit: true,
    };
  }

  if (status === 503 || lower.includes('not configured') || lower.includes('secrets')) {
    return {
      title: 'AI service unavailable',
      message:
        cleanRaw ||
        'AI analysis service is temporarily unavailable on the server. Check Settings > Secrets and click Retry.',
      isRateLimit: false,
    };
  }

  if (status === 504 || lower.includes('timeout') || lower.includes('timed out')) {
    return {
      title: 'Request timed out',
      message:
        cleanRaw ||
        'The AI analysis request timed out before finishing. Click Retry to try again.',
      isRateLimit: false,
    };
  }

  return {
    title: 'API request failed',
    message:
      cleanRaw ||
      `The AI service returned an error${status ? ` (HTTP ${status})` : ''}. Click Retry to try again.`,
    isRateLimit: false,
  };
}

