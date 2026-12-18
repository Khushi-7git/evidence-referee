import test from 'node:test';
import assert from 'node:assert/strict';
import {
  acceptFindingTag,
  buildVerdictDrilldown,
  changeFindingTag,
  computeAccuracyReport,
  computeTotalAiUsage,
  computeVerdict,
  createFounderDecision,
  findQuoteRangeInTranscript,
  formatApiError,
  formatEvidenceHeadline,
  isQuoteVerbatimInTranscript,
  mergeAiUsage,
  splitTranscriptIntoChunks,
  validatePassMark,
  verifyQuotesAgainstTranscript,
  type EvidenceFinding,
  type EvidenceTag,
  type InterviewTranscript,
} from './referee.ts';
import { buildCachedSampleSession } from './samples.ts';

const SAMPLE_TRANSCRIPT = `Interviewer: Walk me through how you chased overdue invoices last month.
Maya: Honestly it was painful. I spent four hours on a Friday copying client emails into a Google Sheet and sending follow-ups one by one.
Interviewer: Have you paid for any tool to fix that?
Maya: Yes, I paid $49 a month for Harvest last quarter, but I still had to manually track who actually opened the reminder.
Interviewer: Wouldn't an automated reminder tool save you tons of time and be super helpful?
Maya: Oh definitely, I would totally love something like that when you launch it!`;

test('isQuoteVerbatimInTranscript accepts exact word-for-word matches', () => {
  assert.equal(
    isQuoteVerbatimInTranscript(
      'I spent four hours on a Friday copying client emails into a Google Sheet and sending follow-ups one by one.',
      SAMPLE_TRANSCRIPT,
    ),
    true,
  );
});

test('isQuoteVerbatimInTranscript accepts CRLF or wrapped line breaks with identical words', () => {
  const crlfTranscript = SAMPLE_TRANSCRIPT.replace(/\n/g, '\r\n');
  assert.equal(
    isQuoteVerbatimInTranscript(
      'I paid $49 a month for Harvest last quarter, but I still had to manually track who actually opened the reminder.',
      crlfTranscript,
    ),
    true,
  );
});

test('isQuoteVerbatimInTranscript rejects paraphrased, edited, or empty quotes', () => {
  assert.equal(
    isQuoteVerbatimInTranscript(
      'I spent 4 hours on Friday copying client emails into Google Sheets.',
      SAMPLE_TRANSCRIPT,
    ),
    false,
  );
  assert.equal(
    isQuoteVerbatimInTranscript(
      'I paid $49 a month... to manually track who opened the reminder.',
      SAMPLE_TRANSCRIPT,
    ),
    false,
  );
  assert.equal(isQuoteVerbatimInTranscript('', SAMPLE_TRANSCRIPT), false);
  assert.equal(isQuoteVerbatimInTranscript('   ', SAMPLE_TRANSCRIPT), false);
  assert.equal(isQuoteVerbatimInTranscript('...', SAMPLE_TRANSCRIPT), false);
});

test('verifyQuotesAgainstTranscript keeps verbatim quotes and rejects non-verbatim ones', () => {
  const raw = [
    {
      question: 'Walk me through how you chased overdue invoices last month.',
      quote:
        'I spent four hours on a Friday copying client emails into a Google Sheet and sending follow-ups one by one.',
      tag: 'Strong',
      reason: 'Concrete past workflow and time spent.',
    },
    {
      question: 'Have you paid for any tool to fix that?',
      quote: 'I spent $49 per month on Harvest.', // Paraphrased -> must be rejected!
      tag: 'Strong',
      reason: 'Money spent.',
    },
    {
      question: "Wouldn't an automated reminder tool save you tons of time and be super helpful?",
      quote: 'Oh definitely, I would totally love something like that when you launch it!',
      tag: 'Discounted',
      reason: 'Direct answer to a leading question.',
    },
  ];

  const result = verifyQuotesAgainstTranscript(raw, SAMPLE_TRANSCRIPT);
  assert.equal(result.verified.length, 2);
  assert.equal(result.rejected.length, 1);
  assert.equal(result.rejected[0].quote, 'I spent $49 per month on Harvest.');
  assert.match(result.rejected[0].rejectionReason, /word for word/i);
});

test('findQuoteRangeInTranscript locates exact slice offsets for highlighting', () => {
  const quote = 'I paid $49 a month for Harvest last quarter';
  const range = findQuoteRangeInTranscript(quote, SAMPLE_TRANSCRIPT);
  assert.ok(range);
  assert.equal(SAMPLE_TRANSCRIPT.slice(range.start, range.end), quote);
});

