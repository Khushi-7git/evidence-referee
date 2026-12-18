import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  HelpCircle,
  Loader2,
  OctagonX,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import {
  buildVerdictDrilldown,
  createFounderDecision,
  formatEvidenceHeadline,
  type DecisionChoice,
  type FormattedApiError,
  type FounderDecision,
  type InterviewTranscript,
  type VerdictMetricKey,
  type VerdictSummary,
} from '../lib/referee';
import { TagBadge } from './TagBadge';

export interface FollowUpQuestion {
  question: string;
  targetSignal: string;
}

interface VerdictScreenViewProps {
  assumption: string;
  verdict: VerdictSummary;
  transcripts: InterviewTranscript[];
  followUpQuestions: FollowUpQuestion[];
  isGeneratingQuestions: boolean;
  questionsError: FormattedApiError | null;
  onGenerateQuestions: () => void;
  founderDecision: FounderDecision | null;
  onSaveDecision: (decision: FounderDecision) => void;
}

interface MetricTileConfig {
  key: VerdictMetricKey;
  label: string;
  value: number;
  hint: string;
  tone?: 'emerald' | 'amber' | 'rose' | 'neutral';
}

const DECISION_OPTIONS: Array<{
  choice: DecisionChoice;
  description: string;
  activeClasses: string;
  Icon: typeof CheckCircle2;
}> = [
  {
    choice: 'Go',
    description: 'Assumption is supported; proceed with building or scaling.',
    activeClasses: 'bg-emerald-50 border-emerald-500 text-emerald-900',
    Icon: CheckCircle2,
  },
  {
    choice: 'Pivot',
    description: 'Partial or mixed signal; adjust customer segment or problem.',
    activeClasses: 'bg-amber-50 border-amber-500 text-amber-900',
    Icon: Compass,
  },
  {
    choice: 'Stop',
    description: 'Evidence disproves assumption; drop or archive this direction.',
    activeClasses: 'bg-rose-50 border-rose-500 text-rose-900',
    Icon: OctagonX,
  },
];

