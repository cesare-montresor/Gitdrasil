import 'dotenv/config';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { createServer as createViteServer } from 'vite';
import {
  GitProviderId,
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  getOrCreateSessionId,
  getProviderToken,
  getRedirectUri,
  getSessionProviders,
  isAllowedRequestOrigin,
  removeProviderToken,
  renderOAuthCallbackHtml,
  saveProviderToken,
} from './server/oauthHelpers.ts';
import {
  addProviderSshKey,
  cloneProviderRepo,
  fetchProviderUser,
  getProviderConfig,
  isProviderConfigured,
  listProviderRepos,
  listProviderSshKeys,
} from './server/gitProviders.ts';
import {
  assertSafePublicHttpsUrl,
  generateSshKeypair,
  validateOpenSshPublicKey,
} from './server/sshHelpers.ts';
import {
  AiProviderBackend,
  generateCommitMessage,
  generateConflictAdvice,
  generateFileHistorySummary,
  generateMergeReviewAdvice,
  getAiBackendsStatus,
} from './server/aiService.ts';

const VALID_PROVIDERS = new Set<GitProviderId>(['github', 'gitlab', 'bitbucket', 'custom']);
const VALID_AI_BACKENDS = new Set<AiProviderBackend>(['gemini', 'openai', 'anthropic']);

function parseProviderParam(raw: unknown): GitProviderId | null {
  if (typeof raw === 'string' && VALID_PROVIDERS.has(raw as GitProviderId)) {
    return raw as GitProviderId;
  }
  return null;
}

const app = express();
// Required behind AI Studio's Nginx TLS-terminating reverse proxy so Secure cookies emit
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

/* -------------------------------------------------------------------------- */
/* 1. Multi-Provider 3P OAuth Routes (GitHub, GitLab, Bitbucket, Self-Hosted) */
/* -------------------------------------------------------------------------- */

app.get('/api/auth/status', (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const sessionProviders = getSessionProviders(sid);

  const providers = (['github', 'gitlab', 'bitbucket', 'custom'] as GitProviderId[]).map((id) => {
    const cfg = getProviderConfig(id);
    const tokenEntry = sessionProviders[id];
    const configured = isProviderConfigured(id);
    return {
      id,
      label: cfg.label,
      configured,
      connected: Boolean(tokenEntry),
      user: tokenEntry?.user ?? null,
      clientIdEnv: cfg.clientIdEnv,
      clientSecretEnv: cfg.clientSecretEnv,
      developerPortalUrl: cfg.developerPortalUrl,
      baseUrl: cfg.baseUrl ?? null,
      apiFlavor: cfg.apiFlavor ?? null,
      supportsSshKeyApi: Boolean(cfg.supportsSshKeyApi),
    };
  });

  res.json({
    callbackUrl: getRedirectUri('/auth/callback'),
    providers,
  });
});

app.get('/api/auth/:provider/url', async (req, res) => {
  const provider = parseProviderParam(req.params.provider);
  if (!provider) {
    res.status(400).json({ error: 'Unsupported Git provider.' });
    return;
  }
  const cfg = getProviderConfig(provider);
  const clientId = process.env[cfg.clientIdEnv];
  const clientSecret = process.env[cfg.clientSecretEnv];
  if (!clientId || !clientSecret || !cfg.authorizeUrl || !cfg.tokenUrl) {
    const extra = provider === 'custom' ? ' (plus CUSTOM_GIT_BASE_URL)' : '';
    res.status(400).json({
      error: `${cfg.label} OAuth is not configured yet. Add ${cfg.clientIdEnv} and ${cfg.clientSecretEnv}${extra} in Settings > Secrets.`,
    });
    return;
  }

  try {
    if (provider === 'custom') {
      await assertSafePublicHttpsUrl(cfg.authorizeUrl);
      await assertSafePublicHttpsUrl(cfg.tokenUrl);
    }
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Invalid custom OAuth endpoint URL.',
    });
    return;
  }

  const { state, nonce, codeChallenge } = createOAuthState(provider, Boolean(cfg.usePkce));
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_BASE,
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getRedirectUri('/auth/callback'),
    response_type: 'code',
    scope: cfg.scope,
    state,
  });
  if (codeChallenge) {
    params.set('code_challenge', codeChallenge);
    params.set('code_challenge_method', 'S256');
  }

  res.json({ url: `${cfg.authorizeUrl}?${params.toString()}` });
});

