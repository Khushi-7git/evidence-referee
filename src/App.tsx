import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { AlertCircle, ClipboardCheck, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import { AccuracyCheckView } from './components/AccuracyCheckView';
import { AssumptionSetupCard } from './components/AssumptionSetupCard';
import { ChangeLogView } from './components/ChangeLogView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FindingCard } from './components/FindingCard';
import { InterviewRoster } from './components/InterviewRoster';
import { ParticipantInterviewView } from './components/ParticipantInterviewView';
import { RubricView } from './components/RubricView';
import { ShareInterviewView } from './components/ShareInterviewView';
import { TopBar, type WorkspaceTab } from './components/TopBar';
import { TranscriptComposerCard } from './components/TranscriptComposerCard';
import { TranscriptInspectorView } from './components/TranscriptInspectorView';
import { VerdictBanner } from './components/VerdictBanner';
import { VerdictScreenView, type FollowUpQuestion } from './components/VerdictScreenView';
import {
  deleteSubmissionFromFirestore,
  getFounderIdToken,
  markSubmissionImportedInFirestore,
  subscribeAuthState,
  subscribeFounderInterviewLinks,
  subscribeFounderStudies,
  subscribeLinkSubmissions,
  updateSubmissionFindingsInFirestore,
  updateSubmissionProcessingResultInFirestore,
} from './lib/firebase';
import {
  MAX_FIXED_QUESTIONS,
  mergeLiveSubmissionsIntoTranscripts,
  MISSING_ASSUMPTION_ERROR,
  parseInterviewRoute,
  shouldAutoProcessSubmission,
  submissionToInterviewTranscript,
  type InterviewLinkRecord,
  type InterviewSubmissionRecord,
  type StudyRecord,
} from './lib/interview';
import { buildCachedSampleSession } from './lib/samples';
import {
  acceptFindingTag,
  changeFindingTag,
  computeVerdict,
  formatApiError,
  isValidEvidenceTag,
  mergeAiUsage,
  normalizeAiUsage,
  validatePassMark,
  verifyQuotesAgainstTranscript,
  type AiUsageStats,
  type EvidenceFinding,
  type EvidenceTag,
  type FormattedApiError,
  type FounderDecision,
  type InterviewTranscript,
  type PassMark,
  type RawGeminiFinding,
  type RejectedFinding,
  type TagChangeLogEntry,
} from './lib/referee';

const STORAGE_KEY = 'evidence_referee_state_v1';

interface PersistedState {
  assumption: string;
  passMark: PassMark;
  transcripts: InterviewTranscript[];
  changeLog: TagChangeLogEntry[];
  followUpQuestions: FollowUpQuestion[];
  founderDecision: FounderDecision | null;
  isSampleCached: boolean;
  userAccuracyLabels: Record<string, EvidenceTag>;
  accuracyComparisonRevealed: boolean;
}

const DEFAULT_STATE: PersistedState = {
  assumption: '',
  passMark: { requiredSupporters: 3, targetInterviews: 5 },
  transcripts: [],
  changeLog: [],
  followUpQuestions: [],
  founderDecision: null,
  isSampleCached: false,
  userAccuracyLabels: {},
  accuracyComparisonRevealed: false,
};

function sanitizeUserLabels(raw: unknown): Record<string, EvidenceTag> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, EvidenceTag> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (isValidEvidenceTag(v)) {
      result[k] = v;
    }
  }
  return result;
}

function loadInitialState(): PersistedState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    return {
      assumption: typeof parsed.assumption === 'string' ? parsed.assumption : '',
      passMark:
        parsed.passMark &&
        typeof parsed.passMark.requiredSupporters === 'number' &&
        typeof parsed.passMark.targetInterviews === 'number'
          ? parsed.passMark
          : DEFAULT_STATE.passMark,
      transcripts: Array.isArray(parsed.transcripts) ? parsed.transcripts : [],
      changeLog: Array.isArray(parsed.changeLog) ? parsed.changeLog : [],
      followUpQuestions: Array.isArray(parsed.followUpQuestions) ? parsed.followUpQuestions : [],
      founderDecision:
        parsed.founderDecision &&
        typeof parsed.founderDecision.choice === 'string' &&
        typeof parsed.founderDecision.reason === 'string'
          ? parsed.founderDecision
          : null,
      isSampleCached: Boolean(parsed.isSampleCached),
      userAccuracyLabels: sanitizeUserLabels(parsed.userAccuracyLabels),
      accuracyComparisonRevealed: Boolean(parsed.accuracyComparisonRevealed),
    };
  } catch {
    return DEFAULT_STATE;
  }
}

type TagFilter = 'All' | EvidenceTag;

interface FounderWorkspaceProps {
  onOpenParticipantRoute: (pathOrQuery: string) => void;
}

