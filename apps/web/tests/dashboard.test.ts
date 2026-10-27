import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { api, ApiError, API_URL } from '../src/lib/api.js';

describe('Frontend Creator Dashboard Stream Integration & Validation Logic', () => {
  const testRunId = Date.now();
  let createdStreamId: string | null = null;
  let authHeaders: { Cookie: string } | undefined;

  // Client-side validation function matching dashboard component logic
  function validateStreamInput(
    title: string,
    description?: string,
    visibility: string = 'public'
  ): {
    valid: boolean;
    error?: string;
  } {
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      return { valid: false, error: 'Please provide a stream title.' };
    }
    if (trimmedTitle.length > 100) {
      return { valid: false, error: 'Title cannot exceed 100 characters.' };
    }
    if (description && description.length > 1000) {
      return { valid: false, error: 'Description cannot exceed 1000 characters.' };
    }
    if (!['public', 'unlisted', 'private'].includes(visibility)) {
      return { valid: false, error: 'Invalid stream visibility.' };
    }
    return { valid: true };
  }

  // -------------------------------------------------------------
  // Unit Validation Tests
  // -------------------------------------------------------------
  describe('Client-Side Form Validation', () => {
    it('Validation — should reject empty or whitespace-only stream title', () => {
      const emptyRes = validateStreamInput('');
      assert.equal(emptyRes.valid, false);
      assert.equal(emptyRes.error, 'Please provide a stream title.');

      const whitespaceRes = validateStreamInput('    ');
      assert.equal(whitespaceRes.valid, false);
      assert.equal(whitespaceRes.error, 'Please provide a stream title.');
    });

    it('Validation — should reject stream title exceeding 100 characters', () => {
      const longTitle = 'S'.repeat(101);
      const res = validateStreamInput(longTitle);
      assert.equal(res.valid, false);
      assert.equal(res.error, 'Title cannot exceed 100 characters.');
    });

    it('Validation — should reject description exceeding 1000 characters', () => {
      const longDesc = 'D'.repeat(1001);
      const res = validateStreamInput('Valid Title', longDesc);
      assert.equal(res.valid, false);
      assert.equal(res.error, 'Description cannot exceed 1000 characters.');
    });

    it('Validation — should reject invalid visibility setting', () => {
      const res = validateStreamInput('Valid Title', 'Valid Description', 'invisible');
      assert.equal(res.valid, false);
      assert.equal(res.error, 'Invalid stream visibility.');
    });

    it('Validation — should accept valid stream title, description, and visibility', () => {
      const res = validateStreamInput(
        'Building Streamline Dashboard',
        'Demonstrating creator streaming integration',
        'public'
      );
      assert.equal(res.valid, true);
      assert.equal(res.error, undefined);
    });
  });

  // -------------------------------------------------------------
  // Stream Filtering, Searching, and Sorting Logic Tests
  // -------------------------------------------------------------
  describe('Client-Side Search, Filter & Sort Functions', () => {
    const mockStreams = [
      {
        id: 'stream-1',
        userId: 'user-1',
        title: 'Morning Code & Coffee',
        description: 'Building live video streaming architecture with TypeScript',
        visibility: 'public' as const,
        status: 'live' as const,
        startedAt: '2026-10-26T08:00:00.000Z',
        endedAt: null,
        createdAt: '2026-10-26T07:55:00.000Z',
        updatedAt: '2026-10-26T08:00:00.000Z'
      },
      {
        id: 'stream-2',
        userId: 'user-1',
        title: 'Draft Stream Test',
        description: 'Testing stream key generation',
        visibility: 'private' as const,
        status: 'draft' as const,
        startedAt: null,
        endedAt: null,
        createdAt: '2026-10-25T14:00:00.000Z',
        updatedAt: '2026-10-25T14:00:00.000Z'
      },
      {
        id: 'stream-3',
        userId: 'user-1',
        title: 'Afternoon Gaming Showcase',
        description: 'Community stream demo',
        visibility: 'unlisted' as const,
        status: 'ready' as const,
        startedAt: null,
        endedAt: null,
        createdAt: '2026-10-24T18:00:00.000Z',
        updatedAt: '2026-10-24T18:00:00.000Z'
      },
      {
        id: 'stream-4',
        userId: 'user-1',
        title: 'Yesterday Archive',
        description: 'Ended previous broadcast',
        visibility: 'public' as const,
        status: 'ended' as const,
        startedAt: '2026-10-24T10:00:00.000Z',
        endedAt: '2026-10-24T12:00:00.000Z',
        createdAt: '2026-10-24T09:50:00.000Z',
        updatedAt: '2026-10-24T12:00:00.000Z'
      }
    ];

    function filterAndSortStreams(
      streams: typeof mockStreams,
      statusFilter: string,
      searchQuery: string,
      sortBy: 'newest' | 'oldest' | 'title'
    ) {
      return streams
        .filter((stream) => {
          if (statusFilter !== 'all' && stream.status !== statusFilter) {
            return false;
          }
          if (searchQuery.trim()) {
            const q = searchQuery.toLowerCase().trim();
            const matchesTitle = stream.title.toLowerCase().includes(q);
            const matchesDesc = stream.description?.toLowerCase().includes(q) ?? false;
            if (!matchesTitle && !matchesDesc) {
              return false;
            }
          }
          return true;
        })
        .sort((a, b) => {
          if (sortBy === 'newest') {
            return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
          }
          if (sortBy === 'oldest') {
            return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
          }
          if (sortBy === 'title') {
            return a.title.localeCompare(b.title);
          }
          return 0;
        });
    }

    it('Filtering — should return all streams when filter is "all"', () => {
      const results = filterAndSortStreams(mockStreams, 'all', '', 'newest');
      assert.equal(results.length, 4);
    });

    it('Filtering — should filter accurately by status ("live", "draft", "ready", "ended")', () => {
      const liveStreams = filterAndSortStreams(mockStreams, 'live', '', 'newest');
      assert.equal(liveStreams.length, 1);
      assert.equal(liveStreams[0].status, 'live');

      const draftStreams = filterAndSortStreams(mockStreams, 'draft', '', 'newest');
      assert.equal(draftStreams.length, 1);
      assert.equal(draftStreams[0].status, 'draft');

      const readyStreams = filterAndSortStreams(mockStreams, 'ready', '', 'newest');
      assert.equal(readyStreams.length, 1);
      assert.equal(readyStreams[0].status, 'ready');

      const endedStreams = filterAndSortStreams(mockStreams, 'ended', '', 'newest');
      assert.equal(endedStreams.length, 1);
      assert.equal(endedStreams[0].status, 'ended');
    });

    it('Search — should filter by title substring case-insensitively', () => {
      const results = filterAndSortStreams(mockStreams, 'all', 'coffee', 'newest');
      assert.equal(results.length, 1);
      assert.equal(results[0].title, 'Morning Code & Coffee');
    });

    it('Search — should filter by description substring case-insensitively', () => {
      const results = filterAndSortStreams(mockStreams, 'all', 'typescript', 'newest');
      assert.equal(results.length, 1);
      assert.equal(results[0].title, 'Morning Code & Coffee');
    });

    it('Search + Filter — should correctly combine status filter and search query', () => {
      const matchingLive = filterAndSortStreams(mockStreams, 'live', 'coffee', 'newest');
      assert.equal(matchingLive.length, 1);

      const nonMatchingDraft = filterAndSortStreams(mockStreams, 'draft', 'coffee', 'newest');
      assert.equal(nonMatchingDraft.length, 0);
    });

    it('Sorting — should sort by newest first by default', () => {
      const sorted = filterAndSortStreams(mockStreams, 'all', '', 'newest');
      assert.equal(sorted[0].id, 'stream-1'); // Oct 26
      assert.equal(sorted[1].id, 'stream-2'); // Oct 25
      assert.equal(sorted[3].id, 'stream-4'); // Oct 24 morning
    });

    it('Sorting — should sort by oldest first', () => {
      const sorted = filterAndSortStreams(mockStreams, 'all', '', 'oldest');
      assert.equal(sorted[0].id, 'stream-4'); // Oct 24 morning
      assert.equal(sorted[3].id, 'stream-1'); // Oct 26
    });

    it('Sorting — should sort alphabetically by title', () => {
      const sorted = filterAndSortStreams(mockStreams, 'all', '', 'title');
      assert.equal(sorted[0].title, 'Afternoon Gaming Showcase');
      assert.equal(sorted[1].title, 'Draft Stream Test');
      assert.equal(sorted[2].title, 'Morning Code & Coffee');
      assert.equal(sorted[3].title, 'Yesterday Archive');
    });

    it('Counts — should compute genuine counts without fabricating data', () => {
      const total = mockStreams.length;
      const live = mockStreams.filter((s) => s.status === 'live').length;
      const draft = mockStreams.filter((s) => s.status === 'draft').length;
      const ready = mockStreams.filter((s) => s.status === 'ready').length;
      const ended = mockStreams.filter((s) => s.status === 'ended').length;

      assert.equal(total, 4);
      assert.equal(live, 1);
      assert.equal(draft, 1);
      assert.equal(ready, 1);
      assert.equal(ended, 1);
    });
  });

  // -------------------------------------------------------------
  // Live API Integration Tests
  // -------------------------------------------------------------
  describe('API Client Stream Management Operations', () => {
    before(async () => {
      // Authenticate test creator via API and capture access token cookie for Node testing
      const creatorEmail = `dashboard_tester_${testRunId}@streamline.live`;
      const creatorUsername = `dash_${testRunId}`;
      const signupRes = await fetch(`${API_URL}/auth/signup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:3000',
          'X-Requested-With': 'XMLHttpRequest'
        },
        body: JSON.stringify({
          email: creatorEmail,
          username: creatorUsername,
          password: 'Password123!'
        })
      });

      assert.equal(signupRes.status, 201);
      const cookies =
        typeof signupRes.headers.getSetCookie === 'function'
          ? signupRes.headers.getSetCookie()
          : [];
      const accessCookie = cookies.find((c: string) => c.startsWith('access_token='));
      assert.ok(accessCookie, 'Signup must set access_token cookie');
      authHeaders = { Cookie: accessCookie };
    });

    after(async () => {
      // Clean up stream if still present
      if (createdStreamId && authHeaders) {
        try {
          await api.streams.delete(createdStreamId, { headers: authHeaders });
        } catch {
          // Ignore if already deleted
        }
      }
    });

    it('API Client — should fetch initial stream list for authenticated creator', async () => {
      assert.ok(authHeaders);
      const res = await api.streams.list(undefined, { headers: authHeaders });
      assert.ok(res);
      assert.ok(Array.isArray(res.streams));
      assert.ok(res.meta);
      assert.equal(typeof res.meta.total, 'number');
      assert.equal(typeof res.meta.page, 'number');
    });

    it('API Client — should create a new stream with draft status and default public visibility', async () => {
      assert.ok(authHeaders);
      const created = await api.streams.create(
        {
          title: 'Dashboard Test Broadcast',
          description: 'Testing stream creation from creator dashboard',
          visibility: 'public'
        },
        { headers: authHeaders }
      );

      assert.ok(created);
      assert.ok(created.id);
      createdStreamId = created.id;

      assert.equal(created.title, 'Dashboard Test Broadcast');
      assert.equal(created.description, 'Testing stream creation from creator dashboard');
      assert.equal(created.status, 'draft');
      assert.equal(created.visibility, 'public');
      assert.equal(created.startedAt, null);
      assert.equal(created.endedAt, null);
      assert.ok(created.createdAt);
      assert.ok(created.updatedAt);
    });

    it('API Client — should reflect newly created stream in list', async () => {
      assert.ok(authHeaders);
      const res = await api.streams.list(undefined, { headers: authHeaders });
      assert.ok(res.streams.length >= 1);
      const found = res.streams.find((s) => s.id === createdStreamId);
      assert.ok(found, 'Created stream must be present in the fetched list');
      assert.equal(found.title, 'Dashboard Test Broadcast');
    });

    it('API Client — should retrieve stream details by ID', async () => {
      assert.ok(createdStreamId);
      assert.ok(authHeaders);
      const stream = await api.streams.get(createdStreamId, { headers: authHeaders });
      assert.ok(stream);
      assert.equal(stream.id, createdStreamId);
      assert.equal(stream.title, 'Dashboard Test Broadcast');
      assert.equal(stream.status, 'draft');
    });

    it('API Client — should handle API validation errors when creating with invalid payload', async () => {
      assert.ok(authHeaders);
      await assert.rejects(
        async () => {
          await api.streams.create(
            {
              title: '', // Empty title should trigger 400 VALIDATION_ERROR
              visibility: 'public'
            },
            { headers: authHeaders }
          );
        },
        (err: unknown) => {
          assert.ok(err instanceof ApiError);
          assert.equal(err.status, 400);
          assert.equal(err.code, 'VALIDATION_ERROR');
          return true;
        }
      );
    });

    it('API Client — should delete stream successfully', async () => {
      assert.ok(createdStreamId);
      assert.ok(authHeaders);
      await api.streams.delete(createdStreamId, { headers: authHeaders });

      // Verify stream is no longer returned
      const res = await api.streams.list(undefined, { headers: authHeaders });
      const found = res.streams.find((s) => s.id === createdStreamId);
      assert.equal(found, undefined, 'Deleted stream must not appear in list');

      createdStreamId = null;
    });
  });
});
