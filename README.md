# Evidence Referee

**Evidence Referee** is a customer-discovery verification workspace built around *The Mom Test*. It helps founders test risky product assumptions using real interview evidence—separating concrete past behavior and financial commitments from compliments, hypotheticals, and leading-question bias—and includes shareable AI-moderated voice interviews.

> **AI Agents for Founders Hackathon (HETIC 2026) submission.**
> One early-stage founder task automated: **validating a risky assumption from customer interviews**, with the founder making every decision.

| Item | Link |
|---|---|
| Live app (free for judges) |https://evidence-referee.onrender.com/|

**Judge quick start (no setup):** open the live app, click **Load sample**. The cached session needs no AI calls and shows the headline *"5 sounded interested. Only 1 showed evidence."* Then click **Run live** to run the real pipeline. Judges can use the app without any login or paid account; Google Sign-In is only needed to create shareable interview studies.

---

## The Problem and the Agent

Founders often hear "sounds great, I'd use it" and count it as validation. **Evidence Referee** reads interview transcripts and separates real evidence (past behaviour, money spent, workarounds) from compliments, future promises and answers to leading questions. Code, not AI, decides the final count, and the founder approves every tag.

**Task automated:** tagging and checking customer-discovery interview evidence (customer discovery step of an entrepreneurial project).

## Requirement Checklist

