function originOf(value) {
  try {
    const url = new URL(String(value || ''));
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    return url.origin;
  } catch { return null; }
}

export function requestOrigin(req, appUrl = '') {
  if (appUrl) return originOf(appUrl);
  const host = String(req.headers?.host || '').trim();
  if (!host) return null;
  const forwardedProto = String(req.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const proto = forwardedProto === 'http' || forwardedProto === 'https'
    ? forwardedProto
    : req.socket?.encrypted ? 'https' : 'http';
  return originOf(`${proto}://${host}`);
}

function forwardedOrigin(req) {
  const host = String(req.headers?.['x-forwarded-host'] || '').trim();
  const proto = String(req.headers?.['x-forwarded-proto'] || '').trim().toLowerCase();
  if (!host || /[\s,/?#@\\]/.test(host) || !['http', 'https'].includes(proto)) return null;
  return originOf(`${proto}://${host}`);
}

export function isSameOriginRequest(req, appUrl = '') {
  const expected = requestOrigin(req, appUrl);
  if (!expected) return false;
  const origin = String(req.headers?.origin || '').trim();
  const fetchSite = String(req.headers?.['sec-fetch-site'] || '').trim().toLowerCase();
  if (origin) {
    if (originOf(origin) === expected) return true;
    return fetchSite === 'same-origin' && originOf(origin) === forwardedOrigin(req);
  }
  return fetchSite === 'same-origin';
}

export function isJsonContentType(req) {
  return String(req.headers?.['content-type'] || '').split(';', 1)[0].trim().toLowerCase() === 'application/json';
}
