import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Mic,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { convertRecordedBlobTo16kMonoWav } from '../lib/audioWav';
import {
  fetchInterviewLinkForParticipant,
  submitParticipantTranscriptToFirestore,
} from '../lib/firebase';
import {
  acceptInterviewConsent,
  advanceInterviewTurn,
  canRequestNeutralFollowUp,
  createInitialInterviewState,
  DEFAULT_CONSENT_NOTICE,
  DEFAULT_FIXED_QUESTIONS,
  DEFAULT_MAX_RESPONSES,
  DEFAULT_STUDY_TITLE,
  formatParticipantTranscript,
  generateLinkId,
  MAX_FOLLOWUPS_PER_QUESTION,
  MAX_PARTICIPANT_NAME_LENGTH,
  MAX_RECORDING_SECONDS,
  MAX_TRANSCRIPT_LENGTH,
  type InterviewFlowState,
  type InterviewLinkRecord,
} from '../lib/interview';
import { formatApiError, type FormattedApiError } from '../lib/referee';

interface ParticipantInterviewViewProps {
  linkId: string;
  isPreview: boolean;
  onExitPreview?: () => void;
}

export function ParticipantInterviewView({
  linkId,
  isPreview,
  onExitPreview,
}: ParticipantInterviewViewProps) {
  const [linkDoc, setLinkDoc] = useState<InterviewLinkRecord | null>(null);
  const [loadStatus, setLoadStatus] = useState<'loading' | 'ready' | 'unavailable' | 'error'>(
    'loading',
  );
  const [unavailableReason, setUnavailableReason] = useState<string>(
    'This interview link is closed, full, or unavailable.',
  );
  const [loadError, setLoadError] = useState<string | null>(null);

  const [flow, setFlow] = useState<InterviewFlowState>(() =>
    createInitialInterviewState(DEFAULT_FIXED_QUESTIONS),
  );
  const [participantName, setParticipantName] = useState('');
  const [consentChecked, setConsentChecked] = useState(false);
  const [consentError, setConsentError] = useState<string | null>(null);

  const [answerDraft, setAnswerDraft] = useState('');
  const [hasRecordedClipForCurrentTurn, setHasRecordedClipForCurrentTurn] = useState(false);
  const [transcriptTruncatedWarning, setTranscriptTruncatedWarning] = useState(false);
  const [editableTranscript, setEditableTranscript] = useState('');
  const [turnError, setTurnError] = useState<FormattedApiError | null>(null);
  const [isEvaluatingNext, setIsEvaluatingNext] = useState(false);

  // Speech playback state (Gnani cached TTS)
  const [autoAudioEnabled, setAutoAudioEnabled] = useState(true);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [audioStatusText, setAudioStatusText] = useState<string | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);

  // 28s Voice Recording + 16 kHz mono WAV + Gnani STT state
  const [isRecording, setIsRecording] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(MAX_RECORDING_SECONDS);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [voiceSwitchedToText, setVoiceSwitchedToText] = useState(false);
  const [recordingNotice, setRecordingNotice] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const countdownIntervalRef = useRef<number | null>(null);

  // Submission state (strict deduplication with single stable submissionId per session)
  const [submissionId] = useState(() => generateLinkId('sub'));
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedSubmissionId, setSavedSubmissionId] = useState<string | null>(null);

  async function loadInvite() {
    if (isPreview) {
      const previewLink: InterviewLinkRecord = {
        linkId: 'sample-preview',
        ownerId: 'preview-owner',
        studyTitle: DEFAULT_STUDY_TITLE,
        consentNotice: DEFAULT_CONSENT_NOTICE,
        questions: DEFAULT_FIXED_QUESTIONS.slice(0, 2),
        isActive: true,
        maxResponses: DEFAULT_MAX_RESPONSES,
        responseCount: 0,
      };
      setLinkDoc(previewLink);
      setFlow(createInitialInterviewState(previewLink.questions));
      setLoadStatus('ready');
      return;
    }

    setLoadStatus('loading');
    setLoadError(null);
    try {
      const docData = await fetchInterviewLinkForParticipant(linkId);
      if (!docData || !docData.isActive || docData.questions.length === 0) {
        setUnavailableReason('This interview link is closed or unavailable.');
        setLoadStatus('unavailable');
        return;
      }
      if (docData.responseCount >= docData.maxResponses) {
        setUnavailableReason('This interview has reached its maximum number of responses.');
        setLoadStatus('unavailable');
        return;
      }
      setLinkDoc(docData);
      setFlow(createInitialInterviewState(docData.questions));
      setLoadStatus('ready');
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      const lower = rawMsg.toLowerCase();
      if (
        lower.includes('missing or insufficient permissions') ||
        lower.includes('permission-denied')
      ) {
        setUnavailableReason('This interview link is closed or unavailable.');
        setLoadStatus('unavailable');
        return;
      }
      setLoadStatus('error');
      setLoadError('Could not load the interview prompt. Check your connection and retry.');
    }
  }

  useEffect(() => {
    void loadInvite();
    return () => {
      clearCountdown();
      stopPlayback();
      stopMediaStream();
    };
  }, [linkId, isPreview]);

  function clearCountdown() {
    if (countdownIntervalRef.current !== null) {
      window.clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
  }

  function stopPlayback() {
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }
    setIsSpeaking(false);
  }

  function stopMediaStream() {
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
  }

  async function speakQuestionAloud(questionText: string) {
    if (!questionText.trim()) return;
    stopPlayback();
    setIsSpeaking(true);
    setAudioStatusText('Loading question voice...');

    try {
      let audioBlob: Blob | null = null;

      if (!isPreview && !flow.awaitingFollowUp) {
        // Cached Gnani TTS WAV generated once when study was created
        const url = `/api/interview/${encodeURIComponent(linkId)}/question-audio/${flow.currentQuestionIndex}?text=${encodeURIComponent(questionText)}`;
        const resp = await fetch(url);
        if (resp.ok && resp.headers.get('content-type')?.includes('audio')) {
          audioBlob = await resp.blob();
        }
      } else {
        const response = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: questionText }),
        });
        const payload = (await response.json().catch(() => ({}))) as {
          audioBase64?: string;
          mimeType?: string;
        };
        if (response.ok && payload.audioBase64) {
          const binary = atob(payload.audioBase64);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
          }
          audioBlob = new Blob([bytes], { type: payload.mimeType || 'audio/wav' });
        }
      }

      if (audioBlob && audioBlob.size > 44) {
        const objUrl = URL.createObjectURL(audioBlob);
        activeObjectUrlRef.current = objUrl;
        const audio = new Audio(objUrl);
        activeAudioRef.current = audio;
        audio.onended = () => {
          setIsSpeaking(false);
          setAudioStatusText('Question read aloud');
        };
        audio.onerror = () => {
          setIsSpeaking(false);
          setAudioStatusText('Read the question on screen and answer below');
        };
        setAudioStatusText('Speaking question aloud...');
        await audio.play().catch(() => {
          setIsSpeaking(false);
          setAudioStatusText('Click Play Question Aloud to listen, or read below');
        });
        return;
      }
    } catch {
      // Switch cleanly to reading text on screen
    }

    setIsSpeaking(false);
    setAudioStatusText('Voice playback unavailable — please read the question below and answer');
  }

  const activePromptText =
    flow.stage === 'interview'
      ? flow.awaitingFollowUp && flow.activeFollowUpQuestion
        ? flow.activeFollowUpQuestion
        : (flow.questions[flow.currentQuestionIndex] ?? '')
      : '';

  useEffect(() => {
    if (flow.stage === 'interview' && activePromptText && autoAudioEnabled) {
      void speakQuestionAloud(activePromptText);
    }
    return () => {
      stopPlayback();
    };
  }, [flow.stage, flow.currentQuestionIndex, flow.awaitingFollowUp, activePromptText, autoAudioEnabled]);

  function handleStartInterview() {
    setConsentError(null);
    if (!participantName.trim()) {
      setConsentError('Please enter your nickname before starting.');
      return;
    }
    if (!consentChecked) {
      setConsentError('Please tick "I agree" to continue.');
      return;
    }
    setFlow((prev) => acceptInterviewConsent(prev));
  }

  function handleStopRecording() {
    clearCountdown();
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  }

  async function handleStartRecording() {
    setRecordingNotice(null);
    setTranscriptTruncatedWarning(false);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setVoiceSwitchedToText(true);
      setRecordingNotice(
        'Microphone access is unavailable in this browser. Switched to the Type instead box — your answers are preserved.',
      );
      return;
    }

    try {
      if (typeof window !== 'undefined' && !window.isSecureContext) {
        setVoiceSwitchedToText(true);
        setRecordingNotice(
          'Voice recording requires a secure HTTPS page. Use the Type instead box below — your answers are safe.',
        );
        return;
      }

      stopPlayback();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];

      const mimeType =
        typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : undefined;
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        clearCountdown();
        void (async () => {
          const chunks = audioChunksRef.current;
          stopMediaStream();
          setIsRecording(false);
          if (chunks.length === 0) return;

          if (isPreview) {
            setRecordingNotice(
              'Preview mode: microphone audio is converted locally and not uploaded. Use the Type instead box to test answers.',
            );
            return;
          }

          setIsTranscribing(true);
          setRecordingNotice('Converting to 16 kHz mono WAV and transcribing via Gnani...');
          try {
            const rawBlob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
            const wavBlob = await convertRecordedBlobTo16kMonoWav(rawBlob);

            const formData = new FormData();
            formData.append('audio_file', wavBlob, 'clip.wav');

            const resp = await fetch(
              `/api/interview/${encodeURIComponent(linkId)}/transcribe`,
              {
                method: 'POST',
                body: formData,
              },
            );

            const data = (await resp.json().catch(() => ({}))) as {
              transcript?: string;
              truncated?: boolean;
              switchToText?: boolean;
              error?: string;
            };

            if (!resp.ok || data.switchToText) {
              setVoiceSwitchedToText(true);
              setRecordingNotice(
                data.error ||
                  'Voice transcription is unavailable right now. Switched to the Type instead box without losing your answers.',
              );
              return;
            }

            if (data.truncated) {
              setTranscriptTruncatedWarning(true);
            }

            const spoken = data.transcript?.trim() ?? '';
            if (spoken) {
              setAnswerDraft((prev) => (prev.trim() ? `${prev.trim()} ${spoken}` : spoken));
              setHasRecordedClipForCurrentTurn(true);
              setRecordingNotice(
                'Transcript updated below — edit any wording or click Add more to record another clip.',
              );
            } else {
              setRecordingNotice(
                'No speech was detected in that clip. Try recording again or use Type instead below.',
              );
            }
          } catch {
            setVoiceSwitchedToText(true);
            setRecordingNotice(
              'Could not process voice clip. Switched to the Type instead box — your existing answers are safe.',
            );
          } finally {
            setIsTranscribing(false);
          }
        })();
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setSecondsLeft(MAX_RECORDING_SECONDS);
      setRecordingNotice(`Recording clip (auto-stops at ${MAX_RECORDING_SECONDS}s)...`);

      const startedAt = Date.now();
      countdownIntervalRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAt) / 1000);
        const remaining = Math.max(0, MAX_RECORDING_SECONDS - elapsed);
        setSecondsLeft(remaining);
        if (remaining <= 0) {
          handleStopRecording();
        }
      }, 250);
    } catch (err) {
      clearCountdown();
      stopMediaStream();
      setIsRecording(false);
      setVoiceSwitchedToText(true);
      const errName =
        err && typeof err === 'object' && 'name' in err
          ? String((err as { name: unknown }).name)
          : '';
      if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setRecordingNotice(
          'No microphone was found on this device. Connect a microphone or use the Type instead box below — nothing was lost.',
        );
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        setRecordingNotice(
          'Your microphone is busy in another app or tab. Close the other app to try again, or use the Type instead box below.',
        );
      } else if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        setRecordingNotice(
          'Microphone permission was blocked by your browser or embed frame. Allow microphone access in site settings (or open the link in its own tab) and tap Record again, or use Type instead below.',
        );
      } else {
        setRecordingNotice(
          'Microphone access was declined or unavailable. Use the Type instead box below — nothing was lost.',
        );
      }
    }
  }

  async function handleSubmitTurn(skipFollowUpEvaluation = false) {
    const cleanAnswer = answerDraft.trim();
    if (!cleanAnswer || isEvaluatingNext || isRecording || isTranscribing) return;

    setTurnError(null);
    stopPlayback();

    const shouldCheckFollowUp = !skipFollowUpEvaluation && canRequestNeutralFollowUp(flow);
    let proposedFollowUp: { shouldFollowUp: boolean; followUpQuestion?: string } | null = null;

    if (shouldCheckFollowUp) {
      setIsEvaluatingNext(true);
      try {
        const resp = await fetch('/api/interview-followup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question: activePromptText,
            answer: cleanAnswer,
          }),
        });
        const payload = (await resp.json().catch(() => ({}))) as {
          shouldFollowUp?: boolean;
          followUpQuestion?: string;
          error?: string;
        };

        if (!resp.ok) {
          setTurnError(formatApiError(resp.status, payload.error, 'checking for a neutral follow-up'));
          setIsEvaluatingNext(false);
          return;
        }

        proposedFollowUp = {
          shouldFollowUp: Boolean(payload.shouldFollowUp),
          followUpQuestion: payload.followUpQuestion,
        };
      } catch {
        setTurnError(
          formatApiError(0, 'Connection interrupted checking follow-up.', 'checking for a neutral follow-up'),
        );
        setIsEvaluatingNext(false);
        return;
      } finally {
        setIsEvaluatingNext(false);
      }
    }

    const nextFlow = advanceInterviewTurn(flow, cleanAnswer, proposedFollowUp);
    setFlow(nextFlow);
    setAnswerDraft('');
    setHasRecordedClipForCurrentTurn(false);
    setTranscriptTruncatedWarning(false);
    setRecordingNotice(null);

    if (nextFlow.stage === 'review') {
      setEditableTranscript(formatParticipantTranscript(participantName, nextFlow.turns));
    }
  }

  async function handleSaveTranscript() {
    if (!linkDoc || isSaving || savedSubmissionId) return;
    const cleanName = participantName.trim().slice(0, MAX_PARTICIPANT_NAME_LENGTH);
    const cleanTranscript = editableTranscript.trim().slice(0, MAX_TRANSCRIPT_LENGTH);
    if (!cleanName) {
      setSaveError('Enter your nickname before submitting.');
      return;
    }
    if (!cleanTranscript) {
      setSaveError('Transcript cannot be empty.');
      return;
    }

    setSaveError(null);
    setIsSaving(true);

    if (isPreview) {
      setSavedSubmissionId(submissionId);
      setFlow((prev) => ({ ...prev, stage: 'saved' }));
      setIsSaving(false);
      return;
    }

    const consentAt = flow.consentAcceptedAt || new Date().toISOString();

    try {
      // 1. Participant submission goes through server first (deduplication, response cap check, server tagging kickoff)
      const serverResp = await fetch(`/api/interview/${encodeURIComponent(linkDoc.linkId)}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          submissionId,
          participantName: cleanName,
          consentAccepted: true,
          consentAcceptedAt: consentAt,
          transcript: cleanTranscript,
          qaTurns: flow.turns,
        }),
      });

      const serverPayload = (await serverResp.json().catch(() => ({}))) as {
        accepted?: boolean;
        alreadySubmitted?: boolean;
        error?: string;
      };

      if (!serverResp.ok || (!serverPayload.accepted && !serverPayload.alreadySubmitted)) {
        setSaveError(serverPayload.error || 'Could not submit your interview. Click Retry.');
        setIsSaving(false);
        return;
      }

      // 2. Persist atomically to Firestore as "Processing" (enforcing responseCount < maxResponses in rules)
      await submitParticipantTranscriptToFirestore({
        submissionId,
        linkId: linkDoc.linkId,
        ownerId: linkDoc.ownerId,
        participantName: cleanName,
        consentAcceptedAt: consentAt,
        transcript: cleanTranscript,
        qaTurns: flow.turns,
        followUpCount: flow.totalFollowUpsAsked,
        currentResponseCount: linkDoc.responseCount,
      });

      setSavedSubmissionId(submissionId);
      setFlow((prev) => ({ ...prev, stage: 'saved' }));
    } catch {
      setSaveError('Could not save your transcript right now. Click Retry.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div
      data-testid="participant-isolated-shell"
      className="min-h-screen bg-slate-50 text-slate-900 flex flex-col overflow-x-hidden"
    >
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 min-h-16 py-2 flex items-center justify-between gap-2 sm:gap-4">
          <span
            className="text-base font-bold tracking-tight text-slate-900 truncate min-w-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {linkDoc?.studyTitle || 'Customer Research Interview'}
          </span>
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <span className="hidden sm:inline text-xs text-slate-500 whitespace-nowrap">
              {isPreview ? 'Local Preview Mode' : 'Private Participant Session'}
            </span>
            {onExitPreview && (
              <button
                type="button"
                onClick={onExitPreview}
                data-testid="back-to-founder-button"
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Back to Founder</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-8">
        {loadStatus === 'loading' && (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
            <Loader2 className="w-6 h-6 text-slate-500 animate-spin mx-auto" aria-hidden="true" />
            <p className="text-sm text-slate-600">Loading interview prompt...</p>
          </div>
        )}

        {loadStatus === 'error' && (
          <div
            role="alert"
            className="bg-white border border-rose-200 rounded-xl p-6 space-y-3"
          >
            <div className="flex items-start gap-2.5 text-rose-800">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h1 className="text-base font-semibold">Unable to load interview link</h1>
                <p className="text-xs mt-1">{loadError}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                void loadInvite();
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {loadStatus === 'unavailable' && (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
            <h1
              className="text-base font-semibold text-slate-900"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {unavailableReason}
            </h1>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              Ask the study founder for an updated interview link.
            </p>
          </div>
        )}

        {loadStatus === 'ready' && linkDoc && flow.stage === 'consent' && (
          <section
            data-testid="participant-consent-screen"
            className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5"
          >
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-slate-700 shrink-0 mt-1" aria-hidden="true" />
              <div>
                <h1
                  className="text-xl font-bold text-slate-900"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Voice Interview Consent Notice
                </h1>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {linkDoc.questions.length} neutral question{linkDoc.questions.length === 1 ? '' : 's'} · AI interviewer · Audio not stored
                </p>
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-sm text-slate-700 leading-relaxed space-y-2.5">
              <p className="whitespace-pre-wrap">{linkDoc.consentNotice}</p>
              <ul className="text-xs text-slate-600 space-y-1 list-disc pl-4">
                <li>
                  <strong>AI Interviewer:</strong> Fixed questions and at most one neutral follow-up per question are conducted automatically.
                </li>
                <li>
                  <strong>Recorded &amp; Stored:</strong> Only your nickname and confirmed edited text transcript are saved for the founder. Audio recordings are discarded immediately after transcription.
                </li>
                <li>
                  <strong>Audio &amp; Text Processing:</strong> Voice audio is processed by <strong>Gnani</strong> (speech-to-text and question voice), and text transcripts are processed by <strong>Gemini</strong>.
                </li>
              </ul>
            </div>

            <div>
              <label htmlFor="participant-name-input" className="block text-sm font-medium text-slate-700 mb-1.5">
                Nickname
              </label>
              <input
                id="participant-name-input"
                type="text"
                maxLength={MAX_PARTICIPANT_NAME_LENGTH}
                value={participantName}
                onChange={(e) => setParticipantName(e.target.value)}
                placeholder="e.g., Alex or AM"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={consentChecked}
                onChange={(e) => setConsentChecked(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-blue-600"
              />
              <span>
                I agree — I understand this is an AI interviewer, my voice audio is processed by Gnani (and not stored after transcription), my text is processed by Gemini, and my edited transcript is shared privately with the study founder.
              </span>
            </label>

            {consentError && (
              <p role="alert" className="text-xs font-medium text-rose-700">
                {consentError}
              </p>
            )}

            <button
              type="button"
              onClick={handleStartInterview}
              className="w-full sm:w-auto px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Start Interview
            </button>
          </section>
        )}

        {loadStatus === 'ready' && linkDoc && flow.stage === 'interview' && (
          <section
            data-testid="participant-question-screen"
            className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
              <div className="text-xs text-slate-500 font-mono tabular-nums flex items-center gap-2">
                <span>
                  Question {flow.currentQuestionIndex + 1} of {flow.questions.length}
                </span>
                {flow.awaitingFollowUp && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-blue-700 font-sans font-semibold">
                      Neutral Follow-Up ({flow.followUpsUsedForCurrent} of {MAX_FOLLOWUPS_PER_QUESTION})
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void speakQuestionAloud(activePromptText);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{isSpeaking ? 'Speaking...' : 'Play Question Aloud'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = !autoAudioEnabled;
                    setAutoAudioEnabled(next);
                    if (!next) stopPlayback();
                  }}
                  aria-label={autoAudioEnabled ? 'Mute auto-read audio' : 'Unmute auto-read audio'}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  {autoAudioEnabled ? (
                    <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{autoAudioEnabled ? 'Voice On' : 'Muted'}</span>
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-500">
                {flow.awaitingFollowUp ? 'Neutral Clarifying Follow-Up' : 'Interview Question'}
              </p>
              <h1
                className="text-xl sm:text-2xl font-bold text-slate-900 leading-snug"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {activePromptText}
              </h1>
              {audioStatusText && (
                <p className="text-xs text-slate-500">{audioStatusText}</p>
              )}
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold text-slate-800 block">
                    Voice Answer (up to {MAX_RECORDING_SECONDS}s per clip · 16 kHz mono WAV)
                  </span>
                  {isRecording && (
                    <span
                      data-testid="recording-countdown"
                      className="text-xs font-mono font-semibold text-rose-700 tabular-nums"
                    >
                      Auto-stop in {secondsLeft}s
                    </span>
                  )}
                </div>

                {!isRecording ? (
                  <button
                    type="button"
                    disabled={isTranscribing || isEvaluatingNext}
                    onClick={() => {
                      void handleStartRecording();
                    }}
                    data-testid="record-voice-button"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] w-full sm:w-auto text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                  >
                    {hasRecordedClipForCurrentTurn ? (
                      <PlusCircle className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                    ) : (
                      <Mic className="w-3.5 h-3.5 text-rose-600" aria-hidden="true" />
                    )}
                    <span>
                      {hasRecordedClipForCurrentTurn ? 'Add more' : 'Tap to Record'}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleStopRecording}
                    data-testid="stop-voice-button"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] w-full sm:w-auto text-xs font-semibold text-white bg-rose-700 rounded-lg hover:bg-rose-800 cursor-pointer"
                  >
                    <Square className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Tap to Stop ({secondsLeft}s)</span>
                  </button>
                )}
              </div>

              {recordingNotice && (
                <p
                  className={`text-xs flex items-center gap-1.5 ${
                    voiceSwitchedToText ? 'text-amber-800 font-medium' : 'text-slate-600'
                  }`}
                >
                  {isTranscribing && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />}
                  <span>{recordingNotice}</span>
                </p>
              )}

              {transcriptTruncatedWarning && (
                <div
                  role="alert"
                  className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950 flex items-start gap-2"
                >
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    The last audio clip was truncated at the limit. Review the text below and click <strong>Add more</strong> if you want to record the rest.
                  </span>
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="participant-answer-textbox"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Type instead (or edit transcribed audio before confirming)
              </label>
              <textarea
                id="participant-answer-textbox"
                data-testid="participant-answer-textbox"
                rows={5}
                disabled={isEvaluatingNext || isTranscribing}
                value={answerDraft}
                onChange={(e) => setAnswerDraft(e.target.value)}
                placeholder="Type your response here, or tap Record above to transcribe speech into this box..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>

            {turnError && (
              <div
                role="alert"
                className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 space-y-2"
              >
                <div>
                  <span className="font-semibold">{turnError.title}: </span>
                  <span>{turnError.message}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void handleSubmitTurn(false);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-amber-950 bg-white border border-amber-300 rounded-md hover:bg-amber-100 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    <span>Retry</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void handleSubmitTurn(true);
                    }}
                    className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                  >
                    Continue without follow-up
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center justify-end">
              <button
                type="button"
                disabled={!answerDraft.trim() || isEvaluatingNext || isRecording || isTranscribing}
                onClick={() => {
                  void handleSubmitTurn(false);
                }}
                data-testid="submit-turn-button"
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:bg-slate-300 disabled:cursor-not-allowed cursor-pointer"
              >
                {isEvaluatingNext && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                <span>
                  {isEvaluatingNext
                    ? 'Reviewing response...'
                    : flow.currentQuestionIndex + 1 >= flow.questions.length &&
                        (flow.awaitingFollowUp || !canRequestNeutralFollowUp(flow))
                      ? 'Confirm & Review Transcript'
                      : 'Confirm Answer'}
                </span>
              </button>
            </div>
          </section>
        )}

        {loadStatus === 'ready' && linkDoc && flow.stage === 'review' && (
          <section
            data-testid="participant-review-screen"
            className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5"
          >
            <div>
              <h1
                className="text-xl font-bold text-slate-900"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Review &amp; Edit Your Transcript
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                Edit any wording below before confirming. Only the founder receives this transcript —
                other participants cannot view your answers.
              </p>
            </div>

            <div>
              <label htmlFor="review-name-input" className="block text-xs font-medium text-slate-700 mb-1">
                Nickname
              </label>
              <input
                id="review-name-input"
                type="text"
                maxLength={MAX_PARTICIPANT_NAME_LENGTH}
                value={participantName}
                onChange={(e) => setParticipantName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label
                  htmlFor="editable-transcript-textarea"
                  className="block text-xs font-medium text-slate-700"
                >
                  Editable Interview Transcript
                </label>
                {editableTranscript.length > 15000 && (
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      editableTranscript.length >= MAX_TRANSCRIPT_LENGTH
                        ? 'text-amber-700 font-semibold'
                        : 'text-slate-500'
                    }`}
                  >
                    {editableTranscript.length.toLocaleString()} / {MAX_TRANSCRIPT_LENGTH.toLocaleString()}
                  </span>
                )}
              </div>
              <textarea
                id="editable-transcript-textarea"
                data-testid="editable-transcript-textarea"
                rows={12}
                maxLength={MAX_TRANSCRIPT_LENGTH}
                value={editableTranscript}
                onChange={(e) => setEditableTranscript(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 leading-relaxed focus:bg-white focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            {saveError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800 flex flex-wrap items-center justify-between gap-2"
              >
                <span>{saveError}</span>
                <button
                  type="button"
                  onClick={() => {
                    void handleSaveTranscript();
                  }}
                  className="px-2.5 py-1 font-semibold bg-white border border-rose-300 rounded cursor-pointer shrink-0"
                >
                  Retry
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {flow.turns.length} questions answered · {flow.totalFollowUpsAsked} neutral follow-up{flow.totalFollowUpsAsked === 1 ? '' : 's'}
              </span>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => {
                  void handleSaveTranscript();
                }}
                data-testid="save-transcript-button"
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:bg-slate-300 cursor-pointer"
              >
                {isSaving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                <span>
                  {isPreview ? 'Finish Preview (Local Only)' : 'Confirm & Submit Interview'}
                </span>
              </button>
            </div>
          </section>
        )}

        {loadStatus === 'ready' && linkDoc && flow.stage === 'saved' && (
          <section
            data-testid="participant-saved-screen"
            className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3"
          >
            <CheckCircle2 className="w-10 h-10 text-emerald-700 mx-auto" aria-hidden="true" />
            <h1
              className="text-xl font-bold text-slate-900"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {isPreview ? 'Interview Preview Complete' : 'Thank you — your transcript is submitted'}
            </h1>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              {isPreview
                ? 'In live mode, your edited transcript is saved for the founder without exposing other transcripts, tags, or verdicts.'
                : 'Your edited transcript has been sent privately to the study founder. You may close this tab.'}
            </p>
            {savedSubmissionId && (
              <p className="text-xs font-mono text-slate-400 pt-1">
                Reference: {savedSubmissionId}
              </p>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
