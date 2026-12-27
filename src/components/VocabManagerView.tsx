import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Download,
  ExternalLink,
  FilePlus2,
  FolderOpen,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  ScanSearch,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { KanjiEntry, LearnedSample, PendingSheetAction, SheetMetadata } from '../types/kanji';
import {
  csvToEntries,
  entriesToCsv,
  extractBracketedWordsFromExample,
  extractSpreadsheetId,
  hiraganaToKatakana,
  splitVocabWords,
  stripBracketMarkers,
} from '../utils/kanjiLogic';
import { detectFourCornerForKanji } from '../utils/fourCornerDetector';
import {
  appendSheetEntry,
  createVocabularySpreadsheet,
  fetchSpreadsheetMetadata,
  overwriteSheetEntries,
  readSheetEntries,
  SheetsApiError,
} from '../utils/googleSheetsApi';
import { isAdminUser } from '../utils/firebaseAuth';
import { GlobalVocabSourceConfig } from '../utils/firestoreSync';
import { GoogleSignInButton } from './GoogleSignInButton';
import { ConfirmDialog } from './ConfirmDialog';

interface VocabManagerViewProps {
  entries: KanjiEntry[];
  onEntriesChange: (next: KanjiEntry[], label: string) => void;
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
  onSignIn: () => void;
  onSignOut: () => void;
  onTokenExpired: () => void;
}

