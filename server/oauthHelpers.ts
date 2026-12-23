import crypto from 'node:crypto';

export type GitProviderId = 'github' | 'gitlab' | 'bitbucket' | 'custom';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_SESSIONS = 5000;

export interface ProviderUserInfo {
  username: string;
  name: string;
  email: string;
  avatarUrl?: string;
}

export interface ProviderTokenEntry {
  accessToken: string;
  refreshToken?: string;
  user: ProviderUserInfo;
  connectedAt: number;
}

interface PendingStateEntry {
  provider: GitProviderId;
  nonceHash: string;
  codeVerifier?: string;
  expiresAt: number;
}

interface SessionEntry {
  providers: Partial<Record<GitProviderId, ProviderTokenEntry>>;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __gitdrasilOAuthPendingStates?: Map<string, PendingStateEntry>;
  __gitdrasilOAuthSessions?: Map<string, SessionEntry>;
};

const pendingStates = (globalStore.__gitdrasilOAuthPendingStates ??= new Map());
const sessions = (globalStore.__gitdrasilOAuthSessions ??= new Map());

export const STATE_COOKIE_NAME = 'gitdrasil_oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'gitdrasil_oauth_session';

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return false;
  try {
    const expected = getExpectedOrigin();
    return originHeader === expected;
  } catch {
    return false;
  }
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createPkceChallenge(verifier: string): string {
  return crypto.createHash('sha256').update(verifier, 'ascii').digest('base64url');
}

export function createOAuthState(
  provider: GitProviderId,
  withPkce = false
): { state: string; nonce: string; codeChallenge?: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  const codeVerifier = withPkce ? crypto.randomBytes(32).toString('base64url') : undefined;
  pendingStates.set(state, {
    provider,
    nonceHash: sha256Hex(nonce),
    codeVerifier,
    expiresAt: now + STATE_TTL_MS,
  });
  return {
    state,
    nonce,
    codeChallenge: codeVerifier ? createPkceChallenge(codeVerifier) : undefined,
  };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined
): { valid: true; provider: GitProviderId; codeVerifier?: string } | { valid: false } {
  if (!incomingState || !cookieNonce) return { valid: false };
  const entry = pendingStates.get(incomingState);
  if (!entry) return { valid: false };
  pendingStates.delete(incomingState); // Single-use
  if (entry.expiresAt <= Date.now()) return { valid: false };

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  if (
    expectedBuf.length !== actualBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, actualBuf)
  ) {
    return { valid: false };
  }
  return { valid: true, provider: entry.provider, codeVerifier: entry.codeVerifier };
}

export function getOrCreateSessionId(existingSid: string | undefined): string {
  if (existingSid && sessions.has(existingSid)) {
    const entry = sessions.get(existingSid)!;
    if (entry.expiresAt > Date.now()) return existingSid;
    sessions.delete(existingSid);
  }
  return crypto.randomBytes(32).toString('hex');
}

export function saveProviderToken(
  sessionId: string,
  provider: GitProviderId,
  tokenEntry: ProviderTokenEntry
): void {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  const existing = sessions.get(sessionId);
  const providers = existing ? { ...existing.providers } : {};
  providers[provider] = tokenEntry;
  sessions.set(sessionId, {
    providers,
    expiresAt: now + SESSION_TTL_MS,
  });
}

export function getSessionProviders(
  sessionId: string | undefined
): Partial<Record<GitProviderId, ProviderTokenEntry>> {
  if (!sessionId) return {};
  const entry = sessions.get(sessionId);
  if (!entry) return {};
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return {};
  }
  return entry.providers;
}

export function getProviderToken(
  sessionId: string | undefined,
  provider: GitProviderId
): ProviderTokenEntry | null {
  const providers = getSessionProviders(sessionId);
  return providers[provider] ?? null;
}

export function removeProviderToken(
  sessionId: string | undefined,
  provider: GitProviderId
): void {
  if (!sessionId) return;
  const entry = sessions.get(sessionId);
  if (!entry) return;
  delete entry.providers[provider];
  if (Object.keys(entry.providers).length === 0) {
    sessions.delete(sessionId);
  }
}

export function renderOAuthCallbackHtml(
  success: boolean,
  provider?: GitProviderId,
  errorMessage?: string
): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS', provider }
    : { type: 'OAUTH_AUTH_ERROR', provider, error: errorMessage || 'Authentication failed' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Authentication successful. This window will close automatically.'
    : 'Authentication failed. You can close this window and try again.';

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>Gitdrasil OAuth Callback</title></head>
  <body style="font-family:system-ui,sans-serif;background:#13161e;color:#e6edf7;padding:24px;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
