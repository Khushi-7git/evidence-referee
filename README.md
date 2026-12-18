# Evidence Referee

**Evidence Referee** is a customer-discovery verification workspace built around *The Mom Test*. It helps founders test risky product assumptions using real interview evidence—separating concrete past behavior and financial commitments from compliments, hypotheticals, and leading-question bias—and includes shareable AI-moderated voice interviews.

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
