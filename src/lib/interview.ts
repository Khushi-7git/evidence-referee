import type {
  AiUsageStats,
  EvidenceFinding,
  PassMark,
  RejectedFinding,
} from './referee';

export const MAX_ASSUMPTION_LENGTH = 500;
export const MAX_STUDY_TITLE_LENGTH = 140;
export const MAX_CONSENT_NOTICE_LENGTH = 2000;
export const MAX_QUESTION_LENGTH = 500;
export const MAX_FIXED_QUESTIONS = 5;
export const MAX_PARTICIPANT_NAME_LENGTH = 100;
export const MAX_TRANSCRIPT_LENGTH = 30000;
export const MAX_FOLLOWUPS_PER_QUESTION = 1;
export const MAX_RECORDING_SECONDS = 28;
export const DEFAULT_MAX_RESPONSES = 20;
export const MAX_RESPONSES_LIMIT = 100;

export const DEFAULT_STUDY_TITLE = 'Customer Workflow Discovery';

export const DEFAULT_CONSENT_NOTICE =
  'This interview is conducted by an AI interviewer on behalf of the study founder. Only your nickname and edited text transcript are stored so the founder can review your responses. Voice audio clips are converted to text by Gnani (and are not stored after transcription), and your text transcript is processed by Gemini. Other participants cannot see your answers.';

export const DEFAULT_FIXED_QUESTIONS: string[] = [
  'Walk me through the last time a client payment or invoice went overdue for you.',
  'What tools, workarounds, or manual steps did you use to handle it, and what did that cost you in time or money?',
  'When did you last spend time or budget trying to fix a workflow issue like this?',
];