test('validatePassMark enforces bounds', () => {
  assert.equal(validatePassMark({ requiredSupporters: 3, targetInterviews: 5 }), null);
  assert.ok(validatePassMark({ requiredSupporters: 0, targetInterviews: 5 }));
  assert.ok(validatePassMark({ requiredSupporters: 6, targetInterviews: 5 }));
  assert.ok(validatePassMark({ requiredSupporters: 1, targetInterviews: 0 }));
});

test('computeVerdict counts unique interviewees with at least one accepted Strong quote', () => {
  const makeTranscript = (
    id: string,
    items: Array<{ tag: 'Strong' | 'Weak' | 'Discounted'; reviewStatus?: 'pending' | 'accepted' | 'changed' }>,
  ): InterviewTranscript => ({
    id,
    intervieweeName: `Person ${id}`,
    transcript: 'sample',
    createdAt: '2026-12-17T12:00:00Z',
    rejectedFindings: [],
    findings: items.map((item, idx) => ({
      id: `${id}_f_${idx}`,
      transcriptId: id,
      intervieweeName: `Person ${id}`,
      question: `Question ${idx + 1}`,
      quote: `Quote ${id}-${idx + 1}`,
      tag: item.tag,
      originalTag: item.tag,
      reason: 'Reason text',
      reviewStatus: item.reviewStatus ?? 'pending',
    })),
  });

  // 0 transcripts -> not_started
  assert.equal(computeVerdict([], { requiredSupporters: 2, targetInterviews: 3 }).status, 'not_started');

  // Pending Strong quotes do NOT count toward supportingInterviews!
  const unaccepted = computeVerdict(
    [makeTranscript('1', [{ tag: 'Strong', reviewStatus: 'pending' }, { tag: 'Strong', reviewStatus: 'pending' }])],
    { requiredSupporters: 1, targetInterviews: 3 },
  );
  assert.equal(unaccepted.supportingInterviews, 0);
  assert.equal(unaccepted.pendingStrongCount, 2);
  assert.equal(unaccepted.acceptedStrongCount, 0);
  assert.equal(unaccepted.status, 'in_progress');

  // Multiple accepted Strong quotes from the SAME interviewee still count as 1 unique interviewee
  const oneUnique = computeVerdict(
    [
      makeTranscript('1', [
        { tag: 'Strong', reviewStatus: 'accepted' },
        { tag: 'Strong', reviewStatus: 'accepted' },
      ]),
      makeTranscript('2', [{ tag: 'Weak', reviewStatus: 'accepted' }]),
    ],
    { requiredSupporters: 2, targetInterviews: 3 },
  );
  assert.equal(oneUnique.supportingInterviews, 1);
  assert.equal(oneUnique.acceptedStrongCount, 2);
  assert.equal(oneUnique.status, 'in_progress');

  // Target reached without enough accepted Strong interviewees -> failed
  const failed = computeVerdict(
    [
      makeTranscript('1', [{ tag: 'Strong', reviewStatus: 'accepted' }]),
      makeTranscript('2', [{ tag: 'Weak', reviewStatus: 'accepted' }]),
      makeTranscript('3', [{ tag: 'Discounted', reviewStatus: 'pending' }]),
    ],
    { requiredSupporters: 2, targetInterviews: 3 },
  );
  assert.equal(failed.status, 'failed');

  // 2 unique interviewees with accepted/changed Strong -> passed
  const passed = computeVerdict(
    [
      makeTranscript('1', [{ tag: 'Strong', reviewStatus: 'accepted' }]),
      makeTranscript('2', [{ tag: 'Strong', reviewStatus: 'changed' }, { tag: 'Discounted', reviewStatus: 'pending' }]),
    ],
    { requiredSupporters: 2, targetInterviews: 3 },
  );
  assert.equal(passed.supportingInterviews, 2);
  assert.equal(passed.status, 'passed');
});

