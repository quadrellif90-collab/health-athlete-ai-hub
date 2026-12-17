import { AsyncLocalStorage } from 'node:async_hooks';

const requestContext = new AsyncLocalStorage();

export function graphqlEndpoint() {
  const explicit = (process.env.NHOST_GRAPHQL_URL || '').trim();
  if (explicit) return explicit.replace(/\/+$/, '');
  const subdomain = (process.env.NHOST_SUBDOMAIN || 'rvjmvzijhcbtxsudsevy').trim();
  const region = (process.env.NHOST_REGION || 'eu-central-1').trim();
  return `https://${subdomain}.graphql.${region}.nhost.run/v1/graphql`;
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
      signal: AbortSignal.timeout(15000)
    });
  } catch {
    const error = new Error('Nhost GraphQL non raggiungibile.');
    error.status = 503;
    throw error;
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || payload.errors?.length) {
    const error = new Error('Richiesta Nhost GraphQL non riuscita.');
    error.status = response.status === 401 || response.status === 403 ? 503 : 502;
    throw error;
  }
  return payload.data || {};
}