function FounderWorkspace({ onOpenParticipantRoute }: FounderWorkspaceProps) {
  const [state, setState] = useState<PersistedState>(loadInitialState);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('ledger');
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [selectedTranscriptId, setSelectedTranscriptId] = useState<string | 'all'>('all');
  const [tagFilter, setTagFilter] = useState<TagFilter>('All');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [serverError, setServerError] = useState<FormattedApiError | null>(null);
  const [lastRejectionNotice, setLastRejectionNotice] = useState<string | null>(null);
  const [isGeneratingQuestions, setIsGeneratingQuestions] = useState(false);
  const [questionsError, setQuestionsError] = useState<FormattedApiError | null>(null);
  const [isRunningLive, setIsRunningLive] = useState(false);
  const [liveProgressText, setLiveProgressText] = useState<string | null>(null);
  const [liveRunError, setLiveRunError] = useState<FormattedApiError | null>(null);
  const [liveRunResumeIndex, setLiveRunResumeIndex] = useState(0);

  const [studies, setStudies] = useState<StudyRecord[]>([]);
  const [studiesLoaded, setStudiesLoaded] = useState(false);
  const [links, setLinks] = useState<InterviewLinkRecord[]>([]);
  const [selectedLinkId, setSelectedLinkId] = useState<string>('');
  const [submissions, setSubmissions] = useState<InterviewSubmissionRecord[]>([]);
  const [liveFirestoreError, setLiveFirestoreError] = useState<string | null>(null);
  const [liveResponseError, setLiveResponseError] = useState<string | null>(null);

  const intervieweeInputRef = useRef<HTMLInputElement | null>(null);
  const processingInFlightRef = useRef<Set<string>>(new Set());
  const autoAttemptedRef = useRef<Set<string>>(new Set());
  const dismissedSubmissionIdsRef = useRef<Set<string>>(new Set());
  const prevLinkCountsRef = useRef<Map<string, number>>(new Map());
  const stateAssumptionRef = useRef(state.assumption);

  useEffect(() => {
    stateAssumptionRef.current = state.assumption;
  }, [state.assumption]);

  useEffect(() => {
    const unsubscribe = subscribeAuthState(({ authReady: ready, user }) => {
      setAuthReady(ready);
      setFirebaseUser(user);
    });
    return unsubscribe;
  }, []);

  const activeLink = useMemo(
    () => links.find((l) => l.linkId === selectedLinkId) ?? null,
    [links, selectedLinkId],
  );

  const activeStudy = useMemo(
    () => studies.find((s) => s.linkId === selectedLinkId) ?? null,
    [studies, selectedLinkId],
  );

  // Subscribe to founder studies & links whenever verified founder is signed in (regardless of active tab)
  useEffect(() => {
    if (!authReady || !firebaseUser?.uid || firebaseUser.emailVerified !== true) {
      setStudies([]);
      setStudiesLoaded(false);
      setLinks([]);
      setSubmissions([]);
      setSelectedLinkId('');
      setLiveFirestoreError(null);
      setLiveResponseError(null);
      autoAttemptedRef.current.clear();
      prevLinkCountsRef.current.clear();
      return;
    }

    setStudiesLoaded(false);

    const unsubStudies = subscribeFounderStudies(
      firebaseUser.uid,
      (nextStudies) => {
        setStudies(nextStudies);
        setStudiesLoaded(true);
      },
      (err) => {
        setLiveFirestoreError(err.message);
        setStudiesLoaded(true);
      },
    );

    const unsubLinks = subscribeFounderInterviewLinks(
      firebaseUser.uid,
      (nextLinks) => {
        setLinks(nextLinks);
        setLiveFirestoreError(null);

        // If any study link receives a brand-new response count increase, follow it automatically
        let newlySubmittedLinkId = '';
        for (const item of nextLinks) {
          const prevCount = prevLinkCountsRef.current.get(item.linkId);
          if (typeof prevCount === 'number' && item.responseCount > prevCount) {
            newlySubmittedLinkId = item.linkId;
          }
          prevLinkCountsRef.current.set(item.linkId, item.responseCount);
        }

        setSelectedLinkId((prev) => {
          if (newlySubmittedLinkId) return newlySubmittedLinkId;
          if (prev && nextLinks.some((item) => item.linkId === prev)) {
            return prev;
          }
          return nextLinks[0]?.linkId ?? '';
        });
      },
      (err) => {
        setLiveFirestoreError(err.message);
      },
    );

    return () => {
      unsubStudies();
      unsubLinks();
    };
  }, [authReady, firebaseUser?.uid, firebaseUser?.emailVerified]);

  // Subscribe to live submissions for the active study link (single bounded listener)
  useEffect(() => {
    if (!authReady || !firebaseUser?.uid || firebaseUser.emailVerified !== true || !activeLink?.linkId) {
      setSubmissions([]);
      return;
    }

    const unsubscribe = subscribeLinkSubmissions(
      activeLink.linkId,
      firebaseUser.uid,
      (nextSubs) => {
        setSubmissions(nextSubs);
      },
      (err) => {
        setLiveFirestoreError(err.message);
      },
    );

    return unsubscribe;
  }, [authReady, firebaseUser?.uid, firebaseUser?.emailVerified, activeLink?.linkId]);

  // Register active study metadata with server runtime for participant TTS & async post-submit analysis
  useEffect(() => {
    if (!authReady || !firebaseUser?.uid || firebaseUser.emailVerified !== true || !activeLink?.linkId || !studiesLoaded) {
      return;
    }
    const effectiveAssumption = (activeStudy?.assumption || stateAssumptionRef.current).trim();
    if (!effectiveAssumption) return;

    void (async () => {
      const idToken = await getFounderIdToken();
      if (!idToken) return;
      await fetch(`/api/studies/${encodeURIComponent(activeLink.linkId)}/prepare-tts`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          questions: activeLink.questions.slice(0, MAX_FIXED_QUESTIONS),
          assumption: effectiveAssumption,
          maxResponses: activeLink.maxResponses,
        }),
      }).catch(() => {});
    })();
  }, [authReady, firebaseUser?.uid, firebaseUser?.emailVerified, activeLink?.linkId, studiesLoaded, activeStudy?.assumption]);

  async function processSingleSubmission(
    sub: InterviewSubmissionRecord,
    forceRetry = false,
    assumptionOverride?: string,
  ): Promise<InterviewSubmissionRecord | null> {
    const studyForSub = studies.find((s) => s.linkId === sub.linkId) ?? activeStudy;
    const effectiveAssumption = (
      assumptionOverride?.trim() ||
      studyForSub?.assumption ||
      stateAssumptionRef.current
    ).trim();

    if (!effectiveAssumption) {
      if (!forceRetry && !studiesLoaded) {
        return null;
      }
      setLiveResponseError(MISSING_ASSUMPTION_ERROR);
      await updateSubmissionProcessingResultInFirestore({
        linkId: sub.linkId,
        submissionId: sub.submissionId,
        status: 'Failed',
        findings: [],
        rejectedFindings: [],
        processingError: MISSING_ASSUMPTION_ERROR,
      }).catch((err) => {
        setLiveResponseError(
          err instanceof Error ? err.message : 'Could not update response status in Firestore.',
        );
      });
      return null;
    }

    if (processingInFlightRef.current.has(sub.submissionId)) {
      return null;
    }
    processingInFlightRef.current.add(sub.submissionId);
    setLiveResponseError(null);

    try {
      if (forceRetry) {
        await updateSubmissionProcessingResultInFirestore({
          linkId: sub.linkId,
          submissionId: sub.submissionId,
          status: 'Processing',
          findings: [],
          rejectedFindings: [],
        });
      }

      const callProcessApi = async (token: string) =>
        fetch(`/api/interview/${encodeURIComponent(sub.linkId)}/process-submission`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            submissionId: sub.submissionId,
            assumption: effectiveAssumption,
            participantName: sub.participantName,
            transcript: sub.transcript,
            qaTurns: sub.qaTurns,
            forceRetry,
          }),
        });

      let idToken = await getFounderIdToken(false);
      if (!idToken) {
        throw new Error('Sign in with Google to process submissions.');
      }

      let resp = await callProcessApi(idToken);
      if (resp.status === 401) {
        idToken = await getFounderIdToken(true);
        if (idToken) {
          resp = await callProcessApi(idToken);
        }
      }

      const payload = (await resp.json().catch(() => ({}))) as {
        status?: 'Ready for review' | 'Failed';
        verified?: RawGeminiFinding[];
        rejected?: Array<RawGeminiFinding & { rejectionReason: string }>;
        usage?: AiUsageStats;
        error?: string;
      };

      if (!resp.ok || payload.status === 'Failed') {
        await updateSubmissionProcessingResultInFirestore({
          linkId: sub.linkId,
          submissionId: sub.submissionId,
          status: 'Failed',
          findings: [],
          rejectedFindings: [],
          processingError: payload.error || 'Could not tag response automatically. Click Retry.',
        });
        return null;
      }

      const safeName = sub.participantName.trim() || 'Participant';
      const findings: EvidenceFinding[] = (payload.verified ?? []).map((item, idx) => ({
        id: `${sub.submissionId}_f${idx}_${Math.random().toString(36).slice(2, 6)}`,
        transcriptId: sub.submissionId,
        intervieweeName: safeName,
        question: item.question,
        quote: item.quote,
        tag: item.tag,
        originalTag: item.tag,
        reason: item.reason,
        reviewStatus: 'pending',
      }));

      const rejectedFindings: RejectedFinding[] = (payload.rejected ?? []).map((item, idx) => ({
        id: `${sub.submissionId}_r${idx}`,
        question: item.question,
        quote: item.quote,
        tag: item.tag,
        reason: item.reason,
        rejectionReason: item.rejectionReason,
      }));

      await updateSubmissionProcessingResultInFirestore({
        linkId: sub.linkId,
        submissionId: sub.submissionId,
        status: 'Ready for review',
        findings,
        rejectedFindings,
        aiUsage: payload.usage,
      });

      return {
        ...sub,
        participantName: safeName,
        status: 'Ready for review',
        findings,
        rejectedFindings,
        aiUsage: payload.usage,
        processingError: undefined,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Tagging failed. Click Retry.';
      setLiveResponseError(msg);
      await updateSubmissionProcessingResultInFirestore({
        linkId: sub.linkId,
        submissionId: sub.submissionId,
        status: 'Failed',
        findings: [],
        rejectedFindings: [],
        processingError: msg,
      }).catch(() => {});
      return null;
    } finally {
      processingInFlightRef.current.delete(sub.submissionId);
    }
  }

  // Automatically tag incoming live submissions on ANY tab once studies finish loading
  useEffect(() => {
    if (!authReady || !firebaseUser?.uid || firebaseUser.emailVerified !== true || !studiesLoaded) {
      return;
    }
    const effectiveAssumption = (activeStudy?.assumption || state.assumption).trim();
    const hasEffectiveAssumption = effectiveAssumption.length > 0;

    for (const sub of submissions) {
      const attemptKey = `${sub.submissionId}:${sub.status}:${hasEffectiveAssumption ? 'withA' : 'noA'}`;
      const action = shouldAutoProcessSubmission({
        status: sub.status,
        processingError: sub.processingError,
        studiesLoaded,
        hasEffectiveAssumption,
        alreadyInFlight: processingInFlightRef.current.has(sub.submissionId),
        alreadyAttempted: autoAttemptedRef.current.has(attemptKey),
      });
      if (action === 'process' || action === 'mark_missing_assumption') {
        autoAttemptedRef.current.add(attemptKey);
        void processSingleSubmission(sub, action === 'process' && sub.status === 'Failed');
      }
    }
  }, [authReady, firebaseUser?.uid, firebaseUser?.emailVerified, studiesLoaded, submissions, activeStudy?.assumption, state.assumption]);

  // Automatically sync Ready-for-review live submissions into the main founder dashboard with exact name and details
  useEffect(() => {
    if (submissions.length === 0) return;

    const readySubs = submissions.filter((s) => s.status === 'Ready for review');
    if (readySubs.length === 0) return;

    setState((prev) => {
      const merged = mergeLiveSubmissionsIntoTranscripts({
        existing: prev.transcripts,
        readySubmissions: readySubs,
        isSampleCached: prev.isSampleCached,
        dismissedIds: dismissedSubmissionIdsRef.current,
      });

      if (!merged.didChange) {
        return prev;
      }

      const shouldAdoptStudy =
        (merged.replacedSample || prev.transcripts.length === 0 || !prev.assumption.trim()) &&
        Boolean(activeStudy?.assumption?.trim());

      return {
        ...prev,
        assumption: shouldAdoptStudy && activeStudy ? activeStudy.assumption : prev.assumption,
        passMark: shouldAdoptStudy && activeStudy ? activeStudy.passMark : prev.passMark,
        transcripts: merged.transcripts,
        isSampleCached: merged.replacedSample ? false : prev.isSampleCached,
      };
    });
  }, [submissions, activeStudy]);

  async function handleSyncSubmissionToLedger(
    sub: InterviewSubmissionRecord,
    assumptionOverride?: string,
  ): Promise<boolean> {
    dismissedSubmissionIdsRef.current.delete(sub.submissionId);
    let targetSub: InterviewSubmissionRecord | null = sub;

    if (sub.status !== 'Ready for review') {
      targetSub = await processSingleSubmission(sub, true, assumptionOverride);
      if (!targetSub) {
        return false;
      }
    }

    const studyForSub = studies.find((s) => s.linkId === targetSub.linkId) ?? activeStudy;
    const effectiveAssumption = (
      assumptionOverride?.trim() ||
      studyForSub?.assumption ||
      stateAssumptionRef.current
    ).trim();

    const converted = submissionToInterviewTranscript(targetSub);

    setState((prev) => {
      const merged = mergeLiveSubmissionsIntoTranscripts({
        existing: prev.transcripts,
        readySubmissions: [targetSub!],
        isSampleCached: prev.isSampleCached,
      });
      const shouldAdoptStudy =
        (merged.replacedSample || prev.transcripts.length === 0 || !prev.assumption.trim()) &&
        Boolean(effectiveAssumption);
      return {
        ...prev,
        assumption: shouldAdoptStudy ? effectiveAssumption : prev.assumption,
        passMark:
          shouldAdoptStudy && studyForSub?.passMark ? studyForSub.passMark : prev.passMark,
        transcripts: merged.transcripts,
        isSampleCached: false,
      };
    });

    if (!targetSub.importedToLedger) {
      await markSubmissionImportedInFirestore(targetSub.linkId, targetSub.submissionId).catch(
        () => {},
      );
    }

    setSelectedTranscriptId(converted.id);
    setTagFilter('All');
    setActiveTab('ledger');
    return true;
  }

  async function handleDeleteLiveSubmission(sub: InterviewSubmissionRecord): Promise<void> {
    await deleteSubmissionFromFirestore(sub.linkId, sub.submissionId);
    dismissedSubmissionIdsRef.current.add(sub.submissionId);
    setState((prev) => ({
      ...prev,
      transcripts: prev.transcripts.filter((t) => t.id !== sub.submissionId),
    }));
    setSelectedTranscriptId((prev) => (prev === sub.submissionId ? 'all' : prev));
  }

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }, [state]);

  const isLocked = state.transcripts.length > 0;
  const passMarkError = validatePassMark(state.passMark);

  const verdict = useMemo(
    () => computeVerdict(state.transcripts, state.passMark, state.changeLog.length),
    [state.transcripts, state.passMark, state.changeLog.length],
  );

  const filteredFindings = useMemo(() => {
    const list: EvidenceFinding[] = [];
    for (const t of state.transcripts) {
      if (selectedTranscriptId !== 'all' && t.id !== selectedTranscriptId) {
        continue;
      }
      for (const f of t.findings) {
        if (tagFilter !== 'All' && f.tag !== tagFilter) {
          continue;
        }
        list.push(f);
      }
    }
    return list;
  }, [state.transcripts, selectedTranscriptId, tagFilter]);

  async function handleGenerateFollowUpQuestions() {
    if (!state.assumption.trim() || isGeneratingQuestions) return;

    setIsGeneratingQuestions(true);
    setQuestionsError(null);

    const summaryLines = [
      `Supporting interviewees (accepted Strong): ${verdict.supportingInterviews} of ${verdict.requiredSupporters} required (${verdict.totalInterviews} logged).`,
      `Accepted Strong quotes: ${verdict.acceptedStrongCount}, Pending Strong: ${verdict.pendingStrongCount}, Weak: ${verdict.weakCount}, Discounted: ${verdict.discountedCount}.`,
    ];

    try {
      const response = await fetch('/api/followup-questions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assumption: state.assumption,
          summaryText: summaryLines.join(' '),
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        questions?: FollowUpQuestion[];
      };

      if (!response.ok || !Array.isArray(payload.questions)) {
        setQuestionsError(
          formatApiError(response.status, payload.error, 'generating follow-up questions'),
        );
        return;
      }

      setState((prev) => ({
        ...prev,
        followUpQuestions: payload.questions ?? [],
      }));
    } catch (err) {
      setQuestionsError(
        formatApiError(
          0,
          err instanceof Error ? err.message : 'Network error generating follow-up questions.',
          'generating follow-up questions',
        ),
      );
    } finally {
      setIsGeneratingQuestions(false);
    }
  }

  useEffect(() => {
    if (
      activeTab === 'verdict' &&
      state.assumption.trim().length > 0 &&
      state.followUpQuestions.length === 0 &&
      !isGeneratingQuestions &&
      !questionsError
    ) {
      void handleGenerateFollowUpQuestions();
    }
  }, [activeTab, state.assumption, state.followUpQuestions.length]);

  function handleJumpToComposer() {
    intervieweeInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => {
      intervieweeInputRef.current?.focus();
    }, 150);
  }

  function handleLoadSample() {
    const sample = buildCachedSampleSession();
    setState({
      assumption: sample.assumption,
      passMark: sample.passMark,
      transcripts: sample.transcripts,
      changeLog: [],
      followUpQuestions: sample.followUpQuestions,
      founderDecision: null,
      isSampleCached: true,
      userAccuracyLabels: {},
      accuracyComparisonRevealed: false,
    });
    setSelectedTranscriptId('all');
    setTagFilter('All');
    setServerError(null);
    setLiveRunError(null);
    setLiveRunResumeIndex(0);
    setLastRejectionNotice(null);
    setQuestionsError(null);
    setActiveTab('ledger');
  }

  async function handleRunLiveSample() {
    if (isRunningLive || state.transcripts.length === 0) return;
    setIsRunningLive(true);
    setServerError(null);
    setLiveRunError(null);
    setLastRejectionNotice(null);

    const total = state.transcripts.length;
    const workingTranscripts = [...state.transcripts];
    const startIdx = liveRunResumeIndex < total ? liveRunResumeIndex : 0;
    let totalRejected = 0;

    try {
      for (let i = startIdx; i < total; i++) {
        const existing = workingTranscripts[i];
        setLiveProgressText(`Running live (${i + 1} of ${total})...`);

        const response = await fetch('/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            assumption: state.assumption,
            intervieweeName: existing.intervieweeName,
            transcript: existing.transcript,
          }),
        });

        const payload = (await response.json().catch(() => ({}))) as {
          error?: string;
          verified?: RawGeminiFinding[];
          rejected?: Array<RawGeminiFinding & { rejectionReason: string }>;
          usage?: Partial<AiUsageStats>;
        };

        if (!response.ok) {
          setLiveRunResumeIndex(i);
          setLiveRunError(
            formatApiError(
              response.status,
              payload.error,
              `analyzing ${existing.intervieweeName} (${i + 1} of ${total})`,
            ),
          );
          if (i > startIdx) {
            setState((prev) => ({
              ...prev,
              transcripts: workingTranscripts,
            }));
          }
          return;
        }

        const clientCheck = verifyQuotesAgainstTranscript(
          payload.verified ?? [],
          existing.transcript,
        );
        const allRejectedRaw = [
          ...(Array.isArray(payload.rejected) ? payload.rejected : []),
          ...clientCheck.rejected,
        ];
        totalRejected += allRejectedRaw.length;

        const findings: EvidenceFinding[] = clientCheck.verified.map((item, idx) => ({
          id: `${existing.id}_live_f_${idx}`,
          transcriptId: existing.id,
          intervieweeName: existing.intervieweeName,
          question: item.question,
          quote: item.quote,
          tag: item.tag,
          originalTag: item.tag,
          reason: item.reason,
          reviewStatus: 'pending',
        }));

        const rejectedFindings: RejectedFinding[] = allRejectedRaw.map((item, idx) => ({
          id: `${existing.id}_live_rej_${idx}`,
          question: item.question,
          quote: item.quote,
          tag: item.tag,
          reason: item.reason,
          rejectionReason: item.rejectionReason,
        }));

        const usageDelta = normalizeAiUsage(
          payload.usage ?? { calls: 1, inputTokens: 0, outputTokens: 0, totalTokens: 0 },
        );

        workingTranscripts[i] = {
          ...existing,
          findings,
          rejectedFindings,
          aiUsage: mergeAiUsage(existing.aiUsage, usageDelta),
        };
      }

      setLiveRunResumeIndex(0);
      setState((prev) => ({
        ...prev,
        transcripts: workingTranscripts,
        changeLog: [],
        followUpQuestions: [],
        founderDecision: null,
        isSampleCached: false,
        userAccuracyLabels: {},
        accuracyComparisonRevealed: false,
      }));
      setSelectedTranscriptId('all');

      if (totalRejected > 0) {
        setLastRejectionNotice(
          `Live Gemini run complete across ${total} transcripts. ${totalRejected} non-verbatim ${totalRejected === 1 ? 'quote was' : 'quotes were'} rejected in code.`,
        );
      }
    } catch (err) {
      setLiveRunError(
        formatApiError(
          0,
          err instanceof Error ? err.message : 'Network error during live transcript analysis.',
          'running live analysis',
        ),
      );
    } finally {
      setIsRunningLive(false);
      setLiveProgressText(null);
    }
  }

  async function handleAnalyzeTranscript(
    intervieweeName: string,
    transcriptText: string,
    assumptionOverride?: string,
    passMarkOverride?: PassMark,
  ): Promise<boolean> {
    const effectiveAssumption = (assumptionOverride?.trim() || state.assumption.trim());
    if (!effectiveAssumption) {
      setServerError(
        formatApiError(
          400,
          'Enter a founder assumption before analyzing a transcript.',
          `analyzing ${intervieweeName}`,
        ),
      );
      return false;
    }

    setIsAnalyzing(true);
    setServerError(null);
    setLastRejectionNotice(null);

    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assumption: effectiveAssumption,
          intervieweeName,
          transcript: transcriptText,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        verified?: RawGeminiFinding[];
        rejected?: Array<RawGeminiFinding & { rejectionReason: string }>;
        usage?: Partial<AiUsageStats>;
      };

      if (!response.ok) {
        setServerError(
          formatApiError(response.status, payload.error, `analyzing ${intervieweeName}`),
        );
        return false;
      }

      // Defensive client-side enforcement of word-for-word rule in addition to server-side check
      const clientCheck = verifyQuotesAgainstTranscript(payload.verified ?? [], transcriptText);
      const allRejectedRaw = [
        ...(Array.isArray(payload.rejected) ? payload.rejected : []),
        ...clientCheck.rejected,
      ];

      const transcriptId = `tr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const findings: EvidenceFinding[] = clientCheck.verified.map((item, idx) => ({
        id: `${transcriptId}_f_${idx}`,
        transcriptId,
        intervieweeName,
        question: item.question,
        quote: item.quote,
        tag: item.tag,
        originalTag: item.tag,
        reason: item.reason,
        reviewStatus: 'pending',
      }));

      const rejectedFindings: RejectedFinding[] = allRejectedRaw.map((item, idx) => ({
        id: `${transcriptId}_rej_${idx}`,
        question: item.question,
        quote: item.quote,
        tag: item.tag,
        reason: item.reason,
        rejectionReason: item.rejectionReason,
      }));

      const aiUsage = normalizeAiUsage(
        payload.usage ?? { calls: 1, inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      );

      const newTranscript: InterviewTranscript = {
        id: transcriptId,
        intervieweeName,
        transcript: transcriptText,
        createdAt: new Date().toISOString(),
        findings,
        rejectedFindings,
        aiUsage,
      };

      setState((prev) => {
        const shouldAdoptAssumption = prev.transcripts.length === 0 && !prev.assumption.trim();
        return {
          ...prev,
          assumption: shouldAdoptAssumption ? effectiveAssumption : prev.assumption,
          passMark: shouldAdoptAssumption && passMarkOverride ? passMarkOverride : prev.passMark,
          transcripts: [newTranscript, ...prev.transcripts],
          isSampleCached: false,
        };
      });
      setSelectedTranscriptId(transcriptId);
      setActiveTab('ledger');

      if (rejectedFindings.length > 0) {
        setLastRejectionNotice(
          `${findings.length} verbatim ${findings.length === 1 ? 'quote' : 'quotes'} verified for ${intervieweeName}. ${rejectedFindings.length} non-verbatim ${rejectedFindings.length === 1 ? 'quote was' : 'quotes were'} rejected in code.`,
        );
      }

      return true;
    } catch (err) {
      setServerError(
        formatApiError(
          0,
          err instanceof Error
            ? err.message
            : 'Network error while reaching the Evidence Referee server.',
          `analyzing ${intervieweeName}`,
        ),
      );
      return false;
    } finally {
      setIsAnalyzing(false);
    }
  }

  function handleAcceptTag(transcriptId: string, findingId: string) {
    const matchedSub = submissions.find((s) => s.submissionId === transcriptId);
    setState((prev) => ({
      ...prev,
      transcripts: prev.transcripts.map((t) => {
        if (t.id !== transcriptId) return t;
        const nextFindings = t.findings.map((f) => (f.id === findingId ? acceptFindingTag(f) : f));
        if (matchedSub) {
          void updateSubmissionFindingsInFirestore({
            linkId: matchedSub.linkId,
            submissionId: matchedSub.submissionId,
            findings: nextFindings,
          }).catch(() => {});
        }
        return {
          ...t,
          findings: nextFindings,
        };
      }),
    }));
  }

  function handleChangeTag(
    transcriptId: string,
    findingId: string,
    newTag: EvidenceTag,
    reason: string,
  ): { ok: boolean; error?: string } {
    const targetTranscript = state.transcripts.find((t) => t.id === transcriptId);
    const targetFinding = targetTranscript?.findings.find((f) => f.id === findingId);
    if (!targetFinding) {
      return { ok: false, error: 'Finding could not be located.' };
    }

    const result = changeFindingTag(targetFinding, newTag, reason);
    if (!result.ok) {
      return { ok: false, error: result.error };
    }

    const matchedSub = submissions.find((s) => s.submissionId === transcriptId);
    setState((prev) => ({
      ...prev,
      transcripts: prev.transcripts.map((t) => {
        if (t.id !== transcriptId) return t;
        const nextFindings = t.findings.map((f) =>
          f.id === findingId ? result.updatedFinding : f,
        );
        if (matchedSub) {
          void updateSubmissionFindingsInFirestore({
            linkId: matchedSub.linkId,
            submissionId: matchedSub.submissionId,
            findings: nextFindings,
          }).catch(() => {});
        }
        return {
          ...t,
          findings: nextFindings,
        };
      }),
      changeLog: [result.logEntry, ...prev.changeLog],
    }));

    return { ok: true };
  }

  function handleResetSession() {
    setState(DEFAULT_STATE);
    setSelectedTranscriptId('all');
    setTagFilter('All');
    setServerError(null);
    setLiveRunError(null);
    setLiveRunResumeIndex(0);
    setLastRejectionNotice(null);
    setQuestionsError(null);
    setLiveProgressText(null);
    setActiveTab('ledger');
  }

  const tabs: Array<{ id: WorkspaceTab; label: string }> = [
    { id: 'ledger', label: 'Evidence Ledger' },
    { id: 'verdict', label: 'Verdict' },
    { id: 'share', label: 'Share Link' },
    { id: 'accuracy', label: 'Accuracy Check' },
    { id: 'changelog', label: `Change Log (${state.changeLog.length})` },
    { id: 'transcripts', label: `Transcripts (${state.transcripts.length})` },
    { id: 'rubric', label: 'Rubric' },
  ];

  return (
    <div id="top" className="min-h-screen flex flex-col bg-slate-50 text-slate-900 overflow-x-hidden">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        changeLogCount={state.changeLog.length}
        onJumpToComposer={handleJumpToComposer}
      />

      <main className="flex-1 max-w-[1360px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        <VerdictBanner
          verdict={verdict}
          assumption={state.assumption}
          isSampleCached={state.isSampleCached}
          isRunningLive={isRunningLive}
          liveProgressText={liveProgressText}
          liveRunError={liveRunError}
          onLoadSample={handleLoadSample}
          onRunLive={() => {
            void handleRunLiveSample();
          }}
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 space-y-5 min-w-0">
            <AssumptionSetupCard
              assumption={state.assumption}
              passMark={state.passMark}
              isLocked={isLocked}
              onAssumptionChange={(value) => {
                if (!isLocked) {
                  setState((prev) => ({ ...prev, assumption: value, followUpQuestions: [] }));
                }
              }}
              onPassMarkChange={(next) => {
                if (!isLocked) {
                  setState((prev) => ({ ...prev, passMark: next }));
                }
              }}
              onResetSession={handleResetSession}
            />

            <TranscriptComposerCard
              intervieweeInputRef={intervieweeInputRef}
              canSubmitAssumption={state.assumption.trim().length > 0}
              passMarkError={passMarkError}
              isAnalyzing={isAnalyzing || isRunningLive}
              serverError={serverError}
              onAnalyze={handleAnalyzeTranscript}
            />

            <InterviewRoster
              transcripts={state.transcripts}
              selectedTranscriptId={selectedTranscriptId}
              onSelectTranscript={(id) => {
                setSelectedTranscriptId(id);
                if (activeTab === 'changelog' || activeTab === 'rubric' || activeTab === 'verdict') {
                  setActiveTab('ledger');
                }
              }}
            />
          </div>

          <div className="lg:col-span-7 space-y-4 min-w-0">
            <div className="bg-white border border-slate-200 rounded-xl p-2 flex flex-wrap items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="Workspace tabs"
                className="flex flex-wrap items-center gap-1"
              >
                {tabs.map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      role="tab"
                      type="button"
                      aria-selected={isActive}
                      onClick={() => setActiveTab(tab.id)}
                      className={`px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isActive
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {activeTab === 'ledger' && (
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg max-w-full">
                  {(['All', 'Strong', 'Weak', 'Discounted'] as TagFilter[]).map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setTagFilter(tag)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        tagFilter === tag
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {activeTab !== 'share' && submissions.some((s) => s.status === 'Processing') && (
              <div
                role="status"
                className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-900 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-700 shrink-0" aria-hidden="true" />
                  <span>
                    Analyzing live interview from{' '}
                    <strong>
                      {submissions
                        .filter((s) => s.status === 'Processing')
                        .map((s) => s.participantName)
                        .join(', ')}
                    </strong>
                    ... Findings will appear here automatically.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('share')}
                  className="font-semibold underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  View live responses
                </button>
              </div>
            )}

            {activeTab !== 'share' && submissions.some((s) => s.status === 'Failed') && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" aria-hidden="true" />
                  <span>
                    Live interview analysis failed for{' '}
                    <strong>
                      {submissions
                        .filter((s) => s.status === 'Failed')
                        .map((s) => s.participantName)
                        .join(', ')}
                    </strong>
                    .
                  </span>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      const failed = submissions.find((s) => s.status === 'Failed');
                      if (failed) void processSingleSubmission(failed, true);
                    }}
                    className="inline-flex items-center gap-1 font-semibold underline cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    <span>Retry</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('share')}
                    className="font-semibold underline cursor-pointer"
                  >
                    Open Share Link
                  </button>
                </div>
              </div>
            )}

            {lastRejectionNotice && (
              <div
                role="status"
                className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start justify-between gap-3"
              >
                <div className="flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{lastRejectionNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('transcripts')}
                  className="font-semibold underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Inspect rejected
                </button>
              </div>
            )}

            {activeTab === 'ledger' && (
              <section aria-label="Verified evidence findings" className="space-y-4">
                {state.transcripts.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
                    <ClipboardCheck
                      className="w-8 h-8 text-slate-400 mx-auto mb-3"
                      aria-hidden="true"
                    />
                    <h3
                      className="text-base font-semibold text-slate-900"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      Ready for your first interview transcript
                    </h3>
                    <p className="text-sm text-slate-500 max-w-md mx-auto mt-1 mb-4">
                      Enter your assumption and pass mark on the left, paste a customer interview
                      transcript, or load a precomputed 5-interview sample dataset right away.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2.5">
                      <button
                        type="button"
                        onClick={handleLoadSample}
                        className="px-4 py-2 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg transition-colors cursor-pointer"
                      >
                        Load sample
                      </button>
                      <button
                        type="button"
                        onClick={handleJumpToComposer}
                        className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                      >
                        Paste First Transcript
                      </button>
                    </div>
                  </div>
                ) : filteredFindings.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
                    <p className="text-sm font-medium text-slate-700">
                      No verified quotes match the current filter.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTranscriptId('all');
                        setTagFilter('All');
                      }}
                      className="mt-3 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                    >
                      Clear filters
                    </button>
                  </div>
                ) : (
                  filteredFindings.map((finding) => (
                    <FindingCard
                      key={finding.id}
                      finding={finding}
                      onAccept={handleAcceptTag}
                      onChangeTag={handleChangeTag}
                    />
                  ))
                )}
              </section>
            )}

            {activeTab === 'verdict' && (
              <VerdictScreenView
                assumption={state.assumption}
                verdict={verdict}
                transcripts={state.transcripts}
                followUpQuestions={state.followUpQuestions}
                isGeneratingQuestions={isGeneratingQuestions}
                questionsError={questionsError}
                onGenerateQuestions={() => {
                  void handleGenerateFollowUpQuestions();
                }}
                founderDecision={state.founderDecision}
                onSaveDecision={(decision) => {
                  setState((prev) => ({
                    ...prev,
                    founderDecision: decision,
                  }));
                }}
              />
            )}

            {activeTab === 'share' && (
              <ShareInterviewView
                authReady={authReady}
                user={firebaseUser}
                assumption={state.assumption}
                passMark={state.passMark}
                studies={studies}
                links={links}
                selectedLinkId={selectedLinkId}
                onSelectLinkId={setSelectedLinkId}
                submissions={submissions}
                syncedTranscriptIds={state.transcripts.map((t) => t.id)}
                firestoreError={liveFirestoreError}
                onClearFirestoreError={() => setLiveFirestoreError(null)}
                responseError={liveResponseError}
                onProcessSubmission={(sub, forceRetry, assumptionOverride) =>
                  processSingleSubmission(sub, forceRetry, assumptionOverride)
                }
                onSyncSubmissionToLedger={handleSyncSubmissionToLedger}
                onDeleteSubmission={handleDeleteLiveSubmission}
                isImportingTranscript={isAnalyzing || isRunningLive}
                importError={serverError}
                onOpenParticipantRoute={onOpenParticipantRoute}
              />
            )}

            {activeTab === 'accuracy' && (
              <AccuracyCheckView
                transcripts={state.transcripts}
                userLabels={state.userAccuracyLabels}
                isRevealed={state.accuracyComparisonRevealed}
                onSetLabel={(findingId, tag) => {
                  setState((prev) => ({
                    ...prev,
                    userAccuracyLabels: {
                      ...prev.userAccuracyLabels,
                      [findingId]: tag,
                    },
                  }));
                }}
                onToggleReveal={(revealed) => {
                  setState((prev) => ({
                    ...prev,
                    accuracyComparisonRevealed: revealed,
                  }));
                }}
                onClearLabels={() => {
                  setState((prev) => ({
                    ...prev,
                    userAccuracyLabels: {},
                    accuracyComparisonRevealed: false,
                  }));
                }}
                onLoadSample={handleLoadSample}
                onJumpToComposer={handleJumpToComposer}
              />
            )}

            {activeTab === 'changelog' && <ChangeLogView entries={state.changeLog} />}

            {activeTab === 'transcripts' && (
              <TranscriptInspectorView
                transcripts={state.transcripts}
                selectedTranscriptId={selectedTranscriptId}
                onSelectTranscript={(id) => setSelectedTranscriptId(id)}
              />
            )}

            {activeTab === 'rubric' && <RubricView />}
          </div>
        </div>
      </main>
    </div>
  );
}