export interface StudyRecord {
  linkId: string;
  ownerId: string;
  studyTitle: string;
  assumption: string;
  passMark: PassMark;
  consentNotice: string;
  questions: string[];
  maxResponses: number;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface InterviewLinkRecord {
  linkId: string;
  ownerId: string;
  studyTitle: string;
  consentNotice: string;
  questions: string[];
  isActive: boolean;
  maxResponses: number;
  responseCount: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface InterviewTurn {
  questionIndex: number;
  question: string;
  answer: string;
  followUpQuestion?: string;
  followUpAnswer?: string;
}

export type SubmissionProcessingStatus = 'Processing' | 'Ready for review' | 'Failed';

export interface InterviewSubmissionRecord {
  submissionId: string;
  linkId: string;
  ownerId: string;
  participantName: string;
  consentAccepted: boolean;
  consentAcceptedAt: string;
  transcript: string;
  qaTurns: InterviewTurn[];
  followUpCount: number;
  findings: EvidenceFinding[];
  rejectedFindings: RejectedFinding[];
  aiUsage?: AiUsageStats;
  processingError?: string;
  importedToLedger: boolean;
  status: SubmissionProcessingStatus;
  createdAt?: string;
  updatedAt?: string;
}

export type ParticipantStage = 'consent' | 'interview' | 'review' | 'saved';

export interface InterviewFlowState {
  stage: ParticipantStage;
  questions: string[];
  currentQuestionIndex: number;
  awaitingFollowUp: boolean;
  activeFollowUpQuestion: string | null;
  followUpsUsedForCurrent: number;
  turns: InterviewTurn[];
  consentAccepted: boolean;
  consentAcceptedAt: string | null;
  totalFollowUpsAsked: number;
}

export function createInitialInterviewState(questions: string[]): InterviewFlowState {
  const sanitized = questions
    .map((q) => q.trim())
    .filter((q) => q.length > 0)
    .slice(0, MAX_FIXED_QUESTIONS);

  return {
    stage: 'consent',
    questions: sanitized,
    currentQuestionIndex: 0,
    awaitingFollowUp: false,
    activeFollowUpQuestion: null,
    followUpsUsedForCurrent: 0,
    turns: [],
    consentAccepted: false,
    consentAcceptedAt: null,
    totalFollowUpsAsked: 0,
  };
}

export function acceptInterviewConsent(
  state: InterviewFlowState,
  timestamp = new Date().toISOString(),
): InterviewFlowState {
  if (state.questions.length === 0) {
    return state;
  }
  return {
    ...state,
    stage: 'interview',
    consentAccepted: true,
    consentAcceptedAt: timestamp,
    currentQuestionIndex: 0,
    awaitingFollowUp: false,
    activeFollowUpQuestion: null,
    followUpsUsedForCurrent: 0,
  };
}

export function canRequestNeutralFollowUp(state: InterviewFlowState): boolean {
  return (
    state.stage === 'interview' &&
    !state.awaitingFollowUp &&
    state.followUpsUsedForCurrent < MAX_FOLLOWUPS_PER_QUESTION
  );
}

/**
 * Advances the participant interview flow after submitting an answer.
 * Strictly enforces at most 1 neutral follow-up per fixed question in code.
 */
export function advanceInterviewTurn(
  state: InterviewFlowState,
  answerText: string,
  proposedFollowUp?: { shouldFollowUp: boolean; followUpQuestion?: string } | null,
): InterviewFlowState {
  if (state.stage !== 'interview') {
    return state;
  }

  const cleanAnswer = answerText.trim();
  if (!cleanAnswer) {
    return state;
  }

  const currentQuestion = state.questions[state.currentQuestionIndex] ?? '';

  if (state.awaitingFollowUp) {
    const updatedTurns = state.turns.map((turn, idx) =>
      idx === state.turns.length - 1
        ? {
            ...turn,
            followUpQuestion: state.activeFollowUpQuestion ?? turn.followUpQuestion,
            followUpAnswer: cleanAnswer,
          }
        : turn,
    );

    const nextIdx = state.currentQuestionIndex + 1;
    if (nextIdx >= state.questions.length) {
      return {
        ...state,
        stage: 'review',
        turns: updatedTurns,
        awaitingFollowUp: false,
        activeFollowUpQuestion: null,
        followUpsUsedForCurrent: 0,
      };
    }

    return {
      ...state,
      currentQuestionIndex: nextIdx,
      turns: updatedTurns,
      awaitingFollowUp: false,
      activeFollowUpQuestion: null,
      followUpsUsedForCurrent: 0,
    };
  }

  const nextTurns: InterviewTurn[] = [
    ...state.turns,
    {
      questionIndex: state.currentQuestionIndex,
      question: currentQuestion,
      answer: cleanAnswer,
    },
  ];

  const cleanFollowUpText =
    typeof proposedFollowUp?.followUpQuestion === 'string'
      ? proposedFollowUp.followUpQuestion.trim().slice(0, MAX_QUESTION_LENGTH)
      : '';

  if (
    canRequestNeutralFollowUp(state) &&
    proposedFollowUp?.shouldFollowUp === true &&
    cleanFollowUpText.length > 0
  ) {
    return {
      ...state,
      turns: nextTurns,
      awaitingFollowUp: true,
      activeFollowUpQuestion: cleanFollowUpText,
      followUpsUsedForCurrent: 1,
      totalFollowUpsAsked: state.totalFollowUpsAsked + 1,
    };
  }

  const nextIdx = state.currentQuestionIndex + 1;
  if (nextIdx >= state.questions.length) {
    return {
      ...state,
      stage: 'review',
      turns: nextTurns,
      awaitingFollowUp: false,
      activeFollowUpQuestion: null,
      followUpsUsedForCurrent: 0,
    };
  }

  return {
    ...state,
    currentQuestionIndex: nextIdx,
    turns: nextTurns,
    awaitingFollowUp: false,
    activeFollowUpQuestion: null,
    followUpsUsedForCurrent: 0,
  };
}

export function formatParticipantTranscript(
  participantName: string,
  turns: InterviewTurn[],
): string {
  const speaker = participantName.trim() || 'Participant';
  const lines: string[] = [];

  for (const turn of turns) {
    lines.push(`Interviewer: ${turn.question.trim()}`);
    lines.push(`${speaker}: ${turn.answer.trim()}`);
    if (turn.followUpQuestion && turn.followUpAnswer) {
      lines.push(`Interviewer: ${turn.followUpQuestion.trim()}`);
      lines.push(`${speaker}: ${turn.followUpAnswer.trim()}`);
    }
  }

  return lines.join('\n').slice(0, MAX_TRANSCRIPT_LENGTH);
}

/**
 * Extracts only participant-spoken/typed lines (never interviewer questions)
 * so post-submit quote verification and tagging run strictly on participant answers.
 */
export function extractParticipantAnswersOnly(
  editedTranscript: string,
  turns: InterviewTurn[],
  participantName?: string,
): string {
  const lines = editedTranscript
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const cleanSpeaker = participantName?.trim();
  const speakerPrefixRegex = cleanSpeaker
    ? new RegExp(`^${cleanSpeaker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:`, 'i')
    : null;

  // Also detect any single-token or multi-word speaker name used consistently in formatted transcripts
  const detectedSpeakers = new Set<string>(['participant', 'interviewee']);
  if (cleanSpeaker) {
    detectedSpeakers.add(cleanSpeaker.toLowerCase());
  }
  const candidateLabels = new Map<string, number>();
  for (const line of lines) {
    if (/^Interviewer\s*:/i.test(line)) continue;
    const colonIdx = line.indexOf(':');
    if (colonIdx > 0 && colonIdx < 40) {
      const label = line.slice(0, colonIdx).trim();
      const lower = label.toLowerCase();
      // Ignore numeric/timestamp labels (e.g. "10:30") or generic prose prefixes ("Note", "Budget")
      if (
        label &&
        !/\d/.test(label) &&
        !/^(note|notes|budget|cost|time|price|example|update|step|q\d+|a\d+)$/i.test(label)
      ) {
        candidateLabels.set(lower, (candidateLabels.get(lower) ?? 0) + 1);
      }
    }
  }
  for (const [label, count] of candidateLabels.entries()) {
    if (count >= 1 && (turns.length === 0 || count >= Math.min(2, turns.length))) {
      detectedSpeakers.add(label);
    }
  }

  const nonInterviewerLines = lines
    .filter((line) => !/^Interviewer\s*:/i.test(line))
    .map((line) => {
      if (speakerPrefixRegex && speakerPrefixRegex.test(line)) {
        return line.replace(speakerPrefixRegex, '').trim();
      }
      const colonIdx = line.indexOf(':');
      if (colonIdx > 0 && colonIdx < 40) {
        const prefix = line.slice(0, colonIdx).trim().toLowerCase();
        if (detectedSpeakers.has(prefix)) {
          return line.slice(colonIdx + 1).trim();
        }
      }
      return line;
    })
    .filter((line) => line.length > 0);

  if (nonInterviewerLines.length > 0) {
    return nonInterviewerLines.join('\n');
  }

  const fromTurns: string[] = [];
  for (const t of turns) {
    if (t.answer.trim()) fromTurns.push(t.answer.trim());
    if (t.followUpAnswer?.trim()) fromTurns.push(t.followUpAnswer.trim());
  }
  return fromTurns.join('\n');
}

export function generateLinkId(prefix = 'tok'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 18)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}_${rand}`.slice(0, 64);
}

export function buildShareInterviewUrl(origin: string, linkId: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}/interview/${encodeURIComponent(linkId)}`;
}

