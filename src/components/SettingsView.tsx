import React, { useState } from 'react';
import { Moon, Palette, SlidersHorizontal, Sun, UserRound } from 'lucide-react';
import { AppSettings, BackgroundTone, Handedness, ThemeMode } from '../types/kanji';
import { BACKGROUND_TONES, EPITHET_PRESETS } from '../utils/studyStats';

interface SettingsViewProps {
  settings: AppSettings;
  onChange: (next: AppSettings) => void;
}

type SettingsSectionId = 'profile' | 'appearance' | 'layout';

const SECTIONS: Array<{
  id: SettingsSectionId;
  label: string;
  desc: string;
  icon: typeof UserRound;
}> = [
  { id: 'profile', label: '名乗り', desc: '名前と二つ名', icon: UserRound },
  { id: 'appearance', label: '外観', desc: '明暗と背景色', icon: Palette },
  { id: 'layout', label: '配置', desc: '利き手の切り替え', icon: SlidersHorizontal },
];

export const SettingsView: React.FC<SettingsViewProps> = ({ settings, onChange }) => {
  const [activeSection, setActiveSection] = useState<SettingsSectionId>('profile');

  const update = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    onChange({ ...settings, [key]: value });
  };

  const activeToneMeta = BACKGROUND_TONES.find((t) => t.value === settings.backgroundTone);

  return (
    <div className="flex flex-col gap-5 lg:h-[calc(100vh-3rem)] lg:overflow-hidden">
      <section className="shrink-0 border-b border-[var(--border-hairline)] pb-4">
        <h1 className="font-kyokasho text-3xl font-semibold text-[var(--text-ink)]">設定</h1>
      </section>

      {/* Split View Container fitting cleanly in one viewport on desktop */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[240px_1fr]">
        {/* Left Navigation Pane */}
        <aside className="flex flex-col justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 lg:overflow-y-auto">
          <nav
            aria-label="設定項目"
            className="grid grid-cols-3 gap-1.5 lg:flex lg:flex-col lg:gap-1"
          >
            {SECTIONS.map((sec) => {
              const Icon = sec.icon;
              const active = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  data-testid={`settings-tab-${sec.id}`}
                  onClick={() => setActiveSection(sec.id)}
                  className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-left transition-colors ${
                    active
                      ? 'bg-[var(--accent-ai-soft)] text-[var(--accent-ai)]'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium leading-tight truncate">{sec.label}</div>
                    <div className="hidden text-[11px] opacity-75 lg:block truncate">
                      {sec.desc}
                    </div>
                  </div>
                </button>
              );
            })}
          </nav>

          {/* Compact live preview summary at bottom of left pane */}
          <div className="mt-4 hidden space-y-2 border-t border-[var(--border-hairline)] pt-3 px-2 lg:block">
            <div className="text-[11px] text-[var(--text-muted)] truncate">
              {settings.epithet || '学習者'}
            </div>
            <div className="font-sans text-sm font-semibold text-[var(--text-ink)] truncate">
              {settings.userName || '書生'}
            </div>
            <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
              <span>{settings.themeMode === 'dark' ? 'ダーク' : 'ライト'}</span>
              <span aria-hidden="true">·</span>
              <span>{activeToneMeta?.label ?? '素紙'}</span>
              <span aria-hidden="true">·</span>
              <span>{settings.handedness === 'left' ? '左利き' : '右利き'}</span>
            </div>
          </div>
        </aside>

        {/* Right Detail Pane */}
        <section className="flex min-h-0 flex-col rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 lg:overflow-y-auto">
          {activeSection === 'profile' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-lg font-semibold text-[var(--text-ink)]">
                  ユーザー名と二つ名
                </h2>
              </div>

              <div className="grid max-w-2xl grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--text-muted)]">
                  ユーザー名
                  <input
                    type="text"
                    maxLength={24}
                    value={settings.userName}
                    onChange={(e) => update('userName', e.target.value)}
                    placeholder="例：書生"
                    className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm font-normal text-[var(--text-ink)]"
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
                    className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm font-normal text-[var(--text-ink)]"
                  />
                </label>
              </div>

              <div className="max-w-2xl space-y-2.5">
                <div className="text-xs font-medium text-[var(--text-muted)]">二つ名の例</div>
                <div className="flex flex-wrap gap-2">
                  {EPITHET_PRESETS.map((preset) => {
                    const active = settings.epithet === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => update('epithet', preset)}
                        className={`rounded-md border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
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
            </div>
          )}

          {activeSection === 'appearance' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-lg font-semibold text-[var(--text-ink)]">明暗と背景色</h2>
              </div>

              <div className="max-w-2xl space-y-2.5">
                <div className="text-xs font-medium text-[var(--text-muted)]">表示モード</div>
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
              </div>

              <div className="max-w-2xl space-y-2.5">
                <div className="text-xs font-medium text-[var(--text-muted)]">和紙の地色</div>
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
                        className={`flex items-center gap-3 rounded-xl border p-3.5 text-left transition-colors ${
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
              </div>
            </div>
          )}

          {activeSection === 'layout' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-lg font-semibold text-[var(--text-ink)]">
                  利き手と画面配置
                </h2>
              </div>

              <div className="grid max-w-2xl grid-cols-1 gap-3 sm:grid-cols-2">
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
                      className={`rounded-xl border p-5 text-left transition-colors ${
                        active
                          ? 'border-[var(--accent-ai)] bg-[var(--accent-ai-soft)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--accent-ai)]/50'
                      }`}
                    >
                      <div className="text-sm font-semibold text-[var(--text-ink)]">{label}</div>
                      <div className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                        {desc}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
