import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { EmailInvitePanel } from './EmailInvitePanel';
import {
  deleteSubmissionFromFirestore,
  getFounderIdToken,
  markSubmissionImportedInFirestore,
  saveStudyAndLinkToFirestore,
  signInFounderWithGoogle,
  signOutFounder,
  subscribeFounderInterviewLinks,
  subscribeFounderStudies,
  subscribeLinkSubmissions,
  toggleInterviewLinkActiveInFirestore,
  updateSubmissionFindingsInFirestore,
  updateSubmissionProcessingResultInFirestore,
} from '../lib/firebase';
import {
  buildShareInterviewUrl,
  DEFAULT_CONSENT_NOTICE,
  DEFAULT_FIXED_QUESTIONS,
  DEFAULT_MAX_RESPONSES,
  DEFAULT_STUDY_TITLE,
  generateLinkId,
  MAX_ASSUMPTION_LENGTH,
  MAX_CONSENT_NOTICE_LENGTH,
  MAX_FIXED_QUESTIONS,
  MAX_QUESTION_LENGTH,
  MAX_RESPONSES_LIMIT,
  MAX_STUDY_TITLE_LENGTH,
  resolveShareOrigin,
  sanitizeLinkDraft,
  type InterviewLinkRecord,
  type InterviewSubmissionRecord,
  type StudyRecord,
} from '../lib/interview';
import {
  acceptFindingTag,
  changeFindingTag,
  computeVerdict,
  type AiUsageStats,
  type EvidenceFinding,
  type EvidenceTag,
  type FormattedApiError,
  type InterviewTranscript,
  type PassMark,
  type RawGeminiFinding,
  type RejectedFinding,
} from '../lib/referee';
import { TagBadge } from './TagBadge';

interface ShareInterviewViewProps {
  authReady: boolean;
  user: User | null;
  assumption: string;
  passMark: PassMark;
  onImportSubmission: (intervieweeName: string, transcriptText: string) => Promise<boolean>;
  isImportingTranscript: boolean;
  importError: FormattedApiError | null;
  onOpenParticipantRoute: (searchQuery: string) => void;
}

const TAG_CHOICES: EvidenceTag[] = ['Strong', 'Weak', 'Discounted'];

