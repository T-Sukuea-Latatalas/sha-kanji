import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocs,
  getFirestore,
  initializeFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { app, auth } from './firebaseAuth';
import {
  AppSettings,
  BackgroundTone,
  DailyStudyRecord,
  Handedness,
  KanjiEntry,
  LearnedSample,
  ThemeMode,
} from '../types/kanji';
import { KANJI_CATALOG } from '../data/kanjiCatalog';
import { hiraganaToKatakana } from './kanjiLogic';

// Force HTTP long-polling so Firestore does not stall on WebChannel streaming
// inside restricted networks, proxies, or embedded iframes.
export const db = (() => {
  try {
    return initializeFirestore(
      app,
      { experimentalForceLongPolling: true },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
})();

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
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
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

function getFirestoreErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }
  return '';
}

function isTransientOfflineError(error: unknown): boolean {
  const code = getFirestoreErrorCode(error);
  if (code === 'unavailable' || code === 'deadline-exceeded') return true;
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    msg.includes('the client is offline') ||
    msg.includes('could not reach cloud firestore backend') ||
    msg.includes('failed to get document because the client is offline')
  );
}

export async function testFirestoreConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    const code = getFirestoreErrorCode(error);
    if (code === 'permission-denied') {
      // Expected under default-deny rules; confirms the Firestore backend responded.
      return;
    }
    if (isTransientOfflineError(error)) {
      console.warn(
        'Firestore is temporarily unreachable; continuing in offline mode with local cache.'
      );
      return;
    }
    if (code === 'invalid-argument' || code === 'failed-precondition' || code === 'not-found') {
      console.warn('Firestore configuration check returned:', code);
    }
  }
}

export interface CloudUserProfile {
  ownerId: string;
  userName: string;
  epithet: string;
  themeMode: ThemeMode;
  backgroundTone: BackgroundTone;
  handedness: Handedness;
  sidebarOpen: boolean;
}

export interface GlobalVocabSourceConfig {
  spreadsheetId: string;
  title: string;
  sheetTab: string;
  entryCount: number;
  updatedBy: string;
  updatedAtMs: number;
}

const VALID_TONES: BackgroundTone[] = ['paper', 'kinari', 'usuaoi', 'wakakusa', 'sakura'];

function clampStr(val: string, maxLen: number, fallback: string = ''): string {
  const cleaned = (val ?? '').trim();
  if (!cleaned) return fallback;
  return Array.from(cleaned).slice(0, maxLen).join('');
}

function clampInt(val: number, min: number, max: number): number {
  const n = Math.floor(Number.isFinite(val) ? val : min);
  return Math.max(min, Math.min(max, n));
}

function clampNum(val: number, min: number, max: number): number {
  const n = Number.isFinite(val) ? val : min;
  return Math.max(min, Math.min(max, n));
}

function sanitizeDocId(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 100);
  return cleaned || fallback;
}

function toTimestampMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  return 0;
}

// ---------- User Profile & Preferences Sync (/users/{uid}) ----------

