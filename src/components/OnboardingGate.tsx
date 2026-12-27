import React, { useState } from 'react';
import { LogOut } from 'lucide-react';
import { EPITHET_PRESETS, validateUserName } from '../utils/studyStats';
import { GoogleSignInButton } from './GoogleSignInButton';

interface OnboardingGateProps {
  mode: 'login' | 'register';
  userEmail?: string | null;
  initialUserName?: string;
  initialEpithet?: string;
  isSigningIn: boolean;
  authNotice: string | null;
  onGoogleLogin: () => void;
  onRegisterProfile: (userName: string, epithet: string) => void;
  onSignOut: () => void;
}

export const OnboardingGate: React.FC<OnboardingGateProps> = ({
  mode,
  userEmail,
  initialUserName = '',
  initialEpithet = '見習い',
  isSigningIn,
  authNotice,
  onGoogleLogin,
  onRegisterProfile,
  onSignOut,
}) => {
  const [nameInput, setNameInput] = useState(initialUserName);
  const [epithetInput, setEpithetInput] = useState(initialEpithet);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = validateUserName(nameInput);
    if (!res.valid) {
      setErrorMsg(res.error ?? 'ユーザー名を確認してください。');
      return;
    }
    setErrorMsg(null);
    onRegisterProfile(res.value, epithetInput.trim());
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)] px-4 py-12 text-[var(--text-ink)]">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 shadow-sm sm:p-10">
        <div className="text-center">
          <div className="font-kyokasho text-5xl font-semibold tracking-tight text-[var(--text-ink)] leading-none">
            写。
          </div>
          <p className="mt-2 font-kyokasho text-sm text-[var(--text-muted)]">
            漢字を、感じろ。
          </p>
        </div>

        {mode === 'login' ? (
          <div className="mt-8 space-y-6">
            <div className="border-t border-[var(--border-hairline)] pt-6 text-center space-y-2">
              <h1 className="text-base font-semibold text-[var(--text-ink)]">
                はじめにログインしてください
              </h1>
              <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                語彙の書き練習・教科書体の書き順確認・四種の特訓を利用するため、Google アカウントでログインします。
              </p>
            </div>

            {authNotice && (
              <p
                role="alert"
                className="rounded-lg border border-[var(--accent-shu)]/40 bg-[var(--accent-shu-soft)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--accent-shu)]"
              >
                {authNotice}
              </p>
            )}

            <div className="flex justify-center">
              <GoogleSignInButton
                onClick={onGoogleLogin}
                disabled={isSigningIn}
                label="Google アカウントでログイン"
              />
            </div>

            <p className="text-center text-[11px] leading-relaxed text-[var(--text-muted)]">
              表計算連携の許可は管理者のみに求めます。学習記録や設定はアカウントに紐づいて別端末とも共有されます。
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-8 space-y-5 border-t border-[var(--border-hairline)] pt-6">
            <div className="text-center space-y-1">
              <h1 className="text-base font-semibold text-[var(--text-ink)]">
                ユーザー名を登録してください
              </h1>
              <p className="text-xs text-[var(--text-muted)]">
                {userEmail ?? 'ログイン済み'}
              </p>
            </div>

            <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--text-muted)]">
              ユーザー名（必須）
              <input
                type="text"
                maxLength={24}
                value={nameInput}
                onChange={(e) => {
                  setNameInput(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="例：書生"
                aria-label="ユーザー名"
                autoFocus
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm font-normal text-[var(--text-ink)]"
              />
            </label>

            <div className="space-y-2">
              <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--text-muted)]">
                二つ名（任意）
                <input
                  type="text"
                  maxLength={24}
                  value={epithetInput}
                  onChange={(e) => setEpithetInput(e.target.value)}
                  placeholder="例：見習い"
                  aria-label="二つ名"
                  className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm font-normal text-[var(--text-ink)]"
                />
              </label>

              <div className="flex flex-wrap gap-1.5 pt-1">
                {EPITHET_PRESETS.map((preset) => {
                  const active = epithetInput === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setEpithetInput(preset)}
                      className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'border-[var(--accent-ai)] bg-[var(--accent-ai-soft)] text-[var(--accent-ai)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:text-[var(--text-ink)]'
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>
            </div>

            {errorMsg && (
              <p role="alert" className="text-xs text-[var(--accent-shu)]">
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              className="w-full rounded-lg bg-[var(--accent-ai)] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-ai-hover)]"
            >
              登録して学習をはじめる
            </button>

            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-ink)]"
              >
                <LogOut className="h-3.5 w-3.5" />
                別のアカウントで入り直す
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
