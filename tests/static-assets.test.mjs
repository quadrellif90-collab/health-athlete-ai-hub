import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptsGzip, shouldGzip, etagFor, ifNoneMatchMatches } from '../server/static-assets.mjs';

test('acceptsGzip rispetta q=0 e wildcard', () => {
  assert.equal(acceptsGzip('gzip, deflate'), true);
  assert.equal(acceptsGzip('gzip;q=0'), false);
  assert.equal(acceptsGzip('*'), true);
  assert.equal(acceptsGzip('br'), false);
  assert.equal(acceptsGzip(''), false);
});

test('shouldGzip solo tipi testuali sopra soglia', () => {
  assert.equal(shouldGzip({ ext: '.js', size: 5000, acceptEncoding: 'gzip' }), true);
  assert.equal(shouldGzip({ ext: '.js', size: 100, acceptEncoding: 'gzip' }), false);
  assert.equal(shouldGzip({ ext: '.png', size: 5000, acceptEncoding: 'gzip' }), false);
  assert.equal(shouldGzip({ ext: '.css', size: 5000, acceptEncoding: 'br' }), false);
});

test('etag e If-None-Match debole', () => {
  const etag = etagFor({ size: 1234, mtimeMs: 5678.9 });
  assert.equal(etag, 'W/"1234-5679"');
  assert.equal(ifNoneMatchMatches(etag, etag), true);
  assert.equal(ifNoneMatchMatches('"1234-5679"', etag), true);
  assert.equal(ifNoneMatchMatches('W/"altro", W/"1234-5679"', etag), true);
  assert.equal(ifNoneMatchMatches('*', etag), true);
  assert.equal(ifNoneMatchMatches('W/"999-1"', etag), false);
  assert.equal(ifNoneMatchMatches('', etag), false);
});
