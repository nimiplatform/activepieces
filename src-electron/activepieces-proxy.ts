import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const ACTIVEPIECES_PROXY_PREFIX = '/_activepieces_proxy';
export const ACTIVEPIECES_USER_CONFIRMED_HEADER = 'x-activepieces-user-confirmed';
export const ACTIVEPIECES_CONFIRM_ACTION_HEADER = 'x-activepieces-confirm-action';
export const DEFAULT_ACTIVEPIECES_URL = 'http://127.0.0.1:8080';

const MAX_REDIRECT_HOPS = 3;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const ALLOWED_METHODS = new Set(['GET', 'HEAD', 'POST', 'PATCH', 'DELETE']);

const METHOD_OVERRIDE_HEADERS = [
  'x-http-method-override',
  'x-http-method',
  'x-method-override',
] as const;
const METHOD_OVERRIDE_QUERY_KEYS = new Set(['_method', 'method']);

const FORWARDED_REQUEST_HEADERS = [
  'accept',
  'accept-language',
  'cache-control',
  'content-type',
  'if-modified-since',
  'if-none-match',
] as const;

const CREDENTIAL_QUERY_KEYS = new Set([
  'access_token',
  'api_key',
  'apikey',
  'auth',
  'key',
  'password',
  'secret',
  'session',
  'token',
]);

const STRIPPED_RESPONSE_HEADERS = new Set([
  'clear-site-data',
  'connection',
  'content-security-policy',
  'content-security-policy-report-only',
  'keep-alive',
  'location',
  'proxy-authenticate',
  'proxy-authorization',
  'set-cookie',
  'set-cookie2',
  'strict-transport-security',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'x-frame-options',
]);

const BLOCKED_METADATA_HOSTS = new Set([
  '0.0.0.0',
  '100.100.100.200',
  '169.254.169.254',
  '169.254.170.2',
  '::',
  '[::]',
  '[::ffff:169.254.169.254]',
  '[::ffff:a9fe:a9fe]',
  '[::ffff:a9fe:aa02]',
  '[fd00:ec2::254]',
  'fd00:ec2::254',
  'instance-data',
  'metadata',
  'metadata.google.internal',
  'activepieces.invalid',
]);

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function isBlockedHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  if (!normalized) return true;
  if (BLOCKED_METADATA_HOSTS.has(normalized)) return true;
  if (normalized.endsWith('.invalid')) return true;
  if (normalized.startsWith('169.254.')) return true;
  if (
    normalized.startsWith('[fe80:') ||
    normalized.startsWith('fe80:') ||
    normalized.startsWith('[::ffff:a9fe:')
  ) {
    return true;
  }
  return false;
}

async function writeFileAtomic(filePath: string, content: string): Promise<void> {
  const dir = path.dirname(filePath);
  await mkdir(dir, { mode: 0o700, recursive: true });
  const suffix = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
  const tempPath = `${filePath}.tmp-${suffix}`;
  try {
    await writeFile(tempPath, content, { encoding: 'utf8', mode: 0o600 });
    await rename(tempPath, filePath);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

export class ActivepiecesProxyValidationError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'ActivepiecesProxyValidationError';
    this.statusCode = statusCode;
  }
}

export interface ActivepiecesSecretCipher {
  readonly isAvailable: () => boolean;
  readonly encrypt: (plaintext: string) => string;
  readonly decrypt: (ciphertext: string) => string;
}

export type ActivepiecesReconnectReason =
  | 'legacy-plaintext-purged'
  | 'encryption-unavailable'
  | 'session-only-reconnect';

export interface ActivepiecesReconnectHint {
  readonly serverUrl: string;
  readonly label: string;
  readonly projectId?: string;
  readonly reason: ActivepiecesReconnectReason;
}

export interface ActivepiecesConnectionProfile {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly apiKey: string;
  readonly projectId?: string;
  readonly label: string;
  readonly updatedAt: string;
  readonly sessionOnly: boolean;
}

export interface ActivepiecesPublicConnectionProfile {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly projectId?: string;
  readonly label: string;
  readonly hasApiKey: true;
  readonly updatedAt: string;
  readonly sessionOnly: boolean;
}

export interface ActivepiecesConnectionTestResult {
  readonly ok: boolean;
  readonly statusCode: number;
  readonly serverUrl?: string;
  readonly serverOrigin?: string;
  readonly projectCount?: number;
  readonly detectedProjectId?: string | null;
  readonly flowCount?: number;
  readonly error?: string;
}

export interface ParsedActivepiecesProxyTarget {
  readonly targetOrigin: string;
  readonly targetUrl: URL;
  readonly canonicalPathSegments: readonly string[];
  readonly canonicalPathname: string;
  readonly rawRestPathname: string;
}

