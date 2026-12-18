export interface ParsedRecipientEmails {
  valid: string[];
  invalid: string[];
}

const SIMPLE_EMAIL_REGEX = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/;

/**
 * Parses comma, semicolon, whitespace, or newline-separated recipient emails.
 * Never persisted or transmitted to Gemini.
 */
export function parseRecipientEmails(raw: string): ParsedRecipientEmails {
  const tokens = raw
    .split(/[\n,;]+|\s+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

  const valid: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();

  for (const token of tokens) {
    const lower = token.toLowerCase();
    if (SIMPLE_EMAIL_REGEX.test(token)) {
      if (!seen.has(lower)) {
        seen.add(lower);
        valid.push(token);
      }
    } else {
      invalid.push(token);
    }
  }

  return { valid, invalid };
}

/**
 * Strictly checks in code that the exact shareable interview link URL is present in the email body.
 */
export function hasExactInterviewLink(body: string, interviewLink: string): boolean {
  const cleanLink = interviewLink.trim();
  if (!cleanLink) return false;
  return body.includes(cleanLink);
}

/**
 * Ensures a generated draft includes the exact interview link verbatim.
 */
export function ensureInterviewLinkInEmailBody(
  body: string,
  interviewLink: string,
): { body: string; wasAutoInserted: boolean } {
  const trimmedBody = body.trim();
  const cleanLink = interviewLink.trim();
  if (!cleanLink || trimmedBody.includes(cleanLink)) {
    return { body: trimmedBody, wasAutoInserted: false };
  }
  const appended = trimmedBody
    ? `${trimmedBody}\n\nInterview link: ${cleanLink}`
    : `Interview link: ${cleanLink}`;
  return { body: appended, wasAutoInserted: true };
}

/**
 * Builds a prefilled Gmail web compose URL with recipients placed strictly in BCC.
 * Never auto-sends.
 */
export function buildGmailComposeUrl(input: {
  bccEmails: string[];
  subject: string;
  body: string;
}): string {
  const params = new URLSearchParams();
  params.set('view', 'cm');
  params.set('fs', '1');
  if (input.bccEmails.length > 0) {
    params.set('bcc', input.bccEmails.join(','));
  }
  if (input.subject.trim()) {
    params.set('su', input.subject.trim());
  }
  if (input.body.trim()) {
    params.set('body', input.body.trim());
  }
  return `https://mail.google.com/mail/?${params.toString()}`;
}

export function formatEmailForClipboard(input: {
  bccEmails: string[];
  subject: string;
  body: string;
}): string {
  const lines: string[] = [];
  if (input.bccEmails.length > 0) {
    lines.push(`BCC: ${input.bccEmails.join(', ')}`);
  }
  lines.push(`Subject: ${input.subject.trim()}`);
  lines.push('');
  lines.push(input.body.trim());
  return lines.join('\n');
}
