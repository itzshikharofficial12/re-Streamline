/**
 * OpenAPI 3.1 description of the StreamLine REST API, served at GET /openapi.json and
 * rendered at GET /docs. tests/openapi.test.ts fails if a route is added without being
 * documented here.
 */

type Schema = Record<string, unknown>;
const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` });
const str = (extra: Schema = {}): Schema => ({ type: 'string', ...extra });
const int = (extra: Schema = {}): Schema => ({ type: 'integer', ...extra });
const bool: Schema = { type: 'boolean' };
const nullable = (s: Schema): Schema => ({ anyOf: [s, { type: 'null' }] });
const arr = (items: Schema): Schema => ({ type: 'array', items });
const obj = (properties: Record<string, Schema>, required = Object.keys(properties)): Schema => ({
  type: 'object',
  properties,
  required
});
const uuid = str({ format: 'uuid' });
const dateTime = str({ format: 'date-time' });

/** `{ success: true, data }` envelope */
const ok = (data: Schema, description = 'OK') => ({
  description,
  content: { 'application/json': { schema: obj({ success: { const: true }, data }) } }
});
const noContent = { description: 'No content' };
const err = (description: string) => ({
  description,
  content: { 'application/json': { schema: ref('Error') } }
});
const json = (schema: Schema) => ({
  required: true,
  content: { 'application/json': { schema } }
});
const pathParam = (name: string, schema: Schema = str()) => ({
  name,
  in: 'path',
  required: true,
  schema
});
const query = (name: string, schema: Schema, description?: string) => ({
  name,
  in: 'query',
  required: false,
  schema,
  ...(description ? { description } : {})
});

const auth = [{ cookieAuth: [] }, { bearerAuth: [] }];
const optionalAuth = [{}, ...auth];
const unauthorized = { '401': err('Not signed in') };

interface Op {
  summary: string;
  description?: string;
  tags: string[];
  security?: unknown[];
  parameters?: unknown[];
  requestBody?: unknown;
  responses: Record<string, unknown>;
}
const op = (o: Op) => o;

const schemas: Record<string, Schema> = {
  Error: obj({
    success: { const: false },
    error: obj({ code: str(), message: str(), details: {} }, ['code', 'message'])
  }),
  User: obj({
    id: uuid,
    email: str({ format: 'email' }),
    username: str(),
    createdAt: dateTime,
    updatedAt: dateTime,
    links: arr(obj({ label: str(), url: str() })),
    usernameChangedAt: nullable(dateTime)
  }),
  Category: obj({ id: uuid, slug: str(), name: str() }),
  StreamStatus: { type: 'string', enum: ['OFFLINE', 'STARTING', 'LIVE', 'ENDED'] },
  Visibility: { type: 'string', enum: ['PUBLIC', 'UNLISTED', 'PRIVATE'] },
  Stream: obj({
    id: uuid,
    title: str(),
    description: nullable(str()),
    tags: arr(str()),
    visibility: ref('Visibility'),
    status: ref('StreamStatus'),
    category: nullable(ref('Category')),
    creator: obj({ id: uuid, username: str() }),
    playbackUrl: nullable(str({ format: 'uri', description: 'HLS manifest while LIVE' })),
    qualities: arr(str({ examples: ['720p', 'source'] })),
    thumbnailUrl: nullable(str({ format: 'uri' })),
    viewerCount: int(),
    peakViewers: int(),
    reconnecting: bool,
    videoMissing: bool,
    hasCustomThumbnail: bool,
    language: nullable(str()),
    scheduledFor: nullable(dateTime),
    isMature: bool,
    recordReplay: bool,
    paidPromotion: bool,
    startedAt: nullable(dateTime),
    endedAt: nullable(dateTime),
    createdAt: dateTime,
    updatedAt: dateTime
  }),
  StreamInput: obj(
    {
      title: str({ minLength: 1, maxLength: 100 }),
      description: str({ maxLength: 2000 }),
      categoryId: nullable(uuid),
      tags: arr(str({ pattern: '^[a-z0-9_-]{2,30}$' })),
      visibility: ref('Visibility'),
      language: nullable(str({ description: 'BCP 47 tag, e.g. en, hi, pt-BR' })),
      scheduledFor: nullable(dateTime),
      isMature: bool,
      recordReplay: bool,
      paidPromotion: bool
    },
    ['title']
  ),
  StreamKeyInfo: obj({
    exists: bool,
    prefix: nullable(str()),
    createdAt: nullable(dateTime),
    rotatedAt: nullable(dateTime)
  }),
  GoLive: obj({
    stream: ref('Stream'),
    publish: obj({
      path: str(),
      token: str({ description: 'Short-lived WHIP token' }),
      whipUrl: str(),
      rtmpUrl: str(),
      session: nullable(
        str({ description: 'Browser publish session; send back as `resume` to reconnect' })
      )
    })
  }),
  Channel: obj({
    id: uuid,
    username: str(),
    displayName: nullable(str()),
    bio: nullable(str()),
    avatarUrl: nullable(str({ format: 'uri' })),
    createdAt: dateTime,
    followerCount: int(),
    followingCount: int(),
    isFollowing: bool,
    isSelf: bool,
    liveStream: nullable(ref('Stream')),
    upcoming: arr(ref('Stream'))
  }),
  FollowResult: obj({ following: bool, followerCount: int() }),
  ChatSettings: obj({
    chatEnabled: bool,
    slowModeSeconds: int({ minimum: 0, maximum: 300 }),
    followersOnly: bool,
    followersOnlyMinutes: int({ minimum: 0, maximum: 129600 }),
    minAccountAgeMinutes: int({ minimum: 0, maximum: 129600 }),
    requireVerifiedEmail: bool,
    uniqueChat: bool,
    chatDelaySeconds: int({ minimum: 0, maximum: 10 }),
    blockLinks: bool,
    autoModLevel: int({ minimum: 0, maximum: 3 }),
    blockedTerms: arr(str({ maxLength: 60 })),
    allowedTerms: arr(str({ maxLength: 60 })),
    rules: nullable(str({ maxLength: 1000 })),
    shieldMode: bool
  }),
  ModReasonCategory: {
    type: 'string',
    enum: [
      'spam',
      'harassment',
      'hate',
      'sexual',
      'violence',
      'self_harm',
      'misinformation',
      'impersonation',
      'personal_info',
      'off_topic',
      'other'
    ]
  },
  Moderator: obj({ username: str(), addedAt: dateTime }),
  Ban: obj({
    username: str(),
    expiresAt: nullable(dateTime),
    reason: nullable(str()),
    category: nullable(ref('ModReasonCategory')),
    createdAt: dateTime,
    createdBy: nullable(str())
  }),
  HeldMessage: obj({
    id: uuid,
    streamId: uuid,
    streamTitle: str(),
    user: obj({ id: uuid, username: str(), role: str() }),
    body: str(),
    createdAt: dateTime,
    heldReason: str()
  }),
  UnbanRequest: obj({
    id: uuid,
    username: str(),
    message: str(),
    status: { type: 'string', enum: ['PENDING', 'APPROVED', 'DENIED'] },
    createdAt: dateTime,
    resolvedAt: nullable(dateTime),
    resolvedBy: nullable(str()),
    resolution: nullable(str()),
    ban: nullable(
      obj({
        category: nullable(ref('ModReasonCategory')),
        reason: nullable(str()),
        createdAt: dateTime
      })
    )
  }),
  ModAction: obj({
    id: uuid,
    action: str(),
    actor: nullable(str()),
    target: nullable(str()),
    details: nullable({ type: 'object' }),
    createdAt: dateTime
  }),
  Recording: obj({
    id: uuid,
    streamId: uuid,
    title: str(),
    category: nullable(ref('Category')),
    creator: obj({ id: uuid, username: str() }),
    status: { type: 'string', enum: ['RECORDING', 'READY', 'FAILED'] },
    published: bool,
    renditions: arr(str()),
    durationSeconds: int(),
    sizeBytes: int(),
    startedAt: dateTime,
    endedAt: nullable(dateTime),
    playbackUrl: nullable(str({ format: 'uri' })),
    thumbnailUrl: nullable(str({ format: 'uri' })),
    isMature: bool,
    paidPromotion: bool,
    description: nullable(str()),
    tags: arr(str()),
    language: nullable(str()),
    viewCount: int(),
    likeCount: int(),
    peakViewers: int()
  }),
  AnalyticsTotals: obj({
    broadcasts: int(),
    liveMinutes: int(),
    peakViewers: int(),
    viewerMinutes: { type: 'number' },
    uniqueViewers: int(),
    avgWatchMinutes: { type: 'number' },
    chatMessages: int(),
    chatters: int(),
    newFollowers: int(),
    reconnects: int()
  }),
  Report: obj({
    id: uuid,
    targetType: { type: 'string', enum: ['STREAM', 'MESSAGE', 'USER'] },
    reason: str(),
    details: nullable(str()),
    excerpt: nullable(str()),
    status: { type: 'string', enum: ['OPEN', 'RESOLVED', 'DISMISSED'] },
    reporter: obj({ username: str() }),
    targetUser: obj({ id: uuid, username: str(), suspended: bool }),
    stream: nullable(obj({ id: uuid, title: str(), status: ref('StreamStatus') })),
    messageId: nullable(uuid),
    createdAt: dateTime
  }),
  StaffMember: obj({
    id: uuid,
    username: str(),
    email: str(),
    displayName: nullable(str()),
    avatarUrl: nullable(str()),
    role: str({ enum: ['ADMIN', 'SUPER_ADMIN'] }),
    createdAt: dateTime
  }),
  StaffInvite: obj({
    id: uuid,
    email: str(),
    role: str({ enum: ['ADMIN', 'SUPER_ADMIN'] }),
    invitedBy: nullable(str()),
    createdAt: dateTime
  }),
  AuditEntry: obj({
    id: uuid,
    actorName: str(),
    action: str(),
    targetType: str(),
    targetId: nullable(str()),
    targetLabel: nullable(str()),
    details: nullable(obj({})),
    createdAt: dateTime
  }),
  AdminCategory: obj({ id: uuid, slug: str(), name: str(), streams: int(), createdAt: dateTime }),
  AdminUser: obj({
    id: uuid,
    username: str(),
    email: str(),
    role: str(),
    emailVerified: bool,
    suspended: bool,
    streams: int(),
    createdAt: dateTime
  }),
  Notification: obj({
    id: uuid,
    type: { type: 'string', enum: ['LIVE', 'NEW_FOLLOWER', 'RECORDING_READY'] },
    actor: nullable(obj({ username: str() })),
    streamId: nullable(uuid),
    recordingId: nullable(uuid),
    title: nullable(str()),
    createdAt: dateTime,
    read: bool
  })
};

const id = pathParam('id', uuid);
const username = pathParam('username', str({ pattern: '^[a-zA-Z0-9_]{3,30}$' }));
const channelQ = query('channel', str(), 'A channel you moderate (default: your own)');
const forbidden = { '403': err('Not allowed for your role') };
const credentials = obj({ email: str({ format: 'email' }), password: str() });

const paths: Record<string, Record<string, Op>> = {
  '/': {
    get: op({
      summary: 'API index',
      tags: ['System'],
      responses: { '200': { description: 'Name, version and endpoint map' } }
    })
  },
  '/health': {
    get: op({
      summary: 'Health check',
      tags: ['System'],
      responses: { '200': { description: 'Service is up' } }
    })
  },

  '/auth/signup': {
    post: op({
      summary: 'Create an account (sets HttpOnly session cookies)',
      tags: ['Auth'],
      requestBody: json(
        obj({
          email: str({ format: 'email' }),
          username: str(),
          password: str({ minLength: 8, maxLength: 128 })
        })
      ),
      responses: {
        '201': ok(obj({ user: ref('User') })),
        '400': err('Invalid input'),
        '409': err('Email or username taken'),
        '429': err('Rate limited')
      }
    })
  },
  '/auth/login': {
    post: op({
      summary: 'Sign in (sets HttpOnly session cookies)',
      tags: ['Auth'],
      requestBody: json(credentials),
      responses: {
        '200': ok(obj({ user: ref('User') })),
        '401': err('Wrong email or password'),
        '429': err('Rate limited')
      }
    })
  },
  '/auth/refresh': {
    post: op({
      summary: 'Rotate the refresh token and issue a new access token',
      tags: ['Auth'],
      responses: { '200': ok(obj({ user: ref('User') })), ...unauthorized }
    })
  },
  '/auth/logout': {
    post: op({
      summary: 'Sign out and revoke the session',
      tags: ['Auth'],
      responses: { '200': { description: 'Signed out' } }
    })
  },
  '/auth/me': {
    get: op({
      summary: 'The signed-in user',
      tags: ['Auth'],
      security: auth,
      responses: { '200': ok(obj({ user: ref('User') })), ...unauthorized }
    })
  },

  '/auth/forgot-password': {
    post: op({
      summary: 'Email a password reset link (same answer for unknown emails)',
      tags: ['Auth'],
      requestBody: json(obj({ email: str({ format: 'email' }) })),
      responses: { '200': ok(obj({ message: str() })), '429': err('Rate limited') }
    })
  },
  '/auth/reset-password': {
    post: op({
      summary: 'Set a new password with an emailed token (signs out all sessions)',
      tags: ['Auth'],
      requestBody: json(obj({ token: str(), password: str({ minLength: 8 }) })),
      responses: { '200': ok(obj({ message: str() })), '400': err('Invalid or expired token') }
    })
  },
  '/auth/verify-email': {
    post: op({
      summary: 'Confirm an email address with an emailed token',
      tags: ['Auth'],
      requestBody: json(obj({ token: str() })),
      responses: { '200': ok(obj({ message: str() })), '400': err('Invalid or expired token') }
    })
  },
  '/auth/resend-verification': {
    post: op({
      summary: 'Send the verification email again',
      tags: ['Auth'],
      security: auth,
      responses: { '200': ok(obj({ message: str() })), ...unauthorized }
    })
  },
  '/auth/change-password': {
    post: op({
      summary: 'Change password (other devices are signed out)',
      tags: ['Auth'],
      security: auth,
      requestBody: json(obj({ currentPassword: str(), newPassword: str({ minLength: 8 }) })),
      responses: {
        '200': ok(obj({ user: ref('User'), message: str() })),
        '400': err('Wrong current password'),
        ...unauthorized
      }
    })
  },
  '/auth/logout-all': {
    post: op({
      summary: 'Sign out of every device',
      tags: ['Auth'],
      security: auth,
      responses: { '200': ok(obj({ revoked: int() })), ...unauthorized }
    })
  },
  '/account': {
    delete: op({
      summary: 'Delete your account, its data and stored files (password required)',
      tags: ['Auth'],
      security: auth,
      requestBody: json(obj({ password: str() })),
      responses: {
        '200': ok(obj({ deleted: bool })),
        '400': err('Wrong password'),
        ...unauthorized
      }
    })
  },
  '/account/banner': {
    put: op({
      summary: 'Upload a channel banner (PNG/JPEG/WebP, up to 6 MB; raw image body)',
      tags: ['Auth'],
      security: auth,
      responses: {
        '200': ok(obj({ user: ref('User') })),
        '400': err('Invalid image'),
        ...unauthorized
      }
    }),
    delete: op({
      summary: 'Remove the channel banner',
      tags: ['Auth'],
      security: auth,
      responses: { '200': ok(obj({ user: ref('User') })), ...unauthorized }
    })
  },
  '/users/{username}/likes': {
    get: op({
      summary: 'Replays a channel liked (owner only, unless they made it public)',
      tags: ['Channels'],
      security: optionalAuth,
      parameters: [username, query('limit', int({ minimum: 1, maximum: 60 }))],
      responses: {
        '200': ok(obj({ recordings: arr(ref('Recording')) })),
        '403': err('Liked replays are private'),
        '404': err('Not found')
      }
    })
  },
  '/account/sessions': {
    get: op({
      summary: 'Signed-in devices (browser, OS, partly hidden IP, last active, current)',
      tags: ['Auth'],
      security: auth,
      responses: { '200': ok(obj({ sessions: arr({ type: 'object' }) })), ...unauthorized }
    })
  },
  '/account/sessions/revoke-others': {
    post: op({
      summary: 'Sign out every other device',
      tags: ['Auth'],
      security: auth,
      responses: { '200': ok(obj({ revoked: int() })), ...unauthorized }
    })
  },
  '/account/sessions/{id}': {
    delete: op({
      summary: 'Sign out one device',
      tags: ['Auth'],
      security: auth,
      parameters: [id],
      responses: {
        '200': ok(obj({ revoked: bool, current: bool })),
        '404': err('Not found'),
        ...unauthorized
      }
    })
  },
  '/account/username': {
    patch: op({
      summary: 'Change your username (every 30 days, not while live)',
      tags: ['Auth'],
      security: auth,
      requestBody: json(obj({ username: str() })),
      responses: {
        '200': ok(obj({ user: ref('User') })),
        '409': err('Taken or live'),
        '429': err('Changed less than 30 days ago'),
        ...unauthorized
      }
    })
  },
  '/account/email': {
    post: op({
      summary: 'Start an email change (confirmation link sent to the new address)',
      tags: ['Auth'],
      security: auth,
      requestBody: json(obj({ email: str({ format: 'email' }), password: str() })),
      responses: {
        '200': ok(obj({ message: str() })),
        '400': err('Wrong password'),
        '409': err('Email taken'),
        ...unauthorized
      }
    })
  },
  '/auth/confirm-email-change': {
    post: op({
      summary: 'Confirm an email change with the emailed token',
      tags: ['Auth'],
      requestBody: json(obj({ token: str() })),
      responses: { '200': ok(obj({ message: str() })), '400': err('Invalid or expired') }
    })
  },
  '/account/preferences': {
    get: op({
      summary: 'Notification, playback and privacy preferences',
      tags: ['Auth'],
      security: auth,
      responses: { '200': ok({ type: 'object' }), ...unauthorized }
    }),
    patch: op({
      summary: 'Update preferences (partial)',
      tags: ['Auth'],
      security: auth,
      requestBody: json({ type: 'object' }),
      responses: { '200': ok({ type: 'object' }), '400': err('Invalid'), ...unauthorized }
    })
  },
  '/account/blocks': {
    get: op({
      summary: 'Users you blocked',
      tags: ['Auth'],
      security: auth,
      responses: { '200': ok(obj({ blocks: arr({ type: 'object' }) })), ...unauthorized }
    })
  },
  '/account/blocks/{username}': {
    put: op({
      summary: 'Block a user (removes their follow; hides their chat for you)',
      tags: ['Auth'],
      security: auth,
      parameters: [username],
      responses: {
        '200': ok(obj({ blocks: arr({ type: 'object' }) })),
        '404': err('Not found'),
        ...unauthorized
      }
    }),
    delete: op({
      summary: 'Unblock a user',
      tags: ['Auth'],
      security: auth,
      parameters: [username],
      responses: { '200': ok(obj({ blocks: arr({ type: 'object' }) })), ...unauthorized }
    })
  },
  '/account/export': {
    get: op({
      summary: 'Download all your data as JSON',
      tags: ['Auth'],
      security: auth,
      responses: { '200': { description: 'application/json attachment' }, ...unauthorized }
    })
  },
  '/account/profile': {
    patch: op({
      summary: 'Update display name and bio',
      tags: ['Auth'],
      security: auth,
      requestBody: json(
        obj(
          { displayName: nullable(str({ maxLength: 50 })), bio: nullable(str({ maxLength: 300 })) },
          []
        )
      ),
      responses: { '200': ok(obj({ user: ref('User') })), '400': err('Invalid'), ...unauthorized }
    })
  },
  '/account/avatar': {
    put: op({
      summary: 'Upload an avatar (raw PNG, JPEG or WebP body, up to 2 MB)',
      tags: ['Auth'],
      security: auth,
      requestBody: {
        required: true,
        content: {
          'image/png': { schema: { type: 'string', format: 'binary' } },
          'image/jpeg': { schema: { type: 'string', format: 'binary' } },
          'image/webp': { schema: { type: 'string', format: 'binary' } }
        }
      },
      responses: {
        '200': ok(obj({ user: ref('User') })),
        '400': err('Not a supported image'),
        ...unauthorized
      }
    }),
    delete: op({
      summary: 'Remove your avatar',
      tags: ['Auth'],
      security: auth,
      responses: { '200': ok(obj({ user: ref('User') })), ...unauthorized }
    })
  },

  '/waitlist': {
    post: op({
      summary: 'Join the waitlist',
      tags: ['Waitlist'],
      requestBody: json(obj({ email: str({ format: 'email' }), source: str() }, ['email'])),
      responses: {
        '201': { description: 'Added' },
        '400': err('Invalid email'),
        '409': err('Already registered')
      }
    })
  },
  '/api/waitlist': {
    post: op({
      summary: 'Join the waitlist (alias)',
      tags: ['Waitlist'],
      requestBody: json(obj({ email: str() }, ['email'])),
      responses: { '201': { description: 'Added' } }
    })
  },

  '/categories': {
    get: op({
      summary: 'List categories',
      tags: ['Streams'],
      responses: { '200': ok(obj({ categories: arr(ref('Category')) })) }
    })
  },
  '/streams': {
    get: op({
      summary: 'Discover public streams',
      tags: ['Streams'],
      security: optionalAuth,
      parameters: [
        query('status', ref('StreamStatus'), 'Default: LIVE and ENDED'),
        query('category', str(), 'Category slug'),
        query('tag', str()),
        query('q', str(), 'Title search'),
        query('creator', str(), 'Username'),
        query(
          'following',
          str({ enum: ['true', '1'] }),
          'Only creators you follow (requires a session)'
        ),
        query('sort', str({ enum: ['viewers', 'recent'] }), 'LIVE listings default to viewers'),
        query('page', int({ minimum: 1 })),
        query('limit', int({ minimum: 1, maximum: 50 }))
      ],
      responses: {
        '200': ok(obj({ streams: arr(ref('Stream')), page: int(), limit: int(), total: int() })),
        '400': err('Invalid query'),
        ...unauthorized
      }
    }),
    post: op({
      summary: 'Create a stream',
      tags: ['Streams'],
      security: auth,
      requestBody: json(ref('StreamInput')),
      responses: {
        '201': ok(obj({ stream: ref('Stream') })),
        '400': err('Invalid input'),
        ...unauthorized
      }
    })
  },
  '/streams/me': {
    get: op({
      summary: 'Your streams',
      tags: ['Streams'],
      security: auth,
      responses: { '200': ok(obj({ streams: arr(ref('Stream')) })), ...unauthorized }
    })
  },
  '/streams/{id}': {
    get: op({
      summary: 'Get a stream',
      tags: ['Streams'],
      security: optionalAuth,
      parameters: [id],
      responses: { '200': ok(obj({ stream: ref('Stream') })), '404': err('Not found or private') }
    }),
    patch: op({
      summary: 'Update a stream',
      tags: ['Streams'],
      security: auth,
      parameters: [id],
      requestBody: json(ref('StreamInput')),
      responses: {
        '200': ok(obj({ stream: ref('Stream') })),
        '403': err('Not the owner'),
        ...unauthorized
      }
    }),
    delete: op({
      summary: 'Delete a stream',
      tags: ['Streams'],
      security: auth,
      parameters: [id],
      responses: { '204': noContent, '409': err('Stream is live'), ...unauthorized }
    })
  },
  '/streams/{id}/go-live': {
    post: op({
      summary: 'Arm the stream for broadcasting',
      description:
        'mode=browser (default) issues a WHIP token for a publish session; mode=encoder arms the stream for OBS. resume=<session> reconnects the tab that owns the broadcast; takeover=true replaces a publisher that is live elsewhere.',
      tags: ['Broadcasting'],
      security: auth,
      parameters: [id],
      requestBody: json(
        obj({
          mode: str({ enum: ['browser', 'encoder'] }),
          resume: uuid,
          takeover: bool
        })
      ),
      responses: {
        '200': ok(ref('GoLive')),
        '409': err(
          'ALREADY_LIVE (another stream), PUBLISHING_ELSEWHERE (live from another tab or device; send takeover) or SESSION_REPLACED (this tab no longer owns the broadcast)'
        ),
        ...unauthorized
      }
    })
  },
  '/streams/{id}/end': {
    post: op({
      summary: 'End the broadcast',
      tags: ['Broadcasting'],
      security: auth,
      parameters: [id],
      responses: {
        '200': ok(obj({ stream: ref('Stream') })),
        '409': err('Not broadcasting'),
        ...unauthorized
      }
    })
  },
  '/streams/{id}/viewers/heartbeat': {
    post: op({
      summary: 'Viewer heartbeat (every ~10 s while watching)',
      tags: ['Viewers'],
      security: optionalAuth,
      parameters: [id],
      requestBody: json(obj({ clientId: uuid })),
      responses: {
        '200': ok(obj({ viewerCount: nullable(int()) })),
        '409': err('Not live'),
        '429': err('Rate limited')
      }
    })
  },
  '/stream-key': {
    get: op({
      summary: 'Stream key metadata (never the key)',
      tags: ['Broadcasting'],
      security: auth,
      responses: { '200': ok(ref('StreamKeyInfo')), ...unauthorized }
    })
  },
  '/stream-key/rotate': {
    post: op({
      summary: 'Create or replace your stream key (returned once)',
      tags: ['Broadcasting'],
      security: auth,
      responses: {
        '201': ok({ allOf: [ref('StreamKeyInfo'), obj({ key: str() })] }),
        ...unauthorized
      }
    })
  },

  '/users/{username}': {
    get: op({
      summary: 'Channel profile',
      tags: ['Channels'],
      security: optionalAuth,
      parameters: [username],
      responses: { '200': ok(ref('Channel')), '404': err('Not found') }
    })
  },
  '/users/{username}/follow': {
    put: op({
      summary: 'Follow (idempotent)',
      tags: ['Channels'],
      security: auth,
      parameters: [username],
      responses: {
        '200': ok(ref('FollowResult')),
        '400': err('Cannot follow yourself'),
        ...unauthorized
      }
    }),
    patch: op({
      summary: 'Turn go-live notifications for a followed channel on or off (the bell)',
      tags: ['Channels'],
      security: auth,
      parameters: [username],
      requestBody: json(obj({ notify: bool })),
      responses: { '200': ok(obj({ notify: bool })), '404': err('Not following'), ...unauthorized }
    }),
    delete: op({
      summary: 'Unfollow (idempotent)',
      tags: ['Channels'],
      security: auth,
      parameters: [username],
      responses: { '200': ok(ref('FollowResult')), ...unauthorized }
    })
  },
  '/users/me/following': {
    get: op({
      summary: 'Channels you follow (live first)',
      tags: ['Channels'],
      security: auth,
      responses: {
        '200': ok(
          obj({
            following: arr(
              obj({
                username: str(),
                followedAt: dateTime,
                liveStream: nullable(obj({ id: uuid, title: str() }))
              })
            )
          })
        ),
        ...unauthorized
      }
    })
  },

  '/moderation/channels': {
    get: op({
      summary: 'Your channel and the channels you moderate',
      tags: ['Moderation'],
      security: auth,
      responses: {
        '200': ok(
          obj({
            channels: arr(
              obj({
                id: uuid,
                username: str(),
                displayName: nullable(str()),
                role: { type: 'string', enum: ['owner', 'moderator'] }
              })
            )
          })
        ),
        ...unauthorized
      }
    })
  },
  '/moderation/overview': {
    get: op({
      summary: 'Moderation summary: last 7 days, pending work, team',
      description:
        'All /moderation routes accept `?channel=<username>` to act on a channel you moderate.',
      tags: ['Moderation'],
      security: auth,
      parameters: [channelQ],
      responses: { '200': ok({ type: 'object' }), ...unauthorized, ...forbidden }
    })
  },
  '/moderation/settings': {
    get: op({
      summary: 'Chat rules, filters and term lists',
      tags: ['Moderation'],
      security: auth,
      parameters: [channelQ],
      responses: { '200': ok(ref('ChatSettings')), ...unauthorized, ...forbidden }
    }),
    patch: op({
      summary: 'Update chat rules (owner only)',
      tags: ['Moderation'],
      security: auth,
      requestBody: json(ref('ChatSettings')),
      responses: {
        '200': ok(ref('ChatSettings')),
        '400': err('Invalid'),
        ...unauthorized,
        ...forbidden
      }
    })
  },
  '/moderation/shield': {
    post: op({
      summary: 'Turn Shield Mode on or off',
      description:
        'On: slow mode 30 s, followers (10 min+) only, accounts 7 days+, verified email, unique chat, no links, AutoMod high. Off: restores the previous values.',
      tags: ['Moderation'],
      security: auth,
      parameters: [channelQ],
      requestBody: json(obj({ enabled: bool })),
      responses: { '200': ok(ref('ChatSettings')), ...unauthorized, ...forbidden }
    })
  },
  '/moderation/moderators': {
    get: op({
      summary: 'Moderators',
      tags: ['Moderation'],
      security: auth,
      parameters: [channelQ],
      responses: { '200': ok(obj({ moderators: arr(ref('Moderator')) })), ...unauthorized }
    })
  },
  '/moderation/moderators/{username}': {
    put: op({
      summary: 'Add a moderator (owner only)',
      tags: ['Moderation'],
      security: auth,
      parameters: [username],
      responses: {
        '200': ok(obj({ moderators: arr(ref('Moderator')) })),
        '404': err('User not found'),
        ...unauthorized,
        ...forbidden
      }
    }),
    delete: op({
      summary: 'Remove a moderator (owner only)',
      tags: ['Moderation'],
      security: auth,
      parameters: [username],
      responses: { '200': ok(obj({ moderators: arr(ref('Moderator')) })), ...unauthorized }
    })
  },
  '/moderation/vips': {
    get: op({
      summary: 'VIPs (trusted chatters who bypass chat filters)',
      tags: ['Moderation'],
      security: auth,
      parameters: [channelQ],
      responses: { '200': ok(obj({ vips: arr(ref('Moderator')) })), ...unauthorized }
    })
  },
  '/moderation/vips/{username}': {
    put: op({
      summary: 'Add a VIP (owner only)',
      tags: ['Moderation'],
      security: auth,
      parameters: [username],
      responses: {
        '200': ok(obj({ vips: arr(ref('Moderator')) })),
        '400': err('Already a moderator'),
        '404': err('User not found'),
        ...unauthorized,
        ...forbidden
      }
    }),
    delete: op({
      summary: 'Remove a VIP (owner only)',
      tags: ['Moderation'],
      security: auth,
      parameters: [username],
      responses: { '200': ok(obj({ vips: arr(ref('Moderator')) })), ...unauthorized }
    })
  },
  '/moderation/bans': {
    get: op({
      summary: 'Active bans and timeouts',
      tags: ['Moderation'],
      security: auth,
      parameters: [channelQ],
      responses: { '200': ok(obj({ bans: arr(ref('Ban')) })), ...unauthorized }
    }),
    post: op({
      summary: 'Ban or time out a user (they are notified with the reason)',
      tags: ['Moderation'],
      security: auth,
      parameters: [channelQ],
      requestBody: json(
        obj(
          {
            username: str(),
            durationSeconds: int({ minimum: 10, maximum: 1209600 }),
            category: ref('ModReasonCategory'),
            reason: str({ maxLength: 300 })
          },
          ['username']
        )
      ),
      responses: {
        '200': ok(obj({ bans: arr(ref('Ban')) })),
        '400': err('Invalid'),
        ...unauthorized,
        ...forbidden
      }
    })
  },
  '/moderation/bans/{username}': {
    delete: op({
      summary: 'Lift a ban or timeout',
      tags: ['Moderation'],
      security: auth,
      parameters: [username, channelQ],
      responses: { '200': ok(obj({ bans: arr(ref('Ban')) })), ...unauthorized }
    })
  },
  '/moderation/warnings': {
    post: op({
      summary: 'Warn a user (they must acknowledge it before chatting again)',
      tags: ['Moderation'],
      security: auth,
      parameters: [channelQ],
      requestBody: json(
        obj(
          { username: str(), category: ref('ModReasonCategory'), reason: str({ maxLength: 300 }) },
          ['username', 'category']
        )
      ),
      responses: {
        '200': ok(obj({ warned: bool })),
        '400': err('Invalid'),
        ...unauthorized,
        ...forbidden
      }
    })
  },
  '/moderation/held': {
    get: op({
      summary: 'Messages AutoMod is holding for review',
      tags: ['Moderation'],
      security: auth,
      parameters: [channelQ],
      responses: { '200': ok(obj({ messages: arr(ref('HeldMessage')) })), ...unauthorized }
    })
  },
  '/moderation/held/{id}/approve': {
    post: op({
      summary: 'Approve a held message (it appears in chat)',
      tags: ['Moderation'],
      security: auth,
      parameters: [id, channelQ],
      responses: { '200': ok(obj({ approved: bool })), '404': err('Not found'), ...unauthorized }
    })
  },
  '/moderation/held/{id}/deny': {
    post: op({
      summary: 'Deny a held message (it is removed)',
      tags: ['Moderation'],
      security: auth,
      parameters: [id, channelQ],
      responses: { '200': ok(obj({ approved: bool })), '404': err('Not found'), ...unauthorized }
    })
  },
  '/moderation/unban-requests': {
    get: op({
      summary: 'Unban requests (appeals)',
      tags: ['Moderation'],
      security: auth,
      parameters: [
        channelQ,
        query('status', { type: 'string', enum: ['PENDING', 'APPROVED', 'DENIED'] })
      ],
      responses: { '200': ok(obj({ requests: arr(ref('UnbanRequest')) })), ...unauthorized }
    })
  },
  '/moderation/unban-requests/{id}/resolve': {
    post: op({
      summary: 'Approve (unban) or deny an unban request; the user is notified',
      tags: ['Moderation'],
      security: auth,
      parameters: [id, channelQ],
      requestBody: json(obj({ approve: bool, resolution: str({ maxLength: 500 }) }, ['approve'])),
      responses: {
        '200': ok(obj({ request: ref('UnbanRequest') })),
        '404': err('Not found'),
        '409': err('Already resolved'),
        ...unauthorized
      }
    })
  },
  '/moderation/appeals/{username}': {
    post: op({
      summary: "Ask to be unbanned from a channel's chat",
      tags: ['Moderation'],
      security: auth,
      parameters: [username],
      requestBody: json(obj({ message: str({ minLength: 10, maxLength: 1000 }) })),
      responses: {
        '200': ok(obj({ requested: bool })),
        '400': err('Not banned / invalid'),
        '409': err('A request is already pending'),
        '429': err('Denied less than 7 days ago'),
        ...unauthorized
      }
    })
  },
  '/moderation/log': {
    get: op({
      summary: 'Moderation log (newest first)',
      tags: ['Moderation'],
      security: auth,
      parameters: [
        channelQ,
        query('action', str()),
        query('target', str(), 'Username'),
        query('before', uuid, 'Cursor from nextCursor'),
        query('limit', int({ minimum: 1, maximum: 100 }))
      ],
      responses: {
        '200': ok(obj({ actions: arr(ref('ModAction')), nextCursor: nullable(uuid) })),
        ...unauthorized
      }
    })
  },
  '/moderation/users/{username}': {
    get: op({
      summary: "A viewer's card: account, follow, messages, history, notes",
      tags: ['Moderation'],
      security: auth,
      parameters: [username, channelQ],
      responses: { '200': ok({ type: 'object' }), '404': err('User not found'), ...unauthorized }
    })
  },
  '/moderation/users/{username}/notes': {
    post: op({
      summary: 'Add a private moderator note about a viewer',
      tags: ['Moderation'],
      security: auth,
      parameters: [username, channelQ],
      requestBody: json(obj({ body: str({ maxLength: 1000 }) })),
      responses: { '200': ok({ type: 'object' }), ...unauthorized }
    })
  },
  '/moderation/notes/{id}': {
    delete: op({
      summary: 'Delete a note (your own; owners any)',
      tags: ['Moderation'],
      security: auth,
      parameters: [id, channelQ],
      responses: { '200': ok(obj({ deleted: bool })), ...unauthorized, ...forbidden }
    })
  },

  '/recordings/history': {
    get: op({
      summary: 'Your recently watched replays (newest first)',
      tags: ['Recordings'],
      security: auth,
      parameters: [query('limit', int({ minimum: 1, maximum: 20 }))],
      responses: { '200': ok(obj({ recordings: arr(ref('Recording')) })), ...unauthorized }
    }),
    delete: op({
      summary: 'Clear your watch history',
      tags: ['Recordings'],
      security: auth,
      responses: { '200': ok(obj({ cleared: int() })), ...unauthorized }
    })
  },
  '/recordings/{id}/view': {
    post: op({
      summary: 'Count a view (once per viewer or IP every 6 hours)',
      tags: ['Recordings'],
      security: optionalAuth,
      parameters: [id],
      responses: { '200': ok(obj({ viewCount: int() })), '404': err('Not found') }
    })
  },
  '/recordings/{id}/like': {
    put: op({
      summary: 'Like a replay',
      tags: ['Recordings'],
      security: auth,
      parameters: [id],
      responses: { '200': ok(obj({ liked: bool, likeCount: int() })), ...unauthorized }
    }),
    delete: op({
      summary: 'Remove your like',
      tags: ['Recordings'],
      security: auth,
      parameters: [id],
      responses: { '200': ok(obj({ liked: bool, likeCount: int() })), ...unauthorized }
    })
  },
  '/recordings/{id}/chat': {
    get: op({
      summary: 'Chat replay: messages from the broadcast, timed against the recording',
      tags: ['Recordings'],
      security: optionalAuth,
      parameters: [
        id,
        query('from', int({ minimum: 0 }), 'Seconds from the start'),
        query('limit', int({ minimum: 1, maximum: 500 }))
      ],
      responses: {
        '200': ok(
          obj({
            messages: arr(
              obj({
                id: uuid,
                offsetSeconds: { type: 'number' },
                user: obj({ id: uuid, username: str(), role: str() }),
                body: str()
              })
            ),
            nextFrom: nullable({ type: 'number' }),
            total: int()
          })
        ),
        '404': err('Not found')
      }
    })
  },
  '/recordings/{id}/watch': {
    post: op({
      summary: 'Record that you played a replay',
      tags: ['Recordings'],
      security: auth,
      parameters: [id],
      responses: { '200': ok(obj({ ok: bool })), '404': err('Not found'), ...unauthorized }
    })
  },
  '/recordings': {
    get: op({
      summary: 'Public replays',
      tags: ['Recordings'],
      parameters: [
        query('creator', str()),
        query('streamId', uuid),
        query('category', str(), 'Category slug'),
        query('exclude', uuid),
        query('sort', { type: 'string', enum: ['latest', 'popular', 'oldest'] }),
        query('q', str(), 'Title search'),
        query('limit', int({ minimum: 1, maximum: 50 }))
      ],
      responses: { '200': ok(obj({ recordings: arr(ref('Recording')), total: int() })) }
    })
  },
  '/recordings/me': {
    get: op({
      summary: 'Your recordings (all states)',
      tags: ['Recordings'],
      security: auth,
      responses: { '200': ok(obj({ recordings: arr(ref('Recording')) })), ...unauthorized }
    })
  },
  '/recordings/{id}': {
    get: op({
      summary: 'Get a recording (plus your like and resume point when signed in)',
      tags: ['Recordings'],
      security: optionalAuth,
      parameters: [id],
      responses: {
        '200': ok(
          obj({
            recording: ref('Recording'),
            viewer: nullable(obj({ liked: bool, resumeAt: nullable(int()) }))
          })
        ),
        '404': err('Not found')
      }
    }),
    patch: op({
      summary: 'Publish or hide',
      tags: ['Recordings'],
      security: auth,
      parameters: [id],
      requestBody: json(obj({ published: bool })),
      responses: {
        '200': ok(obj({ recording: ref('Recording') })),
        '403': err('Not the owner'),
        ...unauthorized
      }
    }),
    delete: op({
      summary: 'Delete a recording and its files',
      tags: ['Recordings'],
      security: auth,
      parameters: [id],
      responses: { '204': noContent, '409': err('Still recording'), ...unauthorized }
    })
  },

  '/analytics/overview': {
    get: op({
      summary: 'Creator analytics overview',
      tags: ['Analytics'],
      security: auth,
      parameters: [query('range', str({ enum: ['7d', '30d', 'all'] }))],
      responses: {
        '200': ok(
          obj({
            range: str(),
            totals: ref('AnalyticsTotals'),
            days: arr(
              obj({
                date: str({ format: 'date' }),
                viewerMinutes: { type: 'number' },
                peakViewers: int(),
                chatMessages: int(),
                newFollowers: int()
              })
            ),
            streams: arr(
              obj({
                streamId: uuid,
                title: str(),
                lastLiveAt: nullable(dateTime),
                liveMinutes: int(),
                peakViewers: int(),
                viewerMinutes: { type: 'number' },
                chatMessages: int()
              })
            )
          })
        ),
        '400': err('Invalid range'),
        ...unauthorized
      }
    })
  },
  '/analytics/streams/{id}': {
    get: op({
      summary: "Minute-by-minute view of a stream's latest broadcast",
      tags: ['Analytics'],
      security: auth,
      parameters: [id],
      responses: {
        '200': ok(
          obj({
            streamId: uuid,
            title: str(),
            totals: ref('AnalyticsTotals'),
            minutes: arr(
              obj({
                minute: dateTime,
                viewersAvg: { type: 'number' },
                viewersMax: int(),
                chatMessages: int(),
                reconnects: int()
              })
            )
          })
        ),
        '404': err('Not found'),
        ...unauthorized
      }
    })
  },

  '/notifications': {
    get: op({
      summary: 'Your notifications',
      tags: ['Notifications'],
      security: auth,
      responses: {
        '200': ok(obj({ notifications: arr(ref('Notification')), unread: int() })),
        ...unauthorized
      }
    })
  },
  '/notifications/unread-count': {
    get: op({
      summary: 'Unread count',
      tags: ['Notifications'],
      security: auth,
      responses: { '200': ok(obj({ unread: int() })), ...unauthorized }
    })
  },
  '/notifications/read-all': {
    post: op({
      summary: 'Mark all read',
      tags: ['Notifications'],
      security: auth,
      responses: { '200': ok(obj({ updated: int() })), ...unauthorized }
    })
  },
  '/notifications/{id}/read': {
    post: op({
      summary: 'Mark one read',
      tags: ['Notifications'],
      security: auth,
      parameters: [id],
      responses: { '200': ok(obj({})), ...unauthorized }
    })
  },

  '/reports': {
    post: op({
      summary: 'Report a stream, chat message or user',
      tags: ['Admin'],
      security: auth,
      requestBody: json(
        obj(
          {
            targetType: str({ enum: ['STREAM', 'MESSAGE', 'USER'] }),
            streamId: uuid,
            messageId: uuid,
            username: str(),
            reason: str({
              enum: ['spam', 'harassment', 'hate', 'sexual', 'violence', 'self_harm', 'other']
            }),
            details: str({ maxLength: 500 })
          },
          ['targetType', 'reason']
        )
      ),
      responses: {
        '201': ok(obj({ id: uuid })),
        '400': err('Invalid or self-report'),
        '404': err('Target not found'),
        ...unauthorized
      }
    })
  },
  '/admin/overview': {
    get: op({
      summary: 'Platform counts',
      tags: ['Admin'],
      security: auth,
      responses: {
        '200': ok(
          obj({
            users: int(),
            suspendedUsers: int(),
            liveStreams: int(),
            openReports: int(),
            recordings: int(),
            signupsLast7Days: int()
          })
        ),
        '403': err('Admins only')
      }
    })
  },
  '/admin/reports': {
    get: op({
      summary: 'Reports queue',
      tags: ['Admin'],
      security: auth,
      parameters: [query('status', str({ enum: ['OPEN', 'RESOLVED', 'DISMISSED'] }))],
      responses: { '200': ok(obj({ reports: arr(ref('Report')) })), '403': err('Admins only') }
    })
  },
  '/admin/reports/{id}/resolve': {
    post: op({
      summary: 'Mark a report resolved',
      tags: ['Admin'],
      security: auth,
      parameters: [id],
      responses: { '200': ok(obj({})), '404': err('Not found'), '403': err('Admins only') }
    })
  },
  '/admin/reports/{id}/dismiss': {
    post: op({
      summary: 'Dismiss a report',
      tags: ['Admin'],
      security: auth,
      parameters: [id],
      responses: { '200': ok(obj({})), '404': err('Not found'), '403': err('Admins only') }
    })
  },
  '/admin/users': {
    get: op({
      summary: 'Find users',
      tags: ['Admin'],
      security: auth,
      parameters: [query('q', str())],
      responses: { '200': ok(obj({ users: arr(ref('AdminUser')) })), '403': err('Admins only') }
    })
  },
  '/admin/users/{id}/suspend': {
    post: op({
      summary: 'Suspend an account (signs out, ends live streams)',
      tags: ['Admin'],
      security: auth,
      parameters: [id],
      responses: {
        '200': ok(obj({})),
        '400': err('Cannot suspend admins or yourself'),
        '403': err('Admins only')
      }
    })
  },
  '/admin/users/{id}/unsuspend': {
    post: op({
      summary: 'Lift a suspension',
      tags: ['Admin'],
      security: auth,
      parameters: [id],
      responses: { '200': ok(obj({})), '403': err('Admins only') }
    })
  },
  '/admin/streams': {
    get: op({
      summary: 'All live streams (any visibility)',
      tags: ['Admin'],
      security: auth,
      responses: { '200': ok(obj({ streams: arr(ref('Stream')) })), '403': err('Admins only') }
    })
  },
  '/admin/streams/{id}/end': {
    post: op({
      summary: 'Force-end a broadcast',
      tags: ['Admin'],
      security: auth,
      parameters: [id],
      responses: {
        '200': ok(obj({ stream: ref('Stream') })),
        '409': err('Not broadcasting'),
        '403': err('Admins only')
      }
    })
  },

  '/streams/{id}/thumbnail': {
    put: op({
      summary: 'Upload a custom stream thumbnail (raw PNG/JPEG/WebP body, max 2 MB)',
      tags: ['Streams'],
      security: auth,
      parameters: [id],
      requestBody: {
        required: true,
        content: {
          'image/png': { schema: { type: 'string', format: 'binary' } },
          'image/jpeg': { schema: { type: 'string', format: 'binary' } },
          'image/webp': { schema: { type: 'string', format: 'binary' } }
        }
      },
      responses: {
        '200': ok(obj({ stream: ref('Stream') })),
        '400': err('Invalid image'),
        '403': err('Not your stream'),
        ...unauthorized
      }
    }),
    delete: op({
      summary: 'Remove the custom thumbnail',
      tags: ['Streams'],
      security: auth,
      parameters: [id],
      responses: {
        '200': ok(obj({ stream: ref('Stream') })),
        '403': err('Not your stream'),
        ...unauthorized
      }
    })
  },
  '/admin/categories': {
    get: op({
      summary: 'Categories with stream counts',
      tags: ['Admin'],
      security: auth,
      responses: {
        '200': ok(obj({ categories: arr(ref('AdminCategory')) })),
        '403': err('Admins only')
      }
    }),
    post: op({
      summary: 'Create a category',
      tags: ['Admin'],
      security: auth,
      requestBody: json(obj({ name: str(), slug: str() }, ['name'])),
      responses: {
        '201': ok(obj({ category: ref('AdminCategory') })),
        '409': err('Slug already exists'),
        '403': err('Admins only')
      }
    })
  },
  '/admin/categories/{id}': {
    patch: op({
      summary: 'Rename a category',
      tags: ['Admin'],
      security: auth,
      parameters: [id],
      requestBody: json(obj({ name: str(), slug: str() }, ['name'])),
      responses: { '200': ok(obj({})), '404': err('Not found'), '403': err('Admins only') }
    }),
    delete: op({
      summary: 'Delete a category (its streams become uncategorised)',
      tags: ['Admin'],
      security: auth,
      parameters: [id],
      responses: { '200': ok(obj({})), '404': err('Not found'), '403': err('Admins only') }
    })
  },
  '/admin/staff': {
    get: op({
      summary: 'Staff members and pending invites',
      tags: ['Admin'],
      security: auth,
      responses: {
        '200': ok(obj({ members: arr(ref('StaffMember')), invites: arr(ref('StaffInvite')) })),
        '403': err('Super admins only')
      }
    }),
    post: op({
      summary: 'Give a staff role to an email (existing account: immediate; otherwise invite)',
      tags: ['Admin'],
      security: auth,
      requestBody: json(
        obj({ email: str(), role: str({ enum: ['ADMIN', 'SUPER_ADMIN'] }) }, ['email', 'role'])
      ),
      responses: {
        '200': ok(obj({ status: str({ enum: ['granted', 'invited'] }) })),
        '400': err('Invalid or suspended'),
        '403': err('Super admins only')
      }
    })
  },
  '/admin/staff/{id}': {
    patch: op({
      summary: "Change a user's role (USER removes staff access)",
      tags: ['Admin'],
      security: auth,
      parameters: [id],
      requestBody: json(obj({ role: str({ enum: ['USER', 'ADMIN', 'SUPER_ADMIN'] }) }, ['role'])),
      responses: {
        '200': ok(obj({})),
        '400': err('Last super admin'),
        '403': err('Super admins only')
      }
    })
  },
  '/admin/staff/invites/{id}': {
    delete: op({
      summary: 'Cancel a pending staff invite',
      tags: ['Admin'],
      security: auth,
      parameters: [id],
      responses: { '200': ok(obj({})), '404': err('Not found'), '403': err('Super admins only') }
    })
  },
  '/admin/audit': {
    get: op({
      summary: 'Admin audit log (newest first, filterable, paged)',
      tags: ['Admin'],
      security: auth,
      parameters: [
        query('action', str(), 'Action prefix, e.g. user.'),
        query('actor', str(), 'Actor username'),
        query('target', str(), 'Target label or id'),
        query('before', uuid, 'Cursor'),
        query('limit', int({ minimum: 1, maximum: 500 }))
      ],
      responses: {
        '200': ok(
          obj({ entries: arr(ref('AuditEntry')), nextCursor: nullable(uuid), actions: arr(str()) })
        ),
        '403': err('Super admins only')
      }
    })
  },
  '/admin/audit/export': {
    get: op({
      summary: 'Download the audit log as CSV (same filters, up to 10,000 rows)',
      tags: ['Admin'],
      security: auth,
      parameters: [query('action', str()), query('actor', str()), query('target', str())],
      responses: { '200': { description: 'text/csv' }, '403': err('Super admins only') }
    })
  },
  '/admin/dashboard': {
    get: op({
      summary: 'Operations dashboard: totals, live, queue health, 30-day trends, system health',
      tags: ['Admin'],
      security: auth,
      responses: { '200': ok({ type: 'object' }), '403': err('Admins only') }
    })
  },
  '/admin/reports/bulk': {
    post: op({
      summary: 'Resolve or dismiss many open reports',
      tags: ['Admin'],
      security: auth,
      requestBody: json(
        obj(
          {
            ids: arr(uuid),
            action: { type: 'string', enum: ['resolve', 'dismiss'] },
            resolution: str({ maxLength: 500 })
          },
          ['ids', 'action']
        )
      ),
      responses: { '200': ok(obj({ updated: int() })), '400': err('Invalid') }
    })
  },
  '/admin/reports/{id}': {
    patch: op({
      summary: 'Change a report priority',
      tags: ['Admin'],
      security: auth,
      parameters: [id],
      requestBody: json(
        obj({ priority: { type: 'string', enum: ['LOW', 'NORMAL', 'HIGH', 'URGENT'] } })
      ),
      responses: { '200': ok({ type: 'object' }), '404': err('Not found') }
    })
  },
  '/admin/reports/{id}/claim': {
    post: op({
      summary: 'Assign an open report to yourself',
      tags: ['Admin'],
      security: auth,
      parameters: [id],
      responses: { '200': ok({ type: 'object' }), '404': err('Not found') }
    })
  },
  '/admin/reports/{id}/unclaim': {
    post: op({
      summary: 'Unassign an open report',
      tags: ['Admin'],
      security: auth,
      parameters: [id],
      responses: { '200': ok({ type: 'object' }), '404': err('Not found') }
    })
  },
  '/admin/messages/{id}/delete': {
    post: op({
      summary: 'Remove a chat message platform-wide (open chats update)',
      tags: ['Admin'],
      security: auth,
      parameters: [id],
      responses: { '200': ok({ type: 'object' }), '404': err('Not found') }
    })
  },
  '/admin/users/{id}': {
    get: op({
      summary: 'Full account view: stats, suspension, reports, appeals, history',
      tags: ['Admin'],
      security: auth,
      parameters: [id],
      responses: { '200': ok({ type: 'object' }), '404': err('Not found') }
    })
  },
  '/admin/users/{id}/revoke-sessions': {
    post: op({
      summary: 'Sign the account out everywhere',
      tags: ['Admin'],
      security: auth,
      parameters: [id],
      responses: { '200': ok(obj({ revoked: int() })), '404': err('Not found') }
    })
  },
  '/admin/users/{id}/verify-email': {
    post: op({
      summary: "Mark the account's email as verified",
      tags: ['Admin'],
      security: auth,
      parameters: [id],
      responses: { '200': ok({ type: 'object' }), '404': err('Not found') }
    })
  },
  '/admin/appeals': {
    get: op({
      summary: 'Appeals against platform suspensions',
      tags: ['Admin'],
      security: auth,
      parameters: [query('status', { type: 'string', enum: ['PENDING', 'APPROVED', 'DENIED'] })],
      responses: { '200': ok(obj({ appeals: arr({ type: 'object' }) })) }
    })
  },
  '/admin/appeals/{id}/resolve': {
    post: op({
      summary: 'Approve (unsuspend) or deny an appeal; the user is emailed',
      tags: ['Admin'],
      security: auth,
      parameters: [id],
      requestBody: json(obj({ approve: bool, resolution: str({ maxLength: 500 }) }, ['approve'])),
      responses: {
        '200': ok({ type: 'object' }),
        '404': err('Not found'),
        '409': err('Already resolved')
      }
    })
  },
  '/admin/settings': {
    get: op({
      summary: 'Platform settings',
      tags: ['Admin'],
      security: auth,
      responses: { '200': ok({ type: 'object' }) }
    }),
    patch: op({
      summary: 'Update platform settings (super admins)',
      tags: ['Admin'],
      security: auth,
      requestBody: json({ type: 'object' }),
      responses: {
        '200': ok({ type: 'object' }),
        '400': err('Invalid'),
        '403': err('Super admins only')
      }
    })
  },
  '/platform/status': {
    get: op({
      summary: 'Public platform status: announcement, maintenance, sign-ups, legal contacts',
      tags: ['Platform'],
      responses: { '200': ok({ type: 'object' }) }
    })
  },
  '/auth/suspension': {
    post: op({
      summary: 'A suspended user sees the reason (credentials required)',
      tags: ['Auth'],
      requestBody: json(credentials),
      responses: {
        '200': ok({ type: 'object' }),
        '400': err('Not suspended'),
        '401': err('Invalid credentials')
      }
    })
  },
  '/auth/suspension/appeal': {
    post: op({
      summary: 'A suspended user requests a review',
      tags: ['Auth'],
      requestBody: json(
        obj({ email: str(), password: str(), message: str({ minLength: 20, maxLength: 2000 }) })
      ),
      responses: {
        '200': ok({ type: 'object' }),
        '400': err('Invalid / not suspended'),
        '401': err('Invalid credentials'),
        '409': err('Appeal pending or already reviewed')
      }
    })
  },

  // ---- internal (MediaMTX / transcoder) ---------------------------------------
  '/internal/media/auth': {
    post: op({
      summary: 'MediaMTX publish authorisation callback',
      tags: ['Internal'],
      parameters: [query('secret', str(), 'MEDIA_AUTH_SECRET')],
      requestBody: json(
        obj({ action: str(), path: str(), password: str(), token: str() }, ['action', 'path'])
      ),
      responses: { '200': { description: 'Allowed' }, '401': { description: 'Denied' } }
    })
  },
  '/internal/media/recordings/start': {
    post: op({
      summary: 'Transcoder: recording id for the current broadcast',
      tags: ['Internal'],
      parameters: [query('secret', str())],
      requestBody: json(obj({ username: str() })),
      responses: {
        '200': ok(obj({ recordingId: uuid })),
        '409': { description: 'Not live (retry later)' }
      }
    })
  },
  '/internal/media/recordings/{id}/complete': {
    post: op({
      summary: 'Transcoder: recording finished',
      tags: ['Internal'],
      parameters: [id, query('secret', str())],
      requestBody: json(obj({ durationSeconds: int(), sizeBytes: int(), renditions: arr(str()) })),
      responses: {
        '200': ok(obj({ recording: ref('Recording') })),
        '404': { description: 'Recording deleted' },
        '409': { description: 'Broadcast still live' }
      }
    })
  }
};

const TAGS: Record<string, string> = {
  System: 'Health and service metadata',
  Auth: 'Accounts and cookie sessions',
  Streams: 'Stream setup and discovery',
  Broadcasting: 'Going live, ending, stream keys',
  Viewers: 'Live viewer presence',
  Channels: 'Channel profiles and follows',
  Moderation: 'Chat rules, moderators and bans for your channel',
  Recordings: 'Replays of past broadcasts',
  Analytics: 'Creator analytics',
  Notifications: 'In-app notifications',
  Waitlist: 'Pre-launch waitlist',
  Admin: 'Reports and platform administration',
  Platform: 'Public platform status',
  Internal: 'Called by MediaMTX and the transcoder (shared secret), not by browsers'
};

/** `GET /streams/{id}/go-live` -> `getStreamsIdGoLive` */
const operationId = (method: string, path: string) =>
  method +
  (path === '/'
    ? 'Root'
    : path
        .split('/')
        .filter(Boolean)
        .map((part) => part.replace(/[{}]/g, ''))
        .map((part) => part.replace(/(^|[-_])(\w)/g, (_m, _s, c: string) => c.toUpperCase()))
        .join(''));

for (const [path, ops] of Object.entries(paths)) {
  for (const [method, operation] of Object.entries(ops)) {
    Object.assign(operation, { operationId: operationId(method, path) });
  }
}

export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'StreamLine API',
    version: '0.1.0',
    description:
      'REST API for StreamLine. Browser clients authenticate with HttpOnly cookies set by /auth/*; ' +
      'state-changing requests must send an Origin matching FRONTEND_URL and an X-Requested-With header. ' +
      'Live chat uses Socket.IO (see docs/realtime/REALTIME.md).'
  },
  servers: [{ url: '/' }],
  // Public by default; operations that need a session declare `security` themselves.
  security: [],
  tags: Object.entries(TAGS).map(([name, description]) => ({ name, description })),
  components: {
    securitySchemes: {
      cookieAuth: { type: 'apiKey', in: 'cookie', name: 'access_token' },
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }
    },
    schemas
  },
  paths
};

/** Minimal HTML page that renders the spec with Redoc (loaded from a CDN). */
export const docsHtml = `<!DOCTYPE html>
<html><head><meta charset="utf-8"/><title>StreamLine API</title>
<meta name="viewport" content="width=device-width, initial-scale=1"/></head>
<body><redoc spec-url="/openapi.json"></redoc>
<script src="https://cdn.redoc.ly/redoc/v2.1.5/bundles/redoc.standalone.js"></script></body></html>`;
