/**
 * Configurazione runtime fail-closed: nessun default verso il progetto Nhost
 * di produzione. Auth/GraphQL si attivano solo con variabili NHOST_* esplicite;
 * senza, in sviluppo esplicito parte la demo in memoria. In produzione la
 * configurazione Nhost e la chiave di cifratura mancanti sono errori di avvio;
 * APP_URL mancante o non HTTPS è un warning esplicito (il preview FreeMilk deve
 * continuare a partire, con email simulate finché APP_URL non è di produzione).
 */

const clean = (value) => String(value || '').trim().replace(/\/+$/, '');

export function nhostAuthUrl(env = process.env) {
  const explicit = clean(env.NHOST_AUTH_URL);
  if (explicit) return explicit;
  const subdomain = String(env.NHOST_SUBDOMAIN || '').trim();
  if (!subdomain) return '';
  const region = String(env.NHOST_REGION || 'eu-central-1').trim() || 'eu-central-1';
  return `https://${subdomain}.auth.${region}.nhost.run/v1`;
}

export function nhostGraphqlUrl(env = process.env) {
  const explicit = clean(env.NHOST_GRAPHQL_URL);
  if (explicit) return explicit;
  const subdomain = String(env.NHOST_SUBDOMAIN || '').trim();
  if (!subdomain) return '';
  const region = String(env.NHOST_REGION || 'eu-central-1').trim() || 'eu-central-1';
  return `https://${subdomain}.graphql.${region}.nhost.run/v1`;
}

export function demoEnabled(env = process.env) {
  return env.NODE_ENV !== 'production'
    && env.DEMO_MODE === 'true'
    && !String(env.NHOST_AUTH_URL || '').trim()
    && !String(env.NHOST_SUBDOMAIN || '').trim()
    && !String(env.NHOST_GRAPHQL_URL || '').trim();
}

/**
 * Valida la configurazione. `encryptionConfigured` viene da encryptionStatus()
 * (formato chiave già verificato lì). Ritorna { production, demo, authUrl,
 * graphqlUrl, appUrl, errors, warnings }: con errors non vuoti in produzione
 * il server non deve partire.
 */
export function resolveRuntimeConfig(env = process.env, options = {}) {
  const production = env.NODE_ENV === 'production';
  const authUrl = nhostAuthUrl(env);
  const graphqlUrl = nhostGraphqlUrl(env);
  const appUrl = clean(env.APP_URL);
  const errors = [];
  const warnings = [];

  const mcpSecret = String(env.MCP_TOKEN_SECRET || '');
  if (mcpSecret && mcpSecret.length < 32) {
    const problem = 'MCP_TOKEN_SECRET troppo corto: servono almeno 32 caratteri casuali.';
    if (production) errors.push(problem);
    else warnings.push(problem);
  }

  if (production) {
    if (!authUrl || !graphqlUrl) {
      errors.push('Configurazione Nhost mancante in produzione: imposta NHOST_SUBDOMAIN (e NHOST_REGION) oppure NHOST_AUTH_URL e NHOST_GRAPHQL_URL.');
    }
    if (!String(env.NHOST_GRAPHQL_ADMIN_SECRET || '').trim()) {
      errors.push('NHOST_GRAPHQL_ADMIN_SECRET mancante in produzione.');
    }
    if (!options.encryptionConfigured) {
      errors.push('TOKEN_ENCRYPTION_KEY_OVERRIDE o TOKEN_ENCRYPTION_KEY valida (32 byte) obbligatoria in produzione.');
    }
    if (!appUrl) {
      warnings.push('APP_URL non impostata in produzione: callback OAuth MCP e invii email reali restano disattivati/simulati finché non la imposti con l’origine HTTPS pubblica.');
    } else {
      let parsed = null;
      try { parsed = new URL(appUrl); } catch { parsed = null; }
      if (!parsed || parsed.protocol !== 'https:') {
        warnings.push('APP_URL non è un URL HTTPS valido: callback OAuth MCP e invii email reali restano disattivati/simulati.');
      } else if (parsed.hostname.toLowerCase().endsWith('--preview.freemilk.app')) {
        warnings.push('APP_URL punta a un preview FreeMilk: le email restano simulate; per gli invii reali serve l’URL di produzione.');
      }
    }
  }

  return { production, demo: demoEnabled(env), authUrl, graphqlUrl, appUrl, errors, warnings };
}
