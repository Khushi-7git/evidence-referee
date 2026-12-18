import test from 'node:test';
import assert from 'node:assert/strict';
import {
  acceptInterviewConsent,
  advanceInterviewTurn,
  buildShareInterviewUrl,
  canRequestNeutralFollowUp,
  createInitialInterviewState,
  DEFAULT_CONSENT_NOTICE,
  DEFAULT_FIXED_QUESTIONS,
  extractParticipantAnswersOnly,
  formatParticipantTranscript,
  MAX_FIXED_QUESTIONS,
  parseInterviewRoute,
  resolveShareOrigin,
  sanitizeLinkDraft,
} from './interview.ts';

test('interview flow enforces consent gate before fixed questions begin', () => {
  const initial = createInitialInterviewState(['Question one?', 'Question two?']);
  assert.equal(initial.stage, 'consent');
  assert.equal(initial.consentAccepted, false);

  const blocked = advanceInterviewTurn(initial, 'Skipped consent answer');
  assert.equal(blocked.stage, 'consent');
  assert.equal(blocked.turns.length, 0);

  const started = acceptInterviewConsent(initial, '2026-12-17T13:20:00Z');
  assert.equal(started.stage, 'interview');
  assert.equal(started.consentAccepted, true);
  assert.equal(started.currentQuestionIndex, 0);
});

test('advanceInterviewTurn caps neutral follow-ups at strictly 1 per fixed question', () => {
  let state = acceptInterviewConsent(
    createInitialInterviewState(['Tell me about last month.', 'What did you spend?']),
    '2026-12-17T13:20:00Z',
  );

  assert.equal(canRequestNeutralFollowUp(state), true);

  state = advanceInterviewTurn(state, 'It was really messy on Fridays.', {
    shouldFollowUp: true,
    followUpQuestion: 'What specifically took the most time on Fridays?',
  });

  assert.equal(state.stage, 'interview');
  assert.equal(state.awaitingFollowUp, true);
  assert.equal(state.followUpsUsedForCurrent, 1);
  assert.equal(state.totalFollowUpsAsked, 1);
  assert.equal(canRequestNeutralFollowUp(state), false);

  state = advanceInterviewTurn(state, 'Reconciling CSV exports in Excel took three hours.', {
    shouldFollowUp: true,
    followUpQuestion: 'Should NEVER ask a second follow-up on Q1',
  });

  assert.equal(state.stage, 'interview');
  assert.equal(state.currentQuestionIndex, 1);
  assert.equal(state.awaitingFollowUp, false);
  assert.equal(state.followUpsUsedForCurrent, 0);
  assert.equal(state.turns.length, 1);

  state = advanceInterviewTurn(state, 'We paid $79/month for Zapier.', {
    shouldFollowUp: false,
    followUpQuestion: '',
  });
  assert.equal(state.stage, 'review');
  assert.equal(state.turns.length, 2);

  const transcript = formatParticipantTranscript('Maya Lin', state.turns);
  const participantOnly = extractParticipantAnswersOnly(transcript, state.turns);
  assert.doesNotMatch(participantOnly, /Tell me about last month\./);
  assert.match(participantOnly, /It was really messy on Fridays\./);
  assert.match(participantOnly, /We paid \$79\/month for Zapier\./);
});

test('parseInterviewRoute supports /interview/{token}, legacy ?interview=, and preview isolation', () => {
  assert.deepEqual(parseInterviewRoute('/', ''), { mode: 'founder' });
  assert.deepEqual(parseInterviewRoute('/interview/tok_abc12345', ''), {
    mode: 'participant',
    linkId: 'tok_abc12345',
    isPreview: false,
  });
  assert.deepEqual(parseInterviewRoute('?interview=tok_abc12345'), {
    mode: 'participant',
    linkId: 'tok_abc12345',
    isPreview: false,
  });
  assert.deepEqual(parseInterviewRoute('/', '?preview=sample-interview'), {
    mode: 'participant',
    linkId: 'sample-preview',
    isPreview: true,
  });
  assert.equal(
    buildShareInterviewUrl('https://example.com/', 'tok_abc12345'),
    'https://example.com/interview/tok_abc12345',
  );
  assert.deepEqual(
    resolveShareOrigin('https://ais-dev-abc123.asia-northeast1.run.app/'),
    {
      publicOrigin: 'https://ais-pre-abc123.asia-northeast1.run.app',
      isDevPreviewOrigin: true,
    },
  );
});

test('sanitizeLinkDraft caps questions at 5 and validates consent + pass mark', () => {
  const valid = sanitizeLinkDraft({
    studyTitle: 'Studio Billing Study',
    consentNotice: DEFAULT_CONSENT_NOTICE,
    questions: [
      ...DEFAULT_FIXED_QUESTIONS,
      'Fourth question?',
      'Fifth question?',
      'Sixth question should be capped out?',
    ],
    assumption: 'Studios pay to fix overdue invoices.',
    passMark: { requiredSupporters: 3, targetInterviews: 5 },
    maxResponses: 25,
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.questions.length, MAX_FIXED_QUESTIONS);
    assert.equal(valid.maxResponses, 25);
  }

  const shortSecondQuestion = sanitizeLinkDraft({
    studyTitle: 'Studio Billing Study',
    consentNotice: DEFAULT_CONSENT_NOTICE,
    questions: ['Walk me through last week.', 'No'],
    assumption: 'Studios pay to fix overdue invoices.',
    passMark: { requiredSupporters: 2, targetInterviews: 5 },
    maxResponses: 10,
  });
  assert.equal(shortSecondQuestion.ok, false);
});

test('extractParticipantAnswersOnly preserves colons in timestamps/notes and removes only speaker prefixes', () => {
  const edited = [
    'Interviewer: When did you handle overdue invoices?',
    'Aarav: 10:30 AM ko Excel khola. Note: hum ₹3,000 har month pay karte hain.',
    'Interviewer: Tell me more.',
    'Aarav: Haan, manual reminders bhejte hain.',
  ].join('\n');

  const extracted = extractParticipantAnswersOnly(
    edited,
    [
      {
        questionIndex: 0,
        question: 'When did you handle overdue invoices?',
        answer: '10:30 AM ko Excel khola. Note: hum ₹3,000 har month pay karte hain.',
      },
    ],
    'Aarav',
  );

  assert.doesNotMatch(extracted, /When did you handle overdue invoices\?/);
  assert.match(extracted, /10:30 AM ko Excel khola\. Note: hum ₹3,000 har month pay karte hain\./);
  assert.doesNotMatch(extracted, /^Aarav:/m);
});

