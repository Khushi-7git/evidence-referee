import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  DEFAULT_MAX_RESPONSES,
  MAX_ASSUMPTION_LENGTH,
  MAX_CONSENT_NOTICE_LENGTH,
  MAX_FIXED_QUESTIONS,
  MAX_PARTICIPANT_NAME_LENGTH,
  MAX_QUESTION_LENGTH,
  MAX_RESPONSES_LIMIT,
  MAX_STUDY_TITLE_LENGTH,
  MAX_TRANSCRIPT_LENGTH,
  type InterviewLinkRecord,
  type InterviewSubmissionRecord,
  type InterviewTurn,
  type StudyRecord,
  type SubmissionProcessingStatus,
} from './interview';
import type { AiUsageStats, EvidenceFinding, PassMark, RejectedFinding } from './referee';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export function subscribeAuthState(
  callback: (state: { authReady: boolean; user: User | null }) => void,
): Unsubscribe {
  return onAuthStateChanged(auth, (user) => {
    callback({ authReady: true, user });
  });
}

export async function signInFounderWithGoogle(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function signOutFounder(): Promise<void> {
  await signOut(auth);
}

export async function getFounderIdToken(forceRefresh = false): Promise<string | null> {
  if (!auth.currentUser) return null;
  try {
    return await auth.currentUser.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

function timestampToIso(value: unknown): string | undefined {
  if (!value) return undefined;
  if (typeof value === 'string') return value;
  if (typeof (value as { toDate?: () => Date })?.toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return undefined;
}

function normalizeStatus(value: unknown): SubmissionProcessingStatus {
  if (value === 'Ready for review' || value === 'imported') return 'Ready for review';
  if (value === 'Failed') return 'Failed';
  return 'Processing';
}

export async function saveStudyAndLinkToFirestore(input: {
  linkId: string;
  ownerId: string;
  studyTitle: string;
  assumption: string;
  passMark: PassMark;
  consentNotice: string;
  questions: string[];
  maxResponses: number;
  isActive: boolean;
  isUpdate?: boolean;
}): Promise<void> {
  const studyPath = `studies/${input.linkId}`;
  const linkRef = doc(db, 'interviewLinks', input.linkId);
  const studyRef = doc(db, 'studies', input.linkId);

  const studyTitle = input.studyTitle.trim().slice(0, MAX_STUDY_TITLE_LENGTH);
  const assumption = input.assumption.trim().slice(0, MAX_ASSUMPTION_LENGTH);
  const consentNotice = input.consentNotice.trim().slice(0, MAX_CONSENT_NOTICE_LENGTH);
  const questions = input.questions
    .map((q) => q.trim().slice(0, MAX_QUESTION_LENGTH))
    .filter((q) => q.length > 0)
    .slice(0, MAX_FIXED_QUESTIONS);
  const maxResponses = Math.max(
    1,
    Math.min(MAX_RESPONSES_LIMIT, Math.floor(input.maxResponses || DEFAULT_MAX_RESPONSES)),
  );
  const requiredSupporters = Math.max(1, Math.min(50, Math.floor(input.passMark.requiredSupporters)));
  const targetInterviews = Math.max(
    requiredSupporters,
    Math.min(100, Math.floor(input.passMark.targetInterviews)),
  );
  const safePassMark = { requiredSupporters, targetInterviews };

  try {
    const batch = writeBatch(db);
    if (input.isUpdate) {
      const existingStudy = await getDoc(studyRef);
      if (existingStudy.exists()) {
        batch.update(studyRef, {
          studyTitle,
          assumption,
          passMark: safePassMark,
          consentNotice,
          questions,
          maxResponses,
          isActive: Boolean(input.isActive),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(studyRef, {
          linkId: input.linkId,
          ownerId: input.ownerId,
          studyTitle,
          assumption,
          passMark: safePassMark,
          consentNotice,
          questions,
          maxResponses,
          isActive: Boolean(input.isActive),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const existingLink = await getDoc(linkRef);
      const prevData = existingLink.exists() ? (existingLink.data() as Record<string, unknown>) : null;
      if (prevData) {
        const updatePayload: Record<string, unknown> = {
          studyTitle,
          consentNotice,
          questions,
          maxResponses,
          isActive: Boolean(input.isActive),
          updatedAt: serverTimestamp(),
        };
        if (typeof prevData.responseCount !== 'number') {
          updatePayload.responseCount = 0;
        }
        batch.update(linkRef, updatePayload);
      } else {
        batch.set(linkRef, {
          linkId: input.linkId,
          ownerId: input.ownerId,
          studyTitle,
          consentNotice,
          questions,
          isActive: Boolean(input.isActive),
          maxResponses,
          responseCount: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      batch.set(studyRef, {
        linkId: input.linkId,
        ownerId: input.ownerId,
        studyTitle,
        assumption,
        passMark: safePassMark,
        consentNotice,
        questions,
        maxResponses,
        isActive: Boolean(input.isActive),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(linkRef, {
        linkId: input.linkId,
        ownerId: input.ownerId,
        studyTitle,
        consentNotice,
        questions,
        isActive: Boolean(input.isActive),
        maxResponses,
        responseCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, input.isUpdate ? OperationType.UPDATE : OperationType.CREATE, studyPath);
  }
}

export async function toggleInterviewLinkActiveInFirestore(
  linkId: string,
  isActive: boolean,
): Promise<void> {
  const path = `interviewLinks/${linkId}`;
  try {
    const batch = writeBatch(db);
    const linkRef = doc(db, 'interviewLinks', linkId);
    const linkSnap = await getDoc(linkRef);
    const linkData = linkSnap.exists() ? (linkSnap.data() as Record<string, unknown>) : {};
    const linkUpdate: Record<string, unknown> = {
      isActive,
      updatedAt: serverTimestamp(),
    };
    if (typeof linkData.maxResponses !== 'number') {
      linkUpdate.maxResponses = DEFAULT_MAX_RESPONSES;
    }
    if (typeof linkData.responseCount !== 'number') {
      linkUpdate.responseCount = 0;
    }
    batch.update(linkRef, linkUpdate);
    const studyRef = doc(db, 'studies', linkId);
    const studySnap = await getDoc(studyRef);
    if (studySnap.exists()) {
      batch.update(studyRef, {
        isActive,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeFounderStudies(
  ownerId: string,
  onStudies: (studies: StudyRecord[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const path = 'studies';
  const q = query(collection(db, path), where('ownerId', '==', ownerId), limit(20));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: StudyRecord[] = snapshot.docs
        .map((snap): StudyRecord => {
          const d = snap.data() as Record<string, unknown>;
          const pm = (d.passMark as Record<string, unknown> | undefined) ?? {};
          const req =
            typeof pm.requiredSupporters === 'number' && pm.requiredSupporters >= 1
              ? pm.requiredSupporters
              : 3;
          const target =
            typeof pm.targetInterviews === 'number' && pm.targetInterviews >= req
              ? pm.targetInterviews
              : 5;
          return {
            linkId: String(d.linkId ?? snap.id),
            ownerId: String(d.ownerId ?? ''),
            studyTitle: String(d.studyTitle ?? ''),
            assumption: String(d.assumption ?? ''),
            passMark: { requiredSupporters: req, targetInterviews: target },
            consentNotice: String(d.consentNotice ?? ''),
            questions: Array.isArray(d.questions)
              ? d.questions.filter((item): item is string => typeof item === 'string')
              : [],
            maxResponses:
              typeof d.maxResponses === 'number' ? d.maxResponses : DEFAULT_MAX_RESPONSES,
            isActive: Boolean(d.isActive),
            createdAt: timestampToIso(d.createdAt),
            updatedAt: timestampToIso(d.updatedAt),
          };
        })
        .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
      onStudies(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    },
  );
}

export function subscribeFounderInterviewLinks(
  ownerId: string,
  onLinks: (links: InterviewLinkRecord[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const path = 'interviewLinks';
  const q = query(collection(db, path), where('ownerId', '==', ownerId), limit(20));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: InterviewLinkRecord[] = snapshot.docs
        .map((snap): InterviewLinkRecord => {
          const d = snap.data() as Record<string, unknown>;
          return {
            linkId: String(d.linkId ?? snap.id),
            ownerId: String(d.ownerId ?? ''),
            studyTitle: String(d.studyTitle ?? ''),
            consentNotice: String(d.consentNotice ?? ''),
            questions: Array.isArray(d.questions)
              ? d.questions.filter((item): item is string => typeof item === 'string')
              : [],
            isActive: Boolean(d.isActive),
            maxResponses:
              typeof d.maxResponses === 'number' ? d.maxResponses : DEFAULT_MAX_RESPONSES,
            responseCount: typeof d.responseCount === 'number' ? d.responseCount : 0,
            createdAt: timestampToIso(d.createdAt),
            updatedAt: timestampToIso(d.updatedAt),
          };
        })
        .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
      onLinks(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    },
  );
}

export function subscribeLinkSubmissions(
  linkId: string,
  ownerId: string,
  onSubmissions: (submissions: InterviewSubmissionRecord[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const path = `interviewLinks/${linkId}/submissions`;
  const q = query(
    collection(db, 'interviewLinks', linkId, 'submissions'),
    where('ownerId', '==', ownerId),
    limit(50),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const list: InterviewSubmissionRecord[] = snapshot.docs
        .map((snap): InterviewSubmissionRecord => {
          const d = snap.data() as Record<string, unknown>;
          const status = normalizeStatus(d.status);
          return {
            submissionId: String(d.submissionId ?? snap.id),
            linkId: String(d.linkId ?? linkId),
            ownerId: String(d.ownerId ?? ownerId),
            participantName: String(d.participantName ?? 'Anonymous'),
            consentAccepted: Boolean(d.consentAccepted),
            consentAcceptedAt: String(d.consentAcceptedAt ?? ''),
            transcript: String(d.transcript ?? ''),
            qaTurns: Array.isArray(d.qaTurns) ? (d.qaTurns as InterviewTurn[]) : [],
            followUpCount: typeof d.followUpCount === 'number' ? d.followUpCount : 0,
            findings: Array.isArray(d.findings) ? (d.findings as EvidenceFinding[]) : [],
            rejectedFindings: Array.isArray(d.rejectedFindings)
              ? (d.rejectedFindings as RejectedFinding[])
              : [],
            aiUsage:
              d.aiUsage && typeof d.aiUsage === 'object' ? (d.aiUsage as AiUsageStats) : undefined,
            processingError:
              typeof d.processingError === 'string' ? d.processingError : undefined,
            importedToLedger: Boolean(d.importedToLedger),
            status,
            createdAt: timestampToIso(d.createdAt),
            updatedAt: timestampToIso(d.updatedAt),
          };
        })
        .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
      onSubmissions(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    },
  );
}

export async function updateSubmissionProcessingResultInFirestore(input: {
  linkId: string;
  submissionId: string;
  status: SubmissionProcessingStatus;
  findings: EvidenceFinding[];
  rejectedFindings: RejectedFinding[];
  aiUsage?: AiUsageStats;
  processingError?: string;
}): Promise<void> {
  const path = `interviewLinks/${input.linkId}/submissions/${input.submissionId}`;
  try {
    const payload: Record<string, unknown> = {
      status: input.status,
      findings: input.findings.slice(0, 20),
      rejectedFindings: input.rejectedFindings.slice(0, 20),
      updatedAt: serverTimestamp(),
    };
    if (input.aiUsage) {
      payload.aiUsage = input.aiUsage;
    }
    if (input.processingError) {
      payload.processingError = input.processingError.slice(0, 500);
    } else {
      payload.processingError = deleteField();
    }
    await updateDoc(doc(db, 'interviewLinks', input.linkId, 'submissions', input.submissionId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateSubmissionFindingsInFirestore(input: {
  linkId: string;
  submissionId: string;
  findings: EvidenceFinding[];
}): Promise<void> {
  const path = `interviewLinks/${input.linkId}/submissions/${input.submissionId}`;
  try {
    await updateDoc(doc(db, 'interviewLinks', input.linkId, 'submissions', input.submissionId), {
      findings: input.findings.slice(0, 20),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markSubmissionImportedInFirestore(
  linkId: string,
  submissionId: string,
): Promise<void> {
  const path = `interviewLinks/${linkId}/submissions/${submissionId}`;
  try {
    await updateDoc(doc(db, 'interviewLinks', linkId, 'submissions', submissionId), {
      importedToLedger: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSubmissionFromFirestore(
  linkId: string,
  submissionId: string,
): Promise<void> {
  const path = `interviewLinks/${linkId}/submissions/${submissionId}`;
  try {
    await deleteDoc(doc(db, 'interviewLinks', linkId, 'submissions', submissionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchInterviewLinkForParticipant(
  linkId: string,
): Promise<InterviewLinkRecord | null> {
  const cleanId = linkId.trim();
  if (!cleanId) return null;
  const path = `interviewLinks/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'interviewLinks', cleanId));
    if (!snap.exists()) {
      return null;
    }
    const d = snap.data() as Record<string, unknown>;
    return {
      linkId: String(d.linkId ?? snap.id),
      ownerId: String(d.ownerId ?? ''),
      studyTitle: String(d.studyTitle ?? ''),
      consentNotice: String(d.consentNotice ?? ''),
      questions: Array.isArray(d.questions)
        ? d.questions.filter((item): item is string => typeof item === 'string')
        : [],
      isActive: Boolean(d.isActive),
      maxResponses:
        typeof d.maxResponses === 'number' ? d.maxResponses : DEFAULT_MAX_RESPONSES,
      responseCount: typeof d.responseCount === 'number' ? d.responseCount : 0,
      createdAt: timestampToIso(d.createdAt),
      updatedAt: timestampToIso(d.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function submitParticipantTranscriptToFirestore(input: {
  submissionId: string;
  linkId: string;
  ownerId: string;
  participantName: string;
  consentAcceptedAt: string;
  transcript: string;
  qaTurns: InterviewTurn[];
  followUpCount: number;
  currentResponseCount: number;
}): Promise<void> {
  const path = `interviewLinks/${input.linkId}/submissions/${input.submissionId}`;
  const cleanName = input.participantName.trim().slice(0, MAX_PARTICIPANT_NAME_LENGTH) || 'Participant';
  const cleanTranscript = input.transcript.trim().slice(0, MAX_TRANSCRIPT_LENGTH);
  const safeTurns = input.qaTurns.slice(0, 10).map((t) => ({
    questionIndex: t.questionIndex,
    question: t.question.slice(0, MAX_QUESTION_LENGTH),
    answer: t.answer.slice(0, 5000),
    ...(t.followUpQuestion ? { followUpQuestion: t.followUpQuestion.slice(0, MAX_QUESTION_LENGTH) } : {}),
    ...(t.followUpAnswer ? { followUpAnswer: t.followUpAnswer.slice(0, 5000) } : {}),
  }));

  try {
    const linkRef = doc(db, 'interviewLinks', input.linkId);
    const subRef = doc(db, 'interviewLinks', input.linkId, 'submissions', input.submissionId);
    const freshLinkSnap = await getDoc(linkRef);
    const freshData = freshLinkSnap.exists()
      ? (freshLinkSnap.data() as Record<string, unknown>)
      : {};
    const hasCounterFields =
      typeof freshData.responseCount === 'number' && typeof freshData.maxResponses === 'number';
    const liveResponseCount =
      typeof freshData.responseCount === 'number'
        ? freshData.responseCount
        : input.currentResponseCount;
    const liveMaxResponses =
      typeof freshData.maxResponses === 'number' ? freshData.maxResponses : DEFAULT_MAX_RESPONSES;

    if (liveResponseCount >= liveMaxResponses) {
      throw new Error('This study link has reached its maximum response limit.');
    }

    const batch = writeBatch(db);
    const linkUpdate: Record<string, unknown> = {
      responseCount: liveResponseCount + 1,
      updatedAt: serverTimestamp(),
    };
    if (!hasCounterFields) {
      linkUpdate.maxResponses = liveMaxResponses;
    }

    batch.update(linkRef, linkUpdate);

    batch.set(subRef, {
      submissionId: input.submissionId,
      linkId: input.linkId,
      ownerId: input.ownerId,
      participantName: cleanName,
      consentAccepted: true,
      consentAcceptedAt: input.consentAcceptedAt,
      transcript: cleanTranscript,
      qaTurns: safeTurns,
      followUpCount: Math.max(0, Math.min(5, Math.floor(input.followUpCount))),
      findings: [],
      rejectedFindings: [],
      importedToLedger: false,
      status: 'Processing',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
