import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { liveThumbnailKey } from '../src/thumbnails.ts';

describe('liveThumbnailKey', () => {
  it('matches the API (apps/api/tests/media-sign.test.ts uses the same vector)', () => {
    assert.equal(
      liveThumbnailKey('streamline_dev_hls_signing_secret', 'alice'),
      'thumbnails/live-alice-e0d294ce08340a03e627.jpg'
    );
  });
});
