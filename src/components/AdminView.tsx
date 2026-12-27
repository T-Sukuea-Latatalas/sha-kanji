import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  BarChart3,
  BookOpen,
  Database,
  Download,
  Lock,
  RefreshCw,
  Shield,
  Trash2,
} from 'lucide-react';
import { KanjiEntry, LearnedSample } from '../types/kanji';
import { GlobalVocabSourceConfig } from '../utils/firestoreSync';
import { expandEntriesForIndex } from '../utils/indexExpansion';
import {
  ADMIN_SESSION_TIMEOUT_MS,
  AdminAuditEntry,
  appendAdminAuditLog,
  isValidPasscode,
  isValidTapPattern,
  loadAdminAuditLog,
  saveAdminSecurityConfig,
} from '../utils/adminAuth';
import { VocabManagerView } from './VocabManagerView';

interface AdminViewProps {
  entries: KanjiEntry[];
  onEntriesChange: (next: KanjiEntry[]) => void;
  onResetBuiltin: () => void;
  learnedSamples: LearnedSample[];
  onClearLearnedSamples: () => void;
  user: User | null;
  accessToken: string | null;
  isSigningIn: boolean;
  authNotice: string | null;
  globalVocabSource: GlobalVocabSourceConfig | null;
  onPublishGlobalVocab: (params: {
    spreadsheetId: string;
    title: string;
    sheetTab: string;
    entries: KanjiEntry[];
  }) => Promise<void>;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onTokenExpired: () => void;
  onLockAdmin: () => void;
}

type AdminSection = 'vocab' | 'overview' | 'maintenance' | 'security';

const SEAL_LABELS = ['壱', '弐', '参', '肆', '伍', '陸', '漆', '捌', '玖'];

function countJsonCacheKeys(key: string): number {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? Object.keys(parsed).length : 0;
  } catch {
    return 0;
  }
}