test('buildVerdictDrilldown returns exact quotes, speakers, questions, and count explanations', () => {
  const transcripts: InterviewTranscript[] = [
    {
      id: 't1',
      intervieweeName: 'Maya Lin',
      transcript: 'raw',
      createdAt: '2026-12-17T12:00:00Z',
      findings: [
        {
          id: 'f1',
          transcriptId: 't1',
          intervieweeName: 'Maya Lin',
          question: 'What did you pay?',
          quote: 'We pay $59 a month for Harvest.',
          tag: 'Strong',
          originalTag: 'Strong',
          reason: 'Real money spent.',
          reviewStatus: 'accepted',
        },
        {
          id: 'f2',
          transcriptId: 't1',
          intervieweeName: 'Maya Lin',
          question: "Wouldn't this help?",
          quote: 'Yes definitely!',
          tag: 'Discounted',
          originalTag: 'Discounted',
          reason: 'Leading question.',
          reviewStatus: 'pending',
        },
      ],
      rejectedFindings: [
        {
          id: 'r1',
          question: 'Q',
          quote: 'Paraphrased text',
          tag: 'Strong',
          reason: 'R',
          rejectionReason: 'Quote not found word for word in the transcript.',
        },
      ],
    },
    {
      id: 't2',
      intervieweeName: 'Jordan Vance',
      transcript: 'raw2',
      createdAt: '2026-12-17T12:05:00Z',
      findings: [
        {
          id: 'f3',
          transcriptId: 't2',
          intervieweeName: 'Jordan Vance',
          question: 'How much time?',
          quote: 'I lost three hours last Friday.',
          tag: 'Strong',
          originalTag: 'Strong',
          reason: 'Past time spent.',
          reviewStatus: 'pending',
        },
      ],
      rejectedFindings: [],
    },
  ];

  const acceptedStrong = buildVerdictDrilldown('accepted_strong', transcripts);
  assert.equal(acceptedStrong.length, 1);
  assert.equal(acceptedStrong[0].counted, true);
  assert.equal(acceptedStrong[0].intervieweeName, 'Maya Lin');
  assert.match(acceptedStrong[0].why, /Counted:/);

  const pendingStrong = buildVerdictDrilldown('pending_strong', transcripts);
  assert.equal(pendingStrong.length, 1);
  assert.equal(pendingStrong[0].counted, false);
  assert.match(pendingStrong[0].why, /pending founder acceptance/i);

  const discounted = buildVerdictDrilldown('discounted', transcripts);
  assert.equal(discounted.length, 1);
  assert.equal(discounted[0].counted, false);
  assert.match(discounted[0].why, /leading question/i);

  const rejected = buildVerdictDrilldown('rejected', transcripts);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].counted, false);
  assert.match(rejected[0].why, /word for word/i);

  const supporting = buildVerdictDrilldown('supporting_interviewees', transcripts);
  assert.equal(supporting.length, 2); // Both Maya quotes, showing 1 counted and 1 not counted
  assert.equal(supporting.filter((i) => i.counted).length, 1);
});

test('acceptFindingTag, changeFindingTag, and createFounderDecision enforce mandatory reasons', () => {
  const baseFinding: EvidenceFinding = {
    id: 'f1',
    transcriptId: 't1',
    intervieweeName: 'Maya Lin',
    question: 'Q',
    quote: 'I spent four hours on a Friday copying client emails into a Google Sheet.',
    tag: 'Weak',
    originalTag: 'Weak',
    reason: 'Model thought this was weak.',
    reviewStatus: 'pending',
  };

  const accepted = acceptFindingTag(baseFinding);
  assert.equal(accepted.reviewStatus, 'accepted');
  assert.equal(accepted.tag, 'Weak');

  const emptyReason = changeFindingTag(baseFinding, 'Strong', '   ');
  assert.equal(emptyReason.ok, false);

  const sameTag = changeFindingTag(baseFinding, 'Weak', 'Valid reason');
  assert.equal(sameTag.ok, false);

  const changed = changeFindingTag(
    baseFinding,
    'Strong',
    'Concrete past time expenditure of 4 hours last week.',
    '2026-12-17T12:10:00Z',
    'log_1',
  );
  assert.equal(changed.ok, true);
  if (changed.ok) {
    assert.equal(changed.updatedFinding.tag, 'Strong');
    assert.equal(changed.updatedFinding.originalTag, 'Weak');
    assert.equal(changed.updatedFinding.reviewStatus, 'changed');
    assert.equal(changed.logEntry.fromTag, 'Weak');
    assert.equal(changed.logEntry.toTag, 'Strong');
    assert.equal(changed.logEntry.reason, 'Concrete past time expenditure of 4 hours last week.');
  }

  assert.equal(createFounderDecision(null, 'Reason').ok, false);
  assert.equal(createFounderDecision('Go', '   ').ok, false);
  const savedDecision = createFounderDecision('Pivot', 'Only 1 of 3 interviewees paid for workarounds.');
  assert.equal(savedDecision.ok, true);
  if (savedDecision.ok) {
    assert.equal(savedDecision.decision.choice, 'Pivot');
    assert.equal(savedDecision.decision.reason, 'Only 1 of 3 interviewees paid for workarounds.');
  }
});