export function subscribeUserProfile(
  uid: string,
  onLoaded: (profile: CloudUserProfile | null) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (!snap.exists()) {
        onLoaded(null);
        return;
      }
      const d = snap.data();
      onLoaded({
        ownerId: typeof d.ownerId === 'string' ? d.ownerId : uid,
        userName: typeof d.userName === 'string' ? d.userName : '書生',
        epithet: typeof d.epithet === 'string' ? d.epithet : '',
        themeMode: d.themeMode === 'dark' ? 'dark' : 'light',
        backgroundTone: VALID_TONES.includes(d.backgroundTone) ? d.backgroundTone : 'paper',
        handedness: d.handedness === 'left' ? 'left' : 'right',
        sidebarOpen: typeof d.sidebarOpen === 'boolean' ? d.sidebarOpen : true,
      });
    },
    (error) => {
      onError?.(error);
      if (isTransientOfflineError(error)) {
        console.warn(`Firestore listener (${path}) is offline; using cached profile.`);
        return;
      }
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function createCloudUserProfile(
  uid: string,
  settings: AppSettings,
  sidebarOpen: boolean
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await setDoc(doc(db, 'users', uid), {
      ownerId: uid,
      userName: clampStr(settings.userName, 24, '書生'),
      epithet: clampStr(settings.epithet, 24, ''),
      themeMode: settings.themeMode === 'dark' ? 'dark' : 'light',
      backgroundTone: VALID_TONES.includes(settings.backgroundTone)
        ? settings.backgroundTone
        : 'paper',
      handedness: settings.handedness === 'left' ? 'left' : 'right',
      sidebarOpen: Boolean(sidebarOpen),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCloudUserProfile(
  uid: string,
  patch: Partial<Pick<CloudUserProfile, 'userName' | 'epithet' | 'themeMode' | 'backgroundTone' | 'handedness' | 'sidebarOpen'>>
): Promise<void> {
  const path = `users/${uid}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.userName !== undefined) {
    const clean = clampStr(patch.userName, 24, '書生');
    if (clean) payload.userName = clean;
  }
  if (patch.epithet !== undefined) {
    payload.epithet = clampStr(patch.epithet, 24, '');
  }
  if (patch.themeMode !== undefined) {
    payload.themeMode = patch.themeMode === 'dark' ? 'dark' : 'light';
  }
  if (patch.backgroundTone !== undefined) {
    payload.backgroundTone = VALID_TONES.includes(patch.backgroundTone)
      ? patch.backgroundTone
      : 'paper';
  }
  if (patch.handedness !== undefined) {
    payload.handedness = patch.handedness === 'left' ? 'left' : 'right';
  }
  if (patch.sidebarOpen !== undefined) {
    payload.sidebarOpen = Boolean(patch.sidebarOpen);
  }

  try {
    await updateDoc(doc(db, 'users', uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---------- Daily Study Logs Sync (/users/{uid}/dailyLogs/{dateKey}) ----------

export function subscribeDailyLogs(
  uid: string,
  onLoaded: (logs: Record<string, DailyStudyRecord>) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = `users/${uid}/dailyLogs`;
  const q = query(
    collection(db, 'users', uid, 'dailyLogs'),
    where('ownerId', '==', uid),
    limit(90)
  );
  return onSnapshot(
    q,
    (snap) => {
      const next: Record<string, DailyStudyRecord> = {};
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const dateKey = typeof d.dateKey === 'string' ? d.dateKey : docSnap.id;
        next[dateKey] = {
          dateKey,
          practiceCount: clampInt(d.practiceCount ?? 0, 0, 10000),
          trainingAnswered: clampInt(d.trainingAnswered ?? 0, 0, 10000),
          trainingCorrect: clampInt(d.trainingCorrect ?? 0, 0, 10000),
          learnedCount: clampInt(d.learnedCount ?? 0, 0, 10000),
        };
      });
      onLoaded(next);
    },
    (error) => {
      onError?.(error);
      if (isTransientOfflineError(error)) {
        console.warn(`Firestore listener (${path}) is offline; using cached logs.`);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function recordDailyStudyEventCloud(
  uid: string,
  event: 'practice' | 'training_correct' | 'training_wrong' | 'learned',
  dateKey: string
): Promise<void> {
  const path = `users/${uid}/dailyLogs/${dateKey}`;
  const ref = doc(db, 'users', uid, 'dailyLogs', dateKey);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const cur = snap.exists()
        ? snap.data()
        : {
            practiceCount: 0,
            trainingAnswered: 0,
            trainingCorrect: 0,
            learnedCount: 0,
          };

      let practiceCount = clampInt(cur.practiceCount ?? 0, 0, 10000);
      let trainingAnswered = clampInt(cur.trainingAnswered ?? 0, 0, 10000);
      let trainingCorrect = clampInt(cur.trainingCorrect ?? 0, 0, 10000);
      let learnedCount = clampInt(cur.learnedCount ?? 0, 0, 10000);

      if (event === 'practice') practiceCount = Math.min(10000, practiceCount + 1);
      if (event === 'training_correct') {
        trainingAnswered = Math.min(10000, trainingAnswered + 1);
        trainingCorrect = Math.min(trainingAnswered, trainingCorrect + 1);
      }
      if (event === 'training_wrong') {
        trainingAnswered = Math.min(10000, trainingAnswered + 1);
      }
      if (event === 'learned') learnedCount = Math.min(10000, learnedCount + 1);

      if (snap.exists()) {
        tx.update(ref, {
          practiceCount,
          trainingAnswered,
          trainingCorrect,
          learnedCount,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(ref, {
          ownerId: uid,
          dateKey,
          practiceCount,
          trainingAnswered,
          trainingCorrect,
          learnedCount,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ---------- Learned Handwriting Samples Sync (/users/{uid}/learnedSamples/{sampleId}) ----------

export async function fetchCloudLearnedSamples(uid: string): Promise<LearnedSample[]> {
  const path = `users/${uid}/learnedSamples`;
  try {
    const q = query(
      collection(db, 'users', uid, 'learnedSamples'),
      where('ownerId', '==', uid),
      limit(120)
    );
    const snap = await getDocs(q);
    const list: LearnedSample[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      if (Array.isArray(d.grid) && d.grid.length === 256 && typeof d.kanji === 'string') {
        list.push({
          id: docSnap.id,
          kanji: d.kanji,
          grid: d.grid.map((n) => clampNum(Number(n), 0, 1)),
          strokeCount: clampInt(d.strokeCount ?? 0, 0, 64),
          aspectRatio: clampNum(d.aspectRatio ?? 1, 0, 20),
          centroidX: clampNum(d.centroidX ?? 0.5, 0, 1),
          centroidY: clampNum(d.centroidY ?? 0.5, 0, 1),
          createdAt: toTimestampMs(d.createdAt) || Date.now(),
        });
      }
    });
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudLearnedSample(uid: string, sample: LearnedSample): Promise<void> {
  const safeId = sanitizeDocId(sample.id, `sample_${Date.now()}`);
  const path = `users/${uid}/learnedSamples/${safeId}`;
  const grid =
    sample.grid.length === 256
      ? sample.grid.map((n) => clampNum(Number(n), 0, 1))
      : Array.from({ length: 256 }, () => 0);
  try {
    await setDoc(doc(db, 'users', uid, 'learnedSamples', safeId), {
      ownerId: uid,
      kanji: clampStr(sample.kanji, 4, '一'),
      grid,
      strokeCount: clampInt(sample.strokeCount, 0, 64),
      aspectRatio: clampNum(sample.aspectRatio, 0, 20),
      centroidX: clampNum(sample.centroidX, 0, 1),
      centroidY: clampNum(sample.centroidY, 0, 1),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function clearCloudLearnedSamples(uid: string): Promise<void> {
  const path = `users/${uid}/learnedSamples`;
  try {
    const q = query(
      collection(db, 'users', uid, 'learnedSamples'),
      where('ownerId', '==', uid),
      limit(120)
    );
    const snap = await getDocs(q);
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.forEach((docSnap) => batch.delete(docSnap.ref));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------- Global Shared Spreadsheet & Vocabulary (/globalConfig/vocabSource, /globalVocab/{id}) ----------

export function subscribeGlobalVocabSource(
  onLoaded: (cfg: GlobalVocabSourceConfig | null) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'globalConfig/vocabSource';
  return onSnapshot(
    doc(db, 'globalConfig', 'vocabSource'),
    (snap) => {
      if (!snap.exists()) {
        onLoaded(null);
        return;
      }
      const d = snap.data();
      onLoaded({
        spreadsheetId: typeof d.spreadsheetId === 'string' ? d.spreadsheetId : '',
        title: typeof d.title === 'string' ? d.title : '',
        sheetTab: typeof d.sheetTab === 'string' ? d.sheetTab : '',
        entryCount: clampInt(d.entryCount ?? 0, 0, 5000),
        updatedBy: typeof d.updatedBy === 'string' ? d.updatedBy : '',
        updatedAtMs: toTimestampMs(d.updatedAt),
      });
    },
    (error) => {
      onError?.(error);
      if (isTransientOfflineError(error)) {
        console.warn(`Firestore listener (${path}) is offline; using cached vocabulary.`);
        return;
      }
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

function mergeCatalogExercises(entry: KanjiEntry): KanjiEntry {
  const match =
    KANJI_CATALOG.find((c) => c.kanji === entry.kanji && c.word === entry.word) ??
    KANJI_CATALOG.find((c) => c.kanji === entry.kanji);
  if (!match) return entry;
  return {
    ...entry,
    homophone: entry.homophone ?? match.homophone,
    typo: entry.typo ?? match.typo,
  };
}

export async function fetchGlobalVocabEntries(): Promise<KanjiEntry[]> {
  const path = 'globalVocab';
  try {
    const q = query(
      collection(db, 'globalVocab'),
      where('orderIndex', '>=', 0),
      orderBy('orderIndex', 'asc'),
      limit(500)
    );
    const snap = await getDocs(q);
    const entries: KanjiEntry[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      const raw: KanjiEntry = {
        id: docSnap.id,
        chapter: clampInt(d.chapter ?? 0, 0, 999),
        chapterTitle:
          typeof d.chapterTitle === 'string' && d.chapterTitle
            ? d.chapterTitle
            : `第${clampInt(d.chapter ?? 0, 0, 999)}章`,
        kanji: typeof d.kanji === 'string' ? d.kanji : '写',
        word: typeof d.word === 'string' ? d.word : '写実',
        reading: typeof d.reading === 'string' ? d.reading : '',
        katakana:
          typeof d.katakana === 'string'
            ? d.katakana
            : d.reading
              ? hiraganaToKatakana(d.reading)
              : '',
        meaning: typeof d.meaning === 'string' ? d.meaning : '',
        example: typeof d.example === 'string' ? d.example : '',
        radical: typeof d.radical === 'string' ? d.radical : '',
        radicalName: typeof d.radicalName === 'string' ? d.radicalName : '',
        radicalStrokes: clampInt(d.radicalStrokes ?? 0, 0, 64),
        strokes: clampInt(d.strokes ?? 0, 0, 64),
        fourCorner: typeof d.fourCorner === 'string' ? d.fourCorner : '',
        onYomi: Array.isArray(d.onYomi) ? d.onYomi.map(String) : [],
        kunYomi: Array.isArray(d.kunYomi) ? d.kunYomi.map(String) : [],
        note: typeof d.note === 'string' && d.note ? d.note : undefined,
        source: d.source === 'custom' || d.source === 'builtin' ? d.source : 'sheet',
      };
      entries.push(mergeCatalogExercises(raw));
    });
    return entries;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Admin-only: Publish the registered Google Spreadsheet pointer and entries
 * into Firestore so every learner worldwide automatically receives the latest vocabulary.
 */
export async function publishGlobalVocabToCloud(params: {
  adminUid: string;
  spreadsheetId: string;
  title: string;
  sheetTab: string;
  entries: KanjiEntry[];
}): Promise<void> {
  const { adminUid, spreadsheetId, title, sheetTab, entries } = params;
  const boundedEntries = entries.slice(0, 500);
  const existingPath = 'globalVocab';
  const keepIds = new Set<string>();

  try {
    // 1. Write all vocabulary docs in safe chunks (<= 400 ops per batch)
    const docsToWrite = boundedEntries.map((entry, idx) => {
      const docId = `v_${String(idx + 1).padStart(4, '0')}`;
      keepIds.add(docId);
      const chapter = clampInt(entry.chapter, 0, 999);
      const reading = clampStr(entry.reading, 80, '');
      const word = clampStr(entry.word, 40, entry.kanji || '語彙');
      const kanji = clampStr(entry.kanji, 4, Array.from(word)[0] || '一');
      return {
        docId,
        data: {
          orderIndex: idx,
          chapter,
          chapterTitle: clampStr(entry.chapterTitle, 80, `第${chapter}章`),
          kanji,
          word,
          reading,
          katakana: clampStr(
            entry.katakana || (reading ? hiraganaToKatakana(reading) : ''),
            80,
            ''
          ),
          meaning: clampStr(entry.meaning, 300, ''),
          example: clampStr(entry.example, 400, word),
          radical: clampStr(entry.radical, 8, ''),
          radicalName: clampStr(entry.radicalName, 40, ''),
          radicalStrokes: clampInt(entry.radicalStrokes, 0, 64),
          strokes: clampInt(entry.strokes, 0, 64),
          fourCorner: clampStr(entry.fourCorner, 10, ''),
          onYomi: (entry.onYomi ?? []).slice(0, 10).map((s) => clampStr(s, 30)).filter(Boolean),
          kunYomi: (entry.kunYomi ?? []).slice(0, 10).map((s) => clampStr(s, 30)).filter(Boolean),
          note: clampStr(entry.note ?? '', 400, ''),
          source: entry.source === 'custom' || entry.source === 'builtin' ? entry.source : 'sheet',
          updatedAt: serverTimestamp(),
        },
      };
    });

    const CHUNK = 350;
    for (let i = 0; i < docsToWrite.length; i += CHUNK) {
      const batch = writeBatch(db);
      docsToWrite.slice(i, i + CHUNK).forEach((item) => {
        batch.set(doc(db, 'globalVocab', item.docId), item.data);
      });
      await batch.commit();
    }

    // 2. Delete obsolete trailing docs when entry count shrinks
    const existingSnap = await getDocs(
      query(
        collection(db, 'globalVocab'),
        where('orderIndex', '>=', 0),
        limit(500)
      )
    );
    const staleRefs = existingSnap.docs.filter((d) => !keepIds.has(d.id)).map((d) => d.ref);
    for (let i = 0; i < staleRefs.length; i += CHUNK) {
      const delBatch = writeBatch(db);
      staleRefs.slice(i, i + CHUNK).forEach((r) => delBatch.delete(r));
      await delBatch.commit();
    }

    // 3. Update global pointer (triggers live refresh on all connected learner devices)
    const safeSpreadsheetId = sanitizeDocId(spreadsheetId, 'unset-spreadsheet-id');
    await setDoc(doc(db, 'globalConfig', 'vocabSource'), {
      spreadsheetId: safeSpreadsheetId.length >= 10 ? safeSpreadsheetId : safeSpreadsheetId.padEnd(10, '_'),
      title: clampStr(title, 120, '写。 語彙一覧'),
      sheetTab: clampStr(sheetTab, 80, '語彙一覧'),
      entryCount: docsToWrite.length,
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, existingPath);
  }
}

export async function clearGlobalVocabSourceConfig(): Promise<void> {
  try {
    await deleteDoc(doc(db, 'globalConfig', 'vocabSource'));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'globalConfig/vocabSource');
  }
}
