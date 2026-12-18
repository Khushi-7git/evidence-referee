import { useState } from 'react';
import { Lock, RotateCcw } from 'lucide-react';
import type { PassMark } from '../lib/referee';
import { validatePassMark } from '../lib/referee';
import { DEFAULT_SAMPLE_ASSUMPTION } from '../lib/samples';

interface AssumptionSetupCardProps {
  assumption: string;
  passMark: PassMark;
  isLocked: boolean;
  onAssumptionChange: (value: string) => void;
  onPassMarkChange: (next: PassMark) => void;
  onResetSession: () => void;
}

export function AssumptionSetupCard({
  assumption,
  passMark,
  isLocked,
  onAssumptionChange,
  onPassMarkChange,
  onResetSession,
}: AssumptionSetupCardProps) {
  const [confirmReset, setConfirmReset] = useState(false);
  const passMarkError = validatePassMark(passMark);

  return (
    <section
      aria-labelledby="assumption-heading"
      className="bg-white border border-slate-200 rounded-xl p-5"
    >
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h2
            id="assumption-heading"
            className="text-base font-semibold text-slate-900"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            1. Assumption &amp; Pass Mark
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {isLocked
              ? 'Locked after the first transcript was added to prevent moving the goalposts.'
              : 'Set your hypothesis and target threshold. Locks once the first transcript is added.'}
          </p>
        </div>

        {isLocked && (
          <span
            data-testid="assumption-locked-indicator"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-md whitespace-nowrap shrink-0"
          >
            <Lock className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
            <span>Locked</span>
          </span>
        )}
      </div>

      <div className="space-y-4">
        <div>
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <label htmlFor="founder-assumption" className="text-sm font-medium text-slate-700">
              Founder Assumption
            </label>
            {!isLocked && (
              <button
                type="button"
                onClick={() => onAssumptionChange(DEFAULT_SAMPLE_ASSUMPTION)}
                className="text-xs font-medium text-blue-700 hover:text-blue-800 hover:underline cursor-pointer whitespace-nowrap shrink-0"
              >
                Use sample assumption
              </button>
            )}
          </div>
          <textarea
            id="founder-assumption"
            rows={isLocked ? 4 : 3}
            value={assumption}
            disabled={isLocked}
            onChange={(e) => onAssumptionChange(e.target.value)}
            placeholder="e.g., Independent creative studios spend 3+ hours a month chasing unpaid invoices and pay for workaround tools."
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-100 disabled:text-slate-600 disabled:cursor-not-allowed"
          />
        </div>

        <div>
          <span className="block text-sm font-medium text-slate-700 mb-1.5">
            Pass Mark (Supporting People)
          </span>
          <div className="flex items-center gap-2.5">
            <div className="flex-1">
              <label htmlFor="pass-required" className="sr-only">
                Required supporting interviewees
              </label>
              <input
                id="pass-required"
                type="number"
                min={1}
                max={50}
                value={passMark.requiredSupporters}
                disabled={isLocked}
                onChange={(e) =>
                  onPassMarkChange({
                    ...passMark,
                    requiredSupporters: Math.max(1, Number.parseInt(e.target.value || '1', 10) || 1),
                  })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-100 disabled:text-slate-600 disabled:cursor-not-allowed"
              />
            </div>
            <span className="text-sm text-slate-600 shrink-0">of</span>
            <div className="flex-1">
              <label htmlFor="pass-target" className="sr-only">
                Total target interviewees
              </label>
              <input
                id="pass-target"
                type="number"
                min={1}
                max={50}
                value={passMark.targetInterviews}
                disabled={isLocked}
                onChange={(e) =>
                  onPassMarkChange({
                    ...passMark,
                    targetInterviews: Math.max(1, Number.parseInt(e.target.value || '1', 10) || 1),
                  })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-100 disabled:text-slate-600 disabled:cursor-not-allowed"
              />
            </div>
            <span className="text-sm text-slate-600 shrink-0">people</span>
          </div>
          {passMarkError && (
            <p role="alert" className="mt-1.5 text-xs font-medium text-rose-700">
              {passMarkError}
            </p>
          )}
        </div>

        {isLocked && (
          <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-3">
            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-rose-700 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reset session &amp; unlock</span>
              </button>
            ) : (
              <div className="flex items-center justify-between w-full gap-2">
                <span className="text-xs text-rose-700 font-medium">Clear transcripts &amp; unlock?</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmReset(false);
                      onResetSession();
                    }}
                    className="px-2.5 py-1 text-xs font-medium text-white bg-rose-700 rounded-md hover:bg-rose-800 cursor-pointer"
                  >
                    Confirm Reset
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
