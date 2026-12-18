import type { InterviewTranscript, PassMark } from './referee';

export interface SampleTranscriptPreset {
  label: string;
  intervieweeName: string;
  transcript: string;
}

export const DEFAULT_SAMPLE_ASSUMPTION =
  'Independent creative studios spend 3+ hours a month manually chasing unpaid client invoices and already pay for workaround tools.';

export const SAMPLE_TRANSCRIPT_PRESETS: SampleTranscriptPreset[] = [
  {
    label: 'Maya Lin (Strong + Leading Q)',
    intervieweeName: 'Maya Lin',
    transcript: `Interviewer: Walk me through the last time a client invoice went past due.
Maya Lin: Two weeks ago, a branding client was 19 days late on a $6,500 milestone. I spent almost four hours on Thursday digging through Gmail threads, updating my Notion tracker, and rewriting awkward reminder emails.
Interviewer: Have you spent money trying to solve this?
Maya Lin: We pay $59 a month for Harvest plus another $29 for Zapier just to ping Slack when something clears, and it still misses partial deposits.
Interviewer: Wouldn't an automated follow-up copilot that drafts polite reminders save you hours every week?
Maya Lin: Oh definitely, that sounds amazing. Let me know when it launches!`,
  },
  {
    label: 'Jordan Vance (Weak / Polite Promises)',
    intervieweeName: 'Jordan Vance',
    transcript: `Interviewer: How often do your clients pay late?
Jordan Vance: Occasionally, maybe once or twice a quarter, though our bookkeeper handles most of it on Fridays.
Interviewer: What do you think about having a dedicated invoice-chasing assistant?
Jordan Vance: I really like the concept! Small studios definitely struggle with cash flow, and I could see us trying something like that next year once our Q2 retainer contracts settle down.
Interviewer: Do you think $49 a month is reasonable for a tool like that?
Jordan Vance: Yeah, $49 sounds totally fair for what you are describing.`,
  },
  {
    label: 'Priya Nair (Strong Commitment)',
    intervieweeName: 'Priya Nair',
    transcript: `Interviewer: Tell me about what happened with your studio billing last month.
Priya Nair: We had three overdue invoices totaling $14,200 sitting past 30 days. I personally lost half a Sunday reconciling bank statements against QuickBooks and calling two procurement departments.
Interviewer: What did you try after that?
Priya Nair: Last Tuesday I hired a part-time VA for $320 a week specifically to chase accounts receivable every Monday morning, and I wrote a three-step escalation script for her.`,
  },
];

export interface CachedSampleSession {
  assumption: string;
  passMark: PassMark;
  transcripts: InterviewTranscript[];
  followUpQuestions: Array<{ question: string; targetSignal: string }>;
}

