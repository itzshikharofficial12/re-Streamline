import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { api, ApiError, API_URL } from '../src/lib/api.js';

describe('Creator Studio Route & Stream Loading Integration Logic', () => {
  const testRunId = Date.now();
  let creator1Headers: { Cookie: string } | undefined;
  let creator2Headers: { Cookie: string } | undefined;
  let createdStreamId: string | null = null;

  // UUID verification helper mirroring studio page component logic
  const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  function isValidUUID(val: string): boolean {
    return UUID_REGEX.test(val);
  }

  // Error state mapper mirroring studio page component error handling
  function mapStudioError(
    err: unknown
  ): 'malformed' | 'not-found' | 'unauthorized' | 'network-error' {
    if (err instanceof ApiError) {
      if (err.status === 400) return 'malformed';
      if (err.status === 403) return 'unauthorized';
      if (err.status === 404) return 'not-found';
    }
    return 'network-error';
  }

  // -------------------------------------------------------------
  // Unit Validation Tests
  // -------------------------------------------------------------
  describe('Studio Route Parameter & Error State Mapping', () => {
    it('UUID Validation — should accept valid RFC 4122 UUID v4 strings', () => {
      assert.equal(isValidUUID('123e4567-e89b-12d3-a456-426614174000'), true);
      assert.equal(isValidUUID('a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'), true);
      assert.equal(isValidUUID('F3A59132-4418-4DDF-9C51-5A8E19B2735C'), true);
    });

    it('UUID Validation — should reject malformed or non-UUID streamId strings', () => {
      assert.equal(isValidUUID(''), false);
      assert.equal(isValidUUID('invalid-id'), false);
      assert.equal(isValidUUID('12345'), false);
      assert.equal(isValidUUID('123e4567-e89b-12d3-a456-42661417400z'), false);
      assert.equal(isValidUUID('../etc/passwd'), false);
    });

    it('Error Mapping — should accurately categorize API status codes into studio error states', () => {
      assert.equal(
        mapStudioError(new ApiError('Invalid UUID', 'VALIDATION_ERROR', 400)),
        'malformed'
      );
      assert.equal(mapStudioError(new ApiError('Forbidden', 'FORBIDDEN', 403)), 'unauthorized');
      assert.equal(mapStudioError(new ApiError('Not found', 'STREAM_NOT_FOUND', 404)), 'not-found');
      assert.equal(
        mapStudioError(new ApiError('Internal Error', 'SERVER_ERROR', 500)),
        'network-error'
      );
      assert.equal(mapStudioError(new Error('Network offline')), 'network-error');
    });
  });

  // -------------------------------------------------------------
  // Live API Integration & Tenant Access Tests
  // -------------------------------------------------------------
  describe('Studio Stream Loading & Tenant Isolation via API', () => {
    before(async () => {
      // 1. Sign up Creator 1
      const creator1Email = `studio_creator1_${testRunId}@streamline.live`;
      const creator1Username = `st1_${testRunId}`;
      const signup1Res = await fetch(`${API_URL}/auth/signup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:3000',
          'X-Requested-With': 'XMLHttpRequest',
          'X-Test-Suite': 'streamline-test'
        },
        body: JSON.stringify({
          email: creator1Email,
          username: creator1Username,
          password: 'Password123!'
        })
      });
      assert.equal(signup1Res.status, 201);
      const cookies1 =
        typeof signup1Res.headers.getSetCookie === 'function'
          ? signup1Res.headers.getSetCookie()
          : [];
      const accessCookie1 = cookies1.find((c: string) => c.startsWith('access_token='));
      assert.ok(accessCookie1, 'Creator 1 must receive access_token');
      creator1Headers = { Cookie: accessCookie1 };

      // 2. Sign up Creator 2 (for tenant isolation verification)
      const creator2Email = `studio_creator2_${testRunId}@streamline.live`;
      const creator2Username = `st2_${testRunId}`;
      const signup2Res = await fetch(`${API_URL}/auth/signup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:3000',
          'X-Requested-With': 'XMLHttpRequest',
          'X-Test-Suite': 'streamline-test'
        },
        body: JSON.stringify({
          email: creator2Email,
          username: creator2Username,
          password: 'Password123!'
        })
      });
      assert.equal(signup2Res.status, 201);
      const cookies2 =
        typeof signup2Res.headers.getSetCookie === 'function'
          ? signup2Res.headers.getSetCookie()
          : [];
      const accessCookie2 = cookies2.find((c: string) => c.startsWith('access_token='));
      assert.ok(accessCookie2, 'Creator 2 must receive access_token');
      creator2Headers = { Cookie: accessCookie2 };

      // 3. Creator 1 creates a stream
      const stream = await api.streams.create(
        {
          title: 'Creator Studio Launch Broadcast',
          description: 'Testing studio route loading and tenant access control',
          visibility: 'public'
        },
        { headers: creator1Headers }
      );
      assert.ok(stream);
      assert.ok(stream.id);
      createdStreamId = stream.id;
    });

    after(async () => {
      // Clean up stream if present
      if (createdStreamId && creator1Headers) {
        try {
          await api.streams.delete(createdStreamId, { headers: creator1Headers });
        } catch {
          // Ignore
        }
      }
    });

    it('Stream Loading — should successfully load stream metadata for authenticated owner', async () => {
      assert.ok(createdStreamId);
      assert.ok(creator1Headers);

      const stream = await api.streams.get(createdStreamId, { headers: creator1Headers });
      assert.ok(stream);
      assert.equal(stream.id, createdStreamId);
      assert.equal(stream.title, 'Creator Studio Launch Broadcast');
      assert.equal(stream.visibility, 'public');
      assert.equal(stream.status, 'draft');
      assert.ok(stream.createdAt);
    });

    it('Route Validation — should reject malformed stream ID parameter with 400 VALIDATION_ERROR', async () => {
      assert.ok(creator1Headers);

      await assert.rejects(
        async () => {
          await api.streams.get('invalid-uuid-parameter', { headers: creator1Headers });
        },
        (err: unknown) => {
          assert.ok(err instanceof ApiError);
          assert.equal(err.status, 400);
          assert.equal(err.code, 'VALIDATION_ERROR');
          return true;
        }
      );
    });

    it('Route Validation — should return 404 STREAM_NOT_FOUND for non-existent stream UUID', async () => {
      assert.ok(creator1Headers);
      const nonExistentUuid = '00000000-0000-4000-8000-000000000000';

      await assert.rejects(
        async () => {
          await api.streams.get(nonExistentUuid, { headers: creator1Headers });
        },
        (err: unknown) => {
          assert.ok(err instanceof ApiError);
          assert.equal(err.status, 404);
          assert.equal(err.code, 'STREAM_NOT_FOUND');
          return true;
        }
      );
    });

    it('Tenant Isolation — should reject other creators from accessing the stream with 403 FORBIDDEN', async () => {
      assert.ok(createdStreamId);
      assert.ok(creator2Headers);
      const targetId = createdStreamId;

      // Creator 2 tries to access Creator 1's stream
      await assert.rejects(
        async () => {
          await api.streams.get(targetId, { headers: creator2Headers });
        },
        (err: unknown) => {
          assert.ok(err instanceof ApiError);
          assert.equal(err.status, 403);
          assert.equal(err.code, 'FORBIDDEN');
          return true;
        }
      );
    });

    it('Authentication — should reject unauthenticated requests with 401 UNAUTHENTICATED', async () => {
      assert.ok(createdStreamId);
      const targetId = createdStreamId;

      await assert.rejects(
        async () => {
          // Request without auth headers/cookies
          await api.streams.get(targetId, {
            headers: { 'X-Requested-With': 'XMLHttpRequest' }
          });
        },
        (err: unknown) => {
          assert.ok(err instanceof ApiError);
          assert.equal(err.status, 401);
          assert.equal(err.code, 'UNAUTHENTICATED');
          return true;
        }
      );
    });
  });
});
