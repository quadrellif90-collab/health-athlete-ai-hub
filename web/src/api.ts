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

const PKCE_VERIFIER_KEY = 'hah_nhost_pkce_verifier';
let demoToken: string | null = null;

export function getToken(): string | null {
  return demoToken;
}
export function setToken(token: string | null) {
  demoToken = token;
}

export async function api<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = { ...(options.headers as Record<string, string> || {}) };
  if (options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(path, { credentials: 'same-origin', ...options, headers });
  } catch {
    throw new Error('Connessione non disponibile: controlla la rete e riprova.');
  }
  const data = await res.json().catch(() => null);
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
    res = await fetch('/api/config');
  } catch {
    throw new Error('Connessione non disponibile: controlla la rete e riprova.');
  }
  if (!res.ok) throw new Error('Configurazione non disponibile');
  return res.json();
}

export async function demoLogin(role: 'athlete' | 'coach' | 'owner') {
  const res = await fetch('/api/demo-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role }) });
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
    res = await fetch('/api/auth/callback', {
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