// Unified callback handler for all Git providers (registered with and without trailing slash)
app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

  const stateCheck = consumeOAuthState(state, stateNonce);
  if (error || !code || !stateCheck.valid) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, undefined, error || 'Invalid or expired OAuth state'));
    return;
  }

  const provider = stateCheck.provider;
  const cfg = getProviderConfig(provider);
  const clientId = process.env[cfg.clientIdEnv] || '';
  const clientSecret = process.env[cfg.clientSecretEnv] || '';

  try {
    if (provider === 'custom') {
      await assertSafePublicHttpsUrl(cfg.tokenUrl);
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    };
    const bodyParams = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: getRedirectUri('/auth/callback'),
    });
    if (stateCheck.codeVerifier) {
      bodyParams.set('code_verifier', stateCheck.codeVerifier);
    }

    if (cfg.useBasicAuthForToken) {
      headers.Authorization = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`;
    } else {
      bodyParams.set('client_id', clientId);
      bodyParams.set('client_secret', clientSecret);
    }

    const tokenResp = await fetch(cfg.tokenUrl, {
      method: 'POST',
      headers,
      body: bodyParams,
    });

    const tokenData = (await tokenResp.json()) as {
      access_token?: string;
      refresh_token?: string;
      error?: string;
      error_description?: string;
    };

    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(tokenData.error_description || tokenData.error || 'Token exchange failed');
    }

    const user = await fetchProviderUser(provider, tokenData.access_token);
    const existingSid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const sessionId = getOrCreateSessionId(existingSid);

    saveProviderToken(sessionId, provider, {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token,
      user,
      connectedAt: Date.now(),
    });

    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.type('html').send(renderOAuthCallbackHtml(true, provider));
  } catch (err) {
    console.error(`OAuth callback error (${provider}):`, err);
    // Return 500 (never 502/503/504) to avoid Nginx warmup interception
    res
      .status(500)
      .type('html')
      .send(
        renderOAuthCallbackHtml(
          false,
          provider,
          err instanceof Error ? err.message : 'OAuth token exchange failed'
        )
      );
  }
});

app.post('/api/auth/:provider/logout', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const provider = parseProviderParam(req.params.provider);
  if (!provider) {
    res.status(400).json({ error: 'Unsupported provider' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  removeProviderToken(sid, provider);
  const remaining = getSessionProviders(sid);
  if (Object.keys(remaining).length === 0) {
    res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
  }
  res.json({ ok: true });
});

/* -------------------------------------------------------------------------- */
/* 2. Git Service API Proxies (Public + Private Repos & SSH Key Sync)         */
/* -------------------------------------------------------------------------- */

app.get('/api/providers/:provider/repos', async (req, res) => {
  const provider = parseProviderParam(req.params.provider);
  if (!provider) {
    res.status(400).json({ error: 'Unsupported Git provider.' });
    return;
  }
  const cfg = getProviderConfig(provider);
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const tokenEntry = getProviderToken(sid, provider);
  if (!tokenEntry) {
    res.status(401).json({
      error: `Connect your ${cfg.label} account to browse private and personal repositories.`,
    });
    return;
  }

  try {
    const search = typeof req.query['q'] === 'string' ? req.query['q'] : '';
    const repos = await listProviderRepos(provider, tokenEntry.accessToken, search);
    res.json({ repos });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : `Failed to load ${cfg.label} repositories.`,
    });
  }
});

app.post('/api/providers/:provider/clone', async (req, res) => {
  const provider = parseProviderParam(req.params.provider);
  if (!provider) {
    res.status(400).json({ error: 'Unsupported Git provider.' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  if (sid && !isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }

  const repoSpec = typeof req.body?.repoSpec === 'string' ? req.body.repoSpec : '';
  if (!repoSpec.trim()) {
    res.status(400).json({ error: 'Repository path or URL is required.' });
    return;
  }

  const cfg = getProviderConfig(provider);
  const tokenEntry = getProviderToken(sid, provider);
  try {
    const payload = await cloneProviderRepo(provider, repoSpec, tokenEntry?.accessToken);
    res.json({ repository: payload });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to clone repository.';
    const needsAuthHint =
      !tokenEntry &&
      (msg.includes('404') || msg.includes('401') || msg.includes('403') || msg.toLowerCase().includes('not found'));
    res.status(400).json({
      error: needsAuthHint
        ? `${msg} — If this is a private repository, connect your ${cfg.label} account first.`
        : msg,
    });
  }
});

app.post('/api/ssh/generate-keypair', (req, res) => {
  if (req.headers.origin && !isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const algorithm = req.body?.algorithm === 'rsa' ? 'rsa' : 'ed25519';
  const comment = typeof req.body?.comment === 'string' ? req.body.comment : 'gitdrasil@local';
  try {
    const pair = generateSshKeypair(algorithm, comment);
    res.setHeader('Cache-Control', 'no-store');
    res.json(pair);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to generate SSH keypair.',
    });
  }
});

app.get('/api/providers/:provider/ssh-keys', async (req, res) => {
  const provider = parseProviderParam(req.params.provider);
  if (!provider) {
    res.status(400).json({ error: 'Unsupported Git provider.' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const tokenEntry = getProviderToken(sid, provider);
  if (!tokenEntry) {
    res.status(401).json({ error: 'Connect this provider via OAuth first to manage SSH keys.' });
    return;
  }
  try {
    const keys = await listProviderSshKeys(provider, tokenEntry.accessToken);
    res.json({ keys });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to list remote SSH keys.',
    });
  }
});

app.post('/api/providers/:provider/ssh-keys', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const provider = parseProviderParam(req.params.provider);
  if (!provider) {
    res.status(400).json({ error: 'Unsupported Git provider.' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const tokenEntry = getProviderToken(sid, provider);
  if (!tokenEntry) {
    res.status(401).json({ error: 'Connect this provider via OAuth first to upload an SSH key.' });
    return;
  }

  const title = typeof req.body?.title === 'string' ? req.body.title : 'Gitdrasil SSH Key';
  const validPub = validateOpenSshPublicKey(typeof req.body?.publicKey === 'string' ? req.body.publicKey : '');
  if (!validPub) {
    res.status(400).json({
      error: 'Invalid OpenSSH public key. Paste a valid ssh-ed25519, ssh-rsa, or ecdsa key line.',
    });
    return;
  }

  try {
    const created = await addProviderSshKey(provider, tokenEntry.accessToken, title, validPub);
    res.json({ key: created });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to upload SSH public key.',
    });
  }
});

/* -------------------------------------------------------------------------- */
/* 3. Server-Side AI Assistant Endpoints (Commit Messages & Conflict Advice)  */
/* -------------------------------------------------------------------------- */

app.get('/api/ai/status', (_req, res) => {
  res.json({ backends: getAiBackendsStatus() });
});

app.post('/api/ai/commit-message', async (req, res) => {
  const backendRaw = typeof req.body?.backend === 'string' ? req.body.backend : 'gemini';
  const backend: AiProviderBackend = VALID_AI_BACKENDS.has(backendRaw as AiProviderBackend)
    ? (backendRaw as AiProviderBackend)
    : 'gemini';
  const style =
    req.body?.style === 'concise' || req.body?.style === 'detailed'
      ? req.body.style
      : 'conventional';
  const branchName = typeof req.body?.branchName === 'string' ? req.body.branchName : 'main';
  const changes = Array.isArray(req.body?.changes) ? req.body.changes : [];

  if (changes.length === 0) {
    res.status(400).json({ error: 'No staged or unstaged changes provided to analyze.' });
    return;
  }

  try {
    const result = await generateCommitMessage({
      backend,
      style,
      branchName,
      changes: changes.slice(0, 15).map((c: Record<string, unknown>) => ({
        path: String(c?.path || ''),
        status: String(c?.status || 'modified'),
        diffPreview: String(c?.diffPreview || ''),
      })),
    });
    res.json(result);
  } catch (err) {
    console.error('AI commit-message error:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to generate commit message.',
    });
  }
});

app.post('/api/ai/conflict-advice', async (req, res) => {
  const backendRaw = typeof req.body?.backend === 'string' ? req.body.backend : 'gemini';
  const backend: AiProviderBackend = VALID_AI_BACKENDS.has(backendRaw as AiProviderBackend)
    ? (backendRaw as AiProviderBackend)
    : 'gemini';

  const filePath = typeof req.body?.path === 'string' ? req.body.path : '';
  if (!filePath) {
    res.status(400).json({ error: 'Conflicted file path is required.' });
    return;
  }

  try {
    const result = await generateConflictAdvice({
      backend,
      path: filePath,
      targetBranch: String(req.body?.targetBranch || 'main'),
      sourceBranch: String(req.body?.sourceBranch || 'feature'),
      baseContent: String(req.body?.baseContent || ''),
      oursContent: String(req.body?.oursContent || ''),
      theirsContent: String(req.body?.theirsContent || ''),
      conflictBlocks: Array.isArray(req.body?.conflictBlocks) ? req.body.conflictBlocks : [],
    });
    res.json(result);
  } catch (err) {
    console.error('AI conflict-advice error:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to analyze merge conflict.',
    });
  }
});

app.post('/api/ai/merge-review', async (req, res) => {
  const backendRaw = typeof req.body?.backend === 'string' ? req.body.backend : 'gemini';
  const backend: AiProviderBackend = VALID_AI_BACKENDS.has(backendRaw as AiProviderBackend)
    ? (backendRaw as AiProviderBackend)
    : 'gemini';

  const changes = Array.isArray(req.body?.changes) ? req.body.changes : [];
  if (changes.length === 0) {
    res.status(400).json({ error: 'No branch changes to review.' });
    return;
  }

  try {
    const result = await generateMergeReviewAdvice({
      backend,
      sourceBranch: String(req.body?.sourceBranch || 'feature'),
      targetBranch: String(req.body?.targetBranch || 'main'),
      title: String(req.body?.title || 'Branch Merge'),
      changes: changes.slice(0, 12).map((c: Record<string, unknown>) => ({
        path: String(c?.path || ''),
        status: String(c?.status || 'modified'),
        diffPreview: String(c?.diffPreview || ''),
      })),
    });
    res.json(result);
  } catch (err) {
    console.error('AI merge-review error:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to generate merge advice.',
    });
  }
});

app.post('/api/ai/file-history-summary', async (req, res) => {
  const backendRaw = typeof req.body?.backend === 'string' ? req.body.backend : 'gemini';
  const backend: AiProviderBackend = VALID_AI_BACKENDS.has(backendRaw as AiProviderBackend)
    ? (backendRaw as AiProviderBackend)
    : 'gemini';

  const filePath = typeof req.body?.path === 'string' ? req.body.path.trim() : '';
  const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];
  if (!filePath || entries.length === 0) {
    res.status(400).json({ error: 'File path and at least one history entry are required.' });
    return;
  }

  try {
    const result = await generateFileHistorySummary({
      backend,
      path: filePath,
      entries: entries.slice(0, 20).map((e: Record<string, unknown>) => ({
        shortId: String(e?.shortId || ''),
        date: String(e?.date || ''),
        author: String(e?.author || ''),
        status: String(e?.status || 'modified'),
        additions: Number(e?.additions || 0),
        deletions: Number(e?.deletions || 0),
        summary: String(e?.summary || ''),
        symbols: Array.isArray(e?.symbols) ? e.symbols.map(String).slice(0, 6) : [],
      })),
    });
    res.json(result);
  } catch (err) {
    console.error('AI file-history-summary error:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to summarize file history.',
    });
  }
});

/* -------------------------------------------------------------------------- */
/* 3b. Desktop Release Downloads Proxy (GitHub Releases API)                  */
/* -------------------------------------------------------------------------- */

const GITHUB_REPO_SLUG_RE = /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/;

function classifyReleaseAsset(fileName: string): {
  category:
    | 'macos'
    | 'windows'
    | 'linux-deb'
    | 'linux-rpm'
    | 'linux-appimage'
    | 'linux-flatpak'
    | 'vscode'
    | 'checksums'
    | 'archive';
  format: string;
  arch: string;
} {
  const lower = fileName.toLowerCase();
  const arch = lower.includes('universal')
    ? 'Universal (Apple Silicon + Intel)'
    : lower.includes('arm64') || lower.includes('aarch64')
      ? 'ARM64'
      : lower.includes('x64') || lower.includes('x86_64') || lower.includes('amd64')
        ? 'x64'
        : 'All';

  if (lower.endsWith('.dmg')) {
    return { category: 'macos', format: 'macOS Installer (.dmg)', arch };
  }
  if (lower.endsWith('.exe')) {
    return { category: 'windows', format: 'Windows Setup (.exe)', arch };
  }
  if (lower.endsWith('.msi')) {
    return { category: 'windows', format: 'Windows MSI (.msi)', arch };
  }
  if (lower.endsWith('.deb')) {
    return { category: 'linux-deb', format: 'Debian / Ubuntu (.deb)', arch };
  }
  if (lower.endsWith('.rpm')) {
    return { category: 'linux-rpm', format: 'Fedora / RHEL / SUSE (.rpm)', arch };
  }
  if (lower.endsWith('.appimage')) {
    return { category: 'linux-appimage', format: 'Linux Portable (.AppImage)', arch };
  }
  if (lower.endsWith('.flatpak')) {
    return { category: 'linux-flatpak', format: 'Linux Flatpak (.flatpak)', arch };
  }
  if (lower.endsWith('.vsix')) {
    return { category: 'vscode', format: 'VS Code Extension (.vsix)', arch: 'All' };
  }
  if (lower.includes('sha256')) {
    return { category: 'checksums', format: 'SHA-256 Checksums', arch: 'All' };
  }
  return { category: 'archive', format: 'Portable Archive (.zip)', arch };
}

app.get('/api/releases/latest', async (req, res) => {
  const requested = typeof req.query.repo === 'string' ? req.query.repo.trim() : '';
  const defaultRepo = (process.env.GITHUB_RELEASE_REPO || '').trim();
  const repoSlug = requested || defaultRepo;

  if (!repoSlug) {
    res.json({
      configuredRepo: '',
      release: null,
      message: 'Enter your GitHub repository (owner/repo) to load published installers.',
    });
    return;
  }

  if (!GITHUB_REPO_SLUG_RE.test(repoSlug)) {
    res.status(400).json({
      error: 'Repository must be in "owner/repo" format (e.g. my-org/gitdrasil).',
    });
    return;
  }

  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const ghToken = getProviderToken(sid, 'github')?.accessToken;

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Gitdrasil-Desktop-Client',
  };
  if (ghToken) {
    headers.Authorization = `Bearer ${ghToken}`;
  }

  try {
    const ghRes = await fetch(`https://api.github.com/repos/${repoSlug}/releases/latest`, {
      headers,
    });
    if (ghRes.status === 404) {
      res.json({
        configuredRepo: repoSlug,
        release: null,
        message: `No published GitHub Release found yet for ${repoSlug}. Push a v* tag (e.g. v0.2.0) to trigger automated builds.`,
      });
      return;
    }
    if (!ghRes.ok) {
      const detail = await ghRes.text();
      res.status(ghRes.status).json({
        error: `GitHub Releases API error (${ghRes.status}): ${detail.slice(0, 180)}`,
      });
      return;
    }

    const data = (await ghRes.json()) as {
      tag_name?: string;
      name?: string;
      published_at?: string;
      html_url?: string;
      assets?: Array<{
        id: number;
        name: string;
        size: number;
        download_count: number;
        browser_download_url: string;
      }>;
    };

    const assets = (data.assets || []).map((a) => {
      const meta = classifyReleaseAsset(a.name);
      return {
        id: a.id,
        name: a.name,
        size: a.size,
        downloadCount: a.download_count,
        downloadUrl: a.browser_download_url,
        category: meta.category,
        format: meta.format,
        arch: meta.arch,
      };
    });

    res.json({
      configuredRepo: repoSlug,
      release: {
        tagName: data.tag_name || '',
        name: data.name || data.tag_name || 'Latest Release',
        publishedAt: data.published_at || '',
        htmlUrl: data.html_url || `https://github.com/${repoSlug}/releases`,
        assets,
      },
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to reach GitHub Releases API.',
    });
  }
});

/* -------------------------------------------------------------------------- */
/* 4. Vite Dev Middleware / Production Static Serving                         */
/* -------------------------------------------------------------------------- */

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: process.env['DISABLE_HMR'] === 'true' ? null : undefined,
      },
      appType: 'spa',
    });

    // When HMR/WS is disabled in middlewareMode, Vite 8's built-in /@vite/client
    // still attempts a WebSocket connection to port 24678. Serve a clean, spec-compatible
    // client shim so styles and modules load with zero WebSocket errors.
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();

export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}

export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}

export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}

export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}

export class ErrorOverlay extends (typeof HTMLElement !== 'undefined' ? HTMLElement : class {}) {}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Gitdrasil server running on http://0.0.0.0:${port}`);
  });
}

startServer();
