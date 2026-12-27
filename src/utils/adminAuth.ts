export const ADMIN_SECURITY_LOCAL_KEY = 'sha_admin_security_v1';
export const ADMIN_AUDIT_LOCAL_KEY = 'sha_admin_audit_v1';
export const ADMIN_SESSION_TIMEOUT_MS = 15 * 60 * 1000; // 15 minutes

export interface AdminSecurityConfig {
  patternHash: string;
  passcodeHash: string;
  updatedAtMs: number;
  updatedByUid: string;
}

export interface AdminAuditEntry {
  at: number;
  action: string;
  email: string;
}

/**
 * Pure Web Crypto SHA-256 hex digest (works in browsers and Node 18+).
 */
export async function sha256Hex(input: string): Promise<string> {
  const normalized = input.trim();
  const bytes = new TextEncoder().encode(`sha-admin-v1::${normalized}`);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Serialize a 3x3 tap sequence (cell indexes 0..8) into a canonical key string.
 */
export function serializeTapPattern(cells: number[]): string {
  return cells.join('-');
}

export function isValidTapPattern(cells: number[]): boolean {
  if (cells.length < 4 || cells.length > 9) return false;
  return cells.every((c) => Number.isInteger(c) && c >= 0 && c <= 8);
}

export function isValidPasscode(raw: string): { valid: boolean; error?: string } {
  const clean = raw.trim();
  if (clean.length < 6) {
    return { valid: false, error: 'パスフレーズは6文字以上で設定してください。' };
  }
  if (clean.length > 64) {
    return { valid: false, error: 'パスフレーズは64文字以内で設定してください。' };
  }
  return { valid: true };
}

export function loadLocalAdminSecurity(): AdminSecurityConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(ADMIN_SECURITY_LOCAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AdminSecurityConfig>;
    if (
      typeof parsed.patternHash === 'string' &&
      parsed.patternHash.length === 64 &&
      typeof parsed.passcodeHash === 'string' &&
      parsed.passcodeHash.length === 64
    ) {
      return {
        patternHash: parsed.patternHash,
        passcodeHash: parsed.passcodeHash,
        updatedAtMs: typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : 0,
        updatedByUid: typeof parsed.updatedByUid === 'string' ? parsed.updatedByUid : '',
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function saveLocalAdminSecurity(cfg: AdminSecurityConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ADMIN_SECURITY_LOCAL_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}

/**
 * Load hashed admin security config from Firestore (strictly isAdmin() in firestore.rules),
 * falling back to localStorage cache if offline.
 */
export async function fetchAdminSecurityConfig(): Promise<AdminSecurityConfig | null> {
  try {
    const [{ doc, getDoc }, { db }] = await Promise.all([
      import('firebase/firestore'),
      import('./firestoreSync'),
    ]);
    const snap = await getDoc(doc(db, 'adminConfig', 'security'));
    if (snap.exists()) {
      const data = snap.data();
      if (
        typeof data.patternHash === 'string' &&
        data.patternHash.length === 64 &&
        typeof data.passcodeHash === 'string' &&
        data.passcodeHash.length === 64
      ) {
        const cfg: AdminSecurityConfig = {
          patternHash: data.patternHash,
          passcodeHash: data.passcodeHash,
          updatedAtMs:
            typeof data.updatedAt?.toMillis === 'function'
              ? data.updatedAt.toMillis()
              : Date.now(),
          updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : '',
        };
        saveLocalAdminSecurity(cfg);
        return cfg;
      }
    }
  } catch {
    // Offline or not yet provisioned; fallback below
  }
  return loadLocalAdminSecurity();
}

/**
 * Save hashed 3x3 pattern + passcode to Firestore (admin-only) and localStorage cache.
 * No plaintext secret is ever persisted.
 */
export async function saveAdminSecurityConfig(params: {
  uid: string;
  patternCells: number[];
  passcode: string;
}): Promise<AdminSecurityConfig> {
  const patternHash = await sha256Hex(serializeTapPattern(params.patternCells));
  const passcodeHash = await sha256Hex(params.passcode);
  const cfg: AdminSecurityConfig = {
    patternHash,
    passcodeHash,
    updatedAtMs: Date.now(),
    updatedByUid: params.uid,
  };
  saveLocalAdminSecurity(cfg);
  try {
    const [{ doc, serverTimestamp, setDoc }, { db }] = await Promise.all([
      import('firebase/firestore'),
      import('./firestoreSync'),
    ]);
    await setDoc(doc(db, 'adminConfig', 'security'), {
      patternHash,
      passcodeHash,
      updatedByUid: params.uid,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Keep local copy if offline
  }
  return cfg;
}

export async function verifyAdminPattern(
  cfg: AdminSecurityConfig,
  cells: number[]
): Promise<boolean> {
  const h = await sha256Hex(serializeTapPattern(cells));
  return h === cfg.patternHash;
}

export async function verifyAdminPasscode(
  cfg: AdminSecurityConfig,
  passcode: string
): Promise<boolean> {
  const h = await sha256Hex(passcode);
  return h === cfg.passcodeHash;
}

export function loadAdminAuditLog(): AdminAuditEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(ADMIN_AUDIT_LOCAL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 30);
  } catch {
    return [];
  }
}

export function appendAdminAuditLog(action: string, email: string): AdminAuditEntry[] {
  const current = loadAdminAuditLog();
  const next: AdminAuditEntry[] = [{ at: Date.now(), action, email }, ...current].slice(0, 30);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(ADMIN_AUDIT_LOCAL_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  return next;
}
