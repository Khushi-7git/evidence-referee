import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Database,
  Loader2,
  Play,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import {
  formatEvidenceHeadline,
  type FormattedApiError,
  type VerdictSummary,
} from '../lib/referee';

interface VerdictBannerProps {
  verdict: VerdictSummary;
  assumption: string;
  isSampleCached: boolean;
  isRunningLive: boolean;
  liveProgressText: string | null;
  liveRunError: FormattedApiError | null;
  onLoadSample: () => void;
  onRunLive: () => void;
}

export function VerdictBanner({
  verdict,
  assumption,
  isSampleCached,
  isRunningLive,
  liveProgressText,
  liveRunError,
  onLoadSample,
  onRunLive,
}: VerdictBannerProps) {
  const statusDisplay = (() => {
    switch (verdict.status) {
      case 'passed':
        return {
          label: 'Pass Mark Met',
          subtext: `${verdict.supportingInterviews} of ${verdict.requiredSupporters} required supporters verified`,
          classes: 'text-emerald-800 bg-emerald-50 border-emerald-200',
          Icon: CheckCircle2,
        };
      case 'failed':
        return {
          label: 'Pass Mark Missed',
          subtext:
            verdict.totalInterviews >= verdict.targetInterviews
              ? `Reached ${verdict.totalInterviews} of ${verdict.targetInterviews} target interviews`
              : `Max possible (${verdict.maxPossibleSupporters}) is below required (${verdict.requiredSupporters})`,
          classes: 'text-rose-800 bg-rose-50 border-rose-200',
          Icon: XCircle,
        };
      case 'in_progress':
        return {
          label: 'In Progress',
          subtext: `Need ${Math.max(0, verdict.requiredSupporters - verdict.supportingInterviews)} more supporting ${
            verdict.requiredSupporters - verdict.supportingInterviews === 1 ? 'person' : 'people'
          }`,
          classes: 'text-blue-800 bg-blue-50 border-blue-200',
          Icon: Clock,
        };
      default:
        return {
          label: 'Awaiting Transcripts',
          subtext: `Goal: ${verdict.requiredSupporters} of ${verdict.targetInterviews} people`,
          classes: 'text-slate-700 bg-slate-100 border-slate-200',
          Icon: Clock,
        };
    }
  })();

  const { Icon } = statusDisplay;
  const headline = verdict.totalInterviews > 0 ? formatEvidenceHeadline(verdict) : null;

  return (
    <section
      aria-label="Evaluation summary"
      className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6"
    >
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 pb-5 border-b border-slate-200">
        <div className="min-w-0 space-y-1.5">
          {headline ? (
            <>
              <h1
                data-testid="evidence-headline"
                className="text-xl sm:text-2xl font-bold text-slate-900 leading-tight text-balance"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {headline}
              </h1>
              <p className="text-sm text-slate-600 leading-snug">
                <span className="font-medium text-slate-800">Assumption: </span>
                {assumption}
              </p>
            </>
          ) : (
            <>
              <p className="text-xs font-medium text-slate-500">Active Founder Assumption</p>
              <h1
                className="text-lg sm:text-xl font-semibold text-slate-900 leading-snug text-balance"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {assumption.trim()
                  ? assumption
                  : 'Enter your assumption below or load a sample session.'}
              </h1>
            </>
          )}

          {isSampleCached && (
            <div className="pt-1 space-y-2">
              <div className="flex flex-wrap items-center gap-3">
                <span
                  data-testid="sample-cached-label"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600"
                >
                  <Database className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  <span>Sample data, cached result</span>
                </span>

                <button
                  type="button"
                  disabled={isRunningLive}
                  onClick={onRunLive}
                  className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {isRunningLive ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      <span>{liveProgressText ?? 'Running live...'}</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Run live</span>
                    </>
                  )}
                </button>
              </div>

              {liveRunError && (
                <div
                  role="alert"
                  data-testid="live-run-error"
                  className={`rounded-lg border px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
                    liveRunError.isRateLimit
                      ? 'border-amber-300 bg-amber-50 text-amber-950'
                      : 'border-rose-200 bg-rose-50 text-rose-900'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <span className="font-semibold">{liveRunError.title}: </span>
                      <span>{liveRunError.message}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isRunningLive}
                    onClick={onRunLive}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    <span>Retry</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0 self-start">
          {verdict.totalInterviews === 0 && (
            <button
              type="button"
              onClick={onLoadSample}
              className="px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Load sample
            </button>
          )}

          <div
            data-testid="verdict-status-box"
            className={`inline-flex items-center gap-2.5 px-3.5 py-2 border rounded-lg shrink-0 ${statusDisplay.classes}`}
          >
            <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
            <div>
              <div className="text-sm font-semibold leading-tight">{statusDisplay.label}</div>
              <div className="text-xs opacity-90">{statusDisplay.subtext}</div>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-5">
        <div className="pr-2">
          <div className="text-xs text-slate-500">Supporting Interviewees</div>
          <div
            className="mt-1 text-2xl font-semibold text-slate-900 font-mono tabular-nums"
            data-testid="supporting-count"
          >
            {verdict.supportingInterviews}{' '}
            <span className="text-sm font-normal text-slate-500">
              / {verdict.requiredSupporters} needed
            </span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
            {verdict.totalInterviews} of {verdict.targetInterviews} interviews logged
          </div>
        </div>

        <div className="pr-2">
          <div className="text-xs text-slate-500">Accepted Strong Quotes</div>
          <div
            className="mt-1 text-2xl font-semibold text-emerald-700 font-mono tabular-nums"
            data-testid="strong-quote-count"
          >
            {verdict.acceptedStrongCount}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
            {verdict.pendingStrongCount > 0
              ? `${verdict.pendingStrongCount} Strong awaiting accept`
              : 'Past behaviour, spend, commitment'}
          </div>
        </div>

        <div className="pr-2">
          <div className="text-xs text-slate-500">Weak &amp; Discounted</div>
          <div className="mt-1 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {verdict.weakCount + verdict.discountedCount}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
            {verdict.weakCount} Weak · {verdict.discountedCount} Discounted
          </div>
        </div>

        <div>
          <div className="text-xs text-slate-500">Audit &amp; Verifier Checks</div>
          <div className="mt-1 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {verdict.overrideCount}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
            {verdict.overrideCount} tag {verdict.overrideCount === 1 ? 'change' : 'changes'} ·{' '}
            {verdict.rejectedCount} rejected
          </div>
        </div>
      </div>
    </section>
  );
}