export interface ActivepiecesProxyHandlerOptions {
  readonly allowlist: ActivepiecesOriginAllowlist;
  readonly activeServerUrl?: string | null;
  readonly getActiveAuthHeaders?: (origin: string) => Record<string, string> | null;
  readonly getActiveServerBasePath?: (origin: string) => string | null;
  /** Defaults strictly to `false` (fail-closed Read-Only mode). */
  readonly isMutationsUnlocked?: () => boolean;
  readonly fetchImpl?: typeof fetch;
  readonly rendererOrigin: string;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

export function isActivepiecesProxyPathname(pathname: string): boolean {
  return (
    pathname === ACTIVEPIECES_PROXY_PREFIX ||
    pathname.startsWith(`${ACTIVEPIECES_PROXY_PREFIX}/`)
  );
}

export function parseCanonicalPathSegments(rawPathname: string): readonly string[] {
  if (typeof rawPathname !== 'string' || hasControlChars(rawPathname)) {
    throw new ActivepiecesProxyValidationError('Proxy target path contains control characters.', 400);
  }
  if (rawPathname.includes('\\')) {
    throw new ActivepiecesProxyValidationError('Proxy target path contains forbidden characters.', 400);
  }
  const trimmedStart = rawPathname.startsWith('/') ? rawPathname.slice(1) : rawPathname;
  if (trimmedStart === '') return [];
  const rawSegments = trimmedStart.split('/');
  const canonical: string[] = [];
  for (let i = 0; i < rawSegments.length; i += 1) {
    const rawSegment = rawSegments[i] ?? '';
    if (rawSegment === '') {
      if (i === rawSegments.length - 1) continue;
      throw new ActivepiecesProxyValidationError('Proxy target path contains empty segments.', 400);
    }
    if (/%2f|%5c|%00/iu.test(rawSegment)) {
      throw new ActivepiecesProxyValidationError(
        'Proxy target path contains encoded path separators or NUL bytes.',
        400,
      );
    }
    let decoded: string;
    try {
      decoded = decodeURIComponent(rawSegment);
    } catch {
      throw new ActivepiecesProxyValidationError('Proxy target path has invalid percent-encoding.', 400);
    }
    if (
      decoded.includes('\0') ||
      hasControlChars(decoded) ||
      decoded.includes('/') ||
      decoded.includes('\\') ||
      decoded === '.' ||
      decoded === '..' ||
      /%2f|%5c|%00|%2e/iu.test(decoded)
    ) {
      throw new ActivepiecesProxyValidationError(
        'Proxy target path traversal or control sequence is forbidden.',
        400,
      );
    }
    canonical.push(decoded);
  }
  return canonical;
}

function buildCanonicalPathname(segments: readonly string[]): string {
  if (segments.length === 0) return '/';
  return `/${segments.map((s) => encodeURIComponent(s)).join('/')}`;
}

export function validateActivepiecesServerOrigin(rawUrl: string): string {
  if (typeof rawUrl !== 'string') {
    throw new ActivepiecesProxyValidationError('Activepieces server URL must be a string.');
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || hasControlChars(trimmed)) {
    throw new ActivepiecesProxyValidationError('Activepieces server URL is empty or invalid.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ActivepiecesProxyValidationError(
      'Activepieces server URL must be a valid http:// or https:// URL.',
    );
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ActivepiecesProxyValidationError(
      'Only http:// and https:// Activepieces URLs are allowed.',
    );
  }
  if (parsed.username || parsed.password) {
    throw new ActivepiecesProxyValidationError(
      'Server URL must not embed credentials; enter your Bearer API key separately.',
    );
  }
  if (isBlockedHostname(parsed.hostname)) {
    throw new ActivepiecesProxyValidationError(
      `Host "${parsed.hostname}" is blocked by security policy.`,
      403,
    );
  }
  if (isActivepiecesProxyPathname(parsed.pathname)) {
    throw new ActivepiecesProxyValidationError('Server URL cannot target the local proxy path.');
  }
  return parsed.origin;
}

export function normalizeActivepiecesServerUrl(rawUrl: string): string {
  const origin = validateActivepiecesServerOrigin(rawUrl);
  const parsed = new URL(rawUrl.trim());
  if (parsed.search || parsed.hash) {
    throw new ActivepiecesProxyValidationError(
      'Server URL must not contain query parameters or hash fragments.',
    );
  }
  const canonicalSegments = parseCanonicalPathSegments(parsed.pathname);
  const subpath = canonicalSegments.length > 0 ? buildCanonicalPathname(canonicalSegments) : '';
  return `${origin}${subpath}`;
}

export function validateActivepiecesApiKey(rawKey: unknown): string {
  if (typeof rawKey !== 'string') {
    throw new ActivepiecesProxyValidationError('Activepieces Bearer API key is required.');
  }
  const trimmed = rawKey.trim();
  if (!trimmed || trimmed.length > 2048 || hasControlChars(trimmed)) {
    throw new ActivepiecesProxyValidationError(
      'Activepieces API key must be non-empty and free of control characters.',
    );
  }
  return trimmed;
}

export function toPublicConnectionProfile(
  profile: ActivepiecesConnectionProfile,
): ActivepiecesPublicConnectionProfile {
  return {
    serverUrl: profile.serverUrl,
    serverOrigin: profile.serverOrigin,
    ...(profile.projectId ? { projectId: profile.projectId } : {}),
    label: profile.label,
    hasApiKey: true,
    updatedAt: profile.updatedAt,
    sessionOnly: profile.sessionOnly,
  };
}

export class ActivepiecesOriginAllowlist {
  private readonly origins = new Set<string>();
  private readonly storageFilePath: string | null;

  constructor(storageFilePath: string | null = null, initialUrls: readonly string[] = []) {
    this.storageFilePath = storageFilePath;
    for (const rawUrl of initialUrls) {
      try {
        this.origins.add(validateActivepiecesServerOrigin(rawUrl));
      } catch {
        // Ignore invalid initial entries.
      }
    }
  }