function readWindowLocation(): { pathname: string; search: string } {
  if (typeof window === 'undefined') {
    return { pathname: '/', search: '' };
  }
  return {
    pathname: window.location.pathname || '/',
    search: window.location.search || '',
  };
}

export default function App() {
  const [locationState, setLocationState] = useState(readWindowLocation);
  const [launchedFromFounder, setLaunchedFromFounder] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      setLocationState(readWindowLocation());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  function openParticipantRoute(pathOrQuery: string) {
    const trimmed = pathOrQuery.trim();
    let nextPathname = '/';
    let nextSearch = '';

    if (trimmed.startsWith('/')) {
      const qIdx = trimmed.indexOf('?');
      if (qIdx >= 0) {
        nextPathname = trimmed.slice(0, qIdx) || '/';
        nextSearch = trimmed.slice(qIdx);
      } else {
        nextPathname = trimmed;
      }
    } else {
      nextSearch = trimmed.startsWith('?') ? trimmed : `?${trimmed}`;
    }

    const nextUrl = `${nextPathname}${nextSearch}`;
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', nextUrl);
    }
    setLaunchedFromFounder(true);
    setLocationState({ pathname: nextPathname, search: nextSearch });
  }

  function exitParticipantPreview() {
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', '/');
    }
    setLaunchedFromFounder(false);
    setLocationState({ pathname: '/', search: '' });
  }

  const route = parseInterviewRoute(locationState.pathname, locationState.search);

  return (
    <ErrorBoundary>
      {route.mode === 'participant' ? (
        <ParticipantInterviewView
          linkId={route.linkId}
          isPreview={route.isPreview}
          onExitPreview={launchedFromFounder ? exitParticipantPreview : undefined}
        />
      ) : (
        <FounderWorkspace onOpenParticipantRoute={openParticipantRoute} />
      )}
    </ErrorBoundary>
  );
}
