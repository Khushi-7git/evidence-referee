import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const blueprint = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8'),
) as {
  entities: Record<
    string,
    {
      properties: Record<string, { minLength?: number; maxLength?: number; pattern?: string }>;
      required: string[];
    }
  >;
  firestore: Record<string, unknown>;
};

const rulesPath = fs.existsSync(path.resolve(process.cwd(), 'firestore.rules'))
  ? path.resolve(process.cwd(), 'firestore.rules')
  : path.resolve(process.cwd(), 'DRAFT_firestore.rules');
const rulesText = fs.readFileSync(rulesPath, 'utf8');

test('firestore.rules enforces default deny and verifies all blueprint collections', () => {
  assert.match(rulesText, /rules_version = '2';/);
  assert.match(rulesText, /match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
  assert.ok(blueprint.firestore['/studies/{linkId}']);
  assert.ok(blueprint.firestore['/interviewLinks/{linkId}']);
  assert.ok(blueprint.firestore['/interviewLinks/{linkId}/submissions/{submissionId}']);
  assert.match(rulesText, /match \/studies\/\{linkId\}/);
  assert.match(rulesText, /match \/interviewLinks\/\{linkId\}/);
  assert.match(rulesText, /match \/submissions\/\{submissionId\}/);
});

test('firestore.rules isolates studies and submissions strictly to verified founder owner', () => {
  assert.match(
    rulesText,
    /allow get: if isVerifiedFounder\(\)\s*&& isValidId\(linkId\)\s*&& resource\.data\.ownerId == request\.auth\.uid/,
  );
  assert.match(
    rulesText,
    /allow list: if isVerifiedFounder\(\)\s*&& resource\.data\.ownerId == request\.auth\.uid/,
  );
  assert.match(rulesText, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesText, /data\.consentAccepted == true/);
  assert.match(rulesText, /get\(\/databases\/\$\(database\)\/documents\/interviewLinks\/\$\(linkId\)\)\.data\.isActive == true/);
  assert.match(rulesText, /linkResponseCount\(.*\)\s*<\s*linkMaxResponses\(.*\)/);
  assert.match(rulesText, /hasLinkCounters\(/);
});

test('firestore.rules enforces blueprint boundary constraints verbatim', () => {
  const studyProps = blueprint.entities.Study.properties;
  const linkProps = blueprint.entities.InterviewLink.properties;
  const subProps = blueprint.entities.InterviewSubmission.properties;

  assert.match(rulesText, new RegExp(`assumption\\.size\\(\\) <= ${studyProps.assumption.maxLength}`));
  assert.match(rulesText, new RegExp(`studyTitle\\.size\\(\\) <= ${linkProps.studyTitle.maxLength}`));
  assert.match(rulesText, new RegExp(`consentNotice\\.size\\(\\) <= ${linkProps.consentNotice.maxLength}`));
  assert.match(rulesText, new RegExp(`participantName\\.size\\(\\) <= ${subProps.participantName.maxLength}`));
  assert.match(rulesText, new RegExp(`transcript\\.size\\(\\) <= ${subProps.transcript.maxLength}`));
  assert.match(rulesText, /data\.questions\.size\(\) <= 5/);
  assert.match(rulesText, /affectedKeys\(\)\.hasOnly\(/);
  assert.match(rulesText, /data\.status == 'Processing'/);
  assert.match(rulesText, /data\.status == 'Ready for review'/);
});
