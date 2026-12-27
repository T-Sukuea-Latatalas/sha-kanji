export type NavTab =
  | 'home'
  | 'analytics'
  | 'practice'
  | 'index'
  | 'training'
  | 'settings'
  | 'admin'
  | 'vocab';

export type ThemeMode = 'light' | 'dark';

export type BackgroundTone = 'paper' | 'kinari' | 'usuaoi' | 'wakakusa' | 'sakura';

export type Handedness = 'right' | 'left';

export interface AppSettings {
  userName: string;
  epithet: string;
  themeMode: ThemeMode;
  backgroundTone: BackgroundTone;
  handedness: Handedness;
}

export interface UserProfileRecord {
  userName: string;
  epithet: string;
  registeredAt: number;
}

export interface DailyStudyRecord {
  dateKey: string; // YYYY-MM-DD (local time)
  practiceCount: number;
  trainingAnswered: number;
  trainingCorrect: number;
  learnedCount: number;
}

export interface DailyQuest {
  id: string;
  title: string;
  target: number;
  current: number;
  completed: boolean;
  targetTab: NavTab;
}

export type IndexSortMode =
  | 'chapter'
  | 'radical'
  | 'strokes'
  | 'reading'
  | 'fourCorner'
  | 'unicode';

export type SortDirection = 'asc' | 'desc';

export type TrainingMode = 'reading' | 'writing' | 'homophone' | 'typo';

export interface HomophoneOption {
  label: string;
  kanji: string;
  meaning: string;
  isCorrect: boolean;
}

export interface HomophoneExercise {
  promptPhrase: string;
  targetKatakana: string;
  targetKanji: string;
  options: HomophoneOption[];
  explanation: string;
}

export interface TypoExercise {
  sentence: string;
  wrongWord: string;
  correctWord: string;
  choices: string[];
  explanation: string;
}

export interface KanjiEntry {
  id: string;
  chapter: number;
  chapterTitle: string;
  kanji: string;
  word: string;
  reading: string;
  katakana: string;
  meaning: string;
  example: string;
  radical: string;
  radicalName: string;
  radicalStrokes: number;
  strokes: number;
  fourCorner: string;
  onYomi: string[];
  kunYomi: string[];
  note?: string;
  homophone?: HomophoneExercise;
  typo?: TypoExercise;
  source?: 'builtin' | 'sheet' | 'custom';
}

export interface StrokePoint {
  x: number;
  y: number;
  t: number;
}

export type StrokePath = StrokePoint[];

export interface LearnedSample {
  id: string;
  kanji: string;
  grid: number[]; // Normalized 16x16 density vector (256 floats)
  strokeCount: number;
  aspectRatio: number;
  centroidX: number;
  centroidY: number;
  createdAt: number;
}

export interface RecognitionCandidate {
  kanji: string;
  score: number;
  similarityPercent?: number;
  sources: Array<'ocr' | 'learned' | 'template'>;
  learnedCount?: number;
}

export interface TrainingQuestion {
  id: string;
  mode: TrainingMode;
  entry: KanjiEntry;
  prompt: string;
  answer: string;
  choices?: HomophoneOption[] | string[];
  explanation: string;
  highlightToken?: string;
}

export interface SheetMetadata {
  spreadsheetId: string;
  title: string;
  sheets: Array<{ sheetId: number; title: string }>;
}

export interface PendingSheetAction {
  kind: 'overwrite' | 'append' | 'delete' | 'update';
  title: string;
  description: string;
  affectedCount: number;
  onConfirm: () => Promise<void>;
}
