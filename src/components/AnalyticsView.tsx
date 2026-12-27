import React, { useMemo, useState } from 'react';
import { Award, Flame, PenTool, Target } from 'lucide-react';
import { DailyStudyRecord, KanjiEntry, LearnedSample } from '../types/kanji';
import {
  computeStudyTotals,
  getRecentDaysSummary,
  getStudyStreakDays,
} from '../utils/studyStats';
import { splitVocabWords, splitWordChars } from '../utils/kanjiLogic';

interface AnalyticsViewProps {
  entries: KanjiEntry[];
  studyLogs: Record<string, DailyStudyRecord>;
  learnedSamples: LearnedSample[];
  onPickEntry: (entry: KanjiEntry) => void;
}

type RangeDays = 7 | 14 | 30;

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  entries,
  studyLogs,
  learnedSamples,
  onPickEntry,
}) => {
  const [rangeDays, setRangeDays] = useState<RangeDays>(14);

  const totals = useMemo(() => computeStudyTotals(studyLogs), [studyLogs]);
  const streak = useMemo(() => getStudyStreakDays(studyLogs), [studyLogs]);
  const daysSeries = useMemo(
    () => getRecentDaysSummary(studyLogs, rangeDays),
    [studyLogs, rangeDays]
  );

  const maxDayActions = useMemo(
    () => Math.max(1, ...daysSeries.map((d) => d.totalActions)),
    [daysSeries]
  );

  const rangeTotals = useMemo(() => {
    let practice = 0;
    let training = 0;
    let correct = 0;
    let learned = 0;
    for (const d of daysSeries) {
      practice += d.practiceCount;
      training += d.trainingAnswered;
      correct += d.trainingCorrect;
      learned += d.learnedCount;
    }
    return {
      practice,
      training,
      correct,
      learned,
      total: practice + training + learned,
      accuracy: training > 0 ? Math.round((correct / training) * 100) : null,
    };
  }, [daysSeries]);

  const learnedCharCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of learnedSamples) {
      map.set(s.kanji, (map.get(s.kanji) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [learnedSamples]);

  const learnedCharSet = useMemo(
    () => new Set(learnedCharCounts.map(([ch]) => ch)),
    [learnedCharCounts]
  );

  const chapterProgress = useMemo(() => {
    const chapterMap = new Map<
      number,
      { chapter: number; title: string; chars: Set<string>; entriesCount: number }
    >();
    for (const entry of entries) {
      const existing = chapterMap.get(entry.chapter) ?? {
        chapter: entry.chapter,
        title: entry.chapterTitle || `第${entry.chapter}章`,
        chars: new Set<string>(),
        entriesCount: 0,
      };
      existing.entriesCount += 1;
      for (const w of splitVocabWords(entry.word)) {
        for (const ch of splitWordChars(w)) {
          existing.chars.add(ch);
        }
      }
      chapterMap.set(entry.chapter, existing);
    }
    return Array.from(chapterMap.values())
      .sort((a, b) => a.chapter - b.chapter)
      .map((c) => {
        const totalChars = c.chars.size;
        let doneChars = 0;
        c.chars.forEach((ch) => {
          if (learnedCharSet.has(ch)) doneChars += 1;
        });
        return {
          chapter: c.chapter,
          title: c.title,
          entriesCount: c.entriesCount,
          totalChars,
          doneChars,
          percent: totalChars > 0 ? Math.round((doneChars / totalChars) * 100) : 0,
        };
      });
  }, [entries, learnedCharSet]);

  const handleOpenChar = (ch: string) => {
    const matched = entries.find((e) => e.word.includes(ch));
    if (matched) onPickEntry(matched);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col justify-between gap-4 border-b border-[var(--border-hairline)] pb-5 sm:flex-row sm:items-end">
        <h1 className="font-kyokasho text-3xl font-semibold text-[var(--text-ink)]">軌跡</h1>

        <div
          className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-subtle)] p-1 self-start sm:self-auto"
          role="tablist"
          aria-label="集計期間"
        >
          {([7, 14, 30] as RangeDays[]).map((d) => {
            const active = rangeDays === d;
            return (
              <button
                key={d}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setRangeDays(d)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[var(--bg-surface)] text-[var(--accent-ai)] shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-ink)]'
                }`}
              >
                {d}日
              </button>
            );
          })}
        </div>
      </section>

      {/* KPI Summary Cards */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <Flame className="h-4 w-4 text-[var(--accent-shu)]" />
            <span>連続日数</span>
          </div>
          <div className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[var(--text-ink)]">
            {streak}
            <span className="ml-1 font-sans text-xs font-normal text-[var(--text-muted)]">日</span>
          </div>
          <div className="mt-1 text-[11px] tabular-nums text-[var(--text-muted)]">
            累計学習 {totals.activeDays} 日
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <PenTool className="h-4 w-4 text-[var(--accent-ai)]" />
            <span>学び場練習</span>
          </div>
          <div className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[var(--text-ink)]">
            {totals.totalPractice}
            <span className="ml-1 font-sans text-xs font-normal text-[var(--text-muted)]">回</span>
          </div>
          <div className="mt-1 text-[11px] tabular-nums text-[var(--text-muted)]">
            直近{rangeDays}日 {rangeTotals.practice} 回
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <Target className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span>特訓正答率</span>
          </div>
          <div className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[var(--text-ink)]">
            {totals.accuracyPercent !== null ? (
              <>
                {totals.accuracyPercent}
                <span className="ml-0.5 text-base font-normal text-[var(--text-muted)]">%</span>
              </>
            ) : (
              '—'
            )}
          </div>
          <div className="mt-1 text-[11px] tabular-nums text-[var(--text-muted)]">
            {totals.totalTrainingCorrect} / {totals.totalTrainingAnswered} 問正解
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <Award className="h-4 w-4 text-[var(--accent-ai)]" />
            <span>記憶済み文字</span>
          </div>
          <div className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[var(--text-ink)]">
            {learnedCharCounts.length}
            <span className="ml-1 font-sans text-xs font-normal text-[var(--text-muted)]">字</span>
          </div>
          <div className="mt-1 text-[11px] tabular-nums text-[var(--text-muted)]">
            手書き記録 {learnedSamples.length} 件
          </div>
        </div>
      </section>

      {/* Activity Stacked Bar Chart */}
      <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--text-ink)]">
            日別の積み重ね（直近{rangeDays}日）
          </h2>
          <div className="flex flex-wrap items-center gap-4 text-[11px] text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-[var(--accent-ai)]" />
              学び場
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-emerald-600/85 dark:bg-emerald-400/85" />
              特訓
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-[var(--accent-shu)]" />
              記憶
            </span>
          </div>
        </div>

        <div className="overflow-x-auto pb-1">
          <div
            className={`grid items-end gap-1.5 pt-4 ${
              rangeDays === 30 ? 'min-w-[600px]' : ''
            }`}
            style={{ gridTemplateColumns: `repeat(${daysSeries.length}, minmax(0, 1fr))` }}
          >
            {daysSeries.map((day) => {
              const practicePct = (day.practiceCount / maxDayActions) * 100;
              const trainingPct = (day.trainingAnswered / maxDayActions) * 100;
              const learnedPct = (day.learnedCount / maxDayActions) * 100;
              const labelEvery = rangeDays === 30 ? 5 : rangeDays === 14 ? 2 : 1;
              const showLabel =
                day.isToday ||
                daysSeries.indexOf(day) % labelEvery === 0 ||
                daysSeries.indexOf(day) === daysSeries.length - 1;

              return (
                <div
                  key={day.dateKey}
                  className="flex flex-col items-center gap-1.5"
                  title={`${day.shortDate}（${day.weekday}）：学び場${day.practiceCount} / 特訓${day.trainingAnswered}（正解${day.trainingCorrect}） / 記憶${day.learnedCount}`}
                >
                  <span className="h-3.5 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                    {day.totalActions > 0 ? day.totalActions : ''}
                  </span>
                  <div className="flex h-36 w-full max-w-[34px] flex-col justify-end overflow-hidden rounded-md bg-[var(--bg-canvas)]">
                    {day.learnedCount > 0 && (
                      <div
                        className="w-full bg-[var(--accent-shu)] transition-all duration-300"
                        style={{ height: `${Math.max(4, learnedPct)}%` }}
                      />
                    )}
                    {day.trainingAnswered > 0 && (
                      <div
                        className="w-full bg-emerald-600/85 dark:bg-emerald-400/85 transition-all duration-300"
                        style={{ height: `${Math.max(4, trainingPct)}%` }}
                      />
                    )}
                    {day.practiceCount > 0 && (
                      <div
                        className="w-full bg-[var(--accent-ai)] transition-all duration-300"
                        style={{ height: `${Math.max(4, practicePct)}%` }}
                      />
                    )}
                  </div>
                  <span
                    className={`h-4 whitespace-nowrap text-[10px] tabular-nums ${
                      day.isToday
                        ? 'font-semibold text-[var(--accent-ai)]'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {showLabel ? (day.isToday ? '今日' : day.shortDate) : ''}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Bottom 2-column Breakdown */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Chapter Mastery */}
        <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-4">
          <h2 className="text-sm font-semibold text-[var(--text-ink)]">章ごとの習熟度</h2>
          <div className="space-y-3">
            {chapterProgress.map((ch) => (
              <div key={ch.chapter} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="font-medium text-[var(--text-ink)] truncate">
                    {ch.title !== `第${ch.chapter}章`
                      ? `第${ch.chapter}章　${ch.title}`
                      : `第${ch.chapter}章`}
                  </span>
                  <span className="shrink-0 font-mono tabular-nums text-[var(--text-muted)]">
                    {ch.doneChars} / {ch.totalChars} 字（{ch.percent}%）
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                  <div
                    className="h-full rounded-full bg-[var(--accent-ai)] transition-all duration-300"
                    style={{ width: `${ch.percent}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Learned Characters Grid */}
        <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-4">
          <div className="flex items-baseline justify-between">
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">手書き記憶した文字</h2>
            <span className="text-xs tabular-nums text-[var(--text-muted)]">
              {learnedCharCounts.length} 字
            </span>
          </div>

          {learnedCharCounts.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {learnedCharCounts.slice(0, 24).map(([ch, count]) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => handleOpenChar(ch)}
                  title={`「${ch}」を学び場で開く`}
                  className="inline-flex items-baseline gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 transition-colors hover:border-[var(--accent-ai)]"
                >
                  <span className="font-kyokasho text-lg text-[var(--text-ink)]">{ch}</span>
                  <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                    ×{count}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-8 text-center text-xs text-[var(--text-muted)]">
              まだ手書き記憶した文字はありません
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
