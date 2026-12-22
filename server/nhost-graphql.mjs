import { AsyncLocalStorage } from 'node:async_hooks';
import { nhostGraphqlUrl } from './runtime-config.mjs';
import { readResponseJson } from './provider-http.mjs';

const requestContext = new AsyncLocalStorage();

export function graphqlEndpoint() {
  return nhostGraphqlUrl();
}

export function withGraphQLContext(callback) {
  return requestContext.run({ accessToken: '', admin: false }, callback);
}

export function setGraphQLAccessToken(accessToken) {
  const context = requestContext.getStore();
  if (!context) throw new Error('GraphQL request context is not active.');
  context.accessToken = String(accessToken || '');
}

export function withGraphQLAdmin(callback) {
  return requestContext.run({ accessToken: '', admin: true }, callback);
}

/** Vero dentro un contesto admin esplicito (cron/job/MCP): i preset Hasura del ruolo user non si applicano. */
export function isGraphQLAdminContext() {
  return requestContext.getStore()?.admin === true;
}

export async function graphQLRequest(query, variables = {}, options = {}) {
  const endpoint = graphqlEndpoint();
  if (!endpoint) throw new Error('NHOST_GRAPHQL_URL o NHOST_SUBDOMAIN/NHOST_REGION non configurati.');
  const context = requestContext.getStore();
  const useAdmin = options.admin === true || context?.admin === true;
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
  if (useAdmin) {
    const secret = (process.env.NHOST_GRAPHQL_ADMIN_SECRET || '').trim();
    if (!secret) {
      const error = new Error('NHOST_GRAPHQL_ADMIN_SECRET non configurato.');
      error.status = 503;
      throw error;
    }
    headers['x-hasura-admin-secret'] = secret;
  } else {
    const accessToken = context?.accessToken || '';
    if (!accessToken) throw new Error('Sessione GraphQL utente mancante.');
    headers.Authorization = `Bearer ${accessToken}`;
  }

  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ query, variables }),
      redirect: 'error',
      signal: AbortSignal.timeout(15000)
    });
  } catch {
    const error = new Error('Nhost GraphQL non raggiungibile.');
    error.status = 503;
    throw error;
  }
  const payload = await readResponseJson(response, { label: 'di Nhost GraphQL' }).catch((err) => { if (err?.code === 'provider_response_too_large') throw err; return null; });
  if (!response.ok || !payload || payload.errors?.length) {
    const error = new Error('Richiesta Nhost GraphQL non riuscita.');
    error.status = response.status === 401 || response.status === 403 ? 503 : 502;
    // Solo per uso interno (es. riconoscere la colonna CAS non ancora
    // applicata): i messaggi GraphQL non vanno mai restituiti al client.
    error.graphqlMessages = Array.isArray(payload?.errors)
      ? payload.errors.map((entry) => String(entry?.message || '')).filter(Boolean).slice(0, 5)
      : [];
    throw error;
  }
  return payload.data || {};
}
