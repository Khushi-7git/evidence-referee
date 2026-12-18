# Security Specification: Evidence Referee Shareable Interviews

## 1. Data Invariants
1. **No Cross-Participant Visibility**: Participants opening a shareable link (`interviewLinks/{linkId}`) may only read that active link's neutral `studyTitle`, `consentNotice`, and fixed `questions` by exact `linkId` (`get`), and may never `list` `interviewLinks` or `get`/`list`/`update`/`delete` any document in `interviewLinks/{linkId}/submissions`.
2. **No Hypothesis / Tag / Verdict Leakage**: `interviewLinks/{linkId}` contains zero founder assumptions, pass marks, evidence tags, review overrides, or verdict fields.
3. **Consent Before Submission**: Every `InterviewSubmission` creation must set `consentAccepted == true` and include a valid `consentAcceptedAt` timestamp string.
4. **Founder Ownership Binding**: On `InterviewSubmission` creation, `ownerId` must match the parent `interviewLinks/{linkId}` document's `ownerId`, and the parent link must exist with `isActive == true`.
5. **Immutable Identity & Timestamps**: `linkId`, `submissionId`, `ownerId`, and `createdAt` cannot be modified after creation; `createdAt` on create and `updatedAt` on create/update must equal `request.time`.
6. **Terminal Import Locking**: Once a founder marks a submission `status == 'imported'` (`importedToLedger == true`), subsequent updates cannot revert it back to `'submitted'`.

## 2. Dirty Dozen Attack Payloads (Expected: `PERMISSION_DENIED`)
1. **Participant Lists Submissions (`list /interviewLinks/{linkId}/submissions`)**: Unauthenticated participant or non-owner queries submissions collection -> blocked because `allow list` requires verified founder `ownerId == request.auth.uid`.
2. **Participant Reads Another Submission (`get /interviewLinks/{linkId}/submissions/{submissionId}`)**: Participant tries to read back their own or someone else's saved submission -> blocked because `allow get` requires verified founder `ownerId == request.auth.uid`.
3. **Participant Enumerates All Share Links (`list /interviewLinks`)**: Non-owner tries to list all founders' interview links -> blocked because `allow list` enforces `isVerifiedFounder() && resource.data.ownerId == request.auth.uid`.
4. **Unverified Email Creates Share Link (`create /interviewLinks/{linkId}`)**: Signed-in user with `email_verified == false` attempts to publish a link -> blocked by `isVerifiedFounder()`.
5. **Founder Identity Spoofing (`create /interviewLinks/{linkId}`)**: User A tries setting `ownerId: "user_B"` -> blocked by `incoming().ownerId == request.auth.uid`.
6. **Shadow / Ghost Field Injection (`create /interviewLinks/{linkId}`)**: Payload adds `isAdmin: true` or `verdict: "passed"` -> blocked by `keys().hasOnly(...)`.
7. **Submission Without Consent (`create /submissions/{submissionId}`)**: Participant submits `consentAccepted: false` -> blocked by `data.consentAccepted == true`.
8. **Submission to Inactive or Missing Link (`create /submissions/{submissionId}`)**: Participant targets closed (`isActive == false`) or non-existent `linkId` -> blocked by parent `exists()` and `get().data.isActive == true`.
9. **Submission Owner Mismatch (`create /submissions/{submissionId}`)**: Attacker sets `ownerId` different from parent `interviewLinks/{linkId}.ownerId` -> blocked by parent equality guard.
10. **Client-Forged Timestamp (`create` or `update`)**: Payload passes a backdated `createdAt` instead of `request.time` -> blocked by `createdAt == request.time`.
11. **Oversized ID / String Poisoning (`create` with 500-char `linkId` or 50KB `transcript`)**: Violates `isValidId()` (`<= 64`, `^[a-zA-Z0-9_-]+$`) or `transcript.size() <= 30000`.
12. **Reverting Imported Terminal Submission (`update /submissions/{submissionId}`)**: Updating a submission whose `existing().status == 'imported'` back to `'submitted'` -> blocked by terminal-state lock.