export const VocabManagerView: React.FC<VocabManagerViewProps> = ({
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
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const autoLoadedRef = useRef<string | null>(null);
  const [sheetUrlInput, setSheetUrlInput] = useState(
    () =>
      globalVocabSource?.spreadsheetId
        ? `https://docs.google.com/spreadsheets/d/${globalVocabSource.spreadsheetId}/edit`
        : ''
  );
  const [newSheetTitle, setNewSheetTitle] = useState('写。 語彙一覧');
  const [sheetMeta, setSheetMeta] = useState<SheetMetadata | null>(null);
  const [selectedTab, setSelectedTab] = useState('');
  const [liveSheetRows, setLiveSheetRows] = useState<KanjiEntry[]>([]);
  const [sheetBusy, setSheetBusy] = useState(false);
  const [sheetMessage, setSheetMessage] = useState<string | null>(null);
  const [sheetError, setSheetError] = useState<string | null>(null);

  const [pendingAction, setPendingAction] = useState<PendingSheetAction | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [newChapter, setNewChapter] = useState('1');
  const [newChapterTitle] = useState('自然と思索');
  const [newWord, setNewWord] = useState('');
  const [newReading, setNewReading] = useState('');
  const [newMeaning, setNewMeaning] = useState('');
  const [newExample, setNewExample] = useState('');
  const [newRadical, setNewRadical] = useState('');
  const [newStrokes, setNewStrokes] = useState('');
  const [newFourCorner, setNewFourCorner] = useState('');
  const [detectingFc, setDetectingFc] = useState(false);
  const [localMessage, setLocalMessage] = useState<string | null>(null);

  const isAdmin = isAdminUser(user);

  // Sync URL field if globalVocabSource loads after mount
  useEffect(() => {
    if (globalVocabSource?.spreadsheetId && !sheetUrlInput) {
      setSheetUrlInput(
        `https://docs.google.com/spreadsheets/d/${globalVocabSource.spreadsheetId}/edit`
      );
    }
  }, [globalVocabSource?.spreadsheetId, sheetUrlInput]);

  // Automatically fetch latest rows from the globally registered Google Sheet once admin connects
  useEffect(() => {
    if (!isAdmin || !accessToken || !globalVocabSource?.spreadsheetId) return;
    const key = `${globalVocabSource.spreadsheetId}:${globalVocabSource.sheetTab}`;
    if (autoLoadedRef.current === key) return;
    autoLoadedRef.current = key;

    let active = true;
    setSheetBusy(true);
    setSheetError(null);
    setSheetMessage(null);

    (async () => {
      try {
        const meta = await fetchSpreadsheetMetadata(
          globalVocabSource.spreadsheetId,
          accessToken
        );
        if (!active) return;
        setSheetMeta(meta);
        const preferredTab = meta.sheets.some((s) => s.title === globalVocabSource.sheetTab)
          ? globalVocabSource.sheetTab
          : meta.sheets[0]?.title ?? '';
        setSelectedTab(preferredTab);

        if (preferredTab) {
          const res = await readSheetEntries(meta.spreadsheetId, preferredTab, accessToken);
          if (!active) return;
          setLiveSheetRows(res.entries);
          if (res.entries.length > 0) {
            onEntriesChange(res.entries, `共通表（${meta.title}）`);
            await onPublishGlobalVocab({
              spreadsheetId: meta.spreadsheetId,
              title: meta.title,
              sheetTab: preferredTab,
              entries: res.entries,
            });
            setSheetMessage(
              `全員共通の表「${meta.title}」（${preferredTab}）から最新の ${res.entries.length} 件を自動で読み込み、全端末へ共有しました。`
            );
          } else {
            setSheetMessage(`「${meta.title}」（${preferredTab}）に有効な語彙行がまだありません。`);
          }
        }
      } catch (err) {
        if (!active) return;
        if (err instanceof SheetsApiError) {
          setSheetError(err.message);
          if (err.status === 401 || err.status === 403) {
            onTokenExpired();
          }
        } else if (err instanceof Error) {
          setSheetError(err.message);
        }
      } finally {
        if (active) setSheetBusy(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [isAdmin, accessToken, globalVocabSource?.spreadsheetId, globalVocabSource?.sheetTab]);

  // Strict Admin Gate: signed out
  if (!user) {
    return (
      <div className="space-y-6">
        <section className="border-b border-[var(--border-hairline)] pb-5">
          <h1 className="font-kyokasho text-3xl font-semibold text-[var(--text-ink)]">
            語彙管理
          </h1>
        </section>

        <section className="mx-auto max-w-lg rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent-ai-soft)] text-[var(--accent-ai)]">
            <Lock className="h-5 w-5" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-[var(--text-ink)]">
            管理者確認が必要です
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-[var(--text-muted)]">
            管理者アカウントで接続してください。
          </p>
          {authNotice && (
            <p className="mt-4 rounded-lg border border-[var(--accent-shu)]/40 bg-[var(--accent-shu-soft)] px-3.5 py-2.5 text-xs text-[var(--accent-shu)]">
              {authNotice}
            </p>
          )}
          <div className="mt-6 flex justify-center">
            <GoogleSignInButton
              onClick={onSignIn}
              disabled={isSigningIn}
              label="管理者アカウントで接続"
            />
          </div>
        </section>
      </div>
    );
  }

  // Strict Admin Gate: signed in as non-admin account
  if (!isAdmin) {
    return (
      <div className="space-y-6">
        <section className="border-b border-[var(--border-hairline)] pb-5">
          <h1 className="font-kyokasho text-3xl font-semibold text-[var(--text-ink)]">
            語彙管理
          </h1>
        </section>

        <section className="mx-auto max-w-lg rounded-xl border border-[var(--accent-shu)]/40 bg-[var(--bg-surface)] p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent-shu-soft)] text-[var(--accent-shu)]">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-[var(--text-ink)]">
            この画面を開く権限がありません
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-[var(--text-muted)]">
            現在の接続先（{user.email ?? '不明なアカウント'}）は管理者として登録されていません。管理者アカウントで入り直してください。
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-medium text-[var(--text-ink)] hover:bg-[var(--bg-subtle)] whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              ログアウト
            </button>
            <button
              type="button"
              onClick={onSignIn}
              className="rounded-lg bg-[var(--accent-ai)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--accent-ai-hover)] whitespace-nowrap"
            >
              管理者アカウントで接続
            </button>
          </div>
        </section>
      </div>
    );
  }

  // Verified Admin awaiting elevated Google Sheets scope token (kept strictly in memory)
  if (!accessToken) {
    return (
      <div className="space-y-6">
        <section className="border-b border-[var(--border-hairline)] pb-5">
          <h1 className="font-kyokasho text-3xl font-semibold text-[var(--text-ink)]">
            語彙管理（管理者専用）
          </h1>
          <p className="mt-1.5 text-sm text-[var(--text-muted)]">
            管理者確認済み：{user.email}
          </p>
        </section>

        <section className="mx-auto max-w-lg rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent-ai-soft)] text-[var(--accent-ai)]">
            <Lock className="h-5 w-5" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-[var(--text-ink)]">
            Google スプレッドシート連携の許可
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-[var(--text-muted)]">
            スプレッドシートへの接続を許可してください。
          </p>
          {authNotice && (
            <p className="mt-4 rounded-lg border border-[var(--accent-shu)]/40 bg-[var(--accent-shu-soft)] px-3.5 py-2.5 text-xs text-[var(--accent-shu)]">
              {authNotice}
            </p>
          )}
          <div className="mt-6 flex justify-center">
            <GoogleSignInButton
              onClick={onSignIn}
              disabled={isSigningIn}
              label="スプレッドシートに接続"
            />
          </div>
        </section>
      </div>
    );
  }

  // Verified Admin Area
  const handleSheetErr = (err: unknown) => {
    if (err instanceof SheetsApiError) {
      setSheetError(err.message);
      if (err.status === 401 || err.status === 403) {
        onTokenExpired();
      }
    } else if (err instanceof Error) {
      setSheetError(err.message);
    } else {
      setSheetError('Google スプレッドシートの操作に失敗しました。');
    }
  };

  const handleLoadSpreadsheet = async (overrideId?: string) => {
    const id = overrideId ?? extractSpreadsheetId(sheetUrlInput);
    if (!id) {
      setSheetError('正しい Google スプレッドシートのURLまたは識別子を入力してください。');
      return;
    }

    setSheetBusy(true);
    setSheetError(null);
    setSheetMessage(null);
    try {
      const meta = await fetchSpreadsheetMetadata(id, accessToken);
      setSheetMeta(meta);
      const firstTab = meta.sheets[0]?.title ?? '';
      setSelectedTab(firstTab);
      if (firstTab) {
        const res = await readSheetEntries(meta.spreadsheetId, firstTab, accessToken);
        setLiveSheetRows(res.entries);
        autoLoadedRef.current = `${meta.spreadsheetId}:${firstTab}`;
        if (res.entries.length > 0) {
          onEntriesChange(res.entries, `共通表（${meta.title}）`);
          await onPublishGlobalVocab({
            spreadsheetId: meta.spreadsheetId,
            title: meta.title,
            sheetTab: firstTab,
            entries: res.entries,
          });
          setSheetMessage(
            `「${meta.title}」（${firstTab}）から ${res.entries.length} 件を読み込み、全員共通の最新表として登録しました。`
          );
        } else {
          setSheetMessage(`「${meta.title}」（${firstTab}）に有効な語彙行がありません。`);
        }
      } else {
        setLiveSheetRows([]);
      }
    } catch (err) {
      handleSheetErr(err);
    } finally {
      setSheetBusy(false);
    }
  };

  const handleChangeTab = async (tabTitle: string) => {
    if (!sheetMeta) return;
    setSelectedTab(tabTitle);
    setSheetBusy(true);
    setSheetError(null);
    setSheetMessage(null);
    try {
      const res = await readSheetEntries(sheetMeta.spreadsheetId, tabTitle, accessToken);
      setLiveSheetRows(res.entries);
      autoLoadedRef.current = `${sheetMeta.spreadsheetId}:${tabTitle}`;
      if (res.entries.length > 0) {
        onEntriesChange(res.entries, `共通表（${sheetMeta.title}）`);
        await onPublishGlobalVocab({
          spreadsheetId: sheetMeta.spreadsheetId,
          title: sheetMeta.title,
          sheetTab: tabTitle,
          entries: res.entries,
        });
        setSheetMessage(
          `「${tabTitle}」から最新の ${res.entries.length} 件を読み込み、全員へ共有しました。`
        );
      } else {
        setSheetMessage(`「${tabTitle}」には有効な語彙行がまだありません。`);
      }
    } catch (err) {
      handleSheetErr(err);
    } finally {
      setSheetBusy(false);
    }
  };

  const handleCreateSpreadsheet = async () => {
    const title = newSheetTitle.trim() || '写。 語彙一覧';
    setSheetBusy(true);
    setSheetError(null);
    setSheetMessage(null);
    try {
      const meta = await createVocabularySpreadsheet(title, entries, accessToken);
      setSheetMeta(meta);
      const tabName = meta.sheets[0]?.title ?? '語彙一覧';
      setSelectedTab(tabName);
      setLiveSheetRows(entries);
      autoLoadedRef.current = `${meta.spreadsheetId}:${tabName}`;
      setSheetUrlInput(
        `https://docs.google.com/spreadsheets/d/${meta.spreadsheetId}/edit`
      );
      await onPublishGlobalVocab({
        spreadsheetId: meta.spreadsheetId,
        title: meta.title,
        sheetTab: tabName,
        entries,
      });
      setSheetMessage(
        `新しい共通表「${meta.title}」を作成し、語彙 ${entries.length} 件を全員へ共有しました。`
      );
    } catch (err) {
      handleSheetErr(err);
    } finally {
      setSheetBusy(false);
    }
  };

  const requestOverwriteSheet = () => {
    if (!sheetMeta || !selectedTab) return;
    setPendingAction({
      kind: 'overwrite',
      title: '表の内容を上書きしますか？',
      description: `Google スプレッドシート「${sheetMeta.title}」のタブ「${selectedTab}」の内容を、現在の学習語彙 ${entries.length} 件で置き換えます。\n\n元の内容は上書きされます。`,
      affectedCount: entries.length,
      onConfirm: async () => {
        await overwriteSheetEntries(
          sheetMeta.spreadsheetId,
          selectedTab,
          entries,
          accessToken
        );
        setLiveSheetRows(entries);
        await onPublishGlobalVocab({
          spreadsheetId: sheetMeta.spreadsheetId,
          title: sheetMeta.title,
          sheetTab: selectedTab,
          entries,
        });
        setSheetMessage(
          `「${sheetMeta.title}」（${selectedTab}）を ${entries.length} 件で更新し、全員共通の語彙にも反映しました。`
        );
      },
    });
  };

  const handleApplySheetToApp = async () => {
    if (liveSheetRows.length === 0 || !sheetMeta) return;
    onEntriesChange(
      liveSheetRows,
      `Google スプレッドシート（${sheetMeta.title}）`
    );
    await onPublishGlobalVocab({
      spreadsheetId: sheetMeta.spreadsheetId,
      title: sheetMeta.title,
      sheetTab: selectedTab || sheetMeta.sheets[0]?.title || '語彙一覧',
      entries: liveSheetRows,
    });
    setSheetMessage(
      `読み込んだ ${liveSheetRows.length} 件を全員共通の学習語彙に反映しました。`
    );
  };

  const executePendingAction = async () => {
    if (!pendingAction) return;
    setConfirmBusy(true);
    setSheetError(null);
    try {
      await pendingAction.onConfirm();
      setPendingAction(null);
    } catch (err) {
      setPendingAction(null);
      handleSheetErr(err);
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleDetectFourCorner = async () => {
    const ch = Array.from(newWord.trim())[0] ?? '';
    if (!ch) {
      setLocalMessage('先に「語彙」を入力してください。');
      return;
    }
    setDetectingFc(true);
    try {
      const res = await detectFourCornerForKanji(ch, entries);
      if (res.code) {
        setNewFourCorner(res.code);
        setLocalMessage(`「${ch}」の四角号碼を ${res.code} と検出しました。${res.note}`);
      } else {
        setLocalMessage(res.note);
      }
    } finally {
      setDetectingFc(false);
    }
  };

  const handleAddEntry = (e: React.FormEvent) => {
    e.preventDefault();
    const exampleRaw = newExample.trim();
    const parsedWords = newWord.trim()
      ? splitVocabWords(newWord)
      : extractBracketedWordsFromExample(exampleRaw);
    if (parsedWords.length === 0) return;

    const w = parsedWords.join('、');
    const r = newReading.trim();
    const leadChar = Array.from(parsedWords[0])[0] || '一';
    const chapterNum =
      Number.isFinite(parseInt(newChapter, 10)) && parseInt(newChapter, 10) >= 0
        ? parseInt(newChapter, 10)
        : 0;
    const entry: KanjiEntry = {
      id: `custom-${Date.now()}`,
      chapter: chapterNum,
      chapterTitle:
        Number.isFinite(parseInt(newChapter, 10)) && parseInt(newChapter, 10) >= 0
          ? `第${chapterNum}章`
          : newChapterTitle,
      kanji: leadChar,
      word: w,
      reading: r,
      katakana: r ? hiraganaToKatakana(r) : '',
      meaning: newMeaning.trim() || '',
      example: exampleRaw ? stripBracketMarkers(exampleRaw) : w,
      radical: newRadical.trim(),
      radicalName: newRadical.trim(),
      radicalStrokes: newRadical.trim() ? 1 : 0,
      strokes: parseInt(newStrokes, 10) > 0 ? parseInt(newStrokes, 10) : 0,
      fourCorner: newFourCorner.trim().replace(/[^0-9]/g, ''),
      onYomi: r ? [hiraganaToKatakana(r)] : [],
      kunYomi: [],
      source: 'custom',
    };

    const next = [...entries, entry];
    onEntriesChange(next, '手元の語彙一覧');
    setLocalMessage(`「${entry.word}」を学習語彙に追加しました。`);

    if (sheetMeta && selectedTab) {
      setPendingAction({
        kind: 'append',
        title: 'スプレッドシートにも追記しますか？',
        description: entry.reading
          ? `「${sheetMeta.title}」（${selectedTab}）の末尾に「${entry.word}（${entry.reading}）」を追加します。`
          : `「${sheetMeta.title}」（${selectedTab}）の末尾に「${entry.word}」を追加します。`,
        affectedCount: 1,
        onConfirm: async () => {
          await appendSheetEntry(
            sheetMeta.spreadsheetId,
            selectedTab,
            entry,
            accessToken
          );
          setLiveSheetRows((prev) => [...prev, entry]);
          setSheetMessage(`「${entry.word}」をスプレッドシートに追記しました。`);
        },
      });
    }

    setNewWord('');
    setNewReading('');
    setNewMeaning('');
    setNewExample('');
    setNewRadical('');
    setNewStrokes('');
    setNewFourCorner('');
  };

  const handleExportCsv = () => {
    const csv = '\uFEFF' + entriesToCsv(entries);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sha_kanji_vocab.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleImportCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = csvToEntries(text);
    if (parsed.length === 0) {
      setLocalMessage('有効な語彙行が見つかりませんでした。見出し列をご確認ください。');
    } else {
      onEntriesChange(parsed, `CSV (${file.name})`);
      setLocalMessage(`CSVから ${parsed.length} 件の語彙を取り込みました。`);
    }
    e.target.value = '';
  };

  const requestClearLearned = () => {
    setPendingAction({
      kind: 'delete',
      title: '手書きの学習記録をすべて消去しますか？',
      description: `現在記録されている ${learnedSamples.length} 件の書き癖データを消去します。この操作は取り消せません。`,
      affectedCount: learnedSamples.length,
      onConfirm: async () => {
        onClearLearnedSamples();
        setLocalMessage('手書きの学習記録をすべて消去しました。');
      },
    });
  };

  return (
    <div className="space-y-8">
      <section className="flex flex-col justify-between gap-4 border-b border-[var(--border-hairline)] pb-5 md:flex-row md:items-end">
        <div>
          <h1 className="font-kyokasho text-3xl font-semibold text-[var(--text-ink)]">
            語彙管理（管理者専用）
          </h1>
          <p className="mt-1.5 text-sm text-[var(--text-muted)]">
            {user.email}
          </p>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)] whitespace-nowrap self-start md:self-auto"
        >
          <LogOut className="h-3.5 w-3.5" />
          接続を切る
        </button>
      </section>

      {/* Google Sheets Live Integration Block */}
      <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[var(--text-ink)]">
              Google スプレッドシート連携
            </h2>
          </div>
          {sheetMeta && (
            <a
              href={`https://docs.google.com/spreadsheets/d/${sheetMeta.spreadsheetId}/edit`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-ai)] hover:underline"
            >
              表を開く
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>

        {globalVocabSource && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--accent-ai)]/30 bg-[var(--accent-ai-soft)] px-4 py-3 text-xs text-[var(--accent-ai)]">
            <span>
              全員共通の登録表：<strong>{globalVocabSource.title}</strong>（{globalVocabSource.sheetTab}）· {globalVocabSource.entryCount} 語
            </span>
            <a
              href={`https://docs.google.com/spreadsheets/d/${globalVocabSource.spreadsheetId}/edit`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-medium underline whitespace-nowrap"
            >
              表を開く
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        )}

        {sheetError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--accent-shu)]/40 bg-[var(--accent-shu-soft)] px-4 py-3 text-xs text-[var(--accent-shu)]"
          >
            <span>{sheetError}</span>
            <button
              type="button"
              onClick={onSignIn}
              className="font-medium underline whitespace-nowrap"
            >
              再接続する
            </button>
          </div>
        )}

        {sheetMessage && (
          <div
            role="status"
            className="rounded-lg border border-[var(--accent-tokiwa)]/40 bg-[var(--accent-tokiwa-soft)] px-4 py-3 text-xs text-[var(--accent-tokiwa)]"
          >
            {sheetMessage}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 space-y-3">
            <div className="text-xs font-semibold text-[var(--text-ink)]">
              既存の表を読み込む
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={sheetUrlInput}
                onChange={(e) => setSheetUrlInput(e.target.value)}
                placeholder="表の URL または識別子を貼り付け"
                aria-label="Google スプレッドシートのURLまたは識別子"
                className="flex-1 min-w-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-ink)]"
              />
              <button
                type="button"
                disabled={sheetBusy || !sheetUrlInput.trim()}
                onClick={() => handleLoadSpreadsheet()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-ai)] px-3.5 py-2 text-xs font-medium text-white hover:bg-[var(--accent-ai-hover)] disabled:opacity-40 whitespace-nowrap"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                読み込む
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 space-y-3">
            <div className="text-xs font-semibold text-[var(--text-ink)]">
              新しい語彙表を作成する
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newSheetTitle}
                onChange={(e) => setNewSheetTitle(e.target.value)}
                placeholder="表の題名"
                aria-label="新しい表の題名"
                className="flex-1 min-w-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-ink)]"
              />
              <button
                type="button"
                disabled={sheetBusy}
                onClick={handleCreateSpreadsheet}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-tokiwa)] px-3.5 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-40 whitespace-nowrap"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                新規作成
              </button>
            </div>
          </div>
        </div>

        {sheetMeta && (
          <div className="space-y-4 border-t border-[var(--border-hairline)] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-sm font-semibold text-[var(--text-ink)]">
                  {sheetMeta.title}
                </span>
                <select
                  value={selectedTab}
                  onChange={(e) => handleChangeTab(e.target.value)}
                  aria-label="シートの選択"
                  className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-ink)]"
                >
                  {sheetMeta.sheets.map((s) => (
                    <option key={s.sheetId} value={s.title}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={sheetBusy}
                  onClick={() => handleChangeTab(selectedTab)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-ink)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  再読込
                </button>
                <button
                  type="button"
                  disabled={sheetBusy || liveSheetRows.length === 0}
                  onClick={handleApplySheetToApp}
                  className="rounded-lg bg-[var(--accent-ai)] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-ai-hover)] disabled:opacity-40 whitespace-nowrap"
                >
                  学び場に反映（{liveSheetRows.length}件）
                </button>
                <button
                  type="button"
                  disabled={sheetBusy}
                  onClick={requestOverwriteSheet}
                  className="rounded-lg border border-[var(--accent-shu)]/50 bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--accent-shu)] hover:bg-[var(--accent-shu-soft)] disabled:opacity-40 whitespace-nowrap"
                >
                  表を現在の語彙で上書き
                </button>
              </div>
            </div>

            {liveSheetRows.length > 0 ? (
              <div className="overflow-x-auto rounded-lg border border-[var(--border-hairline)]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="bg-[var(--bg-canvas)] text-[var(--text-muted)]">
                    <tr>
                      <th className="px-3 py-2 font-medium">章</th>
                      <th className="px-3 py-2 font-medium">語彙</th>
                      <th className="px-3 py-2 font-medium">文（漢字）</th>
                      <th className="px-3 py-2 font-medium">語彙意味</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)] bg-[var(--bg-surface)]">
                    {liveSheetRows.slice(0, 12).map((row) => (
                      <tr key={row.id}>
                        <td className="px-3 py-2 tabular-nums whitespace-nowrap">{row.chapter}</td>
                        <td className="px-3 py-2 font-kyokasho text-base font-medium whitespace-nowrap">
                          {row.word}
                        </td>
                        <td className="px-3 py-2 max-w-[300px] truncate text-[var(--text-muted)]">
                          {row.example}
                        </td>
                        <td className="px-3 py-2 max-w-[260px] truncate text-[var(--text-muted)]">
                          {row.meaning}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="rounded-lg border border-dashed border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-6 text-center text-xs text-[var(--text-muted)]">
                このシートには有効な語彙行がまだありません。
              </p>
            )}
          </div>
        )}
      </section>

      {/* Local CSV & Manual Entry */}
      <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[var(--text-ink)]">
              手元の表計算（CSV）と語彙追加
            </h2>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              列：章・語彙・文（漢字）・語彙意味（「、」区切りで複数語彙／例文の【語彙】からも抽出）
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={handleImportCsv}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-ink)] hover:bg-[var(--bg-subtle)] whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" />
              CSV 読み込み
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-ink)] hover:bg-[var(--bg-subtle)] whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              CSV 書き出し
            </button>
            <button
              type="button"
              onClick={onResetBuiltin}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              標準の語彙へ戻す
            </button>
          </div>
        </div>

        {localMessage && (
          <div
            role="status"
            className="rounded-lg border border-[var(--accent-tokiwa)]/40 bg-[var(--accent-tokiwa-soft)] px-4 py-2.5 text-xs text-[var(--accent-tokiwa)]"
          >
            {localMessage}
          </div>
        )}

        <form onSubmit={handleAddEntry} className="grid grid-cols-1 gap-3 border-t border-[var(--border-hairline)] pt-5 sm:grid-cols-2 lg:grid-cols-4">
          <input
            type="text"
            value={newWord}
            onChange={(e) => setNewWord(e.target.value)}
            placeholder="語彙（例：写実）"
            aria-label="語彙"
            className="w-full min-w-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-ink)]"
          />
          <input
            type="text"
            value={newReading}
            onChange={(e) => setNewReading(e.target.value)}
            placeholder="読み（例：しゃじつ）"
            aria-label="読み"
            className="w-full min-w-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-ink)]"
          />
          <input
            type="text"
            value={newExample}
            onChange={(e) => setNewExample(e.target.value)}
            placeholder="例文（熟語を含む文）"
            aria-label="例文"
            className="w-full min-w-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-ink)]"
          />
          <input
            type="text"
            value={newMeaning}
            onChange={(e) => setNewMeaning(e.target.value)}
            placeholder="意味"
            aria-label="意味"
            className="w-full min-w-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-ink)]"
          />
          <div className="grid min-w-0 grid-cols-2 gap-2">
            <input
              type="text"
              value={newRadical}
              onChange={(e) => setNewRadical(e.target.value)}
              placeholder="部首"
              aria-label="部首"
              className="w-full min-w-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-ink)]"
            />
            <input
              type="number"
              min={1}
              value={newStrokes}
              onChange={(e) => setNewStrokes(e.target.value)}
              placeholder="総画"
              aria-label="総画"
              className="w-full min-w-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-sm tabular-nums text-[var(--text-ink)]"
            />
          </div>
          <div className="flex min-w-0 gap-2">
            <input
              type="text"
              maxLength={5}
              value={newFourCorner}
              onChange={(e) => setNewFourCorner(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="四角号碼（5桁）"
              aria-label="四角号碼"
              className="min-w-0 flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-sm tabular-nums text-[var(--text-ink)]"
            />
            <button
              type="button"
              disabled={detectingFc || !newWord.trim()}
              onClick={handleDetectFourCorner}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium text-[var(--text-ink)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 whitespace-nowrap"
            >
              <ScanSearch className="h-3.5 w-3.5 text-[var(--accent-ai)]" />
              {detectingFc ? '中…' : '検出'}
            </button>
          </div>
          <div className="flex min-w-0 gap-2">
            <input
              type="number"
              min={0}
              value={newChapter}
              onChange={(e) => setNewChapter(e.target.value)}
              placeholder="章"
              aria-label="章"
              className="w-16 shrink-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-2 font-mono text-sm tabular-nums text-[var(--text-ink)]"
            />
            <button
              type="submit"
              disabled={!newWord.trim()}
              className="inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-ai)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--accent-ai-hover)] disabled:opacity-40 whitespace-nowrap"
            >
              <Plus className="h-4 w-4 shrink-0" />
              追加する
            </button>
          </div>
        </form>
      </section>

      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-ink)]">
            手書き認識の学習記録
          </h2>
          <p className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
            記録：{learnedSamples.length} 件
          </p>
        </div>
        <button
          type="button"
          disabled={learnedSamples.length === 0}
          onClick={requestClearLearned}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent-shu)]/50 bg-[var(--bg-surface)] px-4 py-2 text-xs font-medium text-[var(--accent-shu)] hover:bg-[var(--accent-shu-soft)] disabled:opacity-40 whitespace-nowrap"
        >
          <Trash2 className="h-3.5 w-3.5" />
          学習記録を消去
        </button>
      </section>

      <ConfirmDialog
        open={Boolean(pendingAction)}
        title={pendingAction?.title ?? ''}
        description={pendingAction?.description ?? ''}
        danger={pendingAction?.kind === 'overwrite' || pendingAction?.kind === 'delete'}
        busy={confirmBusy}
        confirmLabel={
          pendingAction?.kind === 'delete'
            ? '消去する'
            : pendingAction?.kind === 'overwrite'
              ? '上書きする'
              : '追記する'
        }
        onConfirm={executePendingAction}
        onCancel={() => {
          if (!confirmBusy) setPendingAction(null);
        }}
      />
    </div>
  );
};
