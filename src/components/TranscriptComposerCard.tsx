import { useState, type FormEvent, type RefObject } from 'react';
import { AlertTriangle, FileText, Loader2, RefreshCw } from 'lucide-react';
import {
  DEFAULT_TRANSCRIPT_CHUNK_CHARS,
  MAX_ANALYZE_TRANSCRIPT_CHARS,
  type FormattedApiError,
} from '../lib/referee';
import { SAMPLE_TRANSCRIPT_PRESETS } from '../lib/samples';

interface TranscriptComposerCardProps {
  intervieweeInputRef: RefObject<HTMLInputElement | null>;
  canSubmitAssumption: boolean;
  passMarkError: string | null;
  isAnalyzing: boolean;
  serverError: FormattedApiError | null;
  onAnalyze: (intervieweeName: string, transcript: string) => Promise<boolean>;
}

export function TranscriptComposerCard({
  intervieweeInputRef,
  canSubmitAssumption,
  passMarkError,
  isAnalyzing,
  serverError,
  onAnalyze,
}: TranscriptComposerCardProps) {
  const [intervieweeName, setIntervieweeName] = useState('');
  const [transcript, setTranscript] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  async function runAnalyze() {
    setValidationError(null);

    if (!canSubmitAssumption) {
      setValidationError('Enter your founder assumption above before adding a transcript.');
      return;
    }
    if (passMarkError) {
      setValidationError(passMarkError);
      return;
    }
    if (!intervieweeName.trim()) {
      setValidationError('Enter the interviewee name.');
      return;
    }
    if (!transcript.trim()) {
      setValidationError('Paste the interview transcript.');
      return;
    }
    if (transcript.length > MAX_ANALYZE_TRANSCRIPT_CHARS) {
      setValidationError(
        `Transcript exceeds ${MAX_ANALYZE_TRANSCRIPT_CHARS.toLocaleString()} characters. Trim or split into two interviews.`,
      );
      return;
    }

    const ok = await onAnalyze(intervieweeName.trim(), transcript);
    if (ok) {
      setIntervieweeName('');
      setTranscript('');
      setValidationError(null);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    await runAnalyze();
  }

  return (
    <section
      id="transcript-composer"
      aria-labelledby="composer-heading"
      className="bg-white border border-slate-200 rounded-xl p-5"
    >
      <div className="mb-4">
        <h2
          id="composer-heading"
          className="text-base font-semibold text-slate-900"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          2. Add Interview Transcript
        </h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Quotes are extracted against your assumption and verified word-for-word against this text. Supports English and Hinglish.
        </p>
      </div>

      <div className="mb-3">
        <span className="block text-xs font-medium text-slate-500 mb-1.5">
          Sample transcripts for testing
        </span>
        <div className="flex flex-wrap gap-1.5">
          {SAMPLE_TRANSCRIPT_PRESETS.map((preset) => (
            <button
              key={preset.intervieweeName}
              type="button"
              disabled={isAnalyzing}
              onClick={() => {
                setIntervieweeName(preset.intervieweeName);
                setTranscript(preset.transcript);
                setValidationError(null);
              }}
              className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-md transition-colors cursor-pointer disabled:opacity-50"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
        <div>
          <label htmlFor="interviewee-name" className="block text-sm font-medium text-slate-700 mb-1">
            Interviewee Name
          </label>
          <input
            ref={intervieweeInputRef}
            id="interviewee-name"
            type="text"
            value={intervieweeName}
            disabled={isAnalyzing}
            onChange={(e) => setIntervieweeName(e.target.value)}
            placeholder="e.g., Maya Lin"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-100"
          />
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label htmlFor="interview-transcript" className="block text-sm font-medium text-slate-700">
              Transcript
            </label>
            {transcript.length > 5000 && (
              <span
                className={`text-xs font-mono tabular-nums ${
                  transcript.length > MAX_ANALYZE_TRANSCRIPT_CHARS
                    ? 'text-rose-700 font-semibold'
                    : 'text-slate-500'
                }`}
              >
                {transcript.length.toLocaleString()} / {MAX_ANALYZE_TRANSCRIPT_CHARS.toLocaleString()}
              </span>
            )}
          </div>
          <textarea
            id="interview-transcript"
            rows={7}
            value={transcript}
            disabled={isAnalyzing}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder="Paste the Q&A transcript here (English or Hinglish)..."
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-100"
          />
          {transcript.length > DEFAULT_TRANSCRIPT_CHUNK_CHARS &&
            transcript.length <= MAX_ANALYZE_TRANSCRIPT_CHARS && (
              <p className="mt-1 text-xs text-slate-500">
                Long transcript detected — it will be analyzed in chunks automatically while preserving word-for-word quote checks.
              </p>
            )}
        </div>

        {validationError && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
          >
            {validationError}
          </div>
        )}

        {!validationError && serverError && (
          <div
            role="alert"
            data-testid="composer-api-error"
            className={`rounded-lg border px-3.5 py-3 text-xs space-y-2 ${
              serverError.isRateLimit
                ? 'border-amber-300 bg-amber-50 text-amber-950'
                : 'border-rose-200 bg-rose-50 text-rose-900'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="font-semibold">{serverError.title}</div>
                  <p className="mt-0.5 leading-relaxed opacity-90">{serverError.message}</p>
                </div>
              </div>

              <button
                type="button"
                disabled={isAnalyzing}
                onClick={() => {
                  void runAnalyze();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className="w-3 h-3" aria-hidden="true" />
                <span>Retry</span>
              </button>
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={isAnalyzing}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer disabled:bg-slate-400 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          {isAnalyzing ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>Analyzing &amp; Verifying Quotes...</span>
            </>
          ) : (
            <>
              <FileText className="w-4 h-4" aria-hidden="true" />
              <span>Analyze Transcript</span>
            </>
          )}
        </button>
      </form>
    </section>
  );
}