export function ShareInterviewView({
  authReady,
  user,
  assumption,
  passMark,
  onImportSubmission,
  isImportingTranscript,
  importError,
  onOpenParticipantRoute,
}: ShareInterviewViewProps) {
  const [studies, setStudies] = useState<StudyRecord[]>([]);
  const [links, setLinks] = useState<InterviewLinkRecord[]>([]);
  const [selectedLinkId, setSelectedLinkId] = useState<string>('');
  const [submissions, setSubmissions] = useState<InterviewSubmissionRecord[]>([]);

  const [studyTitle, setStudyTitle] = useState(DEFAULT_STUDY_TITLE);
  const [studyAssumption, setStudyAssumption] = useState(assumption);
  const [requiredSupporters, setRequiredSupporters] = useState(passMark.requiredSupporters);
  const [targetInterviews, setTargetInterviews] = useState(passMark.targetInterviews);
  const [consentNotice, setConsentNotice] = useState(DEFAULT_CONSENT_NOTICE);
  const [questions, setQuestions] = useState<string[]>(DEFAULT_FIXED_QUESTIONS);
  const [maxResponses, setMaxResponses] = useState(DEFAULT_MAX_RESPONSES);
  const [isActive, setIsActive] = useState(true);

  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [saveBusy, setSaveBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<'public' | 'local' | null>(null);
  const [showEmailInvite, setShowEmailInvite] = useState(false);
  const [importingId, setImportingId] = useState<string | null>(null);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editingTagKey, setEditingTagKey] = useState<string | null>(null);
  const [draftNextTag, setDraftNextTag] = useState<EvidenceTag>('Weak');
  const [draftChangeReason, setDraftChangeReason] = useState('');
  const [tagActionError, setTagActionError] = useState<string | null>(null);

  const shareInputRef = useRef<HTMLInputElement | null>(null);
  const processingInFlightRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!studyAssumption.trim() && assumption.trim()) {
      setStudyAssumption(assumption);
    }
  }, [assumption]);

  useEffect(() => {
    if (!authReady || !user?.uid) {
      setStudies([]);
      setLinks([]);
      setSubmissions([]);
      setSelectedLinkId('');
      return;
    }

    const unsubStudies = subscribeFounderStudies(
      user.uid,
      (nextStudies) => {
        setStudies(nextStudies);
      },
      (err) => {
        setFirestoreError(err.message);
      },
    );

    const unsubLinks = subscribeFounderInterviewLinks(
      user.uid,
      (nextLinks) => {
        setLinks(nextLinks);
        setFirestoreError(null);
        setSelectedLinkId((prev) => {
          if (prev && nextLinks.some((item) => item.linkId === prev)) {
            return prev;
          }
          return nextLinks[0]?.linkId ?? '';
        });
      },
      (err) => {
        setFirestoreError(err.message);
      },
    );

    return () => {
      unsubStudies();
      unsubLinks();
    };
  }, [authReady, user?.uid]);

  const activeLink = useMemo(
    () => links.find((l) => l.linkId === selectedLinkId) ?? null,
    [links, selectedLinkId],
  );

  const activeStudy = useMemo(
    () => studies.find((s) => s.linkId === selectedLinkId) ?? null,
    [studies, selectedLinkId],
  );

  useEffect(() => {
    if (activeStudy) {
      setStudyTitle(activeStudy.studyTitle);
      setStudyAssumption(activeStudy.assumption);
      setRequiredSupporters(activeStudy.passMark.requiredSupporters);
      setTargetInterviews(activeStudy.passMark.targetInterviews);
      setConsentNotice(activeStudy.consentNotice);
      setQuestions(
        activeStudy.questions.length > 0
          ? activeStudy.questions.slice(0, MAX_FIXED_QUESTIONS)
          : DEFAULT_FIXED_QUESTIONS,
      );
      setMaxResponses(activeStudy.maxResponses);
      setIsActive(activeStudy.isActive);
    } else if (activeLink) {
      setStudyTitle(activeLink.studyTitle);
      setConsentNotice(activeLink.consentNotice);
      setQuestions(
        activeLink.questions.length > 0
          ? activeLink.questions.slice(0, MAX_FIXED_QUESTIONS)
          : DEFAULT_FIXED_QUESTIONS,
      );
      setMaxResponses(activeLink.maxResponses);
      setIsActive(activeLink.isActive);
    }
  }, [activeStudy, activeLink]);

  useEffect(() => {
    if (!authReady || !user?.uid || !activeLink?.linkId || !activeLink.createdAt) {
      setSubmissions([]);
      return;
    }

    const unsubscribe = subscribeLinkSubmissions(
      activeLink.linkId,
      user.uid,
      (nextSubs) => {
        setSubmissions(nextSubs);
      },
      (err) => {
        setFirestoreError(err.message);
      },
    );

    return unsubscribe;
  }, [authReady, user?.uid, activeLink?.linkId, activeLink?.createdAt]);

  // Register active study metadata with server runtime for participant question-audio & async post-submit analysis
  useEffect(() => {
    if (!authReady || !user?.uid || !activeLink?.linkId) return;
    const effectiveAssumption = (activeStudy?.assumption || studyAssumption || assumption).trim();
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
  }, [authReady, user?.uid, activeLink?.linkId, activeStudy?.assumption]);

  async function processSingleSubmission(sub: InterviewSubmissionRecord, forceRetry = false) {
    const effectiveAssumption = (activeStudy?.assumption || studyAssumption || assumption).trim();
    if (!effectiveAssumption) {
      await updateSubmissionProcessingResultInFirestore({
        linkId: sub.linkId,
        submissionId: sub.submissionId,
        status: 'Failed',
        findings: [],
        rejectedFindings: [],
        processingError: 'Add a study assumption before tagging this response.',
      });
      return;
    }

    if (processingInFlightRef.current.has(sub.submissionId)) {
      return;
    }
    processingInFlightRef.current.add(sub.submissionId);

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

      const idToken = await getFounderIdToken();
      if (!idToken) {
        throw new Error('Sign in with Google to process submissions.');
      }

      const resp = await fetch(
        `/api/interview/${encodeURIComponent(sub.linkId)}/process-submission`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            submissionId: sub.submissionId,
            assumption: effectiveAssumption,
            participantName: sub.participantName,
            transcript: sub.transcript,
            qaTurns: sub.qaTurns,
            forceRetry,
          }),
        },
      );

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
        return;
      }

      const findings: EvidenceFinding[] = (payload.verified ?? []).map((item, idx) => ({
        id: `${sub.submissionId}_f${idx}_${Math.random().toString(36).slice(2, 6)}`,
        transcriptId: sub.submissionId,
        intervieweeName: sub.participantName,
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
    } catch (err) {
      await updateSubmissionProcessingResultInFirestore({
        linkId: sub.linkId,
        submissionId: sub.submissionId,
        status: 'Failed',
        findings: [],
        rejectedFindings: [],
        processingError:
          err instanceof Error ? err.message : 'Tagging failed. Click Retry.',
      }).catch(() => {});
    } finally {
      processingInFlightRef.current.delete(sub.submissionId);
    }
  }

  // Automatic background tagging when a live submission arrives as "Processing"
  useEffect(() => {
    if (!authReady || !user?.uid) return;
    for (const sub of submissions) {
      if (sub.status === 'Processing' && !processingInFlightRef.current.has(sub.submissionId)) {
        void processSingleSubmission(sub, false);
      }
    }
  }, [authReady, user?.uid, submissions, activeStudy?.assumption, studyAssumption, assumption]);

  // Compute live Study Verdict strictly from founder-accepted Strong tags
  const studyVerdict = useMemo(() => {
    const readyTranscripts: InterviewTranscript[] = submissions
      .filter((s) => s.status === 'Ready for review')
      .map((s) => ({
        id: s.submissionId,
        intervieweeName: s.participantName,
        transcript: s.transcript,
        createdAt: s.createdAt ?? '',
        findings: s.findings,
        rejectedFindings: s.rejectedFindings,
        aiUsage: s.aiUsage,
      }));

    const pm: PassMark = {
      requiredSupporters: Math.max(1, requiredSupporters),
      targetInterviews: Math.max(requiredSupporters, targetInterviews),
    };
    return computeVerdict(readyTranscripts, pm, 0);
  }, [submissions, requiredSupporters, targetInterviews]);

  const { publicShareUrl, localShareUrl, isDevPreviewOrigin } = useMemo(() => {
    if (!selectedLinkId || typeof window === 'undefined') {
      return { publicShareUrl: '', localShareUrl: '', isDevPreviewOrigin: false };
    }
    const { publicOrigin, isDevPreviewOrigin: isDev } = resolveShareOrigin(window.location.origin);
    return {
      publicShareUrl: buildShareInterviewUrl(publicOrigin, selectedLinkId),
      localShareUrl: buildShareInterviewUrl(window.location.origin, selectedLinkId),
      isDevPreviewOrigin: isDev,
    };
  }, [selectedLinkId]);

  async function handleSignIn() {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signInFounderWithGoogle();
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Google sign-in did not complete. Please try again.',
      );
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSaveLink(createNew: boolean) {
    setFormError(null);
    setSaveNotice(null);

    if (!user?.uid) {
      setFormError('Sign in with Google first to create and save a voice interview study.');
      return;
    }

    if (studyAssumption.trim().length < 3) {
      setFormError('Enter your study assumption (at least 3 characters) before saving.');
      return;
    }

    const check = sanitizeLinkDraft({
      studyTitle,
      consentNotice,
      questions,
      assumption: studyAssumption,
      passMark: { requiredSupporters, targetInterviews },
      maxResponses,
    });
    if (!check.ok) {
      setFormError(check.error);
      return;
    }

    const isUpdate = !createNew && Boolean(activeLink);
    const targetId = isUpdate && activeLink ? activeLink.linkId : generateLinkId('tok');
    const effectiveIsActive = createNew ? true : isActive;

    setSaveBusy(true);
    try {
      await saveStudyAndLinkToFirestore({
        linkId: targetId,
        ownerId: user.uid,
        studyTitle: check.studyTitle,
        assumption: check.assumption,
        passMark: check.passMark,
        consentNotice: check.consentNotice,
        questions: check.questions,
        maxResponses: check.maxResponses,
        isActive: effectiveIsActive,
        isUpdate,
      });

      const idToken = await getFounderIdToken();
      let ttsMsg = '';
      if (idToken) {
        const ttsResp = await fetch(`/api/studies/${encodeURIComponent(targetId)}/prepare-tts`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            questions: check.questions,
            assumption: check.assumption,
            maxResponses: check.maxResponses,
          }),
        }).catch(() => null);
        const ttsJson = (await ttsResp?.json().catch(() => ({}))) as {
          cachedCount?: number;
          totalQuestions?: number;
          ttsAvailable?: boolean;
        };
        if (ttsJson?.ttsAvailable && typeof ttsJson.cachedCount === 'number') {
          ttsMsg = ` Cached ${ttsJson.cachedCount}/${ttsJson.totalQuestions} Gnani voice clips.`;
        } else {
          ttsMsg = ' Question text ready (voice clips will fall back to text if Gnani TTS is unavailable).';
        }
      }

      setIsActive(effectiveIsActive);
      setSelectedLinkId(targetId);
      setSaveNotice(
        (isUpdate ? 'Updated study link in Firestore.' : 'Created new voice interview study.') +
          ttsMsg,
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save interview study.');
    } finally {
      setSaveBusy(false);
    }
  }

  async function handleToggleActive() {
    if (!activeLink) return;
    setSaveBusy(true);
    setFormError(null);
    try {
      await toggleInterviewLinkActiveInFirestore(activeLink.linkId, !activeLink.isActive);
      setSaveNotice(!activeLink.isActive ? 'Interview link reopened.' : 'Interview link closed.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not update link status.');
    } finally {
      setSaveBusy(false);
    }
  }

  async function handleCopyUrl(kind: 'public' | 'local', url: string) {
    if (!url) return;
    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(url);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied && typeof document !== 'undefined') {
      try {
        const temp = document.createElement('textarea');
        temp.value = url;
        temp.setAttribute('readonly', '');
        temp.style.position = 'fixed';
        temp.style.opacity = '0';
        document.body.appendChild(temp);
        temp.select();
        copied = document.execCommand('copy');
        document.body.removeChild(temp);
      } catch {
        copied = false;
      }
    }

    if (!copied && kind === 'public' && shareInputRef.current) {
      shareInputRef.current.focus();
      shareInputRef.current.select();
    }

    if (copied) {
      setCopiedUrl(kind);
      window.setTimeout(() => setCopiedUrl(null), 2000);
    }
  }

  async function handleAcceptSubmissionTag(sub: InterviewSubmissionRecord, findingId: string) {
    setTagActionError(null);
    const updated = sub.findings.map((f) =>
      f.id === findingId ? acceptFindingTag(f) : f,
    );
    try {
      await updateSubmissionFindingsInFirestore({
        linkId: sub.linkId,
        submissionId: sub.submissionId,
        findings: updated,
      });
    } catch (err) {
      setTagActionError(err instanceof Error ? err.message : 'Could not accept tag.');
    }
  }

  async function handleSaveSubmissionTagChange(
    sub: InterviewSubmissionRecord,
    finding: EvidenceFinding,
  ) {
    setTagActionError(null);
    if (!draftChangeReason.trim()) {
      setTagActionError('Enter a brief reason before changing a tag.');
      return;
    }
    try {
      const result = changeFindingTag(finding, draftNextTag, draftChangeReason);
      if ('error' in result) {
        setTagActionError(result.error);
        return;
      }
      const updated = sub.findings.map((f) =>
        f.id === finding.id ? result.updatedFinding : f,
      );
      await updateSubmissionFindingsInFirestore({
        linkId: sub.linkId,
        submissionId: sub.submissionId,
        findings: updated,
      });
      setEditingTagKey(null);
      setDraftChangeReason('');
    } catch (err) {
      setTagActionError(err instanceof Error ? err.message : 'Could not update tag.');
    }
  }

  async function handleDeleteSubmission(sub: InterviewSubmissionRecord) {
    setDeletingId(sub.submissionId);
    setFirestoreError(null);
    try {
      await deleteSubmissionFromFirestore(sub.linkId, sub.submissionId);
      setConfirmDeleteId(null);
    } catch (err) {
      setFirestoreError(err instanceof Error ? err.message : 'Could not delete response.');
    } finally {
      setDeletingId(null);
    }
  }

  async function handleImport(sub: InterviewSubmissionRecord) {
    if (!assumption.trim()) {
      setFormError('Enter your Founder Assumption on the left before importing to the main ledger.');
      return;
    }
    setImportingId(sub.submissionId);
    setFormError(null);
    try {
      const ok = await onImportSubmission(sub.participantName, sub.transcript);
      if (ok && !sub.importedToLedger) {
        await markSubmissionImportedInFirestore(sub.linkId, sub.submissionId);
      }
    } finally {
      setImportingId(null);
    }
  }

  return (
    <div className="space-y-4">
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2
              className="text-base font-semibold text-slate-900"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Shareable Voice Interview Study
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 max-w-2xl">
              Create a study with your assumption, pass mark, and up to {MAX_FIXED_QUESTIONS} neutral questions. Participants get an isolated <span className="font-mono">/interview/&#123;token&#125;</span> link with Gnani voice playback, 28s WAV recording, and a Type instead box, while your dashboard updates live.
            </p>
          </div>

          <button
            type="button"
            onClick={() => onOpenParticipantRoute('?preview=sample-interview')}
            data-testid="preview-interview-link"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Preview participant flow</span>
          </button>
        </div>

        <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          {!authReady ? (
            <span className="text-xs text-slate-500 inline-flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              <span>Checking Google session...</span>
            </span>
          ) : user ? (
            <div className="flex flex-wrap items-center justify-between gap-3 w-full">
              <div className="text-xs text-slate-600">
                <span>Signed in as </span>
                <strong className="text-slate-900">{user.email || user.displayName || user.uid}</strong>
              </div>
              <button
                type="button"
                onClick={() => {
                  void signOutFounder();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sign out</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 w-full">
              <p className="text-xs text-slate-600">
                Sign in with Google to create voice interview studies, cache question audio, and review participant responses live.
              </p>
              <button
                type="button"
                disabled={authBusy}
                onClick={() => {
                  void handleSignIn();
                }}
                data-testid="founder-google-signin"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:bg-slate-300 cursor-pointer whitespace-nowrap shrink-0"
              >
                {authBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Sign in with Google</span>
              </button>
            </div>
          )}
        </div>

        {authError && (
          <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {authError}
          </div>
        )}
        {firestoreError && (
          <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {firestoreError}
          </div>
        )}
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3
            className="text-sm font-semibold text-slate-900"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Study Setup &amp; Neutral Questions
          </h3>

          {links.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 min-w-0 w-full sm:w-auto">
              <label htmlFor="select-saved-link" className="text-xs text-slate-500 shrink-0">
                Active Study:
              </label>
              <select
                id="select-saved-link"
                value={selectedLinkId}
                onChange={(e) => setSelectedLinkId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 max-w-full min-w-0 w-full sm:w-auto truncate"
              >
                {links.map((l) => (
                  <option key={l.linkId} value={l.linkId}>
                    {l.studyTitle} ({l.responseCount}/{l.maxResponses} · {l.isActive ? 'Open' : 'Closed'})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div>
          <label htmlFor="study-assumption-input" className="block text-xs font-medium text-slate-700 mb-1">
            Study Assumption (founder-only — never shown to participants)
          </label>
          <textarea
            id="study-assumption-input"
            rows={2}
            maxLength={MAX_ASSUMPTION_LENGTH}
            value={studyAssumption}
            onChange={(e) => setStudyAssumption(e.target.value)}
            placeholder="e.g., Independent studios spend 3+ hours a month chasing unpaid invoices and pay for workaround tools."
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="study-title-input" className="block text-xs font-medium text-slate-700 mb-1">
              Neutral Study Title (shown to participants)
            </label>
            <input
              id="study-title-input"
              type="text"
              maxLength={MAX_STUDY_TITLE_LENGTH}
              value={studyTitle}
              onChange={(e) => setStudyTitle(e.target.value)}
              placeholder="e.g., Studio Billing Discovery"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700 mb-1">
              Pass Mark (founder-only)
            </span>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={1}
                max={50}
                aria-label="Study required supporting people"
                value={requiredSupporters}
                onChange={(e) => {
                  const val = Math.max(1, Number.parseInt(e.target.value || '1', 10));
                  setRequiredSupporters(val);
                  if (targetInterviews < val) setTargetInterviews(val);
                }}
                className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs font-mono tabular-nums text-slate-900"
              />
              <span className="text-xs text-slate-500">of</span>
              <input
                type="number"
                min={requiredSupporters}
                max={100}
                aria-label="Study target interviewees"
                value={targetInterviews}
                onChange={(e) =>
                  setTargetInterviews(
                    Math.max(requiredSupporters, Number.parseInt(e.target.value || '1', 10)),
                  )
                }
                className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs font-mono tabular-nums text-slate-900"
              />
              <span className="text-xs text-slate-500">people</span>
            </div>
          </div>

          <div>
            <label htmlFor="max-responses-input" className="block text-xs font-medium text-slate-700 mb-1">
              Max Responses Per Link (1–{MAX_RESPONSES_LIMIT})
            </label>
            <input
              id="max-responses-input"
              type="number"
              min={1}
              max={MAX_RESPONSES_LIMIT}
              value={maxResponses}
              onChange={(e) =>
                setMaxResponses(
                  Math.max(1, Math.min(MAX_RESPONSES_LIMIT, Number.parseInt(e.target.value || '20', 10))),
                )
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono tabular-nums text-slate-900"
            />
          </div>
        </div>

        <div>
          <label htmlFor="consent-notice-input" className="block text-xs font-medium text-slate-700 mb-1">
            Consent Notice (discloses AI interviewer, Gnani audio, Gemini text, no audio storage)
          </label>
          <textarea
            id="consent-notice-input"
            rows={3}
            maxLength={MAX_CONSENT_NOTICE_LENGTH}
            value={consentNotice}
            onChange={(e) => setConsentNotice(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 leading-relaxed focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-700">
              Neutral Questions ({questions.length} / {MAX_FIXED_QUESTIONS} max)
            </span>
            <button
              type="button"
              onClick={() => setQuestions(DEFAULT_FIXED_QUESTIONS)}
              className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
            >
              Reset to neutral defaults
            </button>
          </div>

          <div className="space-y-2">
            {questions.map((q, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <span className="w-6 text-xs font-mono tabular-nums text-slate-500 text-right shrink-0">
                  {idx + 1}.
                </span>
                <input
                  type="text"
                  maxLength={MAX_QUESTION_LENGTH}
                  aria-label={`Fixed question ${idx + 1}`}
                  value={q}
                  onChange={(e) =>
                    setQuestions((prev) => prev.map((item, i) => (i === idx ? e.target.value : item)))
                  }
                  placeholder={`Enter neutral question #${idx + 1}`}
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
                {questions.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Remove question ${idx + 1}`}
                    onClick={() => setQuestions((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-2 text-slate-400 hover:text-rose-700 rounded-lg hover:bg-rose-50 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {questions.length < MAX_FIXED_QUESTIONS && (
            <button
              type="button"
              onClick={() => setQuestions((prev) => [...prev, ''])}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Question</span>
            </button>
          )}
        </div>

        {formError && (
          <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {formError}
          </div>
        )}
        {saveNotice && (
          <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            {saveNotice}
          </div>
        )}

        <div className="pt-2 flex flex-wrap items-center gap-2.5">
          {activeLink ? (
            <>
              <button
                type="button"
                disabled={saveBusy || !user}
                onClick={() => {
                  void handleSaveLink(false);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:bg-slate-300 cursor-pointer"
              >
                {saveBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                <span>Save Study &amp; Cache Voice</span>
              </button>
              <button
                type="button"
                disabled={saveBusy || !user}
                onClick={() => {
                  void handleSaveLink(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Create New Study Link</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={saveBusy || !user}
              onClick={() => {
                void handleSaveLink(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:bg-slate-300 cursor-pointer"
            >
              {saveBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              <span>Create Study &amp; Generate Link</span>
            </button>
          )}
        </div>

        {activeLink && publicShareUrl && (
          <div
            data-testid="published-share-url-box"
            className="mt-3 pt-4 border-t border-slate-200 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-900">
                Shareable Participant Link ({activeLink.responseCount} / {activeLink.maxResponses} responses)
              </span>
              <span className={activeLink.isActive ? 'text-emerald-700 font-medium' : 'text-rose-700 font-medium'}>
                {activeLink.isActive ? 'Open' : 'Closed'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={shareInputRef}
                type="text"
                readOnly
                aria-label="Shareable interview link URL"
                value={publicShareUrl}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full sm:w-auto sm:flex-1 min-w-0 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-800"
              />
              <button
                type="button"
                onClick={() => {
                  void handleCopyUrl('public', publicShareUrl);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer whitespace-nowrap"
              >
                {copiedUrl === 'public' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedUrl === 'public' ? 'Copied' : 'Copy Link'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowEmailInvite((prev) => !prev)}
                data-testid="email-invite-button"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer whitespace-nowrap"
              >
                <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Email invite</span>
              </button>
              {isDevPreviewOrigin && localShareUrl && (
                <button
                  type="button"
                  onClick={() => {
                    void handleCopyUrl('local', localShareUrl);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                >
                  {copiedUrl === 'local' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedUrl === 'local' ? 'Copied Dev URL' : 'Copy Dev URL'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  onOpenParticipantRoute(`/interview/${encodeURIComponent(activeLink.linkId)}`)
                }
                data-testid="open-interview-button"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Open Interview</span>
              </button>
              <button
                type="button"
                disabled={saveBusy}
                onClick={() => {
                  void handleToggleActive();
                }}
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer whitespace-nowrap"
              >
                {activeLink.isActive ? 'Close Link' : 'Reopen Link'}
              </button>
            </div>
            {isDevPreviewOrigin && (
              <p className="text-xs text-slate-500">
                Use <strong>Open Interview</strong> to test in this window. External participants use the Shared App URL above after you share this app in AI Studio.
              </p>
            )}
            {showEmailInvite && (
              <EmailInvitePanel
                key={activeLink.linkId}
                interviewLink={publicShareUrl}
                studyTitle={activeLink.studyTitle}
                defaultFounderName={user?.displayName || ''}
                onClose={() => setShowEmailInvite(false)}
              />
            )}
          </div>
        )}
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
          <div>
            <h3
              className="text-sm font-semibold text-slate-900"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Live Study Responses ({submissions.length})
            </h3>
            <p className="text-xs text-slate-500">
              Updates live in real time. Post-submit tagging checks participant answers only; only founder-accepted Strong tags count towards the verdict.
            </p>
          </div>

          {activeLink && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs tabular-nums">
              <span className="text-slate-500">Study Verdict: </span>
              <strong className="text-slate-900">
                {studyVerdict.supportingInterviews} of {studyVerdict.requiredSupporters}
              </strong>
              <span className="text-slate-500">
                {' '}accepted supporters ({studyVerdict.acceptedStrongCount} accepted Strong · {studyVerdict.pendingStrongCount} pending Strong)
              </span>
            </div>
          )}
        </div>

        {tagActionError && (
          <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {tagActionError}
          </div>
        )}

        {importError && (
          <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {importError.title}: {importError.message}
          </div>
        )}

        {!user ? (
          <p className="text-xs text-slate-500">
            Sign in with Google above to view responses saved for your studies.
          </p>
        ) : submissions.length === 0 ? (
          <p className="text-xs text-slate-500">
            No participant responses submitted for this study yet. Share the link above to collect voice or typed interviews.
          </p>
        ) : (
          <div className="space-y-3">
            {submissions.map((sub) => (
              <div
                key={sub.submissionId}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        {sub.participantName}
                      </span>
                      <span
                        className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                          sub.status === 'Ready for review'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : sub.status === 'Failed'
                              ? 'bg-rose-50 text-rose-800 border border-rose-200'
                              : 'bg-blue-50 text-blue-800 border border-blue-200'
                        }`}
                      >
                        {sub.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                      {sub.createdAt ? new Date(sub.createdAt).toLocaleString() : 'Saving timestamp...'} ·{' '}
                      {sub.qaTurns.length} answers · {sub.followUpCount} follow-up{sub.followUpCount === 1 ? '' : 's'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {sub.status === 'Failed' && (
                      <button
                        type="button"
                        onClick={() => {
                          void processSingleSubmission(sub, true);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-rose-900 bg-white border border-rose-300 rounded-lg hover:bg-rose-50 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" aria-hidden="true" />
                        <span>Retry Tagging</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isImportingTranscript || importingId === sub.submissionId}
                      onClick={() => {
                        void handleImport(sub);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:bg-slate-300 cursor-pointer"
                    >
                      {importingId === sub.submissionId ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{sub.importedToLedger ? 'Re-sync to Ledger' : 'Send to Ledger'}</span>
                    </button>

                    {confirmDeleteId === sub.submissionId ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={deletingId === sub.submissionId}
                          onClick={() => {
                            void handleDeleteSubmission(sub);
                          }}
                          className="px-2.5 py-1.5 text-xs font-semibold text-white bg-rose-700 rounded-lg hover:bg-rose-800 cursor-pointer"
                        >
                          {deletingId === sub.submissionId ? 'Deleting...' : 'Confirm Delete'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1.5 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Delete response from ${sub.participantName}`}
                        onClick={() => setConfirmDeleteId(sub.submissionId)}
                        className="p-1.5 text-slate-400 hover:text-rose-700 rounded-lg hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {sub.status === 'Processing' && (
                  <div className="flex items-center gap-2 text-xs text-blue-800 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                    <span>Running tagging and word-for-word verification on participant answers...</span>
                  </div>
                )}

                {sub.status === 'Failed' && (
                  <div className="flex items-center gap-2 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{sub.processingError || 'Automatic tagging failed. Click Retry Tagging above.'}</span>
                  </div>
                )}

                <pre className="text-xs text-slate-700 whitespace-pre-wrap break-words font-sans bg-white border border-slate-200 rounded-lg p-3 max-h-48 overflow-y-auto leading-relaxed">
                  {sub.transcript}
                </pre>

                {sub.status === 'Ready for review' && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-700">
                      Extracted Evidence Tags ({sub.findings.length} verified · {sub.rejectedFindings.length} rejected)
                    </div>

                    {sub.findings.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        No verbatim quotes extracted from participant answers.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {sub.findings.map((finding) => {
                          const editKey = `${sub.submissionId}:${finding.id}`;
                          const isEditing = editingTagKey === editKey;
                          const isAccepted =
                            finding.reviewStatus === 'accepted' || finding.reviewStatus === 'changed';
                          return (
                            <div
                              key={finding.id}
                              className="bg-white border border-slate-200 rounded-lg p-3 space-y-2"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <TagBadge tag={finding.tag} />
                                  <span className="text-xs text-slate-500">
                                    {isAccepted ? 'Founder accepted (counts in verdict)' : 'Pending review (not counted yet)'}
                                  </span>
                                </div>

                                <div className="flex items-center gap-1.5">
                                  {finding.reviewStatus !== 'accepted' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        void handleAcceptSubmissionTag(sub, finding.id);
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 cursor-pointer"
                                    >
                                      <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                                      <span>Accept</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingTagKey(isEditing ? null : editKey);
                                      setDraftNextTag(finding.tag);
                                      setDraftChangeReason(finding.changeReason ?? '');
                                      setTagActionError(null);
                                    }}
                                    className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                                  >
                                    {isEditing ? 'Cancel' : 'Change tag'}
                                  </button>
                                </div>
                              </div>

                              <p className="text-xs font-medium text-slate-900">
                                &ldquo;{finding.quote}&rdquo;
                              </p>
                              <p className="text-xs text-slate-500">
                                Q: {finding.question} · {finding.reason}
                              </p>

                              {finding.changeReason && (
                                <p className="text-xs text-slate-600 italic">
                                  Override reason: {finding.changeReason}
                                </p>
                              )}

                              {isEditing && (
                                <div className="pt-2 border-t border-slate-200 space-y-2">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {TAG_CHOICES.map((choice) => (
                                      <button
                                        key={choice}
                                        type="button"
                                        onClick={() => setDraftNextTag(choice)}
                                        className={`px-2.5 py-1 text-xs font-medium rounded-md border cursor-pointer ${
                                          draftNextTag === choice
                                            ? 'bg-slate-900 text-white border-slate-900'
                                            : 'bg-white text-slate-700 border-slate-300'
                                        }`}
                                      >
                                        {choice}
                                      </button>
                                    ))}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <input
                                      type="text"
                                      value={draftChangeReason}
                                      onChange={(e) => setDraftChangeReason(e.target.value)}
                                      placeholder="Reason for changing tag (required)"
                                      className="flex-1 min-w-[180px] rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        void handleSaveSubmissionTagChange(sub, finding);
                                      }}
                                      className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer shrink-0"
                                    >
                                      Save
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