export function resolveShareOrigin(origin: string): {
  publicOrigin: string;
  isDevPreviewOrigin: boolean;
} {
  const cleanOrigin = origin.replace(/\/+$/, '');
  if (/^https:\/\/ais-dev-/.test(cleanOrigin)) {
    return {
      publicOrigin: cleanOrigin.replace(/^https:\/\/ais-dev-/, 'https://ais-pre-'),
      isDevPreviewOrigin: true,
    };
  }
  return {
    publicOrigin: cleanOrigin,
    isDevPreviewOrigin: false,
  };
}

export type AppEntryRoute =
  | { mode: 'founder' }
  | { mode: 'participant'; linkId: string; isPreview: boolean };

export function parseInterviewRoute(
  pathnameOrSearch: string,
  maybeSearch?: string,
): AppEntryRoute {
  let pathname = '';
  let search = '';

  if (typeof maybeSearch === 'string') {
    pathname = pathnameOrSearch;
    search = maybeSearch;
  } else if (pathnameOrSearch.startsWith('?')) {
    search = pathnameOrSearch;
  } else {
    pathname = pathnameOrSearch;
  }

  const params = new URLSearchParams(search);
  const preview = params.get('preview');
  if (preview === 'sample-interview') {
    return { mode: 'participant', linkId: 'sample-preview', isPreview: true };
  }

  const pathMatch = pathname.match(/^\/interview\/([a-zA-Z0-9_-]{8,64})\/?$/);
  if (pathMatch && pathMatch[1]) {
    return { mode: 'participant', linkId: pathMatch[1], isPreview: false };
  }

  const queryToken = params.get('interview')?.trim() ?? '';
  if (queryToken.length > 0) {
    return { mode: 'participant', linkId: queryToken, isPreview: false };
  }

  return { mode: 'founder' };
}