| Hackathon requirement | Where it is met |
|---|---|
| One clearly defined founder task | Customer-discovery evidence review (above) |
| At least one human checkpoint | Founder accepts or overrides every tag, then records Go / Pivot / Stop with a written reason. See [Human Judgment](#human-judgment) |
| Reasoning or sources visible | Every counted number opens the exact quotes, speaker, question and reason. Quotes are verified word for word against the transcript |
| Free models only (Equal Access AI Policy) | See [AI Disclosure](#ai-disclosure-statement) |
| Architecture diagram | See [Architecture](#architecture) |
| Time-Saved Report | See [Time-Saved Report](#time-saved-report) |
| Responsible AI section | See [Responsible AI](#responsible-ai) |

---

## Key Features

### 1. Founder Evidence Ledger & Verdict Workspace
- **Locked Assumption & Pass Mark:** Define your founder assumption and pass mark (e.g., *3 of 5 supporting interviewees*). Both lock automatically once the first transcript is logged to prevent moving the goalposts.
- **Word-for-Word Verbatim Verification:** Every extracted quote from Gemini (`Strong`, `Weak`, or `Discounted`) is programmatically checked word-for-word against the raw transcript. Paraphrased or altered quotes are rejected in code and logged separately.
- **Audited Founder Overrides:** Only `Strong` quotes explicitly accepted (or overridden to `Strong`) by the founder count toward the pass mark. Overriding any tag requires a written reason recorded in the permanent **Change Log**.
- **Interactive Verdict & Drilldown:** View unique supporting interviewees vs. your pass mark, inspect every counted/excluded quote behind each metric, generate **3 non-leading follow-up questions**, and record your **Go / Pivot / Stop** call with rationale.
- **Accuracy Check & AI Accounting:** Blindly self-label quotes before comparing against the AI's original tags, track AI calls/tokens per interview, or click **Load sample** (cached demo dataset) and **Run live**.

### 2. Shareable Voice Interview Studies (`/interview/{token}`)
- **Founder Study Setup (Google Sign-In):** Create studies with an assumption, pass mark, response cap, consent notice, and up to **5 neutral questions**, and open/close links anytime.
- **Isolated Participant Flow (No Login Required):**
  - Explicit consent screen (AI interviewer disclosure, Gnani audio processing, Gemini text processing, zero audio retention) and nickname entry.
  - Plays pre-cached **Gnani TTS** question audio (`timbre-v3.0`, `Shivani`, `en-IN`, 24 kHz WAV) generated once when the study is created.
  - Records answers in **28-second** chunks with countdown, converts browser audio to **16 kHz mono WAV** (never WebM), transcribes via **Gnani STT** (`prisma-v3.0`, `en-IN,hi-IN`, `codemix`) with `"Add more"` support and truncation warnings.
  - Always-visible **"Type instead"** text box and automatic fallback to text if microphone access is unavailable or Gnani fails/rate-limits.
  - At most **1 neutral follow-up question** per fixed question, editable final transcript review, and automatic post-submit tagging strictly on participant answers.
- **Live Founder Dashboard:** Submissions update live (`Processing` → `Ready for review` / `Failed` with retry), support live verdict updates from founder-accepted tags, Ledger sync, and response deletion.

### 3. Neutral Email Invite Composer
- Drafts a short, friendly ~3-minute email invite with Gemini that discloses the AI interviewer, never reveals the assumption/pass mark, and never pitches a product.
- Verifies in code that the exact shareable interview link is present before enabling **"Open in Gmail"** (recipients in **BCC**) or **"Copy email"**.
- Recipient email addresses stay strictly in local browser memory—never stored in Firestore or sent to Gemini.

### 4. English & Hinglish + Long Transcript Support
- Handles English, Hindi, and code-mixed **Hinglish** (both Romanized and Devanagari scripts) while preserving verbatim non-translated quotes.
- Automatically chunks very long pasted transcripts (up to **80,000 characters** in the Ledger and **30,000 characters** for participant submissions) while verifying quotes against the full source text.


---

## Architecture

```mermaid
flowchart LR
  F[Founder<br/>Google Sign-In] -->|assumption, pass mark, questions| UI[React app]
  P[Participant<br/>no login, consent required] -->|voice or typed answers| UI
  UI --> API[Express server<br/>server.ts]
  API -->|text analysis, follow-ups, email draft| G[Gemini free tier]
  API -->|question audio TTS, answer STT| N[Gnani Vachana<br/>serial queue + retry]
  API --> DB[(Cloud Firestore<br/>security rules)]
  G -->|JSON tags + quotes| V{Code check:<br/>quote found word for word?}
  V -->|rejected quotes logged| L[Change log]
  V -->|verified| R[Founder review:<br/>accept or override with reason]
  R --> C[Code counts unique interviewees<br/>with accepted Strong quotes]
  C --> D[Verdict vs pass mark]
  D --> H[Founder decides:<br/>Go / Pivot / Stop + reason]
```

Gemini and Gnani keys stay on the server. Participant writes go through server routes, and Firestore rules block participants from reading transcripts, tags, the assumption, the pass mark or the verdict.

## Human Judgment

| The agent does | The human decides |
|---|---|
| Splits a transcript into evidence items and suggests a tag (Strong / Weak / Discounted) with a reason | Whether each tag is right. Overriding any tag requires a written reason that is saved in the Change Log |
| Rejects any quote that is not in the transcript, in code | Nothing: this check is automatic, so invented quotes cannot count |
| Counts unique interviewees with accepted Strong evidence and compares with the pass mark | The pass mark itself, which is set before the first transcript and then locked |
| Suggests 3 non-leading follow-up questions | Which questions to ask next |
| Drafts a neutral invite email | Whether to send it. The app never sends email: it opens a prefilled Gmail draft (recipients in BCC) or copies the text |
| Shows the verdict | **Go / Pivot / Stop**, with a typed reason |

Only tags the founder accepts count towards the verdict. AI suggestions alone never do.

## AI Disclosure Statement

**AI-assisted building:** the app was built with Google AI Studio (Build mode) using prompts written with help from Claude (Anthropic). Generated code was reviewed and tested by the team.
> `claude , google ai studio `

**AI used at runtime (free tiers only, no paid credits or subscriptions):**

| Provider / model | Role | Plan |
|---|---|---|
| Google Gemini (`gemini-3.5-flash-lite` in `server.ts`) via `@google/genai` | Tag evidence, generate follow-up questions, draft invite emails, suggest neutral interview follow-ups | Free tier, server-side key |
| Gemini TTS (`gemini-3.8-flash-lite-tts` in `server.ts`) | Fallback question voice, used only if Gnani TTS fails | Free tier |
| Gnani Vachana **Timbre** TTS (`timbre-v3.0`) | Speaks the fixed interview questions (generated once and cached) | Free-tier signup credits, no top-ups |
| Gnani Vachana **Prisma** STT (`prisma-v3.0`) | Transcribes participant voice answers, then audio is discarded | Free-tier signup credits, no top-ups |

> `TODO: confirm each plan above matches your accounts, and add the measured numbers from the AI accounting panel.`

**Estimated calls per run (from the code):**
- Analysing one transcript: 1 Gemini call per 12,000-character segment (most interviews: 1 call).
- Follow-up question suggestions for the founder: 1 call.
- Invite email draft: 1 call per draft or regeneration.
- Voice interview: up to 1 neutral follow-up call per fixed question (max 5 questions), 1 Gnani STT call per recorded clip (max 28 seconds), and cached Gnani TTS for fixed questions.
- The app shows AI calls and tokens used per interview (AI accounting panel).

| Task (one 5-interview study) | Before (manual) | After (with Evidence Referee) |
|---|---|---|
| Reading and tagging each transcript | 6 min per transcript | 3 min per transcript (includes AI wait and reviewing tags) |
| Checking quotes are real | Included in the 6 min | Automatic |
| Counting evidence against pass mark | Included in the 6 min | Automatic |
| **Total (5 interviews)** | **30 min** | **15 min (50% saved)** |

**Method:** One team member timed tagging each transcript by hand, then timed reviewing and correcting the app's tags. TODO: number of transcripts timed, their length, and who did the timing.

## Responsible AI

- **Data used:** interview transcripts, participant nicknames, and the founder's assumption. Voice audio is held in memory only during Gnani transcription and then discarded. The sample data is made up.
- **Consent:** participants must tick consent before an interview. The notice states that an AI interviews them, that Gnani processes audio, that Gemini processes text, and that the edited transcript is shared with the founder.
- **Privacy:** recipient emails stay in the browser and are never stored or sent to Gemini. Participants cannot read other transcripts, tags, the assumption, the pass mark or the verdict (Firestore rules, `security_spec.md`, rules tests).
- **Known limitations:**
  - Tags are AI suggestions and can be wrong, especially for sarcasm, mixed languages or very short answers.
  - Small samples (for example 5 interviews) cannot prove demand, only show whether evidence exists.
  - Voice transcription can mishear accents or noisy audio. Participants can edit their transcript, but they may not catch every error.
  - Free-tier limits may pause AI or voice features. Voice falls back to typed answers.
- **Bias:** the AI may judge language style rather than substance, and speech recognition may work better for some accents. Hinglish is handled but is not guaranteed equal in accuracy to English. `TODO: add what you observed in testing.`
- **Failure cases and mitigations:**
  - Invented or altered quote → rejected in code and logged.
  - Leading interview question → answers to it are tagged Discounted.
  - Rate limit or provider error → clear message and retry. Voice falls back to text without losing answers.
  - Duplicate submissions → blocked by submission IDs and a per-link response cap.
- **Not for:** hiring decisions, or any decision about individuals. It is meant only for judging a business assumption.
- **Secrets:** API keys are server-side environment variables. Do not commit `.env`. The Firebase web config in `firebase-applet-config.json` holds public client identifiers, which are not server secrets. Access is controlled by Firestore rules and authorised domains.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons
- **Backend:** Express (`server.ts`), Multer (in-memory audio upload), Firebase Admin Auth (`verifyIdToken`)
- **AI & Voice:** `@google/genai` (Gemini Interactions API), Gnani Vachana TTS & Prisma STT
- **Database & Auth:** Firebase Authentication (Google Sign-In) & Cloud Firestore + strict `firestore.rules`

---

## Local Development

### Prerequisites
- Node.js 20+ (Node 22 recommended)
- A Firebase project configured in `firebase-applet-config.json` (with Google Auth enabled and Firestore rules deployed)
- `GEMINI_API_KEY` (and optional `GNANI_API_KEY` for voice TTS/STT)

### Setup & Run
1. Install dependencies:
   ```bash
   npm install
   ```
2. Create `.env` from `.env.example` and add your keys:
   ```bash
   cp .env.example .env
   ```
   ```env
   GEMINI_API_KEY="your_gemini_api_key"
   GNANI_API_KEY="your_gnani_api_key"
   ```
3. Start the full-stack dev server (Express API + Vite middleware on port `3000`):
   ```bash
   npm run dev
   ```
4. Open [http://localhost:3000](http://localhost:3000).

---

## Scripts & Verification

```bash
# TypeScript typecheck
npm run lint

# ESLint on Firestore security rules
npx eslint firestore.rules

# Run all unit & Firestore rules tests
npx --yes tsx --test firestore.rules.test.ts src/lib/*.test.ts

# Production frontend build
npm run build
```

---

## Hosting (Render Recommended)

**Render** is recommended because `server.ts` runs as a single persistent Node/Express service that handles API routes, serves the built `dist/` SPA in production, maintains the in-process Gnani serial queue, and caches fixed-question WAV audio files. Serverless platforms like **Vercel** would require splitting `server.ts` into stateless serverless functions and would not preserve the in-memory queue or local TTS cache across requests.

### Deploy as a Render Web Service
1. Create a **New Web Service** connected to your repository.
2. Configure **Build & Start Commands**:
   - **Build Command:** `npm install --include=dev && npm run build`
   - **Start Command:** `npx tsx server.ts`
3. Add **Environment Variables** in Render:
   - `GEMINI_API_KEY`
   - `GNANI_API_KEY`
   - `NODE_ENV=production`
4. Authorize your hosted domain in Firebase:
   - Open **Firebase Console → Authentication → Settings → Authorized domains** and add your Render domain (e.g., `your-app.onrender.com`) so Google Sign-In works in production.

---

## Security & Privacy Notes

- **No Keys in Browser Code:** `GEMINI_API_KEY` and `GNANI_API_KEY` remain strictly server-side in `server.ts` and never appear in client bundles.
- **Role Isolation in Firestore:** Founders can only read/write their own `studies`, `interviewLinks`, and `submissions`. Public participants can read active link metadata (`studyTitle`, `consentNotice`, `questions`) and submit responses, but cannot read assumptions, pass marks, verdicts, tags, or other participants' transcripts.
- **No Audio Storage:** Recorded 16 kHz mono WAV audio stays in memory only during Gnani STT transcription and is discarded immediately afterward.

---

## Project Structure

```text
├── server.ts                       # Express API (Gemini analysis, follow-ups, email draft, Gnani TTS/STT, static SPA)
├── firestore.rules                 # Firestore security rules & field/counter validation
├── firestore.rules.test.ts         # Rules unit tests
├── firebase-applet-config.json     # Firebase client configuration
├── src/
│   ├── App.tsx                     # Root router (Founder Workspace & /interview/:token Participant shell)
│   ├── components/
│   │   ├── AssumptionSetupCard.tsx
│   │   ├── TranscriptComposerCard.tsx
│   │   ├── VerdictBanner.tsx
│   │   ├── VerdictScreenView.tsx
│   │   ├── FindingCard.tsx
│   │   ├── AccuracyCheckView.tsx
│   │   ├── ChangeLogView.tsx
│   │   ├── TranscriptInspectorView.tsx
│   │   ├── InterviewRoster.tsx
│   │   ├── RubricView.tsx
│   │   ├── ShareInterviewView.tsx
│   │   ├── EmailInvitePanel.tsx
│   │   └── ParticipantInterviewView.tsx
│   └── lib/
│       ├── referee.ts              # Mom Test verdict math, verbatim verification, chunking, error formatting
│       ├── interview.ts            # Study & participant state machine, answer extraction, route parsing
│       ├── audioWav.ts             # Browser audio resampling & 16 kHz mono WAV encoder
│       ├── gnani.ts                # Gnani payload builders, serial queue, retry/fallback helpers
│       ├── emailInvite.ts          # Recipient parser, link verification, Gmail BCC URL builder
│       ├── firebase.ts             # Firebase Auth & Firestore client operations
│       ├── samples.ts              # Precomputed sample session & transcript presets
│       └── *.test.ts               # Node test suites
└── .env.example                    # Environment variable template
```
