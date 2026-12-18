import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  Mail,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  buildGmailComposeUrl,
  ensureInterviewLinkInEmailBody,
  formatEmailForClipboard,
  hasExactInterviewLink,
  parseRecipientEmails,
} from '../lib/emailInvite';
import { getFounderIdToken } from '../lib/firebase';
import { formatApiError } from '../lib/referee';

interface EmailInvitePanelProps {
  interviewLink: string;
  studyTitle: string;
  defaultFounderName: string;
  onClose: () => void;
}

export function EmailInvitePanel({
  interviewLink,
  studyTitle,
  defaultFounderName,
  onClose,
}: EmailInvitePanelProps) {
  const [productArea, setProductArea] = useState(studyTitle);
  const [founderName, setFounderName] = useState(defaultFounderName);
  // Strictly ephemeral component state: never persisted or sent to Gemini.
  const [recipientEmailsRaw, setRecipientEmailsRaw] = useState('');

  const [draftSubject, setDraftSubject] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [hasDraft, setHasDraft] = useState(false);

  const [isDrafting, setIsDrafting] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState(false);

  const parsedRecipients = useMemo(
    () => parseRecipientEmails(recipientEmailsRaw),
    [recipientEmailsRaw],
  );

  const linkIsPresent = useMemo(
    () => hasExactInterviewLink(draftBody, interviewLink),
    [draftBody, interviewLink],
  );

  const canExport =
    hasDraft &&
    draftSubject.trim().length > 0 &&
    draftBody.trim().length > 0 &&
    linkIsPresent &&
    parsedRecipients.invalid.length === 0;

  const gmailUrl = useMemo(() => {
    if (!canExport) return '#';
    return buildGmailComposeUrl({
      bccEmails: parsedRecipients.valid,
      subject: draftSubject,
      body: draftBody,
    });
  }, [canExport, parsedRecipients.valid, draftSubject, draftBody]);

  async function handleGenerateDraft() {
    setDraftError(null);
    if (productArea.trim().length < 2) {
      setDraftError('Enter the product area before drafting.');
      return;
    }
    if (!founderName.trim()) {
      setDraftError('Enter your name before drafting.');
      return;
    }

    const idToken = await getFounderIdToken();
    if (!idToken) {
      setDraftError('Sign in with Google above before generating an email invite draft.');
      return;
    }

    setIsDrafting(true);
    try {
      // Strictly exclude recipientEmailsRaw from server request so recipients never touch Gemini or server logs.
      const resp = await fetch('/api/interview-invite-draft', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          productArea: productArea.trim(),
          founderName: founderName.trim(),
          interviewLink: interviewLink.trim(),
          studyTitle: studyTitle.trim(),
        }),
      });

      const data = (await resp.json().catch(() => ({}))) as {
        subject?: string;
        body?: string;
        error?: string;
      };

      if (!resp.ok || !data.subject || !data.body) {
        const formatted = formatApiError(resp.status, data.error, 'drafting the invite email');
        setDraftError(`${formatted.title}: ${formatted.message}`);
        return;
      }

      const verified = ensureInterviewLinkInEmailBody(data.body, interviewLink);
      setDraftSubject(data.subject);
      setDraftBody(verified.body);
      setHasDraft(true);
    } catch {
      const formatted = formatApiError(0, 'Network error while drafting email.', 'drafting the invite email');
      setDraftError(`${formatted.title}: ${formatted.message}`);
    } finally {
      setIsDrafting(false);
    }
  }

  function handleInsertMissingLink() {
    const fixed = ensureInterviewLinkInEmailBody(draftBody, interviewLink);
    setDraftBody(fixed.body);
  }

  async function handleCopyEmail() {
    if (!canExport) return;
    const text = formatEmailForClipboard({
      bccEmails: parsedRecipients.valid,
      subject: draftSubject,
      body: draftBody,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 2000);
    } catch {
      setDraftError('Clipboard access was blocked. Copy the subject and body fields directly.');
    }
  }

  return (
    <div
      data-testid="email-invite-panel"
      className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <Mail className="w-4 h-4 text-slate-700 shrink-0" aria-hidden="true" />
          <div>
            <h4 className="text-xs font-semibold text-slate-900">
              Email Invite Composer
            </h4>
            <p className="text-xs text-slate-500">
              Drafts a neutral ~3-minute invite without revealing your assumption, pass mark, or product pitch. Recipient emails stay in your browser and are never saved or sent to Gemini.
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-label="Close email invite composer"
          onClick={onClose}
          className="p-1 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-200/70 cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="invite-product-area" className="block text-xs font-medium text-slate-700 mb-1">
            Product Area
          </label>
          <input
            id="invite-product-area"
            type="text"
            maxLength={140}
            value={productArea}
            onChange={(e) => setProductArea(e.target.value)}
            placeholder="e.g., freelance client invoicing"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
        </div>
        <div>
          <label htmlFor="invite-founder-name" className="block text-xs font-medium text-slate-700 mb-1">
            Your Name
          </label>
          <input
            id="invite-founder-name"
            type="text"
            maxLength={80}
            value={founderName}
            onChange={(e) => setFounderName(e.target.value)}
            placeholder="e.g., Maya"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between gap-2 mb-1">
          <label htmlFor="invite-recipients-input" className="text-xs font-medium text-slate-700">
            Recipient Emails (added to BCC only · not stored)
          </label>
          {parsedRecipients.valid.length > 0 && (
            <span className="text-xs font-mono text-slate-600 tabular-nums">
              {parsedRecipients.valid.length} BCC recipient{parsedRecipients.valid.length === 1 ? '' : 's'}
            </span>
          )}
        </div>
        <textarea
          id="invite-recipients-input"
          rows={2}
          value={recipientEmailsRaw}
          onChange={(e) => setRecipientEmailsRaw(e.target.value)}
          placeholder="alex@studio.com, jordan@example.com"
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 font-mono placeholder:font-sans focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
        />
        {parsedRecipients.invalid.length > 0 && (
          <p role="alert" className="text-xs text-rose-700 mt-1">
            Check invalid email address{parsedRecipients.invalid.length === 1 ? '' : 'es'}: {parsedRecipients.invalid.join(', ')}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={isDrafting}
          onClick={() => {
            void handleGenerateDraft();
          }}
          data-testid="generate-email-draft-button"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:bg-slate-300 cursor-pointer"
        >
          {isDrafting ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          ) : hasDraft ? (
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>
            {isDrafting ? 'Drafting email...' : hasDraft ? 'Regenerate Draft' : 'Draft Invite Email'}
          </span>
        </button>
      </div>

      {draftError && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 flex items-center justify-between gap-2">
          <span>{draftError}</span>
          <button
            type="button"
            onClick={() => {
              void handleGenerateDraft();
            }}
            className="text-xs font-semibold underline cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {hasDraft && (
        <div className="pt-3 border-t border-slate-200 space-y-3" data-testid="email-draft-editor">
          <div>
            <label htmlFor="invite-draft-subject" className="block text-xs font-medium text-slate-700 mb-1">
              Subject (editable)
            </label>
            <input
              id="invite-draft-subject"
              type="text"
              maxLength={160}
              value={draftSubject}
              onChange={(e) => setDraftSubject(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label htmlFor="invite-draft-body" className="text-xs font-medium text-slate-700">
                Email Body (editable · link verified)
              </label>
              <span
                className={`text-xs font-medium ${
                  linkIsPresent ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {linkIsPresent ? 'Interview link present' : 'Interview link missing'}
              </span>
            </div>
            <textarea
              id="invite-draft-body"
              rows={6}
              value={draftBody}
              onChange={(e) => setDraftBody(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 leading-relaxed focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          {!linkIsPresent && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 flex flex-wrap items-center justify-between gap-2"
            >
              <div className="flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  The exact interview link is missing from the email body. Re-insert it before opening Gmail or copying.
                </span>
              </div>
              <button
                type="button"
                onClick={handleInsertMissingLink}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-rose-900 bg-white border border-rose-300 rounded-md hover:bg-rose-100 cursor-pointer"
              >
                <Link2 className="w-3 h-3" aria-hidden="true" />
                <span>Insert link</span>
              </button>
            </div>
          )}

          {(!draftSubject.trim() || !draftBody.trim()) && (
            <p role="alert" className="text-xs text-rose-700">
              Subject and email body cannot be empty.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {canExport ? (
              <a
                href={gmailUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="open-in-gmail-link"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Open in Gmail</span>
              </a>
            ) : (
              <button
                type="button"
                disabled
                data-testid="open-in-gmail-disabled"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-300 rounded-lg cursor-not-allowed whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Open in Gmail</span>
              </button>
            )}

            <button
              type="button"
              disabled={!canExport}
              onClick={() => {
                void handleCopyEmail();
              }}
              data-testid="copy-email-button"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
            >
              {copiedEmail ? (
                <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{copiedEmail ? 'Copied email' : 'Copy email'}</span>
            </button>

            <span className="text-xs text-slate-500">
              Never sends automatically — review in Gmail before sending.
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