export function sanitizeLinkDraft(input: {
  studyTitle: string;
  consentNotice: string;
  questions: string[];
  assumption?: string;
  passMark?: PassMark;
  maxResponses?: number;
}):
  | {
      ok: true;
      studyTitle: string;
      consentNotice: string;
      questions: string[];
      assumption: string;
      passMark: PassMark;
      maxResponses: number;
    }
  | {
      ok: false;
      error: string;
    } {
  const studyTitle = input.studyTitle.trim().slice(0, MAX_STUDY_TITLE_LENGTH);
  const consentNotice = input.consentNotice.trim().slice(0, MAX_CONSENT_NOTICE_LENGTH);
  const assumption = (input.assumption ?? '').trim().slice(0, MAX_ASSUMPTION_LENGTH);
  const questions = input.questions
    .map((q) => q.trim().slice(0, MAX_QUESTION_LENGTH))
    .filter((q) => q.length > 0)
    .slice(0, MAX_FIXED_QUESTIONS);

  const requiredSupporters = Math.max(
    1,
    Math.min(50, Math.floor(input.passMark?.requiredSupporters ?? 3)),
  );
  const targetInterviews = Math.max(
    requiredSupporters,
    Math.min(100, Math.floor(input.passMark?.targetInterviews ?? 5)),
  );
  const maxResponses = Math.max(
    1,
    Math.min(MAX_RESPONSES_LIMIT, Math.floor(input.maxResponses ?? DEFAULT_MAX_RESPONSES)),
  );

  if (studyTitle.length < 2) {
    return { ok: false, error: 'Enter a neutral study title (at least 2 characters).' };
  }
  if (consentNotice.length < 10) {
    return { ok: false, error: 'Enter a consent notice (at least 10 characters).' };
  }
  if (questions.length === 0) {
    return { ok: false, error: 'Add at least 1 neutral question.' };
  }
  if (questions.length > MAX_FIXED_QUESTIONS) {
    return { ok: false, error: `You can configure up to ${MAX_FIXED_QUESTIONS} neutral questions.` };
  }
  if (questions.some((q) => q.length < 3)) {
    return { ok: false, error: 'Every question must be at least 3 characters long.' };
  }

  return {
    ok: true,
    studyTitle,
    consentNotice,
    questions,
    assumption,
    passMark: { requiredSupporters, targetInterviews },
    maxResponses,
  };
}

export const MISSING_ASSUMPTION_ERROR = 'Add a study assumption before tagging this response.';

export function isMissingAssumptionProcessingError(errorText?: string): boolean {
  if (!errorText) return false;
  return errorText.trim().toLowerCase() === MISSING_ASSUMPTION_ERROR.toLowerCase();
}

