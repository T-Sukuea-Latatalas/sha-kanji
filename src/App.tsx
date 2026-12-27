import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Home,
  ListOrdered,
  Lock,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  PenTool,
  Search,
  Settings,
  Sun,
  Target,
  X,
} from 'lucide-react';
import { KANJI_CATALOG } from './data/kanjiCatalog';
import {
  AppSettings,
  DailyStudyRecord,
  KanjiEntry,
  LearnedSample,
  NavTab,
  TrainingMode,
} from './types/kanji';
import {
  clearLearnedSamples,
  loadLearnedSamples,
  saveLearnedSamples,
} from './utils/handwritingEngine';
import {
  clearAccessToken,
  googleBasicSignIn,
  googleLogout,
  googleSignIn,
  initAuth,
  isAdminUser,
} from './utils/firebaseAuth';
import {
  clearCloudLearnedSamples,
  createCloudUserProfile,
  fetchCloudLearnedSamples,
  fetchGlobalVocabEntries,
  GlobalVocabSourceConfig,
  publishGlobalVocabToCloud,
  recordDailyStudyEventCloud,
  saveCloudLearnedSample,
  subscribeDailyLogs,
  subscribeGlobalVocabSource,
  subscribeUserProfile,
  testFirestoreConnection,
  updateCloudUserProfile,
} from './utils/firestoreSync';
import {
  applyStudyEvent,
  getLocalDateKey,
  getRegisteredProfile,
  loadSettings,
  loadSidebarOpen,
  loadStudyLogs,
  saveRegisteredProfile,
  saveSettings,
  saveSidebarOpen,
  saveStudyLogs,
} from './utils/studyStats';
import { OnboardingGate } from './components/OnboardingGate';
import { HomeView } from './components/HomeView';
import { PracticeView } from './components/PracticeView';
import { IndexView } from './components/IndexView';
import { SearchView } from './components/SearchView';
import { TrainingView } from './components/TrainingView';
import { SettingsView } from './components/SettingsView';
import { VocabManagerView } from './components/VocabManagerView';

const VOCAB_STORAGE_KEY = 'sha_active_vocab_v1';
const VOCAB_VERSION_KEY = 'sha_vocab_version_v1';

const MAIN_NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'ホーム', icon: Home },
  { id: 'practice', label: '学び場', icon: PenTool },
  { id: 'index', label: '索引', icon: ListOrdered },
  { id: 'training', label: '特訓', icon: Target },
  { id: 'search', label: '検索', icon: Search },
];

