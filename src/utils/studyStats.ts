import {
  AppSettings,
  BackgroundTone,
  DailyQuest,
  DailyStudyRecord,
  UserProfileRecord,
} from '../types/kanji';

export const SETTINGS_STORAGE_KEY = 'sha_app_settings_v1';
export const STUDY_LOG_STORAGE_KEY = 'sha_study_log_v1';
export const USER_PROFILE_REGISTRY_KEY = 'sha_user_profiles_v1';
export const SIDEBAR_OPEN_STORAGE_KEY = 'sha_sidebar_open_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  userName: '書生',
  epithet: '見習い',
  themeMode: 'light',
  backgroundTone: 'paper',
  handedness: 'right',
};

export const BACKGROUND_TONES: Array<{
  value: BackgroundTone;
  label: string;
  desc: string;
  lightHex: string;
  darkHex: string;
}> = [
  { value: 'paper', label: '素紙', desc: '澄んだ白灰', lightHex: '#F6F7F8', darkHex: '#121519' },
  { value: 'kinari', label: '生成り', desc: '温かい和紙', lightHex: '#F5F1E8', darkHex: '#181612' },
  { value: 'usuaoi', label: '薄藍', desc: '静かな藍', lightHex: '#EDF2F6', darkHex: '#10151C' },
  { value: 'wakakusa', label: '若草', desc: '穏やかな青磁', lightHex: '#EEF3EE', darkHex: '#111713' },
  { value: 'sakura', label: '桜鼠', desc: '淡い鼠色', lightHex: '#F5F0F0', darkHex: '#181213' },
];

export const EPITHET_PRESETS = [
  '見習い',
  '筆の旅人',
  '漢字の求道者',
  '墨香の匠',
  '静寂の書写人',
  '言葉の守人',
];

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatShortDateJa(dateKey: string): string {
  const parts = dateKey.split('-');
  if (parts.length !== 3) return dateKey;
  return `${parseInt(parts[1], 10)}/${parseInt(parts[2], 10)}`;
}

