import { useState, type FormEvent } from 'react';
import { Check, Edit3, ShieldCheck } from 'lucide-react';
import type { EvidenceFinding, EvidenceTag } from '../lib/referee';
import { TagBadge } from './TagBadge';

interface FindingCardProps {
  finding: EvidenceFinding;
  onAccept: (transcriptId: string, findingId: string) => void;
  onChangeTag: (
    transcriptId: string,
    findingId: string,
    newTag: EvidenceTag,
    reason: string,
  ) => { ok: boolean; error?: string };
}

const ALL_TAGS: EvidenceTag[] = ['Strong', 'Weak', 'Discounted'];

export function FindingCard({ finding, onAccept, onChangeTag }: FindingCardProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [selectedTag, setSelectedTag] = useState<EvidenceTag>(finding.tag);
  const [changeReason, setChangeReason] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  function openEditor() {
    const alternative = ALL_TAGS.find((t) => t !== finding.tag) ?? 'Strong';
    setSelectedTag(alternative);
    setChangeReason('');
    setFormError(null);
    setIsEditing(true);
  }

  function handleSaveChange(e: FormEvent) {
    e.preventDefault();
    const res = onChangeTag(finding.transcriptId, finding.id, selectedTag, changeReason);
    if (!res.ok) {
      setFormError(res.error ?? 'A reason is required to change this tag.');
      return;
    }
    setIsEditing(false);
    setFormError(null);
  }

  const reviewLabel =
    finding.reviewStatus === 'accepted'
      ? 'Accepted by founder'
      : finding.reviewStatus === 'changed'
        ? `Overridden from ${finding.originalTag}`
        : 'Pending review';

  return (
    <article
      data-testid={`finding-card-${finding.id}`}
      className="bg-white border border-slate-200 rounded-xl p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span className="font-semibold text-slate-900">{finding.intervieweeName}</span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Verbatim verified</span>
          </span>
          <span aria-hidden="true">·</span>
          <span
            className={
              finding.reviewStatus === 'changed'
                ? 'text-blue-700 font-medium'
                : finding.reviewStatus === 'accepted'
                  ? 'text-emerald-700 font-medium'
                  : 'text-slate-500'
            }
          >
            {reviewLabel}
          </span>
        </div>

        <TagBadge tag={finding.tag} />
      </div>

      <div className="mb-3">
        <div className="text-xs font-medium text-slate-500 mb-0.5">Interviewer Question</div>
        <p className="text-sm font-medium text-slate-900">{finding.question}</p>
      </div>

      <blockquote className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 mb-3 text-sm text-slate-900 leading-relaxed break-words">
        “{finding.quote}”
      </blockquote>

      <p className="text-xs text-slate-600 leading-relaxed mb-4">
        <span className="font-semibold text-slate-800">Referee Rationale: </span>
        {finding.reason}
      </p>

      {finding.reviewStatus === 'changed' && finding.changeReason && (
        <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs text-blue-900">
          <span className="font-semibold">Founder Override Reason: </span>
          {finding.changeReason}
        </div>
      )}

      {!isEditing ? (
        <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-100">
          {finding.reviewStatus !== 'changed' && (
            <button
              type="button"
              disabled={finding.reviewStatus === 'accepted'}
              onClick={() => onAccept(finding.transcriptId, finding.id)}
              aria-label={`Accept ${finding.tag} tag for quote by ${finding.intervieweeName}`}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                finding.reviewStatus === 'accepted'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200 cursor-default'
                  : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-50 cursor-pointer'
              }`}
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{finding.reviewStatus === 'accepted' ? 'Accepted' : 'Accept Tag'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={openEditor}
            aria-label={`Change tag for quote by ${finding.intervieweeName}`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Change Tag</span>
          </button>
        </div>
      ) : (
        <form
          onSubmit={handleSaveChange}
          className="pt-4 mt-2 border-t border-slate-200 space-y-3"
          noValidate
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-800">Select New Tag</span>
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {ALL_TAGS.map((tagOption) => {
                const isCurrent = tagOption === finding.tag;
                const isPicked = tagOption === selectedTag;
                return (
                  <button
                    key={tagOption}
                    type="button"
                    disabled={isCurrent}
                    onClick={() => {
                      setSelectedTag(tagOption);
                      setFormError(null);
                    }}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      isCurrent
                        ? 'text-slate-400 cursor-not-allowed'
                        : isPicked
                          ? 'bg-white text-slate-900 shadow-xs cursor-pointer'
                          : 'text-slate-600 hover:text-slate-900 cursor-pointer'
                    }`}
                  >
                    {tagOption}
                    {isCurrent ? ' (current)' : ''}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor={`reason-${finding.id}`}
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Reason for tag change (required, logged to audit trail)
            </label>
            <input
              id={`reason-${finding.id}`}
              type="text"
              value={changeReason}
              onChange={(e) => {
                setChangeReason(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="Explain why this evidence belongs under the new tag..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          {formError && (
            <p role="alert" className="text-xs font-medium text-rose-700">
              {formError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setIsEditing(false);
                setFormError(null);
              }}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
            >
              Save Change
            </button>
          </div>
        </form>
      )}
    </article>
  );
}
