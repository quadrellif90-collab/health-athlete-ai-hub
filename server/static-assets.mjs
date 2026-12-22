/**
 * Asset statici: decisioni pure su compressione gzip ed ETag.
 * La lettura file e la cache restano in server.mjs.
 */

const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.mjs', '.json', '.svg', '.webmanifest', '.txt']);
export const GZIP_MIN_BYTES = 1024;

/** True se il client accetta gzip (rispetta q=0). */
export function acceptsGzip(header) {
  for (const part of String(header || '').split(',')) {
    const [name, ...params] = part.trim().split(';').map((x) => x.trim());
    if (name !== 'gzip' && name !== '*') continue;
    const q = params.find((p) => p.startsWith('q='));
    if (!q || Number(q.slice(2)) > 0) return true;
  }
  return false;
}

export function shouldGzip({ ext, size, acceptEncoding }) {
  return COMPRESSIBLE.has(String(ext || '').toLowerCase())
    && Number(size) >= GZIP_MIN_BYTES
    && acceptsGzip(acceptEncoding);
}

/** ETag debole da dimensione e mtime: sufficiente per asset buildati. */
export function etagFor({ size, mtimeMs }) {
  return `W/"${Math.round(Number(size) || 0)}-${Math.round(Number(mtimeMs) || 0)}"`;
}

/** True se If-None-Match corrisponde (confronto debole, supporta * e liste). */
export function ifNoneMatchMatches(header, etag) {
  const strip = (v) => String(v || '').trim().replace(/^W\//, '');
  const target = strip(etag);
  return String(header || '').split(',').some((part) => {
    const value = part.trim();
    return value === '*' || strip(value) === target;
  });
}
