import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { CheckCircle2, KeyRound, Loader2, Lock, RotateCcw, ShieldCheck, X } from 'lucide-react';
import { isAdminUser } from '../utils/firebaseAuth';
import {
  AdminSecurityConfig,
  appendAdminAuditLog,
  fetchAdminSecurityConfig,
  isValidPasscode,
  isValidTapPattern,
  saveAdminSecurityConfig,
  serializeTapPattern,
  verifyAdminPasscode,
  verifyAdminPattern,
} from '../utils/adminAuth';

interface AdminAuthGateProps {
  open: boolean;
  user: User | null;
  isSigningIn: boolean;
  onClose: () => void;
  onSignInAdmin: () => Promise<void>;
  onUnlocked: (config: AdminSecurityConfig) => void;
}

const SEAL_LABELS = ['壱', '弐', '参', '肆', '伍', '陸', '漆', '捌', '玖'];

export const AdminAuthGate: React.FC<AdminAuthGateProps> = ({
  open,
  user,
  isSigningIn,
  onClose,
  onSignInAdmin,
  onUnlocked,
}) => {
  const isAdmin = isAdminUser(user);

  const [loadingConfig, setLoadingConfig] = useState(true);
  const [config, setConfig] = useState<AdminSecurityConfig | null>(null);
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Pattern state (Stage 2)
  const [patternInput, setPatternInput] = useState<number[]>([]);
  const [setupPatternDraft, setSetupPatternDraft] = useState<number[] | null>(null);

  // Passcode state (Stage 3)
  const [passcodeInput, setPasscodeInput] = useState('');
  const [passcodeConfirm, setPasscodeConfirm] = useState('');

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [failCount, setFailCount] = useState(0);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setPatternInput([]);
    setSetupPatternDraft(null);
    setPasscodeInput('');
    setPasscodeConfirm('');
    setStep(isAdmin ? 2 : 1);

    if (!isAdmin) {
      setLoadingConfig(false);
      return;
    }

    let alive = true;
    setLoadingConfig(true);
    void fetchAdminSecurityConfig()
      .then((cfg) => {
        if (!alive) return;
        setConfig(cfg);
      })
      .finally(() => {
        if (alive) setLoadingConfig(false);
      });

    return () => {
      alive = false;
    };
  }, [open, isAdmin]);

  useEffect(() => {
    if (cooldownUntil <= Date.now()) return;
    const id = window.setInterval(() => {
      const n = Date.now();
      setNowMs(n);
      if (n >= cooldownUntil) {
        window.clearInterval(id);
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [cooldownUntil]);

  if (!open) return null;

  const isSetupMode = !config;
  const remainingCooldownSec = Math.max(0, Math.ceil((cooldownUntil - nowMs) / 1000));
  const isLockedOut = remainingCooldownSec > 0;

  const registerFailure = (message: string) => {
    const nextFails = failCount + 1;
    setFailCount(nextFails);
    if (nextFails >= 3) {
      const until = Date.now() + 30_000;
      setCooldownUntil(until);
      setNowMs(Date.now());
      setFailCount(0);
      setErrorMsg('複数回失敗しました。30秒後に再試行してください。');
      appendAdminAuditLog('認証ロックアウト（3回失敗）', user?.email ?? '');
    } else {
      setErrorMsg(`${message}（残り ${3 - nextFails} 回）`);
    }
  };

  const handleTapCell = (idx: number) => {
    if (isLockedOut || busy) return;
    if (patternInput.length >= 9) return;
    setErrorMsg(null);
    setPatternInput((prev) => [...prev, idx]);
  };

  const handleSubmitPattern = async () => {
    if (isLockedOut || busy) return;
    if (!isValidTapPattern(patternInput)) {
      setErrorMsg('4マス以上タップしてください。');
      return;
    }

    if (isSetupMode) {
      if (!setupPatternDraft) {
        setSetupPatternDraft(patternInput);
        setPatternInput([]);
        setErrorMsg(null);
        return;
      }
      if (serializeTapPattern(setupPatternDraft) !== serializeTapPattern(patternInput)) {
        setErrorMsg('1回目と異なる順序です。最初からやり直してください。');
        setSetupPatternDraft(null);
        setPatternInput([]);
        return;
      }
      setPatternInput([]);
      setErrorMsg(null);
      setStep(3);
      return;
    }

    setBusy(true);
    try {
      const ok = await verifyAdminPattern(config, patternInput);
      if (ok) {
        setFailCount(0);
        setErrorMsg(null);
        setPatternInput([]);
        setStep(3);
      } else {
        setPatternInput([]);
        registerFailure('タップ順序が一致しません');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLockedOut || busy || !user) return;

    if (isSetupMode) {
      const check = isValidPasscode(passcodeInput);
      if (!check.valid) {
        setErrorMsg(check.error ?? 'パスフレーズが不正です。');
        return;
      }
      if (passcodeInput !== passcodeConfirm) {
        setErrorMsg('確認用パスフレーズが一致しません。');
        return;
      }
      if (!setupPatternDraft) {
        setStep(2);
        return;
      }
      setBusy(true);
      try {
        const saved = await saveAdminSecurityConfig({
          uid: user.uid,
          patternCells: setupPatternDraft,
          passcode: passcodeInput,
        });
        appendAdminAuditLog('管理者セキュリティ初期設定・解除', user.email ?? '');
        onUnlocked(saved);
      } finally {
        setBusy(false);
      }
      return;
    }

    setBusy(true);
    try {
      const ok = await verifyAdminPasscode(config, passcodeInput);
      if (ok) {
        setFailCount(0);
        setErrorMsg(null);
        appendAdminAuditLog('管理画面の認証解除', user.email ?? '');
        onUnlocked(config);
      } else {
        setPasscodeInput('');
        registerFailure('パスフレーズが一致しません');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="管理者認証"
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-hairline)] pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--accent-ai-soft)] text-[var(--accent-ai)]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-kyokasho text-lg font-semibold text-[var(--text-ink)]">
                管理者認証
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                {isSetupMode ? '初回セキュリティ登録（全3段階）' : '多段階確認（全3段階）'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-ink)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Progress Steps */}
        <div className="mt-4 grid grid-cols-3 gap-2 text-[11px]">
          {[
            { num: 1, label: 'アカウント' },
            { num: 2, label: '九宮タップ' },
            { num: 3, label: 'パスフレーズ' },
          ].map((item) => {
            const done = step > item.num;
            const active = step === item.num;
            return (
              <div
                key={item.num}
                className={`flex items-center justify-center gap-1 rounded-lg border py-1.5 font-medium ${
                  done
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : active
                      ? 'border-[var(--accent-ai)] bg-[var(--accent-ai-soft)] text-[var(--accent-ai)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)]'
                }`}
              >
                {done ? <CheckCircle2 className="h-3.5 w-3.5" /> : <span>{item.num}.</span>}
                <span>{item.label}</span>
              </div>
            );
          })}
        </div>

        <div className="mt-5">
          {loadingConfig ? (
            <div className="flex flex-col items-center justify-center gap-2 py-10 text-xs text-[var(--text-muted)]">
              <Loader2 className="h-5 w-5 animate-spin text-[var(--accent-ai)]" />
              認証状態を確認中…
            </div>
          ) : step === 1 ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 text-xs leading-relaxed text-[var(--text-muted)]">
                管理者権限を持つ Google アカウントでのサインインが必要です。
                {user?.email && (
                  <div className="mt-2 font-mono text-[11px] text-[var(--text-ink)]">
                    現在：{user.email}
                  </div>
                )}
              </div>
              <button
                type="button"
                disabled={isSigningIn}
                onClick={() => void onSignInAdmin()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent-ai)] px-4 py-2.5 text-sm font-medium text-white hover:bg-[var(--accent-ai-hover)] disabled:opacity-50"
              >
                {isSigningIn ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Lock className="h-4 w-4" />
                )}
                管理者アカウントで認証する
              </button>
            </div>
          ) : step === 2 ? (
            <div className="space-y-4">
              <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                {isSetupMode
                  ? setupPatternDraft
                    ? '確認のため、同じ順番でもう一度タップしてください。'
                    : '九宮の印を4マス以上、覚えやすい順番でタップして登録してください。'
                  : '登録した順番で九宮の印をタップしてください。'}
              </p>

              {/* 3x3 iPad/touch-friendly seal keypad */}
              <div className="mx-auto grid max-w-[260px] grid-cols-3 gap-2.5">
                {SEAL_LABELS.map((label, idx) => {
                  const hitOrder = patternInput
                    .map((val, pos) => (val === idx ? pos + 1 : null))
                    .filter((v): v is number => v !== null);
                  const isActive = hitOrder.length > 0;
                  return (
                    <button
                      key={label}
                      type="button"
                      data-testid={`admin-seal-${idx}`}
                      disabled={isLockedOut || busy}
                      onClick={() => handleTapCell(idx)}
                      className={`relative flex h-16 items-center justify-center rounded-xl border font-kyokasho text-2xl transition-all active:scale-95 ${
                        isActive
                          ? 'border-[var(--accent-ai)] bg-[var(--accent-ai-soft)] text-[var(--accent-ai)] shadow-xs'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-ink)] hover:border-[var(--accent-ai)]/50'
                      } disabled:opacity-40`}
                    >
                      {label}
                      {isActive && (
                        <span className="absolute right-1.5 top-1 font-mono text-[10px] font-semibold text-[var(--accent-ai)]">
                          {hitOrder.join(',')}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span className="tabular-nums">選択済み：{patternInput.length} 点</span>
                <button
                  type="button"
                  onClick={() => setPatternInput([])}
                  className="inline-flex items-center gap-1 hover:text-[var(--text-ink)]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  やり直す
                </button>
              </div>

              <button
                type="button"
                disabled={isLockedOut || busy || patternInput.length < 4}
                onClick={() => void handleSubmitPattern()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent-ai)] px-4 py-2.5 text-sm font-medium text-white hover:bg-[var(--accent-ai-hover)] disabled:opacity-40"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                {isSetupMode ? (setupPatternDraft ? 'パターンを確定して次へ' : '確認入力へ') : '次へ進む'}
              </button>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmitPasscode(e)} className="space-y-4">
              <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                {isSetupMode
                  ? '管理者パスフレーズ（6文字以上）を登録してください。ハッシュ化して安全に保存されます。'
                  : '管理者パスフレーズを入力してください。'}
              </p>

              <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--text-muted)]">
                パスフレーズ
                <input
                  type="password"
                  autoComplete={isSetupMode ? 'new-password' : 'current-password'}
                  value={passcodeInput}
                  disabled={isLockedOut || busy}
                  onChange={(e) => setPasscodeInput(e.target.value)}
                  placeholder="6文字以上"
                  className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm font-normal text-[var(--text-ink)]"
                />
              </label>

              {isSetupMode && (
                <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--text-muted)]">
                  パスフレーズ（確認）
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={passcodeConfirm}
                    disabled={isLockedOut || busy}
                    onChange={(e) => setPasscodeConfirm(e.target.value)}
                    placeholder="同じ内容を再入力"
                    className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm font-normal text-[var(--text-ink)]"
                  />
                </label>
              )}

              <button
                type="submit"
                disabled={isLockedOut || busy || !passcodeInput.trim()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent-ai)] px-4 py-2.5 text-sm font-medium text-white hover:bg-[var(--accent-ai-hover)] disabled:opacity-40"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <KeyRound className="h-4 w-4" />
                )}
                {isSetupMode ? '登録して管理画面を開く' : '認証して管理画面を開く'}
              </button>
            </form>
          )}

          {errorMsg && (
            <p className="mt-3 rounded-lg border border-[var(--accent-shu)]/30 bg-[var(--accent-shu)]/10 px-3 py-2 text-xs text-[var(--accent-shu)]">
              {errorMsg}
            </p>
          )}

          {isLockedOut && (
            <p className="mt-2 text-center font-mono text-xs tabular-nums text-[var(--accent-shu)]">
              ロック解除まで残り {remainingCooldownSec} 秒
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