function loadSavedVocab(): KanjiEntry[] {
  try {
    const raw = window.localStorage.getItem(VOCAB_STORAGE_KEY);
    if (!raw) return KANJI_CATALOG;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return KANJI_CATALOG;
}

function loadSavedVocabVersion(): number {
  try {
    const raw = window.localStorage.getItem(VOCAB_VERSION_KEY);
    const num = raw ? Number(raw) : 0;
    return Number.isFinite(num) ? num : 0;
  } catch {
    return 0;
  }
}

function saveVocabCache(next: KanjiEntry[], versionMs?: number) {
  try {
    window.localStorage.setItem(VOCAB_STORAGE_KEY, JSON.stringify(next));
    if (versionMs !== undefined) {
      window.localStorage.setItem(VOCAB_VERSION_KEY, String(versionMs));
    }
  } catch {
    // ignore quota errors
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => loadSidebarOpen());

  // Quick-launch navigation context
  const [trainingPresetMode, setTrainingPresetMode] = useState<TrainingMode | undefined>(undefined);
  const [searchOpenDraw, setSearchOpenDraw] = useState(false);

  const [entries, setEntries] = useState<KanjiEntry[]>(() => loadSavedVocab());
  const [selectedId, setSelectedId] = useState<string>(() => {
    const initial = loadSavedVocab();
    return initial[0]?.id ?? KANJI_CATALOG[0].id;
  });
  const [learnedSamples, setLearnedSamples] = useState<LearnedSample[]>(() =>
    loadLearnedSamples()
  );
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [studyLogs, setStudyLogs] = useState<Record<string, DailyStudyRecord>>(() =>
    loadStudyLogs()
  );

  // Firebase Auth, cloud profile sync, and global shared vocabulary state
  const [authReady, setAuthReady] = useState(false);
  const [cloudProfileLoaded, setCloudProfileLoaded] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profileRegistered, setProfileRegistered] = useState(false);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [globalVocabSource, setGlobalVocabSource] =
    useState<GlobalVocabSourceConfig | null>(null);

  const profileSyncTimerRef = useRef<number | null>(null);
  const lastFetchedVocabVersionRef = useRef<number>(loadSavedVocabVersion());

  const isDark = settings.themeMode === 'dark';
  const isLeftHanded = settings.handedness === 'left';
  const isAdmin = isAdminUser(user);

  // Startup Firestore connectivity check
  useEffect(() => {
    testFirestoreConnection();
  }, []);

  // Apply light/dark class and paper tone attribute onto <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.setAttribute('data-tone', settings.backgroundTone);
    saveSettings(settings);
  }, [settings, isDark]);

  // Persist sidebar preference locally
  useEffect(() => {
    saveSidebarOpen(sidebarOpen);
  }, [sidebarOpen]);

  // Subscribe to Firebase Auth session (persists login across reloads)
  useEffect(() => {
    const unsub = initAuth((signedInUser, sheetsToken) => {
      setUser(signedInUser);
      setAccessToken(sheetsToken);
      if (!signedInUser) {
        setProfileRegistered(false);
        setCloudProfileLoaded(true);
      } else {
        setCloudProfileLoaded(false);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Subscribe to signed-in user's cloud profile, daily study logs, and learned handwriting samples
  const userUid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !userUid) return;

    const unsubProfile = subscribeUserProfile(
      userUid,
      (cloudProfile) => {
        if (cloudProfile) {
          setSettings({
            userName: cloudProfile.userName,
            epithet: cloudProfile.epithet,
            themeMode: cloudProfile.themeMode,
            backgroundTone: cloudProfile.backgroundTone,
            handedness: cloudProfile.handedness,
          });
          setSidebarOpen(cloudProfile.sidebarOpen);
          saveRegisteredProfile(userUid, cloudProfile.userName, cloudProfile.epithet);
          setProfileRegistered(true);
        } else {
          // Check local cache only as prefill; true returning users on other devices come from Firestore
          const localReg = getRegisteredProfile(userUid);
          if (localReg) {
            setSettings((prev) => ({
              ...prev,
              userName: localReg.userName,
              epithet: localReg.epithet || prev.epithet,
            }));
          }
          setProfileRegistered(false);
        }
        setCloudProfileLoaded(true);
      },
      () => {
        // Fallback gently if offline or rules check fails
        setCloudProfileLoaded(true);
      }
    );

    const unsubLogs = subscribeDailyLogs(
      userUid,
      (cloudLogs) => {
        setStudyLogs(cloudLogs);
        saveStudyLogs(cloudLogs);
      },
      () => {
        // Keep local cache on temporary offline error
      }
    );

    // Load cloud handwriting samples once on login (bounded limit 120)
    fetchCloudLearnedSamples(userUid)
      .then((cloudSamples) => {
        if (cloudSamples.length > 0) {
          setLearnedSamples(cloudSamples);
          saveLearnedSamples(cloudSamples);
        }
      })
      .catch(() => {
        // Keep local cache if offline
      });

    return () => {
      unsubProfile();
      unsubLogs();
    };
  }, [authReady, userUid]);

  // Subscribe to global shared vocabulary source pointer (all devices worldwide see the same sheet)
  useEffect(() => {
    if (!authReady || !userUid) return;

    const unsubGlobal = subscribeGlobalVocabSource(
      (cfg) => {
        setGlobalVocabSource(cfg);
        if (!cfg) return;

        // Fetch fresh global vocab only when updatedAt changed (saves Firestore reads)
        if (
          cfg.updatedAtMs > 0 &&
          cfg.updatedAtMs === lastFetchedVocabVersionRef.current &&
          entries.length > 0
        ) {
          return;
        }

        fetchGlobalVocabEntries()
          .then((cloudEntries) => {
            if (cloudEntries.length > 0) {
              setEntries(cloudEntries);
              setSelectedId((cur) =>
                cloudEntries.some((e) => e.id === cur) ? cur : cloudEntries[0].id
              );
              saveVocabCache(cloudEntries, cfg.updatedAtMs);
              lastFetchedVocabVersionRef.current = cfg.updatedAtMs;
            }
          })
          .catch(() => {
            // Keep cached entries if offline
          });
      },
      () => {
        // Keep cached vocab if offline
      }
    );

    return () => unsubGlobal();
  }, [authReady, userUid]);

  const scheduleCloudProfileUpdate = (
    uid: string,
    patch: Partial<{
      userName: string;
      epithet: string;
      themeMode: AppSettings['themeMode'];
      backgroundTone: AppSettings['backgroundTone'];
      handedness: AppSettings['handedness'];
      sidebarOpen: boolean;
    }>
  ) => {
    if (profileSyncTimerRef.current !== null) {
      window.clearTimeout(profileSyncTimerRef.current);
    }
    profileSyncTimerRef.current = window.setTimeout(() => {
      updateCloudUserProfile(uid, patch).catch(() => {
        // Keep local state if offline
      });
    }, 800);
  };

  const selectedEntry =
    entries.find((e) => e.id === selectedId) ?? entries[0] ?? KANJI_CATALOG[0];

  const handleSettingsChange = (next: AppSettings) => {
    setSettings(next);
    if (user && profileRegistered && next.userName.trim()) {
      saveRegisteredProfile(user.uid, next.userName, next.epithet);
      scheduleCloudProfileUpdate(user.uid, {
        userName: next.userName,
        epithet: next.epithet,
        themeMode: next.themeMode,
        backgroundTone: next.backgroundTone,
        handedness: next.handedness,
      });
    }
  };

  const handleToggleSidebar = (open: boolean) => {
    setSidebarOpen(open);
    if (user && profileRegistered) {
      scheduleCloudProfileUpdate(user.uid, { sidebarOpen: open });
    }
  };

  const handleRecordStudyEvent = (
    event: 'practice' | 'training_correct' | 'training_wrong' | 'learned'
  ) => {
    const todayKey = getLocalDateKey();
    setStudyLogs((prev) => {
      const next = applyStudyEvent(prev, event, todayKey);
      saveStudyLogs(next);
      return next;
    });
    if (user) {
      recordDailyStudyEventCloud(user.uid, event, todayKey).catch(() => {
        // Optimistic local state preserved if offline
      });
    }
  };

  const handleLearnedSampleAdded = (sample: LearnedSample) => {
    if (!user) return;
    saveCloudLearnedSample(user.uid, sample).catch(() => {
      // Local copy kept in handwritingEngine
    });
  };

  const handleEntriesChange = (next: KanjiEntry[]) => {
    setEntries(next);
    if (next.length > 0 && !next.some((e) => e.id === selectedId)) {
      setSelectedId(next[0].id);
    }
    saveVocabCache(next);
  };

  const handlePublishGlobalVocab = async (params: {
    spreadsheetId: string;
    title: string;
    sheetTab: string;
    entries: KanjiEntry[];
  }) => {
    if (!user || !isAdminUser(user)) return;
    await publishGlobalVocabToCloud({
      adminUid: user.uid,
      ...params,
    });
  };

  const handleResetBuiltin = () => {
    setEntries(KANJI_CATALOG);
    setSelectedId(KANJI_CATALOG[0].id);
    try {
      window.localStorage.removeItem(VOCAB_STORAGE_KEY);
      window.localStorage.removeItem(VOCAB_VERSION_KEY);
      lastFetchedVocabVersionRef.current = 0;
    } catch {
      // ignore
    }
  };

  const handleClearLearned = () => {
    clearLearnedSamples();
    setLearnedSamples([]);
    if (user) {
      clearCloudLearnedSamples(user.uid).catch(() => {
        // ignore if offline
      });
    }
  };

  const handleNavigate = (
    tab: NavTab,
    options?: { trainingMode?: TrainingMode; openDrawSearch?: boolean }
  ) => {
    if (tab === 'training') {
      setTrainingPresetMode(options?.trainingMode);
    }
    if (tab === 'search') {
      setSearchOpenDraw(Boolean(options?.openDrawSearch));
    }
    setActiveTab(tab);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePickEntry = (entry: KanjiEntry) => {
    setSelectedId(entry.id);
    handleNavigate('practice');
  };

  const handleToggleThemeQuick = () => {
    handleSettingsChange({
      ...settings,
      themeMode: settings.themeMode === 'dark' ? 'light' : 'dark',
    });
  };

  const handleBasicGoogleLogin = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      const res = await googleBasicSignIn();
      setUser(res.user);
      setCloudProfileLoaded(false);
    } catch {
      setAuthNotice(
        'ログインが取り消されたか、小窓が遮られました。許可を確認してもう一度お試しください。'
      );
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleRegisterProfile = async (userName: string, epithet: string) => {
    if (!user) return;
    const nextSettings: AppSettings = {
      ...settings,
      userName,
      epithet,
    };
    saveRegisteredProfile(user.uid, userName, epithet);
    setSettings(nextSettings);
    setProfileRegistered(true);
    try {
      await createCloudUserProfile(user.uid, nextSettings, sidebarOpen);
    } catch {
      // Profile remains saved locally if network fails momentarily
    }
  };

  const handleAdminSheetsSignIn = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn();
      setUser(result.user);
      setAccessToken(result.accessToken);
    } catch (err) {
      setAuthNotice(
        err instanceof Error
          ? err.message
          : '接続が取り消されたか、小窓が遮られました。許可を確認してもう一度お試しください。'
      );
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleGoogleSignOut = async () => {
    if (profileSyncTimerRef.current !== null) {
      window.clearTimeout(profileSyncTimerRef.current);
      profileSyncTimerRef.current = null;
    }
    await googleLogout();
    setUser(null);
    setAccessToken(null);
    setProfileRegistered(false);
    setCloudProfileLoaded(true);
    setAuthNotice(null);
    setActiveTab('home');
  };

  const handleTokenExpired = () => {
    clearAccessToken();
    setAccessToken(null);
  };

  // Loading state while Firebase resolves existing session & cloud profile
  if (!authReady || (user && !cloudProfileLoaded)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-ink)]">
        <div className="text-center space-y-2">
          <div className="font-kyokasho text-4xl font-semibold">写。</div>
          <p className="text-xs text-[var(--text-muted)]">学習記録を読み込み中…</p>
        </div>
      </div>
    );
  }

  // First-access mandatory Google login gate
  if (!user) {
    return (
      <OnboardingGate
        mode="login"
        isSigningIn={isSigningIn}
        authNotice={authNotice}
        onGoogleLogin={handleBasicGoogleLogin}
        onRegisterProfile={handleRegisterProfile}
        onSignOut={handleGoogleSignOut}
      />
    );
  }

  // Mandatory username registration gate ONLY if user has no cloud profile yet
  if (!profileRegistered) {
    return (
      <OnboardingGate
        mode="register"
        userEmail={user.email}
        initialUserName={settings.userName !== '書生' ? settings.userName : user.displayName ?? ''}
        initialEpithet={settings.epithet || '見習い'}
        isSigningIn={isSigningIn}
        authNotice={authNotice}
        onGoogleLogin={handleBasicGoogleLogin}
        onRegisterProfile={handleRegisterProfile}
        onSignOut={handleGoogleSignOut}
      />
    );
  }

  const sidebarBorderClass = isLeftHanded ? 'border-l' : 'border-r';
  const CloseIcon = isLeftHanded ? PanelRightClose : PanelLeftClose;
  const OpenIcon = isLeftHanded ? PanelRightOpen : PanelLeftOpen;

  const renderSidebarContent = (isDesktop: boolean) => (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-6">
        {/* Brand + Collapse button */}
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={() => handleNavigate('home')}
            className="block rounded-lg px-2 py-1 text-left transition-opacity hover:opacity-85"
          >
            <div className="font-kyokasho text-3xl font-semibold tracking-tight text-[var(--text-ink)] leading-none">
              写。
            </div>
            <div className="mt-1.5 text-xs text-[var(--text-muted)]">
              漢字を、感じろ。
            </div>
          </button>

          {isDesktop ? (
            <button
              type="button"
              onClick={() => handleToggleSidebar(false)}
              aria-label="サイドバーを閉じる"
              title="サイドバーを閉じる"
              className="mt-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-ink)]"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="目録を閉じる"
              className="mt-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-ink)]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* User Profile Summary */}
        <div className="border-y border-[var(--border-hairline)] px-2 py-3">
          <div className="text-[11px] text-[var(--text-muted)] truncate">
            {settings.epithet || '学習者'}
          </div>
          <div className="mt-0.5 font-sans text-sm font-semibold text-[var(--text-ink)] truncate">
            {settings.userName || '書生'}
          </div>
          <div className="mt-0.5 text-[10px] text-[var(--text-muted)] truncate">
            {user.email}
          </div>
        </div>

        {/* Main Navigation */}
        <nav aria-label="主な移動先" className="space-y-1">
          {MAIN_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[var(--accent-ai-soft)] text-[var(--accent-ai)]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-ink)]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Utilities */}
      <div className="space-y-1 border-t border-[var(--border-hairline)] pt-4">
        <button
          type="button"
          onClick={() => handleNavigate('settings')}
          className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
            activeTab === 'settings'
              ? 'bg-[var(--accent-ai-soft)] text-[var(--accent-ai)]'
              : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-ink)]'
          }`}
        >
          <Settings className="h-4 w-4 shrink-0" />
          <span>設定</span>
        </button>

        <button
          type="button"
          onClick={() => handleNavigate('vocab')}
          className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
            activeTab === 'vocab'
              ? 'bg-[var(--accent-ai-soft)] text-[var(--accent-ai)]'
              : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-ink)]'
          }`}
        >
          <span className="inline-flex items-center gap-3">
            <Lock className="h-4 w-4 shrink-0" />
            <span>語彙管理</span>
          </span>
          <span className="text-[10px] text-[var(--text-muted)]">
            {isAdmin && accessToken ? '管理者' : '鍵'}
          </span>
        </button>

        <button
          type="button"
          onClick={handleToggleThemeQuick}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-ink)] whitespace-nowrap"
        >
          {isDark ? <Sun className="h-4 w-4 shrink-0" /> : <Moon className="h-4 w-4 shrink-0" />}
          <span>{isDark ? 'ライトモードにする' : 'ダークモードにする'}</span>
        </button>

        <button
          type="button"
          onClick={handleGoogleSignOut}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--accent-shu)] whitespace-nowrap"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          <span>ログアウト</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-ink)]">
      {/* Mobile Compact Header */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 px-4 backdrop-blur-xs lg:hidden">
        {isLeftHanded ? (
          <>
            <span className="font-kyokasho text-xl font-semibold text-[var(--text-ink)]">
              写。
            </span>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label="移動先を開く"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-hairline)] text-[var(--text-ink)]"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label="移動先を開く"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-hairline)] text-[var(--text-ink)]"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
            <span className="font-kyokasho text-xl font-semibold text-[var(--text-ink)]">
              写。
            </span>
          </>
        )}
      </header>

      {/* Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside
            className={`absolute inset-y-0 w-64 bg-[var(--bg-surface)] shadow-xl ${
              isLeftHanded ? 'right-0' : 'left-0'
            }`}
          >
            {renderSidebarContent(false)}
          </aside>
        </div>
      )}

      {/* Desktop Collapsible Sidebar + Main Layout */}
      <div
        className={`flex min-h-screen w-full ${
          isLeftHanded ? 'lg:flex-row-reverse' : 'lg:flex-row'
        }`}
      >
        {sidebarOpen && (
          <aside
            className={`hidden lg:block lg:sticky lg:top-0 lg:h-screen lg:w-60 lg:shrink-0 border-[var(--border-hairline)] bg-[var(--bg-surface)] ${sidebarBorderClass}`}
          >
            {renderSidebarContent(true)}
          </aside>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          {!sidebarOpen && (
            <div
              className={`hidden lg:flex sticky top-0 z-20 h-12 items-center border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 px-6 backdrop-blur-xs ${
                isLeftHanded ? 'justify-end' : 'justify-start'
              }`}
            >
              <button
                type="button"
                onClick={() => handleToggleSidebar(true)}
                aria-label="サイドバーを開く"
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)] whitespace-nowrap"
              >
                <OpenIcon className="h-4 w-4" />
                <span>目録を開く</span>
              </button>
            </div>
          )}

          <main
            className={`mx-auto w-full flex-1 px-4 py-8 sm:px-6 lg:px-10 ${
              sidebarOpen ? 'max-w-5xl' : 'max-w-6xl'
            }`}
          >
            {activeTab === 'home' && (
              <HomeView
                settings={settings}
                entries={entries}
                selectedEntry={selectedEntry}
                studyLogs={studyLogs}
                learnedTotal={learnedSamples.length}
                onNavigate={handleNavigate}
              />
            )}

            {activeTab === 'practice' && (
              <PracticeView
                entries={entries}
                selectedEntry={selectedEntry}
                onSelectEntry={(e) => setSelectedId(e.id)}
                learnedSamples={learnedSamples}
                onLearnedSamplesChange={setLearnedSamples}
                onLearnedSampleAdded={handleLearnedSampleAdded}
                handedness={settings.handedness}
                darkMode={isDark}
                onRecordStudyEvent={handleRecordStudyEvent}
              />
            )}

            {activeTab === 'index' && (
              <IndexView entries={entries} onPickEntry={handlePickEntry} />
            )}

            {activeTab === 'training' && (
              <TrainingView
                entries={entries}
                learnedSamples={learnedSamples}
                onOpenInPractice={handlePickEntry}
                darkMode={isDark}
                initialMode={trainingPresetMode}
                onRecordStudyEvent={handleRecordStudyEvent}
              />
            )}

            {activeTab === 'search' && (
              <SearchView
                entries={entries}
                learnedSamples={learnedSamples}
                onPickEntry={handlePickEntry}
                handedness={settings.handedness}
                darkMode={isDark}
                initialOpenDraw={searchOpenDraw}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsView settings={settings} onChange={handleSettingsChange} />
            )}

            {activeTab === 'vocab' && (
              <VocabManagerView
                entries={entries}
                onEntriesChange={handleEntriesChange}
                onResetBuiltin={handleResetBuiltin}
                learnedSamples={learnedSamples}
                onClearLearnedSamples={handleClearLearned}
                user={user}
                accessToken={accessToken}
                isSigningIn={isSigningIn}
                authNotice={authNotice}
                globalVocabSource={globalVocabSource}
                onPublishGlobalVocab={handlePublishGlobalVocab}
                onSignIn={handleAdminSheetsSignIn}
                onSignOut={handleGoogleSignOut}
                onTokenExpired={handleTokenExpired}
              />
            )}
          </main>

          <footer className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-[var(--text-muted)] sm:px-6 lg:px-10">
              <span className="font-kyokasho text-sm font-semibold text-[var(--text-ink)]">
                写。　漢字を、感じろ。
              </span>
              <span className="tabular-nums">
                収録語彙 {entries.length} 語 · 手書き学習記録 {learnedSamples.length} 件
              </span>
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
}
