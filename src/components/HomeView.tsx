import React, { useMemo } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ListOrdered,
  PenTool,
  Search,
  Settings,
  Target,
} from 'lucide-react';
import {
  AppSettings,
  DailyStudyRecord,
  KanjiEntry,
  NavTab,
  TrainingMode,
} from '../types/kanji';
import {
  buildDailyQuests,
  createEmptyDay,
  getLast7DaysSummary,
  getLocalDateKey,
  getStudyStreakDays,
} from '../utils/studyStats';

interface HomeViewProps {
  settings: AppSettings;
  entries: KanjiEntry[];
  selectedEntry: KanjiEntry;
  studyLogs: Record<string, DailyStudyRecord>;
  learnedTotal: number;
  onNavigate: (tab: NavTab, options?: { trainingMode?: TrainingMode; openDrawSearch?: boolean }) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  settings,
  entries,
  selectedEntry,
  studyLogs,
  learnedTotal,
  onNavigate,
}) => {
  const todayKey = getLocalDateKey();
  const today = studyLogs[todayKey] ?? createEmptyDay(todayKey);

  const weekSummary = useMemo(() => getLast7DaysSummary(studyLogs), [studyLogs]);
  const maxWeekActions = Math.max(
    4,
    ...weekSummary.map((d) => d.totalActions)
  );
  const weekTotalActions = weekSummary.reduce((sum, d) => sum + d.totalActions, 0);
  const streakDays = useMemo(() => getStudyStreakDays(studyLogs), [studyLogs]);
  const quests = useMemo(() => buildDailyQuests(today), [today]);
  const completedQuestCount = quests.filter((q) => q.completed).length;

  const accuracyText =
    today.trainingAnswered > 0
      ? `${Math.round((today.trainingCorrect / today.trainingAnswered) * 100)}%`
      : '—';

  const quickActions: Array<{
    title: string;
    desc: string;
    icon: React.ReactNode;
    onClick: () => void;
  }> = [
    {
      title: '学び場を開く',
      desc: `「${selectedEntry.word}」（${selectedEntry.reading}）の書き練習と書き順`,
      icon: <PenTool className="h-4 w-4 text-[var(--accent-ai)]" />,
      onClick: () => onNavigate('practice'),
    },
    {
      title: '特訓・書き',
      desc: 'カタカナの例文から正しい漢字を思い出す',
      icon: <Target className="h-4 w-4 text-[var(--accent-ai)]" />,
      onClick: () => onNavigate('training', { trainingMode: 'writing' }),
    },
    {
      title: '特訓・同音異義',
      desc: '同じ漢字を使う熟語を文脈から見抜く',
      icon: <BookOpen className="h-4 w-4 text-[var(--accent-ai)]" />,
      onClick: () => onNavigate('training', { trainingMode: 'homophone' }),
    },
    {
      title: '書いて検索',
      desc: '升目に漢字を書いて読みや四角号碼を調べる',
      icon: <Search className="h-4 w-4 text-[var(--accent-ai)]" />,
      onClick: () => onNavigate('search', { openDrawSearch: true }),
    },
    {
      title: '索引を見る',
      desc: `全 ${entries.length} 語を章・部首・総画・四角号碼順に一覧`,
      icon: <ListOrdered className="h-4 w-4 text-[var(--accent-ai)]" />,
      onClick: () => onNavigate('index'),
    },
    {
      title: '表示と配置の設定',
      desc: 'ユーザー名・二つ名・明暗・背景色・利き手',
      icon: <Settings className="h-4 w-4 text-[var(--accent-ai)]" />,
      onClick: () => onNavigate('settings'),
    },
  ];

  return (
    <div className="space-y-8">
      {/* Editorial Greeting */}
      <section className="flex flex-col justify-between gap-4 border-b border-[var(--border-hairline)] pb-6 md:flex-row md:items-end">
        <div>
          <p className="text-xs text-[var(--text-muted)]">
            {settings.epithet ? `${settings.epithet} · ` : ''}ホーム
          </p>
          <h1
            className="mt-1 font-kyokasho text-3xl font-semibold tracking-tight text-[var(--text-ink)] sm:text-4xl"
            style={{ textWrap: 'balance' }}
          >
            <span className="font-sans">{settings.userName}</span> さん、今日も一文字ずつ。
          </h1>
          <p className="mt-2 text-sm text-[var(--text-muted)]">
            漢字を、感じろ。— 今日の歩みと一週間の積み重ねを確認できます。
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('practice')}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent-ai)] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-ai-hover)] whitespace-nowrap shrink-0"
        >
          学び場へ進む
          <ArrowRight className="h-4 w-4" />
        </button>
      </section>

      {/* 今日の学習状況 */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-base font-semibold text-[var(--text-ink)]">今日の学習状況</h2>
          <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
            {todayKey}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
            <div className="text-xs text-[var(--text-muted)]">書き練習の回数</div>
            <div className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[var(--text-ink)]">
              {today.practiceCount}
              <span className="ml-1 font-sans text-xs font-normal text-[var(--text-muted)]">回</span>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
            <div className="text-xs text-[var(--text-muted)]">特訓の回答数</div>
            <div className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[var(--text-ink)]">
              {today.trainingAnswered}
              <span className="ml-1 font-sans text-xs font-normal text-[var(--text-muted)]">問</span>
            </div>
            <div className="mt-1 text-[11px] text-[var(--text-muted)] tabular-nums">
              正答率 {accuracyText}（正解 {today.trainingCorrect}）
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
            <div className="text-xs text-[var(--text-muted)]">連続学習日数</div>
            <div className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[var(--accent-ai)]">
              {streakDays}
              <span className="ml-1 font-sans text-xs font-normal text-[var(--text-muted)]">日</span>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
            <div className="text-xs text-[var(--text-muted)]">手書き学習の記録</div>
            <div className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[var(--text-ink)]">
              {learnedTotal}
              <span className="ml-1 font-sans text-xs font-normal text-[var(--text-muted)]">件</span>
            </div>
            <div className="mt-1 text-[11px] text-[var(--text-muted)] tabular-nums">
              今日 +{today.learnedCount} 件
            </div>
          </div>
        </div>
      </section>

      {/* Two-column middle row: 過去一週間 + デイリークエスト */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-stretch">
        {/* 過去一週間の学習状況 */}
        <div className="flex flex-col rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 lg:col-span-7">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold text-[var(--text-ink)]">
              過去一週間の学習状況
            </h2>
            <span className="text-xs tabular-nums text-[var(--text-muted)]">
              7日間の合計 {weekTotalActions} 回
            </span>
          </div>

          <div className="mt-6 flex flex-1 items-end justify-between gap-2 sm:gap-4 h-48 border-b border-[var(--border-hairline)] pb-3">
            {weekSummary.map((day) => {
              const heightPct =
                day.totalActions > 0
                  ? Math.max(10, Math.round((day.totalActions / maxWeekActions) * 100))
                  : 0;
              return (
                <div
                  key={day.dateKey}
                  className="flex h-full flex-1 flex-col items-center justify-end gap-2"
                >
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {day.totalActions}
                  </span>
                  <div className="relative flex w-full max-w-[44px] flex-1 items-end">
                    <div
                      className={`w-full rounded-t-md transition-all ${
                        day.totalActions > 0
                          ? day.isToday
                            ? 'bg-[var(--accent-ai)]'
                            : 'bg-[var(--accent-ai)]/55'
                          : 'bg-[var(--bg-subtle)]'
                      }`}
                      style={{ height: day.totalActions > 0 ? `${heightPct}%` : '4px' }}
                      title={`${day.shortDate}（${day.weekday}）: 書き練習 ${day.practiceCount} / 特訓 ${day.trainingAnswered} / 学習記録 ${day.learnedCount}`}
                    />
                  </div>
                  <div className="text-center leading-tight">
                    <div
                      className={`font-mono text-[11px] tabular-nums ${
                        day.isToday
                          ? 'font-semibold text-[var(--accent-ai)]'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {day.shortDate}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {day.isToday ? '今日' : day.weekday}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <p className="mt-3 text-xs text-[var(--text-muted)]">
            {weekTotalActions === 0
              ? '学び場や特訓を始めると、日々の記録がここに積み上がっていきます。'
              : '棒グラフは、書き練習・特訓回答・手書き学習記録の合計回数です。'}
          </p>
        </div>

        {/* デイリークエスト */}
        <div className="flex flex-col rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 lg:col-span-5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold text-[var(--text-ink)]">
              デイリークエスト
            </h2>
            <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
              {completedQuestCount} / {quests.length} 達成
            </span>
          </div>

          <div className="mt-5 flex-1 space-y-4">
            {quests.map((quest) => {
              const pct = Math.min(100, Math.round((quest.current / quest.target) * 100));
              return (
                <button
                  key={quest.id}
                  type="button"
                  onClick={() => onNavigate(quest.targetTab)}
                  className={`block w-full rounded-lg border p-3.5 text-left transition-colors ${
                    quest.completed
                      ? 'border-[var(--accent-tokiwa)]/40 bg-[var(--accent-tokiwa-soft)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--accent-ai)]/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-medium leading-relaxed text-[var(--text-ink)]">
                      {quest.title}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 font-mono text-[11px] tabular-nums whitespace-nowrap shrink-0 ${
                        quest.completed
                          ? 'font-semibold text-[var(--accent-tokiwa)]'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {quest.completed && <CheckCircle2 className="h-3.5 w-3.5" />}
                      {quest.completed
                        ? '達成'
                        : `${Math.min(quest.current, quest.target)} / ${quest.target}`}
                    </span>
                  </div>
                  <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                    <div
                      className={`h-full rounded-full transition-all ${
                        quest.completed
                          ? 'bg-[var(--accent-tokiwa)]'
                          : 'bg-[var(--accent-ai)]'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* クイックアクセス */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-[var(--text-ink)]">クイックアクセス</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {quickActions.map((item) => (
            <button
              key={item.title}
              type="button"
              onClick={item.onClick}
              className="flex items-start gap-3.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 text-left transition-colors hover:border-[var(--accent-ai)]/50"
            >
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-ai-soft)]">
                {item.icon}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-[var(--text-ink)]">
                  {item.title}
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-muted)]">
                  {item.desc}
                </p>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};