export function shouldAutoProcessSubmission(params: {
  status: SubmissionProcessingStatus;
  processingError?: string;
  studiesLoaded: boolean;
  hasEffectiveAssumption: boolean;
  alreadyInFlight: boolean;
  alreadyAttempted: boolean;
}): 'skip' | 'process' | 'mark_missing_assumption' {
  if (params.alreadyInFlight || params.alreadyAttempted) {
    return 'skip';
  }
  if (!params.studiesLoaded) {
    // Wait until founder studies finish loading from Firestore before deciding assumption is missing.
    return 'skip';
  }
  if (params.status === 'Processing') {
    return params.hasEffectiveAssumption ? 'process' : 'mark_missing_assumption';
  }
  if (
    params.status === 'Failed' &&
    params.hasEffectiveAssumption &&
    isMissingAssumptionProcessingError(params.processingError)
  ) {
    return 'process';
  }
  return 'skip';
}

export function submissionToInterviewTranscript(
  sub: InterviewSubmissionRecord,
): InterviewTranscriptLike {
  const safeName = sub.participantName.trim() || 'Participant';
  return {
    id: sub.submissionId,
    intervieweeName: safeName,
    transcript: sub.transcript,
    createdAt: sub.createdAt || sub.updatedAt || new Date().toISOString(),
    findings: (Array.isArray(sub.findings) ? sub.findings : []).map((f) => ({
      ...f,
      transcriptId: sub.submissionId,
      intervieweeName: safeName,
    })),
    rejectedFindings: Array.isArray(sub.rejectedFindings) ? sub.rejectedFindings : [],
    aiUsage: sub.aiUsage,
  };
}

export interface InterviewTranscriptLike {
  id: string;
  intervieweeName: string;
  transcript: string;
  createdAt: string;
  findings: EvidenceFinding[];
  rejectedFindings: RejectedFinding[];
  aiUsage?: AiUsageStats;
}

/**
 * Merges Ready-for-review live submissions into the main dashboard transcript list
 * without duplicating entries, preserving manually pasted transcripts, and keeping
 * exact participant names and tag states synchronized.
 */
export function mergeLiveSubmissionsIntoTranscripts(params: {
  existing: InterviewTranscriptLike[];
  readySubmissions: InterviewSubmissionRecord[];
  isSampleCached: boolean;
  dismissedIds?: ReadonlySet<string>;
}): {
  transcripts: InterviewTranscriptLike[];
  didChange: boolean;
  replacedSample: boolean;
} {
  const dismissed = params.dismissedIds;
  const incoming = params.readySubmissions
    .filter((sub) => sub.status === 'Ready for review' && !dismissed?.has(sub.submissionId))
    .map(submissionToInterviewTranscript);

  if (incoming.length === 0) {
    return { transcripts: params.existing, didChange: false, replacedSample: false };
  }

  const incomingById = new Map(incoming.map((item) => [item.id, item]));
  const baseList = params.isSampleCached ? [] : params.existing;
  const seenIds = new Set<string>();
  const next: InterviewTranscriptLike[] = [];

  // Put newly arrived live submissions (not yet in baseList) at the top, newest first
  const baseIds = new Set(baseList.map((item) => item.id));
  const brandNew = incoming
    .filter((item) => !baseIds.has(item.id))
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));

  for (const item of brandNew) {
    seenIds.add(item.id);
    next.push(item);
  }

  for (const item of baseList) {
    if (seenIds.has(item.id)) continue;
    const updated = incomingById.get(item.id);
    if (updated) {
      seenIds.add(updated.id);
      next.push(updated);
    } else {
      seenIds.add(item.id);
      next.push(item);
    }
  }

  const didChange =
    params.isSampleCached ||
    next.length !== params.existing.length ||
    JSON.stringify(next) !== JSON.stringify(params.existing);

  return {
    transcripts: didChange ? next : params.existing,
    didChange,
    replacedSample: params.isSampleCached && incoming.length > 0,
  };
}


