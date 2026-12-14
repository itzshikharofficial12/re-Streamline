import { z } from 'zod';

/**
 * Standard password policy:
 * - Minimum 8 characters, maximum 128 characters
 * - No arbitrary symbol/capital forcing that encourages bad password habits (NIST SP 800-63B)
 */
export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long')
  .max(128, 'Password cannot exceed 128 characters');

/**
 * Email schema: lowercased, trimmed, valid format
 */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Invalid email address')
  .max(255, 'Email cannot exceed 255 characters');

/**
 * Username schema (optional profile handle for creators/viewers)
 */
export const usernameSchema = z
  .string()
  .min(3, 'Username must be at least 3 characters long')
  .max(30, 'Username cannot exceed 30 characters')
  .regex(/^[a-zA-Z0-9_]+$/, 'Username can only contain letters, numbers, and underscores')
  .transform((val) => val.trim().toLowerCase());

/**
 * Signup request validation
 */
export const signupSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  username: usernameSchema
});

export type SignupInput = z.infer<typeof signupSchema>;

/**
 * Login request validation
 */
export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required')
});

export type LoginInput = z.infer<typeof loginSchema>;

/**
 * Waitlist request validation
 */
export const waitlistSchema = z.object({
  email: emailSchema,
  source: z.string().max(50).optional()
});

export type WaitlistInput = z.infer<typeof waitlistSchema>;

/**
 * Streams
 */
export const streamVisibilitySchema = z.enum(['PUBLIC', 'UNLISTED', 'PRIVATE']);
export const streamStatusSchema = z.enum(['OFFLINE', 'STARTING', 'LIVE', 'ENDED']);

export const streamTagSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, 'Tag must be at least 2 characters')
  .max(30, 'Tag cannot exceed 30 characters')
  .regex(/^[a-z0-9_-]+$/, 'Tags can only contain letters, numbers, hyphens and underscores');

const streamTitleSchema = z
  .string()
  .trim()
  .min(1, 'Title is required')
  .max(100, 'Title cannot exceed 100 characters');

export const createStreamSchema = z.object({
  title: streamTitleSchema,
  description: z.string().trim().max(2000, 'Description cannot exceed 2000 characters').optional(),
  categoryId: z.string().uuid('Invalid category').nullable().optional(),
  tags: z
    .array(streamTagSchema)
    .max(10, 'A stream can have at most 10 tags')
    .optional()
    .transform((tags) => (tags ? Array.from(new Set(tags)) : tags)),
  visibility: streamVisibilitySchema.optional(),
  /** BCP 47 language tag, e.g. "en", "hi", "pt-BR". */
  language: z
    .string()
    .trim()
    .regex(/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/, 'Choose a language from the list')
    .nullable()
    .optional(),
  /** Planned start time (ISO 8601). */
  scheduledFor: z
    .string()
    .datetime({ offset: true, message: 'Invalid date' })
    .nullable()
    .optional(),
  isMature: z.boolean().optional(),
  recordReplay: z.boolean().optional(),
  paidPromotion: z.boolean().optional()
});

export type CreateStreamInput = z.infer<typeof createStreamSchema>;

export const updateStreamSchema = createStreamSchema
  .partial()
  .extend({ description: z.string().trim().max(2000).nullable().optional() })
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field must be provided' });

export type UpdateStreamInput = z.infer<typeof updateStreamSchema>;

export const listStreamsQuerySchema = z.object({
  status: streamStatusSchema.optional(),
  category: z.string().trim().toLowerCase().max(50).optional(),
  tag: streamTagSchema.optional(),
  q: z.string().trim().min(1).max(100).optional(),
  /** Only streams by this creator (username). */
  creator: usernameSchema.optional(),
  /** Only streams by creators the signed-in user follows. */
  following: z
    .enum(['true', '1'])
    .optional()
    .transform((v) => v !== undefined),
  /** `viewers` (default for LIVE listings) or `recent`. */
  sort: z.enum(['viewers', 'recent']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20)
});

export type ListStreamsQuery = z.infer<typeof listStreamsQuerySchema>;

/**
 * Viewer heartbeat: the watch page sends this periodically while playing.
 */
export const viewerHeartbeatSchema = z.object({
  clientId: z.string().uuid('clientId must be a UUID')
});

export type ViewerHeartbeatInput = z.infer<typeof viewerHeartbeatSchema>;

/**
 * Chat & moderation
 */
export const CHAT_MESSAGE_MAX_LENGTH = 500;

/** Trims, removes control characters, then enforces 1-500 characters. */
export const chatMessageBodySchema = z
  .string()
  // eslint-disable-next-line no-control-regex
  .transform((v) => v.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim())
  .pipe(
    z
      .string()
      .min(1, 'Message cannot be empty')
      .max(CHAT_MESSAGE_MAX_LENGTH, `Messages can be at most ${CHAT_MESSAGE_MAX_LENGTH} characters`)
  );

/** Keep in sync with MOD_REASON_CATEGORIES in @streamline/types. */
export const modReasonCategorySchema = z.enum([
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
]);

export const MOD_TERMS_MAX = 500;

/** One blocked/allowed term: 1-60 characters, `*` is a wildcard. Stored lowercase. */
const termSchema = z
  .string()
  .transform((v) => v.trim().toLowerCase().replace(/\s+/g, ' '))
  .pipe(z.string().min(1).max(60));