export function VerdictScreenView({
  assumption,
  verdict,
  transcripts,
  followUpQuestions,
  isGeneratingQuestions,
  questionsError,
  onGenerateQuestions,
  founderDecision,
  onSaveDecision,
}: VerdictScreenViewProps) {
  const [activeMetric, setActiveMetric] = useState<VerdictMetricKey>('supporting_interviewees');
  const [selectedChoice, setSelectedChoice] = useState<DecisionChoice | null>(
    founderDecision?.choice ?? null,
  );
  const [decisionReason, setDecisionReason] = useState(founderDecision?.reason ?? '');
  const [decisionError, setDecisionError] = useState<string | null>(null);

  const metricTiles: MetricTileConfig[] = [
    {
      key: 'supporting_interviewees',
      label: 'Supporting Interviewees',
      value: verdict.supportingInterviews,
      hint: `Unique people with >= 1 accepted Strong quote (pass mark: ${verdict.requiredSupporters})`,
      tone: verdict.supportingInterviews >= verdict.requiredSupporters ? 'emerald' : 'neutral',
    },
    {
      key: 'total_interviewees',
      label: 'Logged Interviewees',
      value: verdict.totalInterviews,
      hint: `Target sample size: ${verdict.targetInterviews} people`,
    },
    {
      key: 'accepted_strong',
      label: 'Accepted Strong Quotes',
      value: verdict.acceptedStrongCount,
      hint: 'Counted toward pass mark',
      tone: 'emerald',
    },
    {
      key: 'pending_strong',
      label: 'Pending Strong Quotes',
      value: verdict.pendingStrongCount,
      hint: 'Awaiting founder acceptance (not counted yet)',
      tone: verdict.pendingStrongCount > 0 ? 'amber' : 'neutral',
    },
    {
      key: 'weak',
      label: 'Weak Quotes',
      value: verdict.weakCount,
      hint: 'Compliments or future promises (excluded)',
    },
    {
      key: 'discounted',
      label: 'Discounted Quotes',
      value: verdict.discountedCount,
      hint: 'Answers to leading questions (excluded)',
    },
    {
      key: 'rejected',
      label: 'Rejected by Verifier',
      value: verdict.rejectedCount,
      hint: 'Not found word-for-word in transcript (excluded)',
      tone: verdict.rejectedCount > 0 ? 'rose' : 'neutral',
    },
  ];

  const drilldownItems = buildVerdictDrilldown(activeMetric, transcripts);
  const activeTile = metricTiles.find((m) => m.key === activeMetric) ?? metricTiles[0];

  function handleDecisionSubmit(e: FormEvent) {
    e.preventDefault();
    const result = createFounderDecision(selectedChoice, decisionReason);
    if (!result.ok) {
      setDecisionError(result.error);
      return;
    }
    setDecisionError(null);
    onSaveDecision(result.decision);
  }

  return (
    <div className="space-y-5">
      <section
        aria-labelledby="verdict-math-heading"
        className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h2
              id="verdict-math-heading"
              className="text-base font-semibold text-slate-900"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {verdict.totalInterviews > 0
                ? formatEvidenceHeadline(verdict)
                : 'Code-Calculated Evidence Verdict'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Counted strictly from unique interviewees with at least one accepted{' '}
              <span className="font-semibold text-slate-700">Strong</span> quote. Click any number
              below to inspect every quote behind it.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setActiveMetric('total_interviewees')}
            data-testid="pass-mark-comparison-btn"
            className="text-left sm:text-right w-full sm:w-auto px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <div className="text-xs text-slate-500">Accepted Supporters vs Pass Mark</div>
            <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
              {verdict.supportingInterviews} of {verdict.requiredSupporters} required
              <span className="text-xs font-normal text-slate-500">
                {' '}
                ({verdict.totalInterviews}/{verdict.targetInterviews} interviewed)
              </span>
            </div>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4">
          {metricTiles.map((tile) => {
            const isActive = activeMetric === tile.key;
            const valueColor =
              tile.tone === 'emerald'
                ? 'text-emerald-700'
                : tile.tone === 'amber'
                  ? 'text-amber-700'
                  : tile.tone === 'rose'
                    ? 'text-rose-700'
                    : 'text-slate-900';

            return (
              <button
                key={tile.key}
                type="button"
                data-testid={`verdict-metric-${tile.key}`}
                aria-pressed={isActive}
                onClick={() => setActiveMetric(tile.key)}
                className={`text-left p-3.5 rounded-lg border transition-colors cursor-pointer ${
                  isActive
                    ? 'border-slate-900 bg-slate-50 ring-1 ring-slate-900'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="text-xs font-medium text-slate-600">{tile.label}</div>
                <div className={`mt-1 text-2xl font-semibold font-mono tabular-nums ${valueColor}`}>
                  {tile.value}
                </div>
                <div className="mt-1 text-[11px] text-slate-500 leading-snug">{tile.hint}</div>
              </button>
            );
          })}
        </div>

        <div
          data-testid="verdict-drilldown-panel"
          className="mt-5 pt-5 border-t border-slate-200 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3
                className="text-sm font-semibold text-slate-900"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Quotes behind “{activeTile.label}”
              </h3>
              <p className="text-xs text-slate-500">{activeTile.hint}</p>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {drilldownItems.length} {drilldownItems.length === 1 ? 'quote' : 'quotes'}
            </span>
          </div>

          {drilldownItems.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
              {transcripts.length === 0
                ? 'No transcripts have been analyzed yet.'
                : `No quotes currently fall under ${activeTile.label}.`}
            </div>
          ) : (
            <ul className="space-y-3">
              {drilldownItems.map((item) => (
                <li
                  key={item.id}
                  className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-slate-900">{item.intervieweeName}</span>
                      <span aria-hidden="true" className="text-slate-400">
                        ·
                      </span>
                      <span
                        className={`font-semibold ${
                          item.counted ? 'text-emerald-700' : 'text-slate-600'
                        }`}
                      >
                        {item.counted ? 'Counted toward pass mark' : 'Did not count'}
                      </span>
                    </div>

                    {item.tag === 'Rejected' ? (
                      <span className="px-2 py-0.5 text-xs font-medium rounded-md border border-rose-200 bg-rose-50 text-rose-800">
                        Rejected
                      </span>
                    ) : (
                      <TagBadge tag={item.tag} size="sm" />
                    )}
                  </div>

                  <div className="text-xs text-slate-600">
                    <span className="font-medium text-slate-800">Question asked: </span>
                    {item.question}
                  </div>

                  <blockquote className="bg-white border border-slate-200 rounded-md px-3 py-2 text-sm text-slate-900 break-words">
                    “{item.quote}”
                  </blockquote>

                  <p className="text-xs text-slate-700 leading-relaxed">{item.why}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section
        aria-labelledby="followup-heading"
        className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <h2
              id="followup-heading"
              className="text-base font-semibold text-slate-900"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              3 Non-Leading Follow-Up Questions
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Open-ended past-behaviour questions tailored to close remaining evidence gaps without
              pitching.
            </p>
          </div>

          <button
            type="button"
            disabled={isGeneratingQuestions || !assumption.trim()}
            onClick={onGenerateQuestions}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isGeneratingQuestions ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>Generating...</span>
              </>
            ) : (
              <>
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {followUpQuestions.length > 0 ? 'Regenerate Questions' : 'Suggest 3 Questions'}
                </span>
              </>
            )}
          </button>
        </div>

        {questionsError && (
          <div
            role="alert"
            data-testid="questions-api-error"
            className={`mb-3 rounded-lg border px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
              questionsError.isRateLimit
                ? 'border-amber-300 bg-amber-50 text-amber-950'
                : 'border-rose-200 bg-rose-50 text-rose-900'
            }`}
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="font-semibold">{questionsError.title}</div>
                <p className="mt-0.5 opacity-90">{questionsError.message}</p>
              </div>
            </div>
            <button
              type="button"
              disabled={isGeneratingQuestions}
              onClick={onGenerateQuestions}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {isGeneratingQuestions && followUpQuestions.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-5 text-xs text-slate-600 flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-slate-500" aria-hidden="true" />
            <span>Drafting 3 non-leading follow-up questions from your evidence...</span>
          </div>
        ) : followUpQuestions.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-5 text-xs text-slate-600 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
              <span>
                {assumption.trim()
                  ? 'Click "Suggest 3 Questions" to generate 3 non-leading questions for your next interviews.'
                  : 'Enter a founder assumption on the left first to generate tailored follow-up questions.'}
              </span>
            </div>
          </div>
        ) : (
          <ol className="space-y-3" data-testid="followup-questions-list">
            {followUpQuestions.map((item, idx) => (
              <li
                key={idx}
                className="rounded-lg border border-slate-200 bg-slate-50 p-4 flex items-start gap-3"
              >
                <span className="font-mono text-xs font-semibold text-slate-500 mt-0.5 tabular-nums">
                  0{idx + 1}.
                </span>
                <div className="space-y-1">
                  <p className="text-sm font-medium text-slate-900">“{item.question}”</p>
                  <p className="text-xs text-slate-600">
                    <span className="font-semibold text-slate-700">Signal tested: </span>
                    {item.targetSignal}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section
        aria-labelledby="founder-decision-heading"
        className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6"
      >
        <div className="mb-4">
          <h2
            id="founder-decision-heading"
            className="text-base font-semibold text-slate-900"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Founder Call: Go / Pivot / Stop
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Record your final judgment against the pass mark and document why.
          </p>
        </div>

        {founderDecision && (
          <div
            data-testid="recorded-decision-banner"
            className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-1.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Sparkles className="w-4 h-4 text-slate-700" aria-hidden="true" />
                <span>Recorded Decision: {founderDecision.choice}</span>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {new Date(founderDecision.timestamp).toLocaleString()}
              </span>
            </div>
            <p className="text-xs text-slate-700">{founderDecision.reason}</p>
          </div>
        )}

        <form onSubmit={handleDecisionSubmit} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {DECISION_OPTIONS.map(({ choice, description, activeClasses, Icon }) => {
              const isPicked = selectedChoice === choice;
              return (
                <button
                  key={choice}
                  type="button"
                  aria-pressed={isPicked}
                  onClick={() => {
                    setSelectedChoice(choice);
                    if (decisionError) setDecisionError(null);
                  }}
                  className={`text-left p-3.5 rounded-lg border transition-colors cursor-pointer ${
                    isPicked
                      ? `${activeClasses} ring-1 ring-current`
                      : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <div className="inline-flex items-center gap-1.5 text-sm font-semibold">
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{choice}</span>
                  </div>
                  <p className="mt-1 text-xs opacity-85 leading-snug">{description}</p>
                </button>
              );
            })}
          </div>

          <div>
            <label
              htmlFor="founder-decision-reason"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Decision Reason (required)
            </label>
            <textarea
              id="founder-decision-reason"
              rows={3}
              value={decisionReason}
              onChange={(e) => {
                setDecisionReason(e.target.value);
                if (decisionError) setDecisionError(null);
              }}
              placeholder="Explain why you are choosing Go, Pivot, or Stop based on the accepted Strong evidence..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          {decisionError && (
            <p role="alert" className="text-xs font-medium text-rose-700">
              {decisionError}
            </p>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {founderDecision ? 'Update Decision' : 'Save Decision'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
