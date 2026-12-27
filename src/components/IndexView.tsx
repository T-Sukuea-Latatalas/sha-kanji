import React, { useMemo, useState } from 'react';
import { ArrowDownWideNarrow, ArrowUpNarrowWide } from 'lucide-react';
import { IndexSortMode, KanjiEntry, SortDirection } from '../types/kanji';
import { getUnicodeHex, sortKanjiEntries } from '../utils/kanjiLogic';

interface IndexViewProps {
  entries: KanjiEntry[];
  onPickEntry: (entry: KanjiEntry) => void;
}

const SORT_OPTIONS: Array<{ value: IndexSortMode; label: string }> = [
  { value: 'chapter', label: '章ごと' },
  { value: 'radical', label: '部首順' },
  { value: 'strokes', label: '総画順' },
  { value: 'reading', label: '読み順' },
  { value: 'fourCorner', label: '四角号碼順' },
  { value: 'unicode', label: 'Unicode順' },
];

export const IndexView: React.FC<IndexViewProps> = ({ entries, onPickEntry }) => {
  const [sortMode, setSortMode] = useState<IndexSortMode>('chapter');
  const [direction, setDirection] = useState<SortDirection>('asc');

  const sorted = useMemo(
    () => sortKanjiEntries(entries, sortMode, direction),
    [entries, sortMode, direction]
  );

  const groups = useMemo(() => {
    const map = new Map<string, KanjiEntry[]>();
    const getGroupKey = (entry: KanjiEntry): string => {
      switch (sortMode) {
        case 'chapter':
          return `第${entry.chapter}章　${entry.chapterTitle}`;
        case 'radical':
          return `部首「${entry.radical}」（${entry.radicalName}・${entry.radicalStrokes}画）`;
        case 'strokes':
          return `${entry.strokes}画`;
        case 'reading': {
          const head = entry.reading.charAt(0);
          return `「${head}」の段`;
        }
        case 'fourCorner':
          return `号碼 ${entry.fourCorner.slice(0, 2)}xx`;
        case 'unicode':
          return `符号 ${getUnicodeHex(entry.kanji).slice(0, 4)}xx`;
      }
    };

    for (const item of sorted) {
      const key = getGroupKey(item);
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }

    return Array.from(map.entries());
  }, [sorted, sortMode]);

  return (
    <div className="space-y-6">
      <section className="flex flex-col justify-between gap-4 border-b border-[var(--border-hairline)] pb-5 md:flex-row md:items-end">
        <div>
          <h1 className="font-kyokasho text-3xl font-semibold text-[var(--text-ink)]">索引</h1>
          <p className="mt-1.5 text-sm text-[var(--text-muted)]">
            章・部首・総画・五十音・四角号碼・Unicode の六種で並べ替えできます。文字を押すと学び場が開きます。
          </p>
        </div>

        <span className="text-xs tabular-nums text-[var(--text-muted)]">
          収録 {entries.length} 語
        </span>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="flex flex-wrap items-center gap-1 rounded-lg bg-[var(--bg-subtle)] p-1"
          role="tablist"
          aria-label="索引の並び順"
        >
          {SORT_OPTIONS.map((opt) => {
            const active = sortMode === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSortMode(opt.value)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[var(--bg-surface)] text-[var(--accent-ai)] shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-ink)]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)] whitespace-nowrap"
        >
          {direction === 'asc' ? (
            <ArrowUpNarrowWide className="h-4 w-4 text-[var(--accent-ai)]" />
          ) : (
            <ArrowDownWideNarrow className="h-4 w-4 text-[var(--accent-ai)]" />
          )}
          {direction === 'asc' ? '昇順' : '降順'}
        </button>
      </div>

      <div className="space-y-8">
        {groups.map(([groupLabel, items]) => (
          <section key={groupLabel} className="space-y-3">
            <div className="flex items-baseline justify-between border-b border-[var(--border-hairline)] pb-2">
              <h2 className="font-kyokasho text-sm font-semibold text-[var(--text-ink)]">
                {groupLabel}
              </h2>
              <span className="text-xs tabular-nums text-[var(--text-muted)]">
                {items.length} 語
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onPickEntry(entry)}
                  className="flex items-center gap-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 text-left transition-colors hover:border-[var(--accent-ai)]/50"
                >
                  <span className="font-kyokasho text-4xl font-semibold leading-none text-[var(--text-ink)] w-12 text-center shrink-0">
                    {entry.kanji}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="font-kyokasho text-base font-semibold text-[var(--text-ink)] truncate">
                        {entry.word}
                      </span>
                      <span className="text-xs text-[var(--text-muted)] truncate">
                        {entry.reading}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                      <span>部首 {entry.radical}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{entry.strokes}画</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{entry.fourCorner}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {getUnicodeHex(entry.kanji)}
                      </span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
};