export const AdminView: React.FC<AdminViewProps> = ({
  entries,
  onEntriesChange,
  onResetBuiltin,
  learnedSamples,
  onClearLearnedSamples,
  user,
  accessToken,
  isSigningIn,
  authNotice,
  globalVocabSource,
  onPublishGlobalVocab,
  onSignIn,
  onSignOut,
  onTokenExpired,
  onLockAdmin,
}) => {
  const [section, setSection] = useState<AdminSection>('vocab');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [cacheVersion, setCacheVersion] = useState(0);
  const [auditLogs, setAuditLogs] = useState<AdminAuditEntry[]>(() => loadAdminAuditLog());

  // Security update state
  const [newPattern, setNewPattern] = useState<number[]>([]);
  const [newPasscode, setNewPasscode] = useState('');
  const [newPasscodeConfirm, setNewPasscodeConfirm] = useState('');
  const [secBusy, setSecBusy] = useState(false);

  const overview = useMemo(() => {
    const expanded = expandEntriesForIndex(entries);
    const charSet = new Set<string>();
    const chapterMap = new Map<number, { chapter: number; title: string; count: number }>();

    for (const item of expanded) {
      item.allChars.forEach((c) => charSet.add(c));
    }
    for (const e of entries) {
      const cur = chapterMap.get(e.chapter) ?? {
        chapter: e.chapter,
        title: e.chapterTitle || `第${e.chapter}章`,
        count: 0,
      };
      cur.count += 1;
      chapterMap.set(e.chapter, cur);
    }

    const chapters = Array.from(chapterMap.values()).sort((a, b) => a.chapter - b.chapter);
    const maxCount = Math.max(1, ...chapters.map((c) => c.count));

    return {
      rawCount: entries.length,
      expandedCount: expanded.length,
      uniqueChars: charSet.size,
      chapters,
      maxCount,
      readingCacheCount: countJsonCacheKeys('sha_word_katakana_cache_v1'),
      charMetaCacheCount: countJsonCacheKeys('sha_char_meta_cache_v1'),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, cacheVersion]);

  const recordNotice = (msg: string) => {
    setStatusMsg(msg);
    setAuditLogs(appendAdminAuditLog(msg, user?.email ?? ''));
  };

  const handleClearReadingCache = () => {
    window.localStorage.removeItem('sha_word_katakana_cache_v1');
    setCacheVersion((v) => v + 1);
    recordNotice('自動読みキャッシュを消去しました。');
  };

  const handleClearCharMetaCache = () => {
    window.localStorage.removeItem('sha_char_meta_cache_v1');
    setCacheVersion((v) => v + 1);
    recordNotice('部首・画数・四角号碼キャッシュを消去しました。');
  };

  const handleExportJson = () => {
    const payload = JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        entries,
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sha-vocab-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    recordNotice('語彙データのJSONバックアップを書き出しました。');
  };

  const handleRotateCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!isValidTapPattern(newPattern)) {
      setStatusMsg('新しい九宮タップ鍵を4マス以上選択してください。');
      return;
    }
    const check = isValidPasscode(newPasscode);
    if (!check.valid) {
      setStatusMsg(check.error ?? 'パスフレーズが不正です。');
      return;
    }
    if (newPasscode !== newPasscodeConfirm) {
      setStatusMsg('確認用パスフレーズが一致しません。');
      return;
    }
    setSecBusy(true);
    try {
      await saveAdminSecurityConfig({
        uid: user.uid,
        patternCells: newPattern,
        passcode: newPasscode,
      });
      setNewPattern([]);
      setNewPasscode('');
      setNewPasscodeConfirm('');
      recordNotice('九宮タップ鍵とパスフレーズを更新しました。');
    } finally {
      setSecBusy(false);
    }
  };

  const tabs: Array<{ id: AdminSection; label: string; icon: typeof BookOpen }> = [
    { id: 'vocab', label: '語彙管理', icon: BookOpen },
    { id: 'overview', label: '全体概要', icon: BarChart3 },
    { id: 'maintenance', label: '保守・データ', icon: Database },
    { id: 'security', label: '認証・記録', icon: Shield },
  ];

  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-hairline)] pb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--accent-ai)]">
            <Shield className="h-3.5 w-3.5" />
            <span>管理者モード（{Math.round(ADMIN_SESSION_TIMEOUT_MS / 60000)}分無操作で自動施錠）</span>
          </div>
          <h1 className="mt-1 font-kyokasho text-3xl font-semibold text-[var(--text-ink)]">
            管理画面
          </h1>
        </div>

        <button
          type="button"
          onClick={onLockAdmin}
          className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-2 text-sm font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--accent-shu)] hover:text-[var(--accent-shu)]"
        >
          <Lock className="h-4 w-4" />
          ロックして終了
        </button>
      </section>

      {/* Admin Sub-Navigation */}
      <div
        className="flex flex-wrap items-center gap-1 rounded-lg bg-[var(--bg-subtle)] p-1"
        role="tablist"
        aria-label="管理項目"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setSection(tab.id);
                setStatusMsg(null);
              }}
              className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[var(--bg-surface)] text-[var(--accent-ai)] shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-ink)]'
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-[var(--accent-ai)]/30 bg-[var(--accent-ai-soft)] px-4 py-2.5 text-xs font-medium text-[var(--accent-ai)]">
          {statusMsg}
        </div>
      )}

      {section === 'vocab' && (
        <VocabManagerView
          entries={entries}
          onEntriesChange={onEntriesChange}
          onResetBuiltin={onResetBuiltin}
          learnedSamples={learnedSamples}
          onClearLearnedSamples={onClearLearnedSamples}
          user={user}
          accessToken={accessToken}
          isSigningIn={isSigningIn}
          authNotice={authNotice}
          globalVocabSource={globalVocabSource}
          onPublishGlobalVocab={onPublishGlobalVocab}
          onSignIn={onSignIn}
          onSignOut={onSignOut}
          onTokenExpired={onTokenExpired}
        />
      )}

      {section === 'overview' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: '登録行数', value: overview.rawCount, unit: '行' },
              { label: '索引カード数', value: overview.expandedCount, unit: '枚' },
              { label: '収録漢字種', value: overview.uniqueChars, unit: '字' },
              { label: '手書き記憶', value: learnedSamples.length, unit: '件' },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4"
              >
                <div className="text-xs text-[var(--text-muted)]">{kpi.label}</div>
                <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[var(--text-ink)]">
                  {kpi.value}
                  <span className="ml-1 font-sans text-xs font-normal text-[var(--text-muted)]">
                    {kpi.unit}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-4">
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">章別の登録件数</h2>
            <div className="space-y-2.5">
              {overview.chapters.map((ch) => (
                <div key={ch.chapter} className="grid grid-cols-[120px_1fr_52px] items-center gap-3 text-xs">
                  <span className="truncate font-medium text-[var(--text-ink)]">
                    {ch.title !== `第${ch.chapter}章`
                      ? `第${ch.chapter}章 ${ch.title}`
                      : `第${ch.chapter}章`}
                  </span>
                  <div className="h-2.5 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                    <div
                      className="h-full rounded-full bg-[var(--accent-ai)]"
                      style={{ width: `${(ch.count / overview.maxCount) * 100}%` }}
                    />
                  </div>
                  <span className="text-right font-mono tabular-nums text-[var(--text-muted)]">
                    {ch.count} 行
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-2 text-xs text-[var(--text-muted)]">
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">共有元スプレッドシート</h2>
            {globalVocabSource ? (
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                <div>タイトル：{globalVocabSource.title}</div>
                <div>シートタブ：{globalVocabSource.sheetTab}</div>
                <div className="font-mono">ID：{globalVocabSource.spreadsheetId}</div>
                <div>件数：{globalVocabSource.entryCount} 件</div>
              </div>
            ) : (
              <div>現在、クラウド共有シートは未設定です（内蔵データまたは端末キャッシュを使用中）。</div>
            )}
          </section>
        </div>
      )}

      {section === 'maintenance' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">自動検出キャッシュ</h2>
            <p className="text-xs text-[var(--text-muted)]">
              辞書取得結果を消去して再取得させたい場合に使用します。
            </p>
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={handleClearReadingCache}
                className="flex w-full items-center justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs font-medium text-[var(--text-ink)] hover:border-[var(--accent-ai)]"
              >
                <span className="inline-flex items-center gap-2">
                  <RefreshCw className="h-3.5 w-3.5" />
                  自動読みキャッシュを消去
                </span>
                <span className="font-mono tabular-nums text-[var(--text-muted)]">
                  {overview.readingCacheCount} 件
                </span>
              </button>
              <button
                type="button"
                onClick={handleClearCharMetaCache}
                className="flex w-full items-center justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs font-medium text-[var(--text-ink)] hover:border-[var(--accent-ai)]"
              >
                <span className="inline-flex items-center gap-2">
                  <RefreshCw className="h-3.5 w-3.5" />
                  部首・画数・四角号碼キャッシュを消去
                </span>
                <span className="font-mono tabular-nums text-[var(--text-muted)]">
                  {overview.charMetaCacheCount} 件
                </span>
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">バックアップと初期化</h2>
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={handleExportJson}
                className="flex w-full items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs font-medium text-[var(--text-ink)] hover:border-[var(--accent-ai)]"
              >
                <Download className="h-3.5 w-3.5 text-[var(--accent-ai)]" />
                現在の語彙を JSON で書き出す
              </button>
              <button
                type="button"
                onClick={() => {
                  onClearLearnedSamples();
                  recordNotice('手書き学習サンプルを初期化しました。');
                }}
                className="flex w-full items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs font-medium text-[var(--accent-shu)] hover:border-[var(--accent-shu)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                手書き学習サンプルを消去
              </button>
              <button
                type="button"
                onClick={() => {
                  onResetBuiltin();
                  recordNotice('語彙一覧を既定の内蔵データへ戻しました。');
                }}
                className="flex w-full items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs font-medium text-[var(--text-ink)] hover:border-[var(--accent-shu)] hover:text-[var(--accent-shu)]"
              >
                <RotateCcwIcon />
                内蔵の初期語彙一覧に戻す
              </button>
            </div>
          </div>
        </div>
      )}

      {section === 'security' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <form
            onSubmit={(e) => void handleRotateCredentials(e)}
            className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-4"
          >
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">
              九宮タップ鍵・パスフレーズの変更
            </h2>

            <div className="grid max-w-[230px] grid-cols-3 gap-2">
              {SEAL_LABELS.map((label, idx) => {
                const hitOrder = newPattern
                  .map((v, p) => (v === idx ? p + 1 : null))
                  .filter((v): v is number => v !== null);
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() =>
                      newPattern.length < 9 && setNewPattern((prev) => [...prev, idx])
                    }
                    className={`relative flex h-12 items-center justify-center rounded-lg border font-kyokasho text-lg ${
                      hitOrder.length > 0
                        ? 'border-[var(--accent-ai)] bg-[var(--accent-ai-soft)] text-[var(--accent-ai)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-ink)]'
                    }`}
                  >
                    {label}
                    {hitOrder.length > 0 && (
                      <span className="absolute right-1 top-0.5 font-mono text-[9px]">
                        {hitOrder.join(',')}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-3 text-xs text-[var(--text-muted)]">
              <span>選択：{newPattern.length} 点</span>
              <button
                type="button"
                onClick={() => setNewPattern([])}
                className="text-[var(--accent-ai)] hover:underline"
              >
                クリア
              </button>
            </div>

            <div className="space-y-2.5">
              <input
                type="password"
                autoComplete="new-password"
                value={newPasscode}
                onChange={(e) => setNewPasscode(e.target.value)}
                placeholder="新しいパスフレーズ（6文字以上）"
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-ink)]"
              />
              <input
                type="password"
                autoComplete="new-password"
                value={newPasscodeConfirm}
                onChange={(e) => setNewPasscodeConfirm(e.target.value)}
                placeholder="確認のため再入力"
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-ink)]"
              />
            </div>

            <button
              type="submit"
              disabled={secBusy}
              className="rounded-lg bg-[var(--accent-ai)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--accent-ai-hover)] disabled:opacity-40"
            >
              認証情報を更新する
            </button>
          </form>

          <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">操作履歴</h2>
            {auditLogs.length > 0 ? (
              <ul className="max-h-72 space-y-2 overflow-y-auto pr-1 text-xs">
                {auditLogs.map((log, i) => (
                  <li
                    key={`${log.at}-${i}`}
                    className="flex flex-col gap-0.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2"
                  >
                    <span className="font-medium text-[var(--text-ink)]">{log.action}</span>
                    <span className="font-mono text-[10px] text-[var(--text-muted)]">
                      {new Date(log.at).toLocaleString('ja-JP')}
                      {log.email ? ` · ${log.email}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="text-xs text-[var(--text-muted)]">履歴はまだありません。</div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};

const RotateCcwIcon: React.FC = () => <RefreshCw className="h-3.5 w-3.5" />;