  isAllowed(origin: string): boolean {
    try {
      return this.origins.has(validateActivepiecesServerOrigin(origin));
    } catch {
      return false;
    }
  }

  list(): readonly string[] {
    return [...this.origins].sort();
  }

  async load(): Promise<void> {
    if (!this.storageFilePath) return;
    try {
      const raw = await readFile(this.storageFilePath, 'utf8');
      const parsed = JSON.parse(raw) as { origins?: unknown };
      this.origins.clear();
      if (Array.isArray(parsed?.origins)) {
        for (const item of parsed.origins) {
          if (typeof item === 'string') {
            try {
              this.origins.add(validateActivepiecesServerOrigin(item));
            } catch {
              // Skip invalid entries.
            }
          }
        }
      }
    } catch {
      this.origins.clear();
    }
  }

  async syncOrigins(rawUrls: readonly string[]): Promise<readonly string[]> {
    const next = new Set<string>();
    for (const item of rawUrls) {
      if (typeof item === 'string' && item.trim()) {
        next.add(validateActivepiecesServerOrigin(item));
      }
    }
    this.origins.clear();
    for (const origin of next) this.origins.add(origin);
    await this.persist();
    return this.list();
  }

  async clear(): Promise<void> {
    this.origins.clear();
    if (this.storageFilePath) {
      await rm(this.storageFilePath, { force: true }).catch(() => undefined);
    }
  }

  private async persist(): Promise<void> {
    if (!this.storageFilePath) return;
    await writeFileAtomic(
      this.storageFilePath,
      `${JSON.stringify({ origins: this.list() }, null, 2)}\n`,
    );
  }
}

interface StoredConnectionFilePayload {
  readonly serverUrl?: unknown;
  readonly serverOrigin?: unknown;
  readonly projectId?: unknown;
  readonly label?: unknown;
  readonly apiKey?: unknown;
  readonly apiKeyEncrypted?: unknown;
  readonly updatedAt?: unknown;
}

export class ActivepiecesConnectionStore {
  private profile: ActivepiecesConnectionProfile | null = null;
  private reconnectHint: ActivepiecesReconnectHint | null = null;
  private readonly storageFilePath: string | null;
  private readonly allowlist: ActivepiecesOriginAllowlist;
  private readonly cipher?: ActivepiecesSecretCipher;

  constructor(
    storageFilePath: string | null,
    allowlist: ActivepiecesOriginAllowlist,
    cipher?: ActivepiecesSecretCipher,
  ) {
    this.storageFilePath = storageFilePath;
    this.allowlist = allowlist;
    this.cipher = cipher;
  }

  private async writeDiskPayload(payload: Record<string, unknown>): Promise<void> {
    if (!this.storageFilePath) return;
    await writeFileAtomic(this.storageFilePath, `${JSON.stringify(payload, null, 2)}\n`);
  }

  async load(): Promise<ActivepiecesConnectionProfile | null> {
    if (!this.storageFilePath) {
      await this.allowlist.syncOrigins(this.profile ? [this.profile.serverOrigin] : []);
      return this.profile;
    }

    let raw: string;
    try {
      raw = await readFile(this.storageFilePath, 'utf8');
    } catch {
      this.profile = null;
      this.reconnectHint = null;
      await this.allowlist.syncOrigins([]);
      return null;
    }

    try {
      const parsed = JSON.parse(raw) as StoredConnectionFilePayload | null;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Invalid Activepieces connection payload.');
      }
      const serverUrl = normalizeActivepiecesServerUrl(
        typeof parsed.serverUrl === 'string' ? parsed.serverUrl : '',
      );
      const serverOrigin = new URL(serverUrl).origin;
      const rawLabel = typeof parsed.label === 'string' ? parsed.label.trim() : '';
      const label =
        rawLabel && !hasControlChars(rawLabel) ? rawLabel.slice(0, 80) : new URL(serverUrl).host;
      const projectId =
        typeof parsed.projectId === 'string' && parsed.projectId.trim() && !hasControlChars(parsed.projectId)
          ? parsed.projectId.trim().slice(0, 128)
          : undefined;
      const updatedAt =
        typeof parsed.updatedAt === 'string' && parsed.updatedAt.trim()
          ? parsed.updatedAt.trim()
          : new Date().toISOString();

      const hasLegacyPlaintext = typeof parsed.apiKey === 'string' && parsed.apiKey.trim().length > 0;
      const hasEncryptedField =
        typeof parsed.apiKeyEncrypted === 'string' && parsed.apiKeyEncrypted.trim().length > 0;

      let apiKey: string | null = null;
      if (hasEncryptedField && this.cipher?.isAvailable()) {
        try {
          apiKey = validateActivepiecesApiKey(
            this.cipher.decrypt((parsed.apiKeyEncrypted as string).trim()),
          );
        } catch {
          apiKey = null;
        }
      }

      if (apiKey) {
        if (hasLegacyPlaintext || 'apiKey' in parsed) {
          await this.writeDiskPayload({
            serverUrl,
            serverOrigin,
            ...(projectId ? { projectId } : {}),
            label,
            apiKeyEncrypted: (parsed.apiKeyEncrypted as string).trim(),
            updatedAt,
          });
        }
        this.profile = {
          serverUrl,
          serverOrigin,
          apiKey,
          ...(projectId ? { projectId } : {}),
          label,
          updatedAt,
          sessionOnly: false,
        };
        this.reconnectHint = null;
        await this.allowlist.syncOrigins([serverOrigin]);
        return this.profile;
      }

      this.profile = null;
      if (hasLegacyPlaintext || 'apiKey' in parsed) {
        await this.writeDiskPayload({
          serverUrl,
          serverOrigin,
          ...(projectId ? { projectId } : {}),
          label,
          updatedAt,
        });
        this.reconnectHint = { serverUrl, label, ...(projectId ? { projectId } : {}), reason: 'legacy-plaintext-purged' };
      } else if (hasEncryptedField) {
        this.reconnectHint = { serverUrl, label, ...(projectId ? { projectId } : {}), reason: 'encryption-unavailable' };
      } else {
        this.reconnectHint = { serverUrl, label, ...(projectId ? { projectId } : {}), reason: 'session-only-reconnect' };
      }
      await this.allowlist.syncOrigins([]);
      return null;
    } catch {
      if (raw.includes('apiKey')) {
        await rm(this.storageFilePath, { force: true }).catch(() => undefined);
      }
      this.profile = null;
      this.reconnectHint = null;
      await this.allowlist.syncOrigins([]);
      return null;
    }
  }