export function getWeekdayLabelJa(dateKey: string): string {
  const parts = dateKey.split('-').map((n) => parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return '';
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  return ['日', '月', '火', '水', '木', '金', '土'][dt.getDay()] ?? '';
}

export function createEmptyDay(dateKey: string): DailyStudyRecord {
  return {
    dateKey,
    practiceCount: 0,
    trainingAnswered: 0,
    trainingCorrect: 0,
    learnedCount: 0,
  };
}

export function applyStudyEvent(
  logs: Record<string, DailyStudyRecord>,
  event: 'practice' | 'training_correct' | 'training_wrong' | 'learned',
  dateKey: string = getLocalDateKey()
): Record<string, DailyStudyRecord> {
  const current = logs[dateKey] ?? createEmptyDay(dateKey);
  const next: DailyStudyRecord = { ...current };

  switch (event) {
    case 'practice':
      next.practiceCount += 1;
      break;
    case 'training_correct':
      next.trainingAnswered += 1;
      next.trainingCorrect += 1;
      break;
    case 'training_wrong':
      next.trainingAnswered += 1;
      break;
    case 'learned':
      next.learnedCount += 1;
      break;
  }

  return {
    ...logs,
    [dateKey]: next,
  };
}

export interface DaySummary extends DailyStudyRecord {
  shortDate: string;
  weekday: string;
  totalActions: number;
  isToday: boolean;
}

export function getRecentDaysSummary(
  logs: Record<string, DailyStudyRecord>,
  days: number = 7,
  todayDate: Date = new Date()
): DaySummary[] {
  const safeDays = Math.max(1, Math.min(90, Math.floor(days)));
  const todayKey = getLocalDateKey(todayDate);
  const result: DaySummary[] = [];

  for (let offset = safeDays - 1; offset >= 0; offset--) {
    const dt = new Date(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate() - offset);
    const key = getLocalDateKey(dt);
    const rec = logs[key] ?? createEmptyDay(key);
    result.push({
      ...rec,
      shortDate: formatShortDateJa(key),
      weekday: getWeekdayLabelJa(key),
      totalActions: rec.practiceCount + rec.trainingAnswered + rec.learnedCount,
      isToday: key === todayKey,
    });
  }

  return result;
}

export function getLast7DaysSummary(
  logs: Record<string, DailyStudyRecord>,
  todayDate: Date = new Date()
): DaySummary[] {
  return getRecentDaysSummary(logs, 7, todayDate);
}

export interface StudyTotals {
  activeDays: number;
  totalPractice: number;
  totalTrainingAnswered: number;
  totalTrainingCorrect: number;
  totalLearned: number;
  accuracyPercent: number | null;
}

export function computeStudyTotals(logs: Record<string, DailyStudyRecord>): StudyTotals {
  let activeDays = 0;
  let totalPractice = 0;
  let totalTrainingAnswered = 0;
  let totalTrainingCorrect = 0;
  let totalLearned = 0;

  for (const rec of Object.values(logs)) {
    const actions = rec.practiceCount + rec.trainingAnswered + rec.learnedCount;
    if (actions > 0) activeDays += 1;
    totalPractice += rec.practiceCount;
    totalTrainingAnswered += rec.trainingAnswered;
    totalTrainingCorrect += rec.trainingCorrect;
    totalLearned += rec.learnedCount;
  }

  return {
    activeDays,
    totalPractice,
    totalTrainingAnswered,
    totalTrainingCorrect,
    totalLearned,
    accuracyPercent:
      totalTrainingAnswered > 0
        ? Math.round((totalTrainingCorrect / totalTrainingAnswered) * 100)
        : null,
  };
}

export function getStudyStreakDays(
  logs: Record<string, DailyStudyRecord>,
  todayDate: Date = new Date()
): number {
  let streak = 0;
  for (let offset = 0; offset < 365; offset++) {
    const dt = new Date(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate() - offset);
    const key = getLocalDateKey(dt);
    const rec = logs[key];
    const active =
      rec && rec.practiceCount + rec.trainingAnswered + rec.learnedCount > 0;
    if (active) {
      streak += 1;
    } else if (offset === 0) {
      // Allow streak to continue if user hasn't studied yet today but studied yesterday
      continue;
    } else {
      break;
    }
  }
  return streak;
}

export function buildDailyQuests(todayRecord: DailyStudyRecord): DailyQuest[] {
  return [
    {
      id: 'quest-practice',
      title: '学び場で書き練習を 3 回おこなう',
      target: 3,
      current: todayRecord.practiceCount,
      completed: todayRecord.practiceCount >= 3,
      targetTab: 'practice',
    },
    {
      id: 'quest-training',
      title: '特訓に 5 問取り組む',
      target: 5,
      current: todayRecord.trainingAnswered,
      completed: todayRecord.trainingAnswered >= 5,
      targetTab: 'training',
    },
    {
      id: 'quest-learn',
      title: '手書き認識で文字の特徴を 1 件記憶する',
      target: 1,
      current: todayRecord.learnedCount,
      completed: todayRecord.learnedCount >= 1,
      targetTab: 'practice',
    },
  ];
}

export function loadSettings(): AppSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      userName:
        typeof parsed.userName === 'string' && parsed.userName.trim()
          ? parsed.userName.trim().slice(0, 24)
          : DEFAULT_SETTINGS.userName,
      epithet:
        typeof parsed.epithet === 'string'
          ? parsed.epithet.trim().slice(0, 24)
          : DEFAULT_SETTINGS.epithet,
      themeMode: parsed.themeMode === 'dark' ? 'dark' : 'light',
      backgroundTone: BACKGROUND_TONES.some((t) => t.value === parsed.backgroundTone)
        ? parsed.backgroundTone
        : 'paper',
      handedness: parsed.handedness === 'left' ? 'left' : 'right',
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export function loadStudyLogs(): Record<string, DailyStudyRecord> {
  try {
    const raw = window.localStorage.getItem(STUDY_LOG_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed;
  } catch {
    return {};
  }
}

export function saveStudyLogs(logs: Record<string, DailyStudyRecord>): void {
  try {
    window.localStorage.setItem(STUDY_LOG_STORAGE_KEY, JSON.stringify(logs));
  } catch {
    // ignore storage errors
  }
}

export function validateUserName(raw: string): { valid: boolean; value: string; error?: string } {
  const cleaned = raw.trim();
  if (!cleaned) {
    return { valid: false, value: '', error: 'ユーザー名を入力してください。' };
  }
  if (Array.from(cleaned).length > 24) {
    return { valid: false, value: cleaned.slice(0, 24), error: 'ユーザー名は24文字以内で入力してください。' };
  }
  return { valid: true, value: cleaned };
}

export function getRegisteredProfile(uid: string): UserProfileRecord | null {
  if (!uid) return null;
  try {
    const raw = window.localStorage.getItem(USER_PROFILE_REGISTRY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const entry = parsed?.[uid];
    if (entry && typeof entry.userName === 'string' && entry.userName.trim()) {
      return {
        userName: entry.userName.trim().slice(0, 24),
        epithet: typeof entry.epithet === 'string' ? entry.epithet.trim().slice(0, 24) : '',
        registeredAt: typeof entry.registeredAt === 'number' ? entry.registeredAt : 0,
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function saveRegisteredProfile(
  uid: string,
  userName: string,
  epithet: string
): UserProfileRecord {
  const record: UserProfileRecord = {
    userName: userName.trim().slice(0, 24),
    epithet: epithet.trim().slice(0, 24),
    registeredAt: Date.now(),
  };
  if (!uid) return record;
  try {
    const raw = window.localStorage.getItem(USER_PROFILE_REGISTRY_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const next = parsed && typeof parsed === 'object' ? { ...parsed, [uid]: record } : { [uid]: record };
    window.localStorage.setItem(USER_PROFILE_REGISTRY_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return record;
}

export function loadSidebarOpen(): boolean {
  try {
    const raw = window.localStorage.getItem(SIDEBAR_OPEN_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
  } catch {
    // ignore storage errors
  }
  return true;
}

export function saveSidebarOpen(open: boolean): void {
  try {
    window.localStorage.setItem(SIDEBAR_OPEN_STORAGE_KEY, open ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

