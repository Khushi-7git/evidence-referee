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
  isMissingAssumptionProcessingError,
  MAX_FIXED_QUESTIONS,
  mergeLiveSubmissionsIntoTranscripts,
  MISSING_ASSUMPTION_ERROR,
  parseInterviewRoute,
  resolveShareOrigin,
  sanitizeLinkDraft,
  shouldAutoProcessSubmission,
  submissionToInterviewTranscript,
  type InterviewSubmissionRecord,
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

test('shouldAutoProcessSubmission waits for studiesLoaded and auto-retries missing-assumption failures', () => {
  assert.equal(isMissingAssumptionProcessingError(MISSING_ASSUMPTION_ERROR), true);
  assert.equal(isMissingAssumptionProcessingError('Gemini API rate limit reached'), false);

  // Race condition regression: do NOT mark Failed while studies are still loading
  assert.equal(
    shouldAutoProcessSubmission({
      status: 'Processing',
      studiesLoaded: false,
      hasEffectiveAssumption: false,
      alreadyInFlight: false,
      alreadyAttempted: false,
    }),
    'skip',
  );

  // Once studies finish loading with an assumption, auto-process
  assert.equal(
    shouldAutoProcessSubmission({
      status: 'Processing',
      studiesLoaded: true,
      hasEffectiveAssumption: true,
      alreadyInFlight: false,
      alreadyAttempted: false,
    }),
    'process',
  );

  // Once studies finish loading without any assumption, mark missing assumption once
  assert.equal(
    shouldAutoProcessSubmission({
      status: 'Processing',
      studiesLoaded: true,
      hasEffectiveAssumption: false,
      alreadyInFlight: false,
      alreadyAttempted: false,
    }),
    'mark_missing_assumption',
  );

  // Auto-recover if a previous race marked the submission Failed for missing assumption
  assert.equal(
    shouldAutoProcessSubmission({
      status: 'Failed',
      processingError: MISSING_ASSUMPTION_ERROR,
      studiesLoaded: true,
      hasEffectiveAssumption: true,
      alreadyInFlight: false,
      alreadyAttempted: false,
    }),
    'process',
  );

  // Do NOT auto-retry unrelated failures (e.g. API rate limit)
  assert.equal(
    shouldAutoProcessSubmission({
      status: 'Failed',
      processingError: 'Gemini API rate limit reached (HTTP 429).',
      studiesLoaded: true,
      hasEffectiveAssumption: true,
      alreadyInFlight: false,
      alreadyAttempted: false,
    }),
    'skip',
  );
});

test('submissionToInterviewTranscript and mergeLiveSubmissionsIntoTranscripts sync exact names without duplicates', () => {
  const readySub: InterviewSubmissionRecord = {
    submissionId: 'sub_live123456',
    linkId: 'tok_abc12345',
    ownerId: 'uid_founder',
    participantName: 'Riya Sharma',
    consentAccepted: true,
    consentAcceptedAt: '2026-12-18T12:00:00Z',
    transcript: 'Interviewer: How did you track invoices?\nRiya Sharma: I spent 4 hours in Excel.',
    qaTurns: [
      {
        questionIndex: 0,
        question: 'How did you track invoices?',
        answer: 'I spent 4 hours in Excel.',
      },
    ],
    followUpCount: 0,
    findings: [
      {
        id: 'f1',
        transcriptId: 'old_id',
        intervieweeName: 'Wrong Name',
        question: 'How did you track invoices?',
        quote: 'I spent 4 hours in Excel.',
        tag: 'Strong',
        originalTag: 'Strong',
        reason: 'Concrete past time spent.',
        reviewStatus: 'pending',
      },
    ],
    rejectedFindings: [],
    aiUsage: { calls: 1, inputTokens: 200, outputTokens: 50, totalTokens: 250 },
    importedToLedger: false,
    status: 'Ready for review',
    createdAt: '2026-12-18T12:05:00Z',
  };

  const converted = submissionToInterviewTranscript(readySub);
  assert.equal(converted.id, 'sub_live123456');
  assert.equal(converted.intervieweeName, 'Riya Sharma');
  assert.equal(converted.findings[0].intervieweeName, 'Riya Sharma');
  assert.equal(converted.findings[0].transcriptId, 'sub_live123456');

  // Replaces cached sample dataset when live interview arrives
  const sampleReplaced = mergeLiveSubmissionsIntoTranscripts({
    existing: [
      {
        id: 'sample_1',
        intervieweeName: 'Sample Person',
        transcript: 'Sample',
        createdAt: '2026-12-01T00:00:00Z',
        findings: [],
        rejectedFindings: [],
      },
    ],
    readySubmissions: [readySub],
    isSampleCached: true,
  });
  assert.equal(sampleReplaced.replacedSample, true);
  assert.equal(sampleReplaced.transcripts.length, 1);
  assert.equal(sampleReplaced.transcripts[0].intervieweeName, 'Riya Sharma');

  // Preserves manual pasted transcript and updates existing live submission in-place
  const manual = {
    id: 'tr_manual_1',
    intervieweeName: 'Manual User',
    transcript: 'Manual notes',
    createdAt: '2026-12-18T11:00:00Z',
    findings: [],
    rejectedFindings: [],
  };
  const updatedSub: InterviewSubmissionRecord = {
    ...readySub,
    findings: [{ ...readySub.findings[0], reviewStatus: 'accepted' }],
  };
  const merged = mergeLiveSubmissionsIntoTranscripts({
    existing: [manual, converted],
    readySubmissions: [updatedSub],
    isSampleCached: false,
  });
  assert.equal(merged.didChange, true);
  assert.equal(merged.transcripts.length, 2);
  assert.equal(merged.transcripts.find((t) => t.id === 'tr_manual_1')?.intervieweeName, 'Manual User');
  assert.equal(merged.transcripts.find((t) => t.id === 'sub_live123456')?.findings[0].reviewStatus, 'accepted');

  // Respects dismissed IDs
  const skipped = mergeLiveSubmissionsIntoTranscripts({
    existing: [manual],
    readySubmissions: [readySub],
    isSampleCached: false,
    dismissedIds: new Set(['sub_live123456']),
  });
  assert.equal(skipped.didChange, false);
  assert.equal(skipped.transcripts.length, 1);
});