  get(): ActivepiecesConnectionProfile | null {
    return this.profile;
  }

  getPublicProfile(): ActivepiecesPublicConnectionProfile | null {
    return this.profile ? toPublicConnectionProfile(this.profile) : null;
  }

  getReconnectHint(): ActivepiecesReconnectHint | null {
    return this.reconnectHint;
  }

  getBasePathnameForOrigin(origin: string): string | null {
    if (!this.profile) return null;
    try {
      if (validateActivepiecesServerOrigin(origin) !== this.profile.serverOrigin) return null;
      return new URL(this.profile.serverUrl).pathname;
    } catch {
      return null;
    }
  }

  getAuthHeadersForOrigin(origin: string): Record<string, string> | null {
    if (!this.profile) return null;
    try {
      if (validateActivepiecesServerOrigin(origin) !== this.profile.serverOrigin) return null;
    } catch {
      return null;
    }
    return {
      authorization: `Bearer ${this.profile.apiKey}`,
    };
  }

  async save(input: {
    readonly serverUrl: string;
    readonly apiKey: string;
    readonly projectId?: string;
    readonly label?: string;
  }): Promise<ActivepiecesConnectionProfile> {
    const serverUrl = normalizeActivepiecesServerUrl(input.serverUrl);
    const serverOrigin = new URL(serverUrl).origin;
    const apiKey = validateActivepiecesApiKey(input.apiKey);
    const rawLabel = typeof input.label === 'string' ? input.label.trim() : '';
    const label =
      rawLabel && !hasControlChars(rawLabel) ? rawLabel.slice(0, 80) : new URL(serverUrl).host;
    const rawProjectId = typeof input.projectId === 'string' ? input.projectId.trim() : '';
    const projectId =
      rawProjectId && !hasControlChars(rawProjectId) ? rawProjectId.slice(0, 128) : undefined;

    let encryptedKey: string | null = null;
    if (this.cipher?.isAvailable()) {
      try {
        const candidate = this.cipher.encrypt(apiKey);
        if (typeof candidate === 'string' && candidate.trim()) {
          encryptedKey = candidate.trim();
        }
      } catch {
        encryptedKey = null;
      }
    }
    const sessionOnly = encryptedKey === null;

    const next: ActivepiecesConnectionProfile = {
      serverUrl,
      serverOrigin,
      apiKey,
      ...(projectId ? { projectId } : {}),
      label,
      updatedAt: new Date().toISOString(),
      sessionOnly,
    };

    this.profile = next;
    this.reconnectHint = null;
    try {
      if (this.storageFilePath) {
        await this.writeDiskPayload({
          serverUrl: next.serverUrl,
          serverOrigin: next.serverOrigin,
          ...(next.projectId ? { projectId: next.projectId } : {}),
          label: next.label,
          ...(encryptedKey ? { apiKeyEncrypted: encryptedKey } : {}),
          updatedAt: next.updatedAt,
        });
      }
      await this.allowlist.syncOrigins([serverOrigin]);
    } catch (error) {
      this.profile = null;
      await this.allowlist.clear().catch(() => undefined);
      throw error;
    }
    return next;
  }

  async clear(): Promise<void> {
    this.profile = null;
    this.reconnectHint = null;
    await this.allowlist.clear();
    if (this.storageFilePath) {
      await rm(this.storageFilePath, { force: true }).catch(() => undefined);
    }
  }
}

export function encodeActivepiecesProxyBaseUrl(rawServerUrl: string, proxyOrigin: string): string {
  const trimmed = rawServerUrl.trim();
  const normalizedProxyOrigin = new URL(proxyOrigin).origin;
  const existingPrefix = `${normalizedProxyOrigin}${ACTIVEPIECES_PROXY_PREFIX}/`;
  if (trimmed.startsWith(existingPrefix)) return trimmed.replace(/\/+$/u, '');

  const normalizedServerUrl = normalizeActivepiecesServerUrl(trimmed);
  const parsed = new URL(normalizedServerUrl);
  const scheme = parsed.protocol === 'https:' ? 'https' : 'http';
  const hostSegment = parsed.hostname.includes(':')
    ? encodeURIComponent(parsed.host)
    : parsed.host;
  const cleanSubpath = parsed.pathname.replace(/\/+$/u, '');
  const subpath = cleanSubpath === '/' ? '' : cleanSubpath;
  return `${normalizedProxyOrigin}${ACTIVEPIECES_PROXY_PREFIX}/${scheme}/${hostSegment}${subpath}`;
}

