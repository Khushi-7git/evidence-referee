import { TagBadge } from './TagBadge';

export function RubricView() {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
      <div>
        <h3
          className="text-base font-semibold text-slate-900"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Evidence Referee Rules &amp; Tagging Rubric
        </h3>
        <p className="text-sm text-slate-600 mt-1">
          Every customer transcript is evaluated strictly against your locked assumption using
          evidence quality standards and automated verbatim verification.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="border border-slate-200 rounded-lg p-4 space-y-2">
          <TagBadge tag="Strong" />
          <p className="text-xs text-slate-600 leading-relaxed">
            Concrete past behaviour (what the customer actually did recently), real money spent on
            workarounds, or a binding commitment (paid pilot, hired help, signed contract). Counts
            toward the pass mark.
          </p>
        </div>

        <div className="border border-slate-200 rounded-lg p-4 space-y-2">
          <TagBadge tag="Weak" />
          <p className="text-xs text-slate-600 leading-relaxed">
            Polite compliments, generic opinions, or unverified future promises (“we would love
            that when you launch”). Does not count toward supporting the assumption.
          </p>
        </div>

        <div className="border border-slate-200 rounded-lg p-4 space-y-2">
          <TagBadge tag="Discounted" />
          <p className="text-xs text-slate-600 leading-relaxed">
            Any answer given in response to a leading, pitching, or closed confirmation question
            (“Wouldn&apos;t this save you hours?”). Discounted from evidence support.
          </p>
        </div>
      </div>

      <div className="border-t border-slate-200 pt-4 space-y-2 text-xs text-slate-600 leading-relaxed">
        <p>
          <span className="font-semibold text-slate-900">Word-for-word verification: </span>
          Every quote returned by Gemini is checked programmatically against the raw transcript.
          Any paraphrased, edited, or stitched quote not found word-for-word is automatically
          rejected before reaching your Evidence Ledger.
        </p>
        <p>
          <span className="font-semibold text-slate-900">Pass mark rule: </span>
          Your assumption and pass mark lock as soon as the first transcript is added. An
          interviewee counts toward the pass mark only if they have at least one active{' '}
          <span className="font-semibold text-emerald-800">Strong</span> quote. Every manual tag
          change requires a logged reason.
        </p>
      </div>
    </div>
  );
}
