export type Config = {
  appName: string;
  authUrl: string | null;
  demo: boolean;
  backendReady: boolean;
  nhostConfigured: boolean;
  authReady: boolean;
  adminReady?: boolean;
  encryption?: { ephemeral: boolean; configured: boolean };
};
export type ApiError = { code?: string; message: string };
export type NetworkEvent = 'ok' | 'network-error';

const PKCE_VERIFIER_KEY = 'hah_nhost_pkce_verifier';
let demoToken: string | null = null;
const networkListeners = new Set<(event: NetworkEvent) => void>();

/** Ascolta gli esiti di rete delle richieste API per l'indicatore in intestazione. */
export function subscribeNetwork(listener: (event: NetworkEvent) => void) {
  networkListeners.add(listener);
  return () => { networkListeners.delete(listener); };
}
function emitNetwork(event: NetworkEvent) {
  for (const listener of networkListeners) {
    try { listener(event); } catch { /* un listener non blocca gli altri */ }
  }
}
type NetworkFailure = Error & { network?: boolean; status?: number };
function networkFailure(message: string): NetworkFailure {
  const error = new Error(message) as NetworkFailure;
  error.network = true;
  error.status = 0;
  return error;
}

export function getToken(): string | null {
  return demoToken;
}
export function setToken(token: string | null) {
  demoToken = token;
}

// Versione CAS dello stato (P1-03): aggiornata da ogni risposta che la
// dichiara (GET/PUT /api/state, sync, preferenze) e rimandata nel PUT, così
// una tab rimasta indietro riceve 409 invece di sovrascrivere le altre.
let stateVersion: number | null = null;
export function getStateVersion(): number | null {
  return stateVersion;
}
export function setStateVersion(version: number | null) {
  stateVersion = typeof version === 'number' && Number.isInteger(version) && version >= 0 ? version : null;
}


// Timeout di rete: 30s di default, 120s per sync e chat AI che possono
// legittimamente durare di più (provider lenti, primo risveglio dell'host).
const DEFAULT_TIMEOUT_MS = 30_000;
const LONG_TIMEOUT_MS = 120_000;
const LONG_PATH = /(\/sync|\/connections\/|\/chat\/)/;

function timeoutForPath(path: string): number {
  return LONG_PATH.test(path) ? LONG_TIMEOUT_MS : DEFAULT_TIMEOUT_MS;
}

async function fetchWithTimeout(path: string, options: RequestInit = {}): Promise<Response> {
  if (options.signal) return fetch(path, options);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutForPath(path));
  try {
    return await fetch(path, { ...options, signal: controller.signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw networkFailure('La richiesta sta impiegando troppo tempo: controlla la connessione e riprova.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function api<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = { ...(options.headers as Record<string, string> || {}) };
  if (options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetchWithTimeout(path, { credentials: 'same-origin', ...options, headers });
  } catch (err) {
    emitNetwork('network-error');
    if (err && typeof err === 'object' && (err as NetworkFailure).network === true) throw err;
    if (err instanceof Error && err.message.includes('troppo tempo')) throw networkFailure(err.message);
    throw networkFailure('Connessione non disponibile: controlla la rete e riprova.');
  }
  emitNetwork('ok');
  const data = await res.json().catch(() => null);
  if (data && typeof data.stateVersion === 'number') setStateVersion(data.stateVersion);
  if (!res.ok || (data && data.ok === false)) {
    const msg = data?.error?.message || `Errore ${res.status}`;
    const err = new Error(msg) as Error & { status?: number; code?: string };
    err.status = res.status;
    err.code = data?.error?.code;
    throw err;
  }
  return data as T;
}

export async function loadConfig(): Promise<Config> {
  let res: Response;
  try {
    res = await fetchWithTimeout('/api/config');
  } catch (err) {
    emitNetwork('network-error');
    if (err && typeof err === 'object' && (err as NetworkFailure).network === true) throw err;
    if (err instanceof Error && err.message.includes('troppo tempo')) throw networkFailure(err.message);
    throw networkFailure('Connessione non disponibile: controlla la rete e riprova.');
  }
  emitNetwork('ok');
  if (!res.ok) throw new Error('Configurazione non disponibile');
  return res.json();
}

export async function demoLogin(role: 'athlete' | 'coach' | 'owner') {
  const res = await fetchWithTimeout('/api/demo-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role }) });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) throw new Error(data?.error?.message || 'Login demo non riuscito');
  setToken(data.accessToken);
  return data;
}

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function googleLoginUrl(authUrl: string): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('OAuth PKCE richiede un browser sicuro (HTTPS).');
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = base64Url(new Uint8Array(digest));
  try { sessionStorage.setItem(PKCE_VERIFIER_KEY, verifier); }
  catch { throw new Error('Impossibile avviare il login: archiviazione di sessione non disponibile.'); }
  const params = new URLSearchParams({
    redirectTo: `${window.location.origin}/auth/callback`,
    codeChallenge: challenge,
    defaultRole: 'user',
    allowedRoles: 'user'
  });
  return `${authUrl.replace(/\/+$/, '')}/signin/provider/google?${params}`;
}

export async function exchangeNhostCallback(): Promise<boolean> {
  const params = new URLSearchParams(window.location.search);
  const oauthError = params.get('error');
  const code = params.get('code');
  if (oauthError) {
    sessionStorage.removeItem(PKCE_VERIFIER_KEY);
    window.history.replaceState({}, '', '/');
    throw new Error(oauthError === 'access_denied' ? 'Accesso Google annullato.' : 'Autenticazione Google non riuscita.');
  }
  if (!code) return false;
  const codeVerifier = sessionStorage.getItem(PKCE_VERIFIER_KEY);
  if (!codeVerifier) {
    window.history.replaceState({}, '', '/');
    throw new Error('Verifier PKCE mancante: avvia il login da questo browser e riprova.');
  }
  let res: Response;
  try {
    res = await fetchWithTimeout('/api/auth/callback', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, codeVerifier })
    });
  } catch {
    sessionStorage.removeItem(PKCE_VERIFIER_KEY);
    window.history.replaceState({}, '', '/');
    throw new Error('Connessione non disponibile durante il login: riprova.');
  }
  const data = await res.json().catch(() => null);
  sessionStorage.removeItem(PKCE_VERIFIER_KEY);
  window.history.replaceState({}, '', '/');
  if (!res.ok || !data?.ok) throw new Error(data?.error?.message || 'Scambio OAuth Nhost non riuscito.');
  return true;
}