test('cached sample session has 5 verbatim-verified interviews, 3 of 5 pass mark, and tag-derived headline', () => {
  const sample = buildCachedSampleSession();
  assert.deepEqual(sample.passMark, { requiredSupporters: 3, targetInterviews: 5 });
  assert.equal(sample.transcripts.length, 5);

  for (const t of sample.transcripts) {
    const check = verifyQuotesAgainstTranscript(t.findings, t.transcript);
    assert.equal(check.rejected.length, 0, `Expected 0 rejected quotes for ${t.intervieweeName}`);
    assert.equal(check.verified.length, t.findings.length);
  }

  const verdict = computeVerdict(sample.transcripts, sample.passMark);
  assert.equal(verdict.interestedCount, 5);
  assert.equal(verdict.supportingInterviews, 1);
  assert.equal(verdict.status, 'failed');
  assert.equal(formatEvidenceHeadline(verdict), '5 sounded interested. Only 1 showed evidence.');

  // Changing a Weak quote on Jordan Vance to Strong dynamically updates the headline
  const changed = changeFindingTag(
    sample.transcripts[1].findings[0],
    'Strong',
    'Verified offline invoice follow-up proof.',
  );
  assert.equal(changed.ok, true);
  if (changed.ok) {
    const updatedTranscripts = sample.transcripts.map((t, idx) =>
      idx === 1 ? { ...t, findings: [changed.updatedFinding, t.findings[1]] } : t,
    );
    const updatedVerdict = computeVerdict(updatedTranscripts, sample.passMark);
    assert.equal(updatedVerdict.supportingInterviews, 2);
    assert.equal(
      formatEvidenceHeadline(updatedVerdict),
      '5 sounded interested. Only 2 showed evidence.',
    );
  }
});

test('computeAccuracyReport compares user labels against original AI tag and lists mismatches', () => {
  const sample = buildCachedSampleSession();
  // Simulate a founder previously overriding Jordan's first finding from Weak -> Strong
  const modifiedTranscripts = sample.transcripts.map((t, idx) =>
    idx === 1
      ? {
          ...t,
          findings: [
            { ...t.findings[0], tag: 'Strong' as EvidenceTag, reviewStatus: 'changed' as const },
            t.findings[1],
          ],
        }
      : t,
  );

  // User labels 4 quotes: 3 matching originalTag, 1 mismatching (labeling Priya #1 Weak instead of Strong)
  // Note: for Jordan #1, user picks 'Weak' which matches AI's ORIGINAL tag ('Weak') even though tag was overridden!
  const userLabels: Record<string, EvidenceTag> = {
    sample_f_priya_1: 'Weak', // mismatch: AI originalTag was Strong
    sample_f_priya_2: 'Strong', // match
    sample_f_jordan_1: 'Weak', // match against originalTag ('Weak')
    sample_f_elena_1: 'Weak', // match
  };

  const report = computeAccuracyReport(modifiedTranscripts, userLabels);
  assert.equal(report.totalQuotes, 11);
  assert.equal(report.labeledCount, 4);
  assert.equal(report.unlabeledCount, 7);
  assert.equal(report.matchesCount, 3);
  assert.equal(report.mismatchCount, 1);
  assert.equal(report.matchRatePercent, 75);
  assert.equal(report.mismatches.length, 1);
  assert.equal(report.mismatches[0].findingId, 'sample_f_priya_1');
  assert.equal(report.mismatches[0].userTag, 'Weak');
  assert.equal(report.mismatches[0].aiOriginalTag, 'Strong');
});

test('mergeAiUsage and computeTotalAiUsage aggregate calls and tokens across interviews', () => {
  const sample = buildCachedSampleSession();
  // Cached sample starts with 0 calls and 0 tokens
  const cachedTotals = computeTotalAiUsage(sample.transcripts);
  assert.deepEqual(cachedTotals, { calls: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0 });

  const withUsage = sample.transcripts.map((t, idx) =>
    idx === 0
      ? {
          ...t,
          aiUsage: mergeAiUsage(t.aiUsage, {
            calls: 1,
            inputTokens: 400,
            outputTokens: 120,
            totalTokens: 520,
          }),
        }
      : t,
  );
  const totals = computeTotalAiUsage(withUsage, {
    calls: 1,
    inputTokens: 200,
    outputTokens: 80,
    totalTokens: 280,
  });
  assert.deepEqual(totals, { calls: 2, inputTokens: 600, outputTokens: 200, totalTokens: 800 });
});

