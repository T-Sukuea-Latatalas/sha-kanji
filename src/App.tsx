import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  BarChart3,
  Home,
  ListOrdered,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  PenTool,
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
import { AnalyticsView } from './components/AnalyticsView';
import { PracticeView } from './components/PracticeView';
import { IndexView } from './components/IndexView';
import { TrainingView } from './components/TrainingView';
import { SettingsView } from './components/SettingsView';
import { AdminView } from './components/AdminView';
import { AdminAuthGate } from './components/AdminAuthGate';
import { ADMIN_SESSION_TIMEOUT_MS, appendAdminAuditLog } from './utils/adminAuth';

const VOCAB_STORAGE_KEY = 'sha_active_vocab_v1';
const VOCAB_VERSION_KEY = 'sha_vocab_version_v1';

const BASE_MAIN_NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'ホーム', icon: Home },
  { id: 'analytics', label: '軌跡', icon: BarChart3 },
  { id: 'practice', label: '学び場', icon: PenTool },
  { id: 'training', label: '特訓', icon: Target },
  { id: 'index', label: '索引', icon: ListOrdered },
];

// Always pin 索引 at the very bottom even when new navigation items are added
const MAIN_NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof Home }> = [
  ...BASE_MAIN_NAV_ITEMS.filter((item) => item.id !== 'index'),
  ...BASE_MAIN_NAV_ITEMS.filter((item) => item.id === 'index'),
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
  const [indexOpenDraw, setIndexOpenDraw] = useState(false);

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

  // Hidden Admin Console state (no sidebar button; unlocked via 5-tap 写。 or Ctrl+Shift+Alt+A + 3-stage auth)
  const [adminGateOpen, setAdminGateOpen] = useState(false);
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const secretTapTimestampsRef = useRef<number[]>([]);
  const adminLockTimerRef = useRef<number | null>(null);

  const isDark = settings.themeMode === 'dark';
  const isLeftHanded = settings.handedness === 'left';
  const isAdmin = isAdminUser(user);

  const handleLockAdmin = () => {
    setAdminUnlocked(false);
    setAdminGateOpen(false);
    if (adminLockTimerRef.current !== null) {
      window.clearTimeout(adminLockTimerRef.current);
      adminLockTimerRef.current = null;
    }
    setActiveTab((cur) => (cur === 'admin' || cur === 'vocab' ? 'home' : cur));
    if (user?.email) {
      appendAdminAuditLog('管理画面をロック', user.email);
    }
  };

  const handleSecretBrandTap = () => {
    const now = Date.now();
    const recent = [...secretTapTimestampsRef.current.filter((t) => now - t < 3500), now];
    secretTapTimestampsRef.current = recent;
    if (recent.length >= 5) {
      secretTapTimestampsRef.current = [];
      if (adminUnlocked && isAdmin) {
        setActiveTab('admin');
      } else {
        setAdminGateOpen(true);
      }
      return true;
    }
    return false;
  };

  // Keyboard shortcut fallback (Ctrl+Shift+Alt+A) for desktop
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.altKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        if (adminUnlocked && isAdmin) {
          setActiveTab('admin');
        } else {
          setAdminGateOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [adminUnlocked, isAdmin]);

  // Auto-lock admin mode after inactivity timeout
  useEffect(() => {
    if (!adminUnlocked) return;
    const resetTimer = () => {
      if (adminLockTimerRef.current !== null) {
        window.clearTimeout(adminLockTimerRef.current);
      }
      adminLockTimerRef.current = window.setTimeout(() => {
        setAdminUnlocked(false);
        setActiveTab((cur) => (cur === 'admin' || cur === 'vocab' ? 'home' : cur));
      }, ADMIN_SESSION_TIMEOUT_MS);
    };
    resetTimer();
    const events = ['pointerdown', 'keydown'];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    return () => {
      if (adminLockTimerRef.current !== null) {
        window.clearTimeout(adminLockTimerRef.current);
        adminLockTimerRef.current = null;
      }
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [adminUnlocked]);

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
    if (tab === 'index') {
      setIndexOpenDraw(Boolean(options?.openDrawSearch));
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
    setAdminUnlocked(false);
    setAdminGateOpen(false);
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

  const renderSidebarContent = (isDesktop: boolean) => {
    const collapsed = isDesktop && !sidebarOpen;

    return (
      <div
        className={`flex h-full flex-col justify-between transition-all duration-300 ease-in-out ${
          collapsed ? 'p-3' : 'p-4'
        }`}
      >
        <div className="space-y-5">
          {/* Brand + Collapse/Expand button */}
          <div
            className={`flex items-center gap-2 ${
              collapsed ? 'flex-col justify-center' : 'justify-between'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                const triggered = handleSecretBrandTap();
                if (!triggered) handleNavigate('home');
              }}
              title="写。ホーム"
              aria-label="写。ホームへ"
              className={`block rounded-lg text-left transition-opacity hover:opacity-85 ${
                collapsed ? 'px-1 py-1 text-center' : 'px-2 py-1'
              }`}
            >
              <div
                className={`font-kyokasho font-semibold tracking-tight text-[var(--text-ink)] leading-none transition-all duration-300 ${
                  collapsed ? 'text-2xl' : 'text-3xl'
                }`}
              >
                {collapsed ? '写' : '写。'}
              </div>
              <div
                className={`overflow-hidden whitespace-nowrap text-xs text-[var(--text-muted)] transition-all duration-300 ${
                  collapsed ? 'mt-0 max-h-0 opacity-0' : 'mt-1.5 max-h-6 opacity-100'
                }`}
              >
                漢字を、感じろ。
              </div>
            </button>

            {isDesktop ? (
              <button
                type="button"
                onClick={() => handleToggleSidebar(!sidebarOpen)}
                aria-label={collapsed ? 'サイドバーを開く' : 'サイドバーを閉じる'}
                title={collapsed ? 'サイドバーを開く' : 'サイドバーを閉じる'}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-ink)]"
              >
                {collapsed ? (
                  <OpenIcon className="h-4 w-4 transition-transform duration-300" />
                ) : (
                  <CloseIcon className="h-4 w-4 transition-transform duration-300" />
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="目録を閉じる"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* User Profile Summary */}
          <div
            className={`overflow-hidden border-y border-[var(--border-hairline)] transition-all duration-300 ${
              collapsed ? 'flex justify-center py-2.5 px-0' : 'px-2 py-3'
            }`}
          >
            {collapsed ? (
              <div
                title={`${settings.userName || '書生'}（${settings.epithet || '学習者'}）`}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--accent-ai-soft)] font-kyokasho text-sm font-semibold text-[var(--accent-ai)]"
              >
                {Array.from(settings.userName || '書')[0]}
              </div>
            ) : (
              <div className="whitespace-nowrap">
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
            )}
          </div>

          {/* Main Navigation (特訓 above 索引; 索引 pinned strictly last) */}
          <nav aria-label="主な移動先" className="space-y-1">
            {MAIN_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  aria-label={item.label}
                  onClick={() => handleNavigate(item.id)}
                  className={`flex w-full items-center rounded-lg py-2.5 text-sm font-medium transition-all duration-200 whitespace-nowrap ${
                    collapsed ? 'justify-center px-0 gap-0' : 'px-3 gap-3'
                  } ${
                    active
                      ? 'bg-[var(--accent-ai-soft)] text-[var(--accent-ai)]'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span
                    className={`overflow-hidden transition-all duration-200 ${
                      collapsed ? 'max-w-0 opacity-0' : 'max-w-[160px] opacity-100'
                    }`}
                  >
                    {item.label}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Utilities */}
        <div className="space-y-1 border-t border-[var(--border-hairline)] pt-4">
          <button
            type="button"
            title="設定"
            aria-label="設定"
            onClick={() => handleNavigate('settings')}
            className={`flex w-full items-center rounded-lg py-2.5 text-sm font-medium transition-all duration-200 whitespace-nowrap ${
              collapsed ? 'justify-center px-0 gap-0' : 'px-3 gap-3'
            } ${
              activeTab === 'settings'
                ? 'bg-[var(--accent-ai-soft)] text-[var(--accent-ai)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-ink)]'
            }`}
          >
            <Settings className="h-4 w-4 shrink-0" />
            <span
              className={`overflow-hidden transition-all duration-200 ${
                collapsed ? 'max-w-0 opacity-0' : 'max-w-[160px] opacity-100'
              }`}
            >
              設定
            </span>
          </button>

          <button
            type="button"
            title={isDark ? 'ライトモードにする' : 'ダークモードにする'}
            aria-label={isDark ? 'ライトモードにする' : 'ダークモードにする'}
            onClick={handleToggleThemeQuick}
            className={`flex w-full items-center rounded-lg py-2 text-xs font-medium text-[var(--text-muted)] transition-all duration-200 hover:bg-[var(--bg-subtle)] hover:text-[var(--text-ink)] whitespace-nowrap ${
              collapsed ? 'justify-center px-0 gap-0' : 'px-3 gap-3'
            }`}
          >
            {isDark ? <Sun className="h-4 w-4 shrink-0" /> : <Moon className="h-4 w-4 shrink-0" />}
            <span
              className={`overflow-hidden transition-all duration-200 ${
                collapsed ? 'max-w-0 opacity-0' : 'max-w-[160px] opacity-100'
              }`}
            >
              {isDark ? 'ライトモードにする' : 'ダークモードにする'}
            </span>
          </button>

          <button
            type="button"
            title="ログアウト"
            aria-label="ログアウト"
            onClick={handleGoogleSignOut}
            className={`flex w-full items-center rounded-lg py-2 text-xs font-medium text-[var(--text-muted)] transition-all duration-200 hover:bg-[var(--bg-subtle)] hover:text-[var(--accent-shu)] whitespace-nowrap ${
              collapsed ? 'justify-center px-0 gap-0' : 'px-3 gap-3'
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            <span
              className={`overflow-hidden transition-all duration-200 ${
                collapsed ? 'max-w-0 opacity-0' : 'max-w-[160px] opacity-100'
              }`}
            >
              ログアウト
            </span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-ink)]">
      {/* Mobile Compact Header */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 px-4 backdrop-blur-xs lg:hidden">
        {isLeftHanded ? (
          <>
            <button
              type="button"
              onClick={handleSecretBrandTap}
              className="font-kyokasho text-xl font-semibold text-[var(--text-ink)] select-none"
            >
              写。
            </button>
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
            <button
              type="button"
              onClick={handleSecretBrandTap}
              className="font-kyokasho text-xl font-semibold text-[var(--text-ink)] select-none"
            >
              写。
            </button>
          </>
        )}
      </header>

      {/* Mobile Slide-Over Drawer (animated) */}
      <div
        className={`fixed inset-0 z-40 transition-opacity duration-300 lg:hidden ${
          mobileMenuOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        }`}
        aria-hidden={!mobileMenuOpen}
      >
        <div
          className="absolute inset-0 bg-black/40"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
        <aside
          className={`absolute inset-y-0 w-64 bg-[var(--bg-surface)] shadow-xl transition-transform duration-300 ease-in-out ${
            isLeftHanded
              ? `right-0 ${mobileMenuOpen ? 'translate-x-0' : 'translate-x-full'}`
              : `left-0 ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}`
          }`}
        >
          {renderSidebarContent(false)}
        </aside>
      </div>

      {/* Desktop Animated Collapsible Icon-Rail Sidebar + Main Layout */}
      <div
        className={`flex min-h-screen w-full ${
          isLeftHanded ? 'lg:flex-row-reverse' : 'lg:flex-row'
        }`}
      >
        <aside
          data-testid="desktop-sidebar"
          data-collapsed={sidebarOpen ? 'false' : 'true'}
          className={`hidden lg:block lg:sticky lg:top-0 lg:h-screen lg:shrink-0 overflow-hidden border-[var(--border-hairline)] bg-[var(--bg-surface)] transition-[width] duration-300 ease-in-out ${sidebarBorderClass} ${
            sidebarOpen ? 'lg:w-60' : 'lg:w-[72px]'
          }`}
        >
          {renderSidebarContent(true)}
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <main
            className={`mx-auto w-full flex-1 px-4 transition-[max-width] duration-300 sm:px-6 lg:px-10 ${
              activeTab === 'settings' ? 'py-4 lg:py-6' : 'py-8'
            } ${sidebarOpen ? 'max-w-5xl' : 'max-w-6xl'}`}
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

            {activeTab === 'analytics' && (
              <AnalyticsView
                entries={entries}
                studyLogs={studyLogs}
                learnedSamples={learnedSamples}
                onPickEntry={handlePickEntry}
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
              <IndexView
                entries={entries}
                learnedSamples={learnedSamples}
                onPickEntry={handlePickEntry}
                handedness={settings.handedness}
                darkMode={isDark}
                initialOpenDraw={indexOpenDraw}
              />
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

            {activeTab === 'settings' && (
              <SettingsView settings={settings} onChange={handleSettingsChange} />
            )}

            {(activeTab === 'admin' || activeTab === 'vocab') && adminUnlocked && isAdmin && (
              <AdminView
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
                onLockAdmin={handleLockAdmin}
              />
            )}
          </main>

          {activeTab !== 'settings' && (
            <footer className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]">
              <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-4 text-xs text-[var(--text-muted)] sm:px-6 lg:px-10">
                <span className="font-kyokasho text-sm font-semibold text-[var(--text-ink)]">
                  写。
                </span>
              </div>
            </footer>
          )}
        </div>
      </div>

      {/* Hidden Multi-Stage Admin Auth Gate */}
      <AdminAuthGate
        open={adminGateOpen}
        user={user}
        isSigningIn={isSigningIn}
        onClose={() => setAdminGateOpen(false)}
        onSignInAdmin={handleAdminSheetsSignIn}
        onUnlocked={() => {
          setAdminGateOpen(false);
          setAdminUnlocked(true);
          setActiveTab('admin');
        }}
      />
    </div>
  );
}
