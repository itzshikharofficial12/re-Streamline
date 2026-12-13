import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { config } from '../src/config/env.js';
import { liveThumbnailKey, signedLivePath } from '../src/lib/mediaSign.js';

describe('Signed live playback and thumbnail names', () => {
  it('signs the channel directory the way nginx secure_link checks it', () => {
    const now = Date.UTC(2026, 11, 13, 10, 20);
    const path = signedLivePath('alice', now);
    const [, , expires, sig, user] = path.split('/');
    assert.equal(user, 'alice');
    const expSec = Number(expires);
    assert.equal(expSec % 3600, 0, 'hour-aligned so the link is stable');
    assert.ok(expSec - now / 1000 > 6 * 3600 && expSec - now / 1000 <= 7 * 3600);
    const expected = crypto
      .createHash('md5')
      .update(`${expires}/alice ${config.media.hlsSigningSecret}`)
      .digest('base64url');
    assert.equal(sig, expected);
    assert.equal(signedLivePath('alice', now + 60_000), path, 'same within the hour');
    assert.notEqual(signedLivePath('bob', now).split('/')[3], sig);
  });

  it('live thumbnail keys are unguessable but deterministic (matches the transcoder)', () => {
    if (config.media.hlsSigningSecret === 'streamline_dev_hls_signing_secret') {
      // Same vector as services/media/transcoder/tests/thumbnails.test.ts
      assert.equal(liveThumbnailKey('alice'), 'thumbnails/live-alice-e0d294ce08340a03e627.jpg');
    }
    assert.match(liveThumbnailKey('alice'), /^thumbnails\/live-alice-[0-9a-f]{20}\.jpg$/);
    assert.notEqual(liveThumbnailKey('alice'), liveThumbnailKey('alicf'));
  });
});