test('formatApiError cleanly detects rate limits and API errors for retry UI', () => {
  const rateLimitErr = formatApiError(429, 'RESOURCE_EXHAUSTED: quota exceeded', 'analyzing Priya Nair');
  assert.equal(rateLimitErr.isRateLimit, true);
  assert.match(rateLimitErr.title, /rate limit/i);
  assert.match(rateLimitErr.message, /analyzing Priya Nair/i);
  assert.match(rateLimitErr.message, /retry/i);

  const messageRateLimit = formatApiError(502, 'Error 429 Too Many Requests from upstream');
  assert.equal(messageRateLimit.isRateLimit, true);

  const genericErr = formatApiError(502, 'Upstream gateway failed');
  assert.equal(genericErr.isRateLimit, false);
  assert.match(genericErr.title, /api request failed/i);

  const timeoutErr = formatApiError(504);
  assert.equal(timeoutErr.isRateLimit, false);
  assert.match(timeoutErr.title, /timed out/i);

  const unavailableErr = formatApiError(503);
  assert.equal(unavailableErr.isRateLimit, false);
  assert.doesNotMatch(unavailableErr.message, /GEMINI_API_KEY/);
  assert.doesNotMatch(unavailableErr.message, /GNANI_API_KEY/);
});

test('Hinglish Romanized and Devanagari quotes verify verbatim without English translation', () => {
  const hinglishTranscript = [
    'Interviewer: Last month jab invoice delay hua, aapne kya kiya?',
    'Rohan: Haan bhai, hum har Friday 2 ghante Excel mein copy-paste karte hain aur ₹4,000 ek freelancer ko dete hain.',
    'Rohan: हाँ sir, पिछली बार भी हमने ₹4000 खर्च किए थे follow-up ke liye.',
    'Rohan: Idea bahut achha hai yaar, launch hone par zaroor try karenge.',
  ].join('\n');

  assert.equal(
    isQuoteVerbatimInTranscript(
      'hum har Friday 2 ghante Excel mein copy-paste karte hain aur ₹4,000 ek freelancer ko dete hain.',
      hinglishTranscript,
    ),
    true,
  );
  assert.equal(
    isQuoteVerbatimInTranscript(
      'हाँ sir, पिछली बार भी हमने ₹4000 खर्च किए थे follow-up ke liye.',
      hinglishTranscript,
    ),
    true,
  );
  // Devanagari-only quote must still pass Unicode letter check, whereas punctuation-only fails
  assert.equal(isQuoteVerbatimInTranscript('पिछली बार भी', hinglishTranscript), true);
  assert.equal(isQuoteVerbatimInTranscript('₹ --- ...', hinglishTranscript), false);

  const check = verifyQuotesAgainstTranscript(
    [
      {
        question: 'Last month jab invoice delay hua, aapne kya kiya?',
        quote: 'हाँ sir, पिछली बार भी हमने ₹4000 खर्च किए थे follow-up ke liye.',
        tag: 'Strong',
        reason: 'Concrete past spend of ₹4000 reported in Hinglish.',
      },
      {
        question: 'What did you do?',
        quote: 'Last time we also spent 4000 rupees for follow-up.', // Translated instead of verbatim -> rejected
        tag: 'Strong',
        reason: 'Translated paraphrase.',
      },
    ],
    hinglishTranscript,
  );

  assert.equal(check.verified.length, 1);
  assert.equal(check.rejected.length, 1);
  assert.match(check.rejected[0].rejectionReason, /word for word/i);

  const range = findQuoteRangeInTranscript(
    'हाँ sir, पिछली बार भी हमने ₹4000 खर्च किए थे follow-up ke liye.',
    hinglishTranscript,
  );
  assert.ok(range);
  assert.equal(
    hinglishTranscript.slice(range.start, range.end),
    'हाँ sir, पिछली बार भी हमने ₹4000 खर्च किए थे follow-up ke liye.',
  );
});

test('splitTranscriptIntoChunks splits very long transcripts without losing trailing content', () => {
  assert.deepEqual(splitTranscriptIntoChunks('   '), []);

  const shortText = 'Interviewer: How are you?\nGuest: Fine.';
  assert.deepEqual(splitTranscriptIntoChunks(shortText, 1000), [shortText]);

  const lines = Array.from({ length: 120 }, (_, i) =>
    `Turn ${i + 1}: Guest explains detailed invoice reconciliation workflow step number ${i + 1}.`,
  );
  const longTranscript = lines.join('\n');
  assert.ok(longTranscript.length > 9000);

  const chunks = splitTranscriptIntoChunks(longTranscript, 2500, 6);
  assert.ok(chunks.length >= 3);
  const rejoined = chunks.join('\n');
  assert.ok(rejoined.includes('Turn 1:'));
  assert.ok(rejoined.includes('Turn 120:'));
});


