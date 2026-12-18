import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGmailComposeUrl,
  ensureInterviewLinkInEmailBody,
  formatEmailForClipboard,
  hasExactInterviewLink,
  parseRecipientEmails,
} from './emailInvite.ts';

test('parseRecipientEmails separates valid deduplicated emails and flags invalid tokens', () => {
  const parsed = parseRecipientEmails(
    'alex@studio.io, MAYA@acme.com; alex@studio.io\nnot-an-email, sam@test.co',
  );
  assert.deepEqual(parsed.valid, ['alex@studio.io', 'MAYA@acme.com', 'sam@test.co']);
  assert.deepEqual(parsed.invalid, ['not-an-email']);
});

test('hasExactInterviewLink strictly checks presence of the exact shareable link in email body', () => {
  const link = 'https://example.com/interview/tok_abc12345';
  assert.equal(
    hasExactInterviewLink(`Hi there,\n\nTake 3 minutes here: ${link}\n\nThanks!`, link),
    true,
  );
  assert.equal(
    hasExactInterviewLink('Hi there, please reply to this email.', link),
    false,
  );
  assert.equal(
    hasExactInterviewLink('Link: https://example.com/interview/tok_other', link),
    false,
  );
});

test('ensureInterviewLinkInEmailBody preserves body when link exists and appends it if omitted', () => {
  const link = 'https://example.com/interview/tok_abc12345';
  const intact = ensureInterviewLinkInEmailBody(`Hello\n${link}`, link);
  assert.equal(intact.wasAutoInserted, false);
  assert.equal(intact.body, `Hello\n${link}`);

  const fixed = ensureInterviewLinkInEmailBody('Hello, would love your 3-minute input.', link);
  assert.equal(fixed.wasAutoInserted, true);
  assert.equal(hasExactInterviewLink(fixed.body, link), true);
});

test('buildGmailComposeUrl puts recipients in bcc (never to/cc) and encodes subject and body', () => {
  const url = buildGmailComposeUrl({
    bccEmails: ['a@one.com', 'b@two.com'],
    subject: 'Quick 3-minute chat on billing',
    body: 'Share here: https://example.com/interview/tok_abc12345',
  });
  const parsed = new URL(url);
  assert.equal(parsed.origin + parsed.pathname, 'https://mail.google.com/mail/');
  assert.equal(parsed.searchParams.get('view'), 'cm');
  assert.equal(parsed.searchParams.get('fs'), '1');
  assert.equal(parsed.searchParams.get('bcc'), 'a@one.com,b@two.com');
  assert.equal(parsed.searchParams.get('to'), null);
  assert.equal(parsed.searchParams.get('cc'), null);
  assert.equal(parsed.searchParams.get('su'), 'Quick 3-minute chat on billing');
  assert.ok(parsed.searchParams.get('body')?.includes('https://example.com/interview/tok_abc12345'));
});

test('formatEmailForClipboard includes BCC, Subject, and Body cleanly', () => {
  const text = formatEmailForClipboard({
    bccEmails: ['user@domain.com'],
    subject: '3-minute interview',
    body: 'Link: https://example.com/interview/tok_12345678',
  });
  assert.match(text, /^BCC: user@domain\.com/m);
  assert.match(text, /^Subject: 3-minute interview/m);
  assert.match(text, /https:\/\/example\.com\/interview\/tok_12345678/);
});