export function buildCachedSampleSession(): CachedSampleSession {
  const t1Raw = `Interviewer: Tell me about what happened with your studio billing last month.
Priya Nair: We had three overdue invoices totaling $14,200 sitting past 30 days. I personally lost half a Sunday reconciling bank statements against QuickBooks and calling two procurement departments.
Interviewer: What did you try after that?
Priya Nair: Last Tuesday I hired a part-time VA for $320 a week specifically to chase accounts receivable every Monday morning, and I wrote a three-step escalation script for her.
Interviewer: Wouldn't an automated client-chasing tool save you a ton of headaches?
Priya Nair: Oh totally, anything that cuts down that Monday routine sounds awesome!`;

  const t2Raw = `Interviewer: How often do you personally chase overdue invoices right now?
Jordan Vance: Honestly almost never—maybe once a quarter for ten minutes, because our retainer clients pay on auto-draft.
Interviewer: What do you think of software that automates invoice follow-ups?
Jordan Vance: I really love the concept and could definitely see us trying it next year once our studio grows!
Interviewer: Wouldn't it be way easier if a tool drafted polite reminders automatically for $49 a month?
Jordan Vance: Yes, 100%! $49 sounds super reasonable, put us down for the beta!`;

  const t3Raw = `Interviewer: Walk me through how you handle late client payments today.
Elena Rostova: Our outside accountant sends monthly statements so I don't really spend time on it myself.
Interviewer: Have you paid for any tools to track overdue invoices?
Elena Rostova: Not yet, though what you're building sounds super smart and genuinely needed for agencies!
Interviewer: Don't you hate how awkward it feels to chase clients over email?
Elena Rostova: Oh definitely, it's the worst part of freelancing—I'd totally recommend this to my designer friends!`;

  const t4Raw = `Interviewer: When was the last time an invoice went unpaid past 30 days?
Marcus Chen: Clients usually pay us within two weeks on Stripe, so we haven't had to buy any tracking software.
Interviewer: How does this fit into your roadmap?
Marcus Chen: I really like your vision and would love to check it out once it's live!
Interviewer: If we launched an AI invoice chaser next month, would your studio sign up?
Marcus Chen: For sure, send me the link when it's ready and I'll sign up right away!`;

  const t5Raw = `Interviewer: How much time did you spend chasing unpaid bills last month?
Sofia Alvarez: We collect 100% upfront deposits now, so overdue bills barely happen—maybe 20 minutes a month tops.
Interviewer: What's your reaction to an automated escalation assistant?
Sofia Alvarez: You guys are onto something big here, keep me posted on your launch!
Interviewer: Do you think studios would save hours every month with automated escalation?
Sofia Alvarez: Oh absolutely, it's a no-brainer—every creative director would love that!`;

  const transcripts: InterviewTranscript[] = [
    {
      id: 'sample_tr_priya',
      intervieweeName: 'Priya Nair',
      transcript: t1Raw,
      createdAt: '2026-12-17T10:00:00.000Z',
      rejectedFindings: [],
      aiUsage: { calls: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      findings: [
        {
          id: 'sample_f_priya_1',
          transcriptId: 'sample_tr_priya',
          intervieweeName: 'Priya Nair',
          question: 'Tell me about what happened with your studio billing last month.',
          quote:
            'We had three overdue invoices totaling $14,200 sitting past 30 days. I personally lost half a Sunday reconciling bank statements against QuickBooks and calling two procurement departments.',
          tag: 'Strong',
          originalTag: 'Strong',
          reason: 'Concrete past event with specific dollar exposure and weekend hours lost.',
          reviewStatus: 'accepted',
        },
        {
          id: 'sample_f_priya_2',
          transcriptId: 'sample_tr_priya',
          intervieweeName: 'Priya Nair',
          question: 'What did you try after that?',
          quote:
            'Last Tuesday I hired a part-time VA for $320 a week specifically to chase accounts receivable every Monday morning, and I wrote a three-step escalation script for her.',
          tag: 'Strong',
          originalTag: 'Strong',
          reason: 'Real money spent ($320/week) and operational commitment to fix the problem.',
          reviewStatus: 'accepted',
        },
        {
          id: 'sample_f_priya_3',
          transcriptId: 'sample_tr_priya',
          intervieweeName: 'Priya Nair',
          question: "Wouldn't an automated client-chasing tool save you a ton of headaches?",
          quote: 'Oh totally, anything that cuts down that Monday routine sounds awesome!',
          tag: 'Discounted',
          originalTag: 'Discounted',
          reason: 'Positive answer prompted directly by a leading question.',
          reviewStatus: 'accepted',
        },
      ],
    },
    {
      id: 'sample_tr_jordan',
      intervieweeName: 'Jordan Vance',
      transcript: t2Raw,
      createdAt: '2026-12-17T10:15:00.000Z',
      rejectedFindings: [],
      aiUsage: { calls: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      findings: [
        {
          id: 'sample_f_jordan_1',
          transcriptId: 'sample_tr_jordan',
          intervieweeName: 'Jordan Vance',
          question: 'What do you think of software that automates invoice follow-ups?',
          quote:
            'I really love the concept and could definitely see us trying it next year once our studio grows!',
          tag: 'Weak',
          originalTag: 'Weak',
          reason: 'Polite compliment paired with a vague future promise ("next year").',
          reviewStatus: 'accepted',
        },
        {
          id: 'sample_f_jordan_2',
          transcriptId: 'sample_tr_jordan',
          intervieweeName: 'Jordan Vance',
          question:
            "Wouldn't it be way easier if a tool drafted polite reminders automatically for $49 a month?",
          quote: 'Yes, 100%! $49 sounds super reasonable, put us down for the beta!',
          tag: 'Discounted',
          originalTag: 'Discounted',
          reason: 'Enthusiastic agreement triggered by a leading pricing pitch.',
          reviewStatus: 'accepted',
        },
      ],
    },
    {
      id: 'sample_tr_elena',
      intervieweeName: 'Elena Rostova',
      transcript: t3Raw,
      createdAt: '2026-12-17T10:30:00.000Z',
      rejectedFindings: [],
      aiUsage: { calls: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      findings: [
        {
          id: 'sample_f_elena_1',
          transcriptId: 'sample_tr_elena',
          intervieweeName: 'Elena Rostova',
          question: 'Have you paid for any tools to track overdue invoices?',
          quote:
            "Not yet, though what you're building sounds super smart and genuinely needed for agencies!",
          tag: 'Weak',
          originalTag: 'Weak',
          reason: 'No current spend; only a flattering compliment about the product.',
          reviewStatus: 'accepted',
        },
        {
          id: 'sample_f_elena_2',
          transcriptId: 'sample_tr_elena',
          intervieweeName: 'Elena Rostova',
          question: "Don't you hate how awkward it feels to chase clients over email?",
          quote:
            "Oh definitely, it's the worst part of freelancing—I'd totally recommend this to my designer friends!",
          tag: 'Discounted',
          originalTag: 'Discounted',
          reason: 'Prompted by a leading emotional question; no personal past struggle shown.',
          reviewStatus: 'accepted',
        },
      ],
    },
    {
      id: 'sample_tr_marcus',
      intervieweeName: 'Marcus Chen',
      transcript: t4Raw,
      createdAt: '2026-12-17T10:45:00.000Z',
      rejectedFindings: [],
      aiUsage: { calls: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      findings: [
        {
          id: 'sample_f_marcus_1',
          transcriptId: 'sample_tr_marcus',
          intervieweeName: 'Marcus Chen',
          question: 'How does this fit into your roadmap?',
          quote: "I really like your vision and would love to check it out once it's live!",
          tag: 'Weak',
          originalTag: 'Weak',
          reason: 'Hypothetical future interest with zero past workaround or spend.',
          reviewStatus: 'accepted',
        },
        {
          id: 'sample_f_marcus_2',
          transcriptId: 'sample_tr_marcus',
          intervieweeName: 'Marcus Chen',
          question: 'If we launched an AI invoice chaser next month, would your studio sign up?',
          quote: "For sure, send me the link when it's ready and I'll sign up right away!",
          tag: 'Discounted',
          originalTag: 'Discounted',
          reason: 'Leading hypothetical launch pitch eliciting an unbacked future commitment.',
          reviewStatus: 'accepted',
        },
      ],
    },
    {
      id: 'sample_tr_sofia',
      intervieweeName: 'Sofia Alvarez',
      transcript: t5Raw,
      createdAt: '2026-12-17T11:00:00.000Z',
      rejectedFindings: [],
      aiUsage: { calls: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      findings: [
        {
          id: 'sample_f_sofia_1',
          transcriptId: 'sample_tr_sofia',
          intervieweeName: 'Sofia Alvarez',
          question: "What's your reaction to an automated escalation assistant?",
          quote: 'You guys are onto something big here, keep me posted on your launch!',
          tag: 'Weak',
          originalTag: 'Weak',
          reason: 'Polite encouragement while spending only ~20 minutes a month on billing.',
          reviewStatus: 'accepted',
        },
        {
          id: 'sample_f_sofia_2',
          transcriptId: 'sample_tr_sofia',
          intervieweeName: 'Sofia Alvarez',
          question:
            'Do you think studios would save hours every month with automated escalation?',
          quote: "Oh absolutely, it's a no-brainer—every creative director would love that!",
          tag: 'Discounted',
          originalTag: 'Discounted',
          reason: 'Answer to a leading generalization question rather than personal past facts.',
          reviewStatus: 'accepted',
        },
      ],
    },
  ];

  const followUpQuestions = [
    {
      question:
        'Walk me through the last time a client invoice went past 15 days overdue—what exact steps did you take?',
      targetSignal:
        'Separates studios with genuine manual chasing pain from those protected by retainers or upfront deposits.',
    },
    {
      question:
        'What software, spreadsheet, or contractor line item did you pay for last quarter to manage accounts receivable?',
      targetSignal:
        'Verifies real budget already allocated to workarounds rather than polite willingness to pay later.',
    },
    {
      question:
        'How many hours did someone on your team spend reconciling or following up on unpaid bills in the past 30 days?',
      targetSignal:
        'Tests the 3+ hours/month frequency threshold across the full studio segment.',
    },
  ];

  return {
    assumption: DEFAULT_SAMPLE_ASSUMPTION,
    passMark: { requiredSupporters: 3, targetInterviews: 5 },
    transcripts,
    followUpQuestions,
  };
}