const termListSchema = z
  .array(termSchema)
  .max(MOD_TERMS_MAX, `At most ${MOD_TERMS_MAX} terms`)
  .transform((list) => [...new Set(list)].filter((t) => t.replace(/\*/g, '').length > 0));

export const chatSettingsSchema = z
  .object({
    chatEnabled: z.boolean(),
    slowModeSeconds: z.number().int().min(0).max(300),
    followersOnly: z.boolean(),
    /** Up to 90 days. */
    followersOnlyMinutes: z.number().int().min(0).max(129600),
    /** Up to 90 days. */
    minAccountAgeMinutes: z.number().int().min(0).max(129600),
    requireVerifiedEmail: z.boolean(),
    uniqueChat: z.boolean(),
    chatDelaySeconds: z.number().int().min(0).max(10),
    blockLinks: z.boolean(),
    autoModLevel: z.number().int().min(0).max(3),
    blockedTerms: termListSchema,
    allowedTerms: termListSchema,
    rules: z
      .string()
      .trim()
      .max(1000)
      .transform((v) => v || null)
      .nullable()
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one setting must be provided' });

export type ChatSettingsInput = z.infer<typeof chatSettingsSchema>;

export const shieldModeSchema = z.object({ enabled: z.boolean() });

/** Timeout durations offered in the UI, in seconds (max 14 days). */
export const timeoutSecondsSchema = z
  .number()
  .int()
  .min(10)
  .max(14 * 24 * 3600);

const modReasonSchema = z.string().trim().max(300).optional();

export const banRequestSchema = z.object({
  username: usernameSchema,
  /** Omit for a permanent ban. */
  durationSeconds: timeoutSecondsSchema.optional(),
  category: modReasonCategorySchema.default('other'),
  reason: modReasonSchema
});

export type BanRequestInput = z.infer<typeof banRequestSchema>;

export const warnRequestSchema = z.object({
  username: usernameSchema,
  category: modReasonCategorySchema,
  reason: modReasonSchema
});
export type WarnRequestInput = z.infer<typeof warnRequestSchema>;

export const unbanRequestSchema = z.object({
  message: z.string().trim().min(10, 'Tell the moderators a bit more (10+ characters)').max(1000)
});

export const resolveUnbanRequestSchema = z.object({
  approve: z.boolean(),
  resolution: z.string().trim().max(500).optional()
});

export const modNoteSchema = z.object({ body: z.string().trim().min(1).max(1000) });

export const modLogQuerySchema = z.object({
  action: z.string().max(40).optional(),
  target: usernameSchema.optional(),
  before: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50)
});

/**
 * Recordings, analytics, notifications (Phase 5)
 */
export const updateRecordingSchema = z.object({ published: z.boolean() });
export type UpdateRecordingInput = z.infer<typeof updateRecordingSchema>;

export const listRecordingsQuerySchema = z.object({
  creator: usernameSchema.optional(),
  streamId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(24)
});
export type ListRecordingsQuery = z.infer<typeof listRecordingsQuerySchema>;

export const analyticsRangeSchema = z.enum(['7d', '30d', 'all']).default('7d');

/** Reported by the transcoder when a recording is finalised. */
export const recordingCompleteSchema = z.object({
  durationSeconds: z.number().int().min(0),
  sizeBytes: z.number().int().min(0),
  renditions: z.array(z.string().max(20)).max(10)
});
export type RecordingCompleteInput = z.infer<typeof recordingCompleteSchema>;

/**
 * Accounts (launch blockers)
 */
export const forgotPasswordSchema = z.object({ email: emailSchema });
export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  password: passwordSchema
});
export const verifyEmailSchema = z.object({ token: z.string().min(20).max(200) });
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: passwordSchema
});
export const updateProfileSchema = z
  .object({
    displayName: z.string().trim().max(50).nullable(),
    bio: z.string().trim().max(300).nullable()
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const createReportSchema = z
  .object({
    targetType: z.enum(['STREAM', 'MESSAGE', 'USER']),
    streamId: z.string().uuid().optional(),
    messageId: z.string().uuid().optional(),
    username: usernameSchema.optional(),
    reason: z.enum(['spam', 'harassment', 'hate', 'sexual', 'violence', 'self_harm', 'other']),
    details: z.string().trim().max(500).optional()
  })
  .refine(
    (r) =>
      (r.targetType === 'STREAM' && !!r.streamId) ||
      (r.targetType === 'MESSAGE' && !!r.messageId) ||
      (r.targetType === 'USER' && !!r.username),
    { message: 'Missing the reported stream, message or user' }
  );
export type CreateReportInput = z.infer<typeof createReportSchema>;

export const staffInviteSchema = z.object({
  email: emailSchema,
  role: z.enum(['ADMIN', 'SUPER_ADMIN'])
});
export type StaffInviteInput = z.infer<typeof staffInviteSchema>;

export const staffRoleSchema = z.object({ role: z.enum(['USER', 'ADMIN', 'SUPER_ADMIN']) });

export const categorySchema = z.object({
  name: z.string().trim().min(2, 'Name is too short').max(40, 'Name is too long'),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and dashes')
    .max(40)
    .optional()
});
export type CategoryInput = z.infer<typeof categorySchema>;
