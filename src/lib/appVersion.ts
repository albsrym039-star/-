import { toAsciiDigits } from './firebase';

export const BUILT_IN_APP_VERSION = '1.0.0';
const SEEN_VERSION_STORAGE_KEY = 'smart_debt_seen_app_version_v1';

export interface SeenAppVersionState {
  version: string;
  apkUrl: string;
  configRevision: number;
}

export function normalizeVersionLabel(raw: string): string {
  return toAsciiDigits(raw || '')
    .trim()
    .replace(/^v/i, '')
    .replace(/\s+/g, '');
}

/**
 * Compares dotted version strings numerically (e.g., "1.10.0" > "1.2.0").
 * Returns > 0 if a > b, < 0 if a < b, 0 if equal.
 */
export function compareVersions(a: string, b: string): number {
  const normA = normalizeVersionLabel(a);
  const normB = normalizeVersionLabel(b);
  if (!normA && !normB) return 0;
  if (!normA) return -1;
  if (!normB) return 1;
  if (normA === normB) return 0;

  const partsA = normA.split(/[.\-_]/).map((p) => Number.parseInt(p, 10));
  const partsB = normB.split(/[.\-_]/).map((p) => Number.parseInt(p, 10));
  const maxLen = Math.max(partsA.length, partsB.length);

  for (let i = 0; i < maxLen; i += 1) {
    const numA = Number.isFinite(partsA[i]) ? partsA[i] : 0;
    const numB = Number.isFinite(partsB[i]) ? partsB[i] : 0;
    if (numA !== numB) {
      return numA > numB ? 1 : -1;
    }
  }
  return 0;
}

export function loadSeenVersionState(): SeenAppVersionState {
  try {
    const raw = window.localStorage.getItem(SEEN_VERSION_STORAGE_KEY);
    if (!raw) {
      return {
        version: BUILT_IN_APP_VERSION,
        apkUrl: '',
        configRevision: 0,
      };
    }
    const parsed = JSON.parse(raw) as Partial<SeenAppVersionState>;
    return {
      version:
        typeof parsed.version === 'string' && parsed.version.trim()
          ? normalizeVersionLabel(parsed.version)
          : BUILT_IN_APP_VERSION,
      apkUrl: typeof parsed.apkUrl === 'string' ? parsed.apkUrl.trim() : '',
      configRevision:
        typeof parsed.configRevision === 'number' && Number.isFinite(parsed.configRevision)
          ? parsed.configRevision
          : 0,
    };
  } catch {
    return {
      version: BUILT_IN_APP_VERSION,
      apkUrl: '',
      configRevision: 0,
    };
  }
}

export function saveSeenVersionState(next: SeenAppVersionState): SeenAppVersionState {
  const clean: SeenAppVersionState = {
    version: normalizeVersionLabel(next.version) || BUILT_IN_APP_VERSION,
    apkUrl: (next.apkUrl || '').trim(),
    configRevision: Number.isFinite(next.configRevision) ? next.configRevision : 0,
  };
  try {
    window.localStorage.setItem(SEEN_VERSION_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota or restricted context errors.
  }
  return clean;
}

export function hasNewerAppVersion(
  latest: { appVersionLabel: string; apkDownloadUrl: string; configRevision: number },
  seen: SeenAppVersionState,
): boolean {
  const latestVersion = normalizeVersionLabel(latest.appVersionLabel);
  if (latestVersion && compareVersions(latestVersion, seen.version) > 0) {
    return true;
  }

  const latestApk = (latest.apkDownloadUrl || '').trim();
  if (seen.apkUrl && latestApk && latestApk !== seen.apkUrl) {
    return true;
  }

  if (
    seen.configRevision > 0 &&
    latest.configRevision > seen.configRevision &&
    latestVersion &&
    latestVersion !== seen.version
  ) {
    return true;
  }

  return false;
}