export function parseActivepiecesProxyRequestUrl(
  requestUrl: URL,
  activeServerUrl?: string | null,
): ParsedActivepiecesProxyTarget {
  if (hasControlChars(requestUrl.href)) {
    throw new ActivepiecesProxyValidationError('Proxy request URL contains control characters.');
  }
  const prefixWithSlash = `${ACTIVEPIECES_PROXY_PREFIX}/`;
  if (!requestUrl.pathname.startsWith(prefixWithSlash)) {
    throw new ActivepiecesProxyValidationError('Invalid Activepieces proxy path prefix.');
  }
  const remainder = requestUrl.pathname.slice(prefixWithSlash.length);

  if (remainder.startsWith('api/')) {
    if (!activeServerUrl) {
      throw new ActivepiecesProxyValidationError('No Activepieces server is currently configured.', 403);
    }
    const normalizedBase = normalizeActivepiecesServerUrl(activeServerUrl);
    const baseParsed = new URL(normalizedBase);
    const baseSegments = parseCanonicalPathSegments(baseParsed.pathname);
    const rawRestPathname = `/${remainder}`;
    const restSegments = parseCanonicalPathSegments(rawRestPathname);
    const canonicalPathSegments = [...baseSegments, ...restSegments];
    const canonicalPathname = buildCanonicalPathname(canonicalPathSegments);
    const targetUrl = new URL(baseParsed.origin);
    targetUrl.pathname = canonicalPathname;
    targetUrl.search = requestUrl.search;
    return {
      targetOrigin: baseParsed.origin,
      targetUrl,
      canonicalPathSegments,
      canonicalPathname,
      rawRestPathname:
        baseSegments.length > 0
          ? `${buildCanonicalPathname(baseSegments)}${rawRestPathname}`
          : rawRestPathname,
    };
  }

  const segments = remainder.split('/');
  const schemeSegment = segments[0] ?? '';
  const rawHostSegment = segments[1] ?? '';
  if (schemeSegment !== 'http' && schemeSegment !== 'https') {
    throw new ActivepiecesProxyValidationError('Proxy scheme segment must be http or https.');
  }
  if (!rawHostSegment) {
    throw new ActivepiecesProxyValidationError('Proxy host segment is missing.');
  }
  let decodedHost: string;
  try {
    decodedHost = decodeURIComponent(rawHostSegment);
  } catch {
    throw new ActivepiecesProxyValidationError('Proxy host segment has invalid percent-encoding.');
  }
  if (!decodedHost || hasControlChars(decodedHost) || /[\\/?#@\s]/u.test(decodedHost)) {
    throw new ActivepiecesProxyValidationError('Proxy host segment contains forbidden characters.');
  }
  let candidateBase: URL;
  try {
    candidateBase = new URL(`${schemeSegment}://${decodedHost}`);
  } catch {
    throw new ActivepiecesProxyValidationError('Proxy host is not a valid origin.');
  }
  if (candidateBase.host.toLowerCase() !== decodedHost.toLowerCase() || candidateBase.pathname !== '/') {
    throw new ActivepiecesProxyValidationError('Proxy host failed canonical verification.');
  }

  const targetOrigin = validateActivepiecesServerOrigin(candidateBase.origin);
  const restSegments = segments.slice(2);
  const rawRestPathname = restSegments.length > 0 ? `/${restSegments.join('/')}` : '/';
  const canonicalPathSegments = parseCanonicalPathSegments(rawRestPathname);
  const canonicalPathname = buildCanonicalPathname(canonicalPathSegments);
  const targetUrl = new URL(targetOrigin);
  targetUrl.pathname = canonicalPathname;
  targetUrl.search = requestUrl.search;
  if (targetUrl.origin !== targetOrigin) {
    throw new ActivepiecesProxyValidationError('Resolved target URL escaped target origin.', 403);
  }
  return { targetOrigin, targetUrl, canonicalPathSegments, canonicalPathname, rawRestPathname };
}

function assertNoMethodOverrideSmuggling(headers: Headers, url: URL): void {
  for (const headerName of METHOD_OVERRIDE_HEADERS) {
    if (headers.has(headerName)) {
      throw new ActivepiecesProxyValidationError(
        `HTTP method override header "${headerName}" is forbidden by Activepieces safety policy.`,
        403,
      );
    }
  }
  for (const key of url.searchParams.keys()) {
    if (METHOD_OVERRIDE_QUERY_KEYS.has(key.trim().toLowerCase())) {
      throw new ActivepiecesProxyValidationError(
        `HTTP method override query parameter "${key}" is forbidden by Activepieces safety policy.`,
        403,
      );
    }
  }
}

/**
 * Enforces Activepieces Companion's fail-closed mutation & webhook safety policy:
 * - Always permits read-only inspection (`GET /api/v1/projects`, `/api/v1/users/projects`,
 *   `/api/v1/flows`, `/api/v1/flows/:id`, `/api/v1/flows/count`,
 *   `/api/v1/flow-runs`, `/api/v1/flow-runs/:id`, `/api/v1/flow-runs/count-by-status`,
 *   `/api/v1/app-connections`, `/api/v1/app-connections/:id`).
 * - **FAIL-CLOSED SAFETY GUARD**: Blocks flow enable/disable/update (`POST /api/v1/flows/:id`),
 *   flow deletion (`DELETE /api/v1/flows/:id`), webhook triggers (`POST /api/v1/webhooks/:flowId[/sync|/test]`),
 *   and run retry/cancel/archive (`POST /api/v1/flow-runs/:id/retry`, `/cancel`, `/archive`)
 *   with HTTP 403 unless BOTH `mutationsUnlocked === true` AND explicit confirmation headers
 *   (`x-activepieces-user-confirmed: true` + matching `x-activepieces-confirm-action`) are present!
 */
export function enforceActivepiecesSafetyPolicy(
  method: string,
  rawOrCanonicalPathname: string,
  headers: Headers,
  options: {
    readonly configuredBasePathname?: string;
    readonly mutationsUnlocked: boolean;
  },
): void {
  const normalizedMethod = method.toUpperCase();
  const segments = parseCanonicalPathSegments(rawOrCanonicalPathname);
  const baseSegments = parseCanonicalPathSegments(options.configuredBasePathname ?? '/');

  const matchesBase =
    segments.length >= baseSegments.length && baseSegments.every((seg, i) => segments[i] === seg);
  if (!matchesBase) {
    throw new ActivepiecesProxyValidationError(
      'Request path is outside the configured Activepieces server base path.',
      403,
    );
  }

  const rel = segments.slice(baseSegments.length);
  const [s0, s1, s2, s3, s4] = rel;

  if (s0 !== 'api' || s1 !== 'v1') {
    throw new ActivepiecesProxyValidationError(
      `Only Activepieces /api/v1/* routes are permitted; blocked "${buildCanonicalPathname(rel)}".`,
      403,
    );
  }

  if (normalizedMethod === 'GET' || normalizedMethod === 'HEAD') {
    const isProjects =
      (rel.length === 3 && s2 === 'projects') ||
      (rel.length === 4 && s2 === 'projects' && Boolean(s3)) ||
      (rel.length === 4 && s2 === 'users' && s3 === 'projects');
    const isFlows =
      (rel.length === 3 && s2 === 'flows') ||
      (rel.length === 4 && s2 === 'flows' && Boolean(s3));
    const isFlowRuns =
      (rel.length === 3 && s2 === 'flow-runs') ||
      (rel.length === 4 && s2 === 'flow-runs' && Boolean(s3));
    const isAppConnections =
      (rel.length === 3 && s2 === 'app-connections') ||
      (rel.length === 4 && s2 === 'app-connections' && Boolean(s3));

    if (isProjects || isFlows || isFlowRuns || isAppConnections) {
      return;
    }

    throw new ActivepiecesProxyValidationError(
      `Activepieces GET "${buildCanonicalPathname(rel)}" is not permitted by companion security policy.`,
      403,
    );
  }

  // Classify guarded mutations & external triggers
  const isToggleOrUpdateFlow =
    normalizedMethod === 'POST' && rel.length === 4 && s2 === 'flows' && Boolean(s3);
  const isDeleteFlow =
    normalizedMethod === 'DELETE' && rel.length === 4 && s2 === 'flows' && Boolean(s3);
  const isWebhookTrigger =
    normalizedMethod === 'POST' &&
    s2 === 'webhooks' &&
    Boolean(s3) &&
    (rel.length === 4 || (rel.length === 5 && (s4 === 'sync' || s4 === 'test')));
  const isRetryRun =
    normalizedMethod === 'POST' &&
    rel.length === 5 &&
    s2 === 'flow-runs' &&
    Boolean(s3) &&
    s4 === 'retry';

  if (isToggleOrUpdateFlow || isDeleteFlow || isWebhookTrigger || isRetryRun) {
    if (!options.mutationsUnlocked) {
      throw new ActivepiecesProxyValidationError(
        'Blocked by fail-closed Activepieces safety guard: flow enable/disable, deletion, webhook triggers, and run retries are locked in Read-Only Mode.',
        403,
      );
    }

    const expectedAction = isToggleOrUpdateFlow
      ? 'toggle-flow'
      : isDeleteFlow
        ? 'delete-flow'
        : isWebhookTrigger
          ? 'trigger-webhook'
          : 'retry-run';

    if (
      headers.get(ACTIVEPIECES_USER_CONFIRMED_HEADER) !== 'true' ||
      headers.get(ACTIVEPIECES_CONFIRM_ACTION_HEADER) !== expectedAction
    ) {
      throw new ActivepiecesProxyValidationError(
        `Guarded Activepieces "${expectedAction}" action requires explicit user confirmation headers.`,
        403,
      );
    }
    return;
  }

  throw new ActivepiecesProxyValidationError(
    `Activepieces ${normalizedMethod} "${buildCanonicalPathname(rel)}" is blocked by companion safety policy.`,
    403,
  );
}

function stripCrossOriginQueryCredentials(
  sourceUrl: URL,
  targetUrl: URL,
  activeSecrets: readonly string[],
): void {
  const keysToDelete = new Set<string>();
  for (const [key, value] of targetUrl.searchParams.entries()) {
    const lower = key.toLowerCase();
    const isKnown = CREDENTIAL_QUERY_KEYS.has(lower);
    const leaksSecret = activeSecrets.some((secret) => secret.length > 0 && value.includes(secret));
    const echoed =
      CREDENTIAL_QUERY_KEYS.has(lower) && sourceUrl.searchParams.getAll(key).includes(value);
    if (isKnown || leaksSecret || echoed) {
      keysToDelete.add(key);
    }
  }
  for (const key of keysToDelete) targetUrl.searchParams.delete(key);
}

export async function handleActivepiecesProxyRequest(
  request: Request,
  options: ActivepiecesProxyHandlerOptions,
): Promise<Response> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const secFetchSite = request.headers.get('sec-fetch-site');
  const requestOrigin = request.headers.get('origin');
  if (
    secFetchSite === 'cross-site' ||
    (requestOrigin !== null && requestOrigin !== options.rendererOrigin)
  ) {
    return Response.json(
      { error: 'Cross-origin access to Activepieces proxy is forbidden.' },
      { status: 403 },
    );
  }

  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return new Response(null, { status: 204 });
  if (!ALLOWED_METHODS.has(method)) {
    return Response.json({ error: `Unsupported HTTP method: ${method}` }, { status: 405 });
  }

  const requestUrl = new URL(request.url);
  try {
    assertNoMethodOverrideSmuggling(request.headers, requestUrl);
  } catch (error) {
    const status = error instanceof ActivepiecesProxyValidationError ? error.statusCode : 403;
    return Response.json(
      { error: error instanceof Error ? error.message : 'Forbidden request.' },
      { status },
    );
  }

  let parsedTarget: ParsedActivepiecesProxyTarget;
  try {
    parsedTarget = parseActivepiecesProxyRequestUrl(requestUrl, options.activeServerUrl);
  } catch (error) {
    const status = error instanceof ActivepiecesProxyValidationError ? error.statusCode : 400;
    return Response.json(
      { error: error instanceof Error ? error.message : 'Invalid proxy URL.' },
      { status },
    );
  }

  if (!options.allowlist.isAllowed(parsedTarget.targetOrigin)) {
    return Response.json(
      { error: 'Target Activepieces host origin is not authorized.' },
      { status: 403 },
    );
  }

  let configuredBasePathname = '/';
  if (options.activeServerUrl !== undefined) {
    if (!options.activeServerUrl) {
      return Response.json(
        { error: 'No Activepieces server is currently connected.' },
        { status: 403 },
      );
    }
    const parsedActive = new URL(normalizeActivepiecesServerUrl(options.activeServerUrl));
    if (parsedActive.origin !== parsedTarget.targetOrigin) {
      return Response.json(
        { error: 'Target origin does not match active Activepieces server.' },
        { status: 403 },
      );
    }
    configuredBasePathname = parsedActive.pathname;
  } else if (options.getActiveServerBasePath) {
    const bp = options.getActiveServerBasePath(parsedTarget.targetOrigin);
    if (bp === null) {
      return Response.json(
        { error: 'Target origin does not match active Activepieces server.' },
        { status: 403 },
      );
    }
    configuredBasePathname = bp;
  }

  const mainProcessAuthHeaders = options.getActiveAuthHeaders?.(parsedTarget.targetOrigin) ?? null;
  if (!mainProcessAuthHeaders) {
    return Response.json(
      { error: 'No active Activepieces API key available for this origin. Connect first.' },
      { status: 401 },
    );
  }

  const mutationsUnlocked = options.isMutationsUnlocked?.() === true;
  try {
    enforceActivepiecesSafetyPolicy(method, parsedTarget.rawRestPathname, request.headers, {
      configuredBasePathname,
      mutationsUnlocked,
    });
  } catch (error) {
    const status = error instanceof ActivepiecesProxyValidationError ? error.statusCode : 403;
    return Response.json(
      { error: error instanceof Error ? error.message : 'Blocked by safety policy.' },
      { status },
    );
  }

  const forwardedHeaders = new Headers();
  for (const headerName of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(headerName);
    if (value && !hasControlChars(value)) forwardedHeaders.set(headerName, value);
  }
  forwardedHeaders.set('accept-encoding', 'identity');

  const activeSecrets: string[] = [];
  for (const [key, value] of Object.entries(mainProcessAuthHeaders)) {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (trimmed && !hasControlChars(trimmed)) {
      forwardedHeaders.set(key, trimmed);
      activeSecrets.push(trimmed.replace(/^Bearer\s+/iu, ''));
    }
  }

  const bodyBytes =
    method === 'GET' || method === 'HEAD' ? undefined : new Uint8Array(await request.arrayBuffer());

  let currentUrl = new URL(parsedTarget.targetUrl.toString());
  let currentMethod = method;
  const timeoutMs = options.timeoutMs ?? 20_000;

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onExternalAbort, { once: true });

    let upstreamRes: Response;
    try {
      upstreamRes = await fetchImpl(currentUrl.toString(), {
        method: currentMethod,
        headers: forwardedHeaders,
        body: currentMethod === 'GET' || currentMethod === 'HEAD' ? undefined : bodyBytes,
        redirect: 'manual',
        signal: controller.signal,
      });
    } catch (error) {
      return Response.json(
        {
          error:
            error instanceof Error
              ? `Failed to reach Activepieces server: ${error.message}`
              : 'Failed to reach Activepieces server.',
        },
        { status: 502 },
      );
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onExternalAbort);
    }

    if (REDIRECT_STATUSES.has(upstreamRes.status)) {
      const location = upstreamRes.headers.get('location');
      if (!location || hop === MAX_REDIRECT_HOPS) {
        return Response.json(
          { error: 'Activepieces upstream returned an unsupported redirect.' },
          { status: 502 },
        );
      }
      let nextUrl: URL;
      try {
        nextUrl = new URL(location, currentUrl);
        validateActivepiecesServerOrigin(nextUrl.origin);
      } catch {
        return Response.json(
          { error: 'Activepieces upstream redirect target is forbidden.' },
          { status: 502 },
        );
      }
      if (nextUrl.origin !== parsedTarget.targetOrigin) {
        return Response.json(
          { error: 'Cross-origin redirects from Activepieces API are blocked.' },
          { status: 502 },
        );
      }
      stripCrossOriginQueryCredentials(currentUrl, nextUrl, activeSecrets);
      if (upstreamRes.status === 303) currentMethod = 'GET';
      currentUrl = nextUrl;
      continue;
    }

    const outHeaders = new Headers();
    upstreamRes.headers.forEach((value, key) => {
      if (!STRIPPED_RESPONSE_HEADERS.has(key.toLowerCase())) {
        outHeaders.set(key, value);
      }
    });
    outHeaders.set('cache-control', 'no-store');
    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      statusText: upstreamRes.statusText,
      headers: outHeaders,
    });
  }

  return Response.json({ error: 'Too many redirects from Activepieces upstream.' }, { status: 502 });
}

