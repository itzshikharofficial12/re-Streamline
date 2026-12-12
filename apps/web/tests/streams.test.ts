import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { api, ApiError } from '../src/lib/api.js';

// Runs against the live API (same approach as waitlist.test.ts). Only public endpoints are
// covered here: Node's fetch does not keep the HttpOnly session cookies the app relies on.
describe('Frontend streams API client', () => {
  it('categories() returns the seeded categories', async () => {
    const categories = await api.streams.categories();
    assert.ok(categories.length >= 8);
    assert.ok(categories.some((c) => c.slug === 'tech'));
  });

  it('list() returns a paginated discovery response and forwards filters', async () => {
    const res = await api.streams.list({ status: 'LIVE', limit: 5 });
    assert.equal(res.page, 1);
    assert.equal(res.limit, 5);
    assert.ok(Array.isArray(res.streams));
    for (const s of res.streams) assert.equal(s.status, 'LIVE');
  });

  it('get() maps an unknown stream to ApiError 404', async () => {
    await assert.rejects(
      () => api.streams.get('00000000-0000-4000-8000-000000000000'),
      (err: unknown) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 404);
        assert.equal(err.code, 'STREAM_NOT_FOUND');
        return true;
      }
    );
  });

  it('mine() requires a session (401)', async () => {
    await assert.rejects(
      () => api.streams.mine(),
      (err: unknown) => err instanceof ApiError && err.status === 401
    );
  });
});
