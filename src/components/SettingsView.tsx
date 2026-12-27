import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { AppSettings, BackgroundTone, Handedness, ThemeMode } from '../types/kanji';
import { BACKGROUND_TONES, EPITHET_PRESETS } from '../utils/studyStats';

interface SettingsViewProps {
  settings: AppSettings;
  onChange: (next: AppSettings) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ settings, onChange }) => {
  const update = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    onChange({ ...settings, [key]: value });
  };

  return (
    <div className="space-y-8">
      <section className="border-b border-[var(--border-hairline)] pb-5">
        <h1 className="font-kyokasho text-3xl font-semibold text-[var(--text-ink)]">設定</h1>
        <p className="mt-1.5 text-sm text-[var(--text-muted)]">
          ユーザー名・二つ名・背景色・明暗の切り替え・利き手に合わせた画面配置を調整できます。
        </p>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Controls */}
        <div className="space-y-6 lg:col-span-7">
          {/* Profile: ユーザー名と二つ名 */}
          <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-5">
            <h2 className="text-base font-semibold text-[var(--text-ink)]">
              ユーザー名と二つ名
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--text-muted)]">
                ユーザー名
                <input
                  type="text"
                  maxLength={24}
                  value={settings.userName}
                  onChange={(e) => update('userName', e.target.value)}
                  placeholder="例：書生"
                  className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm font-normal text-[var(--text-ink)]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--text-muted)]">
                二つ名
                <input
                  type="text"
                  maxLength={24}
                  value={settings.epithet}
                  onChange={(e) => update('epithet', e.target.value)}
                  placeholder="例：墨香の匠"
                  className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm font-normal text-[var(--text-ink)]"
                />
              </label>
            </div>

            <div className="space-y-2">
              <div className="text-xs text-[var(--text-muted)]">二つ名の例</div>
              <div className="flex flex-wrap gap-2">
                {EPITHET_PRESETS.map((preset) => {
                  const active = settings.epithet === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => update('epithet', preset)}
                      className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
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
          </section>

          {/* ライト・ダークモード */}
          <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4">
            <h2 className="text-base font-semibold text-[var(--text-ink)]">
              ライト・ダークモード
            </h2>
            <div className="grid grid-cols-2 gap-3">
              {([
                ['light', 'ライトモード', '明るい紙面で学習', Sun],
                ['dark', 'ダークモード', '暗い背景で目を労わる', Moon],
              ] as Array<[ThemeMode, string, string, typeof Sun]>).map(
                ([val, label, desc, Icon]) => {
                  const active = settings.themeMode === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      onClick={() => update('themeMode', val)}
                      aria-pressed={active}
                      className={`flex items-start gap-3 rounded-xl border p-4 text-left transition-colors ${
                        active
                          ? 'border-[var(--accent-ai)] bg-[var(--accent-ai-soft)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--accent-ai)]/50'
                      }`}
                    >
                      <Icon
                        className={`mt-0.5 h-5 w-5 shrink-0 ${
                          active ? 'text-[var(--accent-ai)]' : 'text-[var(--text-muted)]'
                        }`}
                      />
                      <div>
                        <div className="text-sm font-semibold text-[var(--text-ink)]">
                          {label}
                        </div>
                        <div className="mt-0.5 text-xs text-[var(--text-muted)]">{desc}</div>
                      </div>
                    </button>
                  );
                }
              )}
            </div>
          </section>

          {/* 背景色（和紙の地色） */}
          <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4">
            <h2 className="text-base font-semibold text-[var(--text-ink)]">背景色</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {BACKGROUND_TONES.map((tone) => {
                const active = settings.backgroundTone === tone.value;
                const swatch =
                  settings.themeMode === 'dark' ? tone.darkHex : tone.lightHex;
                return (
                  <button
                    key={tone.value}
                    type="button"
                    onClick={() => update('backgroundTone', tone.value as BackgroundTone)}
                    aria-pressed={active}
                    className={`flex items-center gap-3 rounded-xl border p-3 text-left transition-colors ${
                      active
                        ? 'border-[var(--accent-ai)] bg-[var(--accent-ai-soft)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--accent-ai)]/50'
                    }`}
                  >
                    <span
                      className="h-8 w-8 shrink-0 rounded-lg border border-[var(--border-strong)]"
                      style={{ backgroundColor: swatch }}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[var(--text-ink)] truncate">
                        {tone.label}
                      </div>
                      <div className="text-[11px] leading-snug text-[var(--text-muted)]">
                        {tone.desc}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 利き手（UI配置の切替） */}
          <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4">
            <h2 className="text-base font-semibold text-[var(--text-ink)]">
              利き手（画面配置の切り替え）
            </h2>
            <p className="text-xs leading-relaxed text-[var(--text-muted)]">
              書き練習の升目とサイドバーの位置を切り替えます。手で例文や操作ボタンが隠れにくい配置を選べます。
            </p>
            <div className="grid grid-cols-2 gap-3">
              {([
                ['right', '右利き配置', 'サイドバーは左、学び場の升目は右'],
                ['left', '左利き配置', 'サイドバーは右、学び場の升目は左'],
              ] as Array<[Handedness, string, string]>).map(([val, label, desc]) => {
                const active = settings.handedness === val;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => update('handedness', val)}
                    aria-pressed={active}
                    className={`rounded-xl border p-4 text-left transition-colors ${
                      active
                        ? 'border-[var(--accent-ai)] bg-[var(--accent-ai-soft)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--accent-ai)]/50'
                    }`}
                  >
                    <div className="text-sm font-semibold text-[var(--text-ink)]">
                      {label}
                    </div>
                    <div className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                      {desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {/* Right: Live Preview */}
        <aside className="lg:col-span-5">
          <div className="sticky top-6 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-5">
            <div className="text-xs font-medium text-[var(--text-muted)]">
              表示の確認（教科書体）
            </div>

            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-5 text-center space-y-3">
              <div className="font-kyokasho text-6xl text-[var(--text-ink)] leading-none">
                写
              </div>
              <div className="font-kyokasho text-lg text-[var(--text-ink)]">
                永・令・北・道・心・糸
              </div>
              <p className="text-xs text-[var(--text-muted)]">
                はらい・はね・とめの形を教科書体で表示しています。
              </p>
            </div>

            <div className="space-y-2 border-t border-[var(--border-hairline)] pt-4 text-xs">
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">名乗り</span>
                <span className="font-medium text-[var(--text-ink)]">
                  {settings.epithet ? `${settings.epithet} · ` : ''}
                  {settings.userName || '未設定'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">明暗</span>
                <span className="font-medium text-[var(--text-ink)]">
                  {settings.themeMode === 'dark' ? 'ダークモード' : 'ライトモード'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">背景色</span>
                <span className="font-medium text-[var(--text-ink)]">
                  {BACKGROUND_TONES.find((t) => t.value === settings.backgroundTone)?.label}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">画面配置</span>
                <span className="font-medium text-[var(--text-ink)]">
                  {settings.handedness === 'left' ? '左利き配置' : '右利き配置'}
                </span>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