export async function testActivepiecesConnection(input: {
  readonly serverUrl: string;
  readonly apiKey: string;
  readonly projectId?: string;
  readonly fetchImpl?: typeof fetch;
}): Promise<ActivepiecesConnectionTestResult> {
  const fetchImpl = input.fetchImpl ?? globalThis.fetch;
  let serverUrl: string;
  let apiKey: string;
  try {
    serverUrl = normalizeActivepiecesServerUrl(input.serverUrl);
    apiKey = validateActivepiecesApiKey(input.apiKey);
  } catch (error) {
    return {
      ok: false,
      statusCode: error instanceof ActivepiecesProxyValidationError ? error.statusCode : 400,
      error: error instanceof Error ? error.message : 'Invalid Activepieces connection settings.',
    };
  }

  const serverOrigin = new URL(serverUrl).origin;
  const cleanProjectId = typeof input.projectId === 'string' ? input.projectId.trim() : '';

  const headers = {
    accept: 'application/json',
    authorization: `Bearer ${apiKey}`,
  };

  try {
    let projectCount: number | undefined;
    let detectedProjectId: string | null = cleanProjectId || null;

    const projRes = await fetchImpl(`${serverUrl}/api/v1/projects?limit=10`, {
      method: 'GET',
      headers,
      redirect: 'manual',
    });

    if (projRes.ok) {
      const payload = (await projRes.json().catch(() => null)) as {
        data?: Array<{ id?: string; displayName?: string }>;
      } | null;
      const list = Array.isArray(payload?.data) ? payload.data : [];
      projectCount = list.length;
      if (!detectedProjectId && list[0]?.id) {
        detectedProjectId = list[0].id;
      }
      return {
        ok: true,
        statusCode: projRes.status,
        serverUrl,
        serverOrigin,
        projectCount,
        detectedProjectId,
      };
    }

    if (projRes.status === 401 || projRes.status === 403) {
      return {
        ok: false,
        statusCode: projRes.status,
        error: `Activepieces rejected the Bearer API key (HTTP ${projRes.status}).`,
      };
    }

    // Fallback check directly against /api/v1/flows for project-scoped API keys
    const flowQuery = detectedProjectId
      ? `?projectId=${encodeURIComponent(detectedProjectId)}&limit=1`
      : '?limit=1';
    const flowsRes = await fetchImpl(`${serverUrl}/api/v1/flows${flowQuery}`, {
      method: 'GET',
      headers,
      redirect: 'manual',
    });
    if (!flowsRes.ok) {
      return {
        ok: false,
        statusCode: flowsRes.status,
        error: `Activepieces API check returned HTTP ${flowsRes.status}. Verify server URL, API key, and Project ID.`,
      };
    }
    const flowsData = (await flowsRes.json().catch(() => null)) as {
      data?: Array<{ id?: string; projectId?: string }>;
    } | null;
    const flowItems = Array.isArray(flowsData?.data) ? flowsData.data : [];
    if (!detectedProjectId && flowItems[0]?.projectId) {
      detectedProjectId = flowItems[0].projectId;
    }
    return {
      ok: true,
      statusCode: flowsRes.status,
      serverUrl,
      serverOrigin,
      flowCount: flowItems.length,
      detectedProjectId,
    };
  } catch (error) {
    return {
      ok: false,
      statusCode: 0,
      error:
        error instanceof Error
          ? `Could not connect to Activepieces server: ${error.message}`
          : 'Could not connect to Activepieces server.',
    };
  }
}
