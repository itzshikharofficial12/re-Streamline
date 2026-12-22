import type {
  SafeUser,
  AuthResponse,
  StreamDTO,
  StreamListResponse,
  CategoryDTO,
  GoLiveResponse,
  StreamKeyInfo,
  StreamKeyIssued,
  ChannelProfile,
  FollowResult,
  FollowingEntry,
  ViewerHeartbeatResponse,
  ModeratorEntry,
  ProfileLink,
  SessionDTO,
  UserPreferences,
  BlockedUserDTO,
  ChatReplayPage,
  RecordingViewerState,
  AdminDashboard,
  ReportPage,
  ReportPriority,
  AdminUserPage,
  AdminUserDetail,
  PlatformReasonCategory,
  AccountAppealDTO,
  PlatformSettingsDTO,
  PlatformStatus,
  AuditPage,
  SuspensionInfo,
  ModerableChannel,
  ModOverview,
  ChannelModSettings,
  HeldMessageDTO,
  UnbanRequestDTO,
  ModLogPage,
  ModUserCard,
  ModReasonCategory,
  BanEntry,
  RecordingDTO,
  RecordingListResponse,
  AnalyticsOverview,
  AnalyticsRange,
  StreamAnalytics,
  NotificationListResponse,
  AdminOverview,
  AdminCategoryDTO,
  StaffListResponse,
  StaffRole,
  UserRole
} from '@streamline/types';
import type {
  SignupInput,
  LoginInput,
  CreateStreamInput,
  UpdateStreamInput
} from '@streamline/validation';

export const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

export class ApiError extends Error {
  code: string;
  status: number;
  details?: unknown;

  constructor(message: string, code: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

let isRefreshing = false;
let refreshSubscribers: ((success: boolean) => void)[] = [];

function subscribeTokenRefresh(cb: (success: boolean) => void) {
  refreshSubscribers.push(cb);
}

function onRefreshed(success: boolean) {
  refreshSubscribers.forEach((cb) => cb(success));
  refreshSubscribers = [];
}

async function request<T>(
  endpoint: string,
  options: RequestInit = {},
  isRetry = false
): Promise<T> {
  const url = `${API_URL}${endpoint}`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    ...((options.headers as Record<string, string>) || {})
  };

  const response = await fetch(url, {
    ...options,
    headers,
    credentials: 'include' // Send and receive HttpOnly cookies
  });

  // Handle 401 Unauthorized with token refresh if not already an auth route
  const isAuthRoute =
    endpoint.startsWith('/auth/login') ||
    endpoint.startsWith('/auth/signup') ||
    endpoint.startsWith('/auth/refresh') ||
    endpoint.startsWith('/auth/logout');

  if (response.status === 401 && !isAuthRoute && !isRetry) {
    if (!isRefreshing) {
      isRefreshing = true;
      try {
        const refreshRes = await fetch(`${API_URL}/auth/refresh`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest'
          },
          credentials: 'include'
        });

        if (refreshRes.ok) {
          isRefreshing = false;
          onRefreshed(true);
          return request<T>(endpoint, options, true);
        } else {
          isRefreshing = false;
          onRefreshed(false);
        }
      } catch {
        isRefreshing = false;
        onRefreshed(false);
      }
    } else {
      // Wait for the ongoing refresh to finish
      const retryPromise = new Promise<T>((resolve, reject) => {
        subscribeTokenRefresh((success) => {
          if (success) {
            resolve(request<T>(endpoint, options, true));
          } else {
            reject(new ApiError('Session expired', 'SESSION_EXPIRED', 401));
          }
        });
      });
      return retryPromise;
    }
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const error = data?.error;
    throw new ApiError(
      error?.message || `Request failed with status ${response.status}`,
      error?.code || 'API_ERROR',
      response.status,
      error?.details
    );
  }

  return data;
}

/** `?channel=` for moderating a channel you don't own. */
type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

/** `?a=1&b=2` from defined, non-empty values. */
const qs = (q: Record<string, string | number | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};

const chq = (channel?: string) => (channel ? `?channel=${encodeURIComponent(channel)}` : '');

export const api = {
  get: <T>(endpoint: string, options?: RequestInit) =>
    request<T>(endpoint, { ...options, method: 'GET' }),

  post: <T>(endpoint: string, body?: unknown, options?: RequestInit) =>
    request<T>(endpoint, {
      ...options,
      method: 'POST',
      body: body ? JSON.stringify(body) : undefined
    }),

  patch: <T>(endpoint: string, body: unknown, options?: RequestInit) =>
    request<T>(endpoint, { ...options, method: 'PATCH', body: JSON.stringify(body) }),

  delete: <T>(endpoint: string, options?: RequestInit) =>
    request<T>(endpoint, { ...options, method: 'DELETE' }),

  auth: {
    signup: async (data: SignupInput): Promise<AuthResponse> => {
      const res = await api.post<{ success: true; data: AuthResponse }>('/auth/signup', data);
      return res.data;
    },

    suspension: async (email: string, password: string) =>
      (
        await api.post<{ success: true; data: SuspensionInfo }>('/auth/suspension', {
          email,
          password
        })
      ).data,
    appealSuspension: async (email: string, password: string, message: string) =>
      (
        await api.post<{ success: true; data: SuspensionInfo }>('/auth/suspension/appeal', {
          email,
          password,
          message
        })
      ).data,

    login: async (data: LoginInput): Promise<AuthResponse> => {
      const res = await api.post<{ success: true; data: AuthResponse }>('/auth/login', data);
      return res.data;
    },

    refresh: async (): Promise<AuthResponse> => {
      const res = await api.post<{ success: true; data: AuthResponse }>('/auth/refresh');
      return res.data;
    },

    logout: async (): Promise<void> => {
      await api.post('/auth/logout');
    },

    getMe: async (): Promise<SafeUser> => {
      const res = await api.get<{ success: true; data: { user: SafeUser } }>('/auth/me');
      return res.data.user;
    }
  },

  streams: {
    /** Public discovery list (LIVE and ENDED by default). */
    list: async (
      query: {
        status?: StreamDTO['status'];
        category?: string;
        tag?: string;
        q?: string;
        creator?: string;
        following?: boolean;
        sort?: 'viewers' | 'recent';
        limit?: number;
      } = {}
    ): Promise<StreamListResponse> => {
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(query)) {
        if (v === undefined || v === false) continue;
        params.set(k, String(v));
      }
      const qs = params.toString();
      const res = await api.get<{ success: true; data: StreamListResponse }>(
        `/streams${qs ? `?${qs}` : ''}`
      );
      return res.data;
    },

    mine: async (): Promise<StreamDTO[]> => {
      const res = await api.get<{ success: true; data: { streams: StreamDTO[] } }>('/streams/me');
      return res.data.streams;
    },

    get: async (id: string): Promise<StreamDTO> => {
      const res = await api.get<{ success: true; data: { stream: StreamDTO } }>(`/streams/${id}`);
      return res.data.stream;
    },

    create: async (data: CreateStreamInput): Promise<StreamDTO> => {
      const res = await api.post<{ success: true; data: { stream: StreamDTO } }>('/streams', data);
      return res.data.stream;
    },

    update: async (id: string, data: UpdateStreamInput): Promise<StreamDTO> => {
      const res = await api.patch<{ success: true; data: { stream: StreamDTO } }>(
        `/streams/${id}`,
        data
      );
      return res.data.stream;
    },

    remove: async (id: string): Promise<void> => {
      await api.delete(`/streams/${id}`);
    },

    /** Tells the API this tab is watching; returns the current viewer count. */
    heartbeat: async (id: string, clientId: string): Promise<ViewerHeartbeatResponse> => {
      const res = await api.post<{ success: true; data: ViewerHeartbeatResponse }>(
        `/streams/${id}/viewers/heartbeat`,
        { clientId }
      );
      return res.data;
    },

    /**
     * Arms the stream. Browser publishing passes the session it owns as `resume` (reconnect,
     * reload); `takeover` replaces a publisher that is live from another tab or device.
     */
    goLive: async (
      id: string,
      body: { mode?: 'browser' | 'encoder'; resume?: string; takeover?: boolean } = {}
    ): Promise<GoLiveResponse> => {
      const res = await api.post<{ success: true; data: GoLiveResponse }>(
        `/streams/${id}/go-live`,
        body
      );
      return res.data;
    },

    end: async (id: string): Promise<StreamDTO> => {
      const res = await api.post<{ success: true; data: { stream: StreamDTO } }>(
        `/streams/${id}/end`
      );
      return res.data.stream;
    },

    uploadThumbnail: async (id: string, file: File): Promise<StreamDTO> => {
      const res = await fetch(`${API_URL}/streams/${id}/thumbnail`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': file.type, 'X-Requested-With': 'XMLHttpRequest' },
        body: file
      });
      const data = await res.json().catch(() => null);
      if (!res.ok)
        throw new ApiError(
          data?.error?.message ?? 'Upload failed',
          data?.error?.code ?? 'UPLOAD_FAILED',
          res.status
        );
      return data.data.stream;
    },
    removeThumbnail: async (id: string): Promise<StreamDTO> =>
      (await api.delete<{ success: true; data: { stream: StreamDTO } }>(`/streams/${id}/thumbnail`))
        .data.stream,
    categories: async (): Promise<CategoryDTO[]> => {
      const res = await api.get<{ success: true; data: { categories: CategoryDTO[] } }>(
        '/categories'
      );
      return res.data.categories;
    }
  },

  streamKey: {
    get: async (): Promise<StreamKeyInfo> => {
      const res = await api.get<{ success: true; data: StreamKeyInfo }>('/stream-key');
      return res.data;
    },

    /** Creates or replaces the key. The plaintext key is only ever returned here. */
    rotate: async (): Promise<StreamKeyIssued> => {
      const res = await api.post<{ success: true; data: StreamKeyIssued }>('/stream-key/rotate');
      return res.data;
    }
  },

  users: {
    channel: async (username: string): Promise<ChannelProfile> => {
      const res = await api.get<{ success: true; data: ChannelProfile }>(
        `/users/${encodeURIComponent(username)}`
      );
      return res.data;
    },

    follow: async (username: string): Promise<FollowResult> => {
      const res = await request<{ success: true; data: FollowResult }>(
        `/users/${encodeURIComponent(username)}/follow`,
        { method: 'PUT' }
      );
      return res.data;
    },

    likes: async (username: string, limit = 24): Promise<RecordingDTO[]> =>
      (
        await api.get<{ success: true; data: { recordings: RecordingDTO[] } }>(
          `/users/${encodeURIComponent(username)}/likes?limit=${limit}`
        )
      ).data.recordings,

    setNotify: async (username: string, notify: boolean) =>
      (
        await api.patch<{ success: true; data: { notify: boolean } }>(
          `/users/${encodeURIComponent(username)}/follow`,
          { notify }
        )
      ).data.notify,

    unfollow: async (username: string): Promise<FollowResult> => {
      const res = await api.delete<{ success: true; data: FollowResult }>(
        `/users/${encodeURIComponent(username)}/follow`
      );
      return res.data;
    },

    following: async (): Promise<FollowingEntry[]> => {
      const res = await api.get<{ success: true; data: { following: FollowingEntry[] } }>(
        '/users/me/following'
      );
      return res.data.following;
    }
  },

  /** Moderation of the signed-in creator's own channel. */
  moderation: {
    channels: async (): Promise<ModerableChannel[]> =>
      (
        await api.get<{ success: true; data: { channels: ModerableChannel[] } }>(
          '/moderation/channels'
        )
      ).data.channels,
    overview: async (channel?: string): Promise<ModOverview> =>
      (await api.get<{ success: true; data: ModOverview }>(`/moderation/overview${chq(channel)}`))
        .data,
    settings: async (channel?: string): Promise<ChannelModSettings> =>
      (
        await api.get<{ success: true; data: ChannelModSettings }>(
          `/moderation/settings${chq(channel)}`
        )
      ).data,
    updateSettings: async (patch: Partial<ChannelModSettings>): Promise<ChannelModSettings> =>
      (await api.patch<{ success: true; data: ChannelModSettings }>('/moderation/settings', patch))
        .data,
    setShield: async (enabled: boolean, channel?: string): Promise<ChannelModSettings> =>
      (
        await api.post<{ success: true; data: ChannelModSettings }>(
          `/moderation/shield${chq(channel)}`,
          { enabled }
        )
      ).data,
    moderators: async (channel?: string): Promise<ModeratorEntry[]> =>
      (
        await api.get<{ success: true; data: { moderators: ModeratorEntry[] } }>(
          `/moderation/moderators${chq(channel)}`
        )
      ).data.moderators,
    addModerator: async (username: string): Promise<ModeratorEntry[]> =>
      (
        await request<{ success: true; data: { moderators: ModeratorEntry[] } }>(
          `/moderation/moderators/${encodeURIComponent(username)}`,
          { method: 'PUT' }
        )
      ).data.moderators,
    removeModerator: async (username: string): Promise<ModeratorEntry[]> =>
      (
        await api.delete<{ success: true; data: { moderators: ModeratorEntry[] } }>(
          `/moderation/moderators/${encodeURIComponent(username)}`
        )
      ).data.moderators,
    vips: async (channel?: string): Promise<ModeratorEntry[]> =>
      (
        await api.get<{ success: true; data: { vips: ModeratorEntry[] } }>(
          `/moderation/vips${chq(channel)}`
        )
      ).data.vips,
    addVip: async (username: string): Promise<ModeratorEntry[]> =>
      (
        await request<{ success: true; data: { vips: ModeratorEntry[] } }>(
          `/moderation/vips/${encodeURIComponent(username)}`,
          { method: 'PUT' }
        )
      ).data.vips,
    removeVip: async (username: string): Promise<ModeratorEntry[]> =>
      (
        await api.delete<{ success: true; data: { vips: ModeratorEntry[] } }>(
          `/moderation/vips/${encodeURIComponent(username)}`
        )
      ).data.vips,
    bans: async (channel?: string): Promise<BanEntry[]> =>
      (
        await api.get<{ success: true; data: { bans: BanEntry[] } }>(
          `/moderation/bans${chq(channel)}`
        )
      ).data.bans,
    ban: async (
      input: {
        username: string;
        durationSeconds?: number;
        category?: ModReasonCategory;
        reason?: string;
      },
      channel?: string
    ): Promise<BanEntry[]> =>
      (
        await api.post<{ success: true; data: { bans: BanEntry[] } }>(
          `/moderation/bans${chq(channel)}`,
          input
        )
      ).data.bans,
    unban: async (username: string, channel?: string): Promise<BanEntry[]> =>
      (
        await api.delete<{ success: true; data: { bans: BanEntry[] } }>(
          `/moderation/bans/${encodeURIComponent(username)}${chq(channel)}`
        )
      ).data.bans,
    warn: async (
      input: { username: string; category: ModReasonCategory; reason?: string },
      channel?: string
    ) => api.post(`/moderation/warnings${chq(channel)}`, input),
    held: async (channel?: string): Promise<HeldMessageDTO[]> =>
      (
        await api.get<{ success: true; data: { messages: HeldMessageDTO[] } }>(
          `/moderation/held${chq(channel)}`
        )
      ).data.messages,
    review: async (id: string, approve: boolean, channel?: string) =>
      api.post(`/moderation/held/${id}/${approve ? 'approve' : 'deny'}${chq(channel)}`),
    unbanRequests: async (
      status: 'PENDING' | 'APPROVED' | 'DENIED' | undefined,
      channel?: string
    ): Promise<UnbanRequestDTO[]> => {
      const qs = new URLSearchParams();
      if (channel) qs.set('channel', channel);
      if (status) qs.set('status', status);
      const q = qs.toString();
      return (
        await api.get<{ success: true; data: { requests: UnbanRequestDTO[] } }>(
          `/moderation/unban-requests${q ? `?${q}` : ''}`
        )
      ).data.requests;
    },
    resolveUnbanRequest: async (
      id: string,
      input: { approve: boolean; resolution?: string },
      channel?: string
    ): Promise<UnbanRequestDTO> =>
      (
        await api.post<{ success: true; data: { request: UnbanRequestDTO } }>(
          `/moderation/unban-requests/${id}/resolve${chq(channel)}`,
          input
        )
      ).data.request,
    appeal: async (channelUsername: string, message: string) =>
      api.post(`/moderation/appeals/${encodeURIComponent(channelUsername)}`, { message }),
    log: async (
      q: { action?: string; target?: string; before?: string; limit?: number },
      channel?: string
    ): Promise<ModLogPage> => {
      const qs = new URLSearchParams();
      if (channel) qs.set('channel', channel);
      for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== '') qs.set(k, String(v));
      const query = qs.toString();
      return (
        await api.get<{ success: true; data: ModLogPage }>(
          `/moderation/log${query ? `?${query}` : ''}`
        )
      ).data;
    },
    user: async (username: string, channel?: string): Promise<ModUserCard> =>
      (
        await api.get<{ success: true; data: ModUserCard }>(
          `/moderation/users/${encodeURIComponent(username)}${chq(channel)}`
        )
      ).data,
    addNote: async (username: string, body: string, channel?: string): Promise<ModUserCard> =>
      (
        await api.post<{ success: true; data: ModUserCard }>(
          `/moderation/users/${encodeURIComponent(username)}/notes${chq(channel)}`,
          { body }
        )
      ).data,
    deleteNote: async (id: string, channel?: string) =>
      api.delete(`/moderation/notes/${id}${chq(channel)}`)
  },

  recordings: {
    list: async (
      q: {
        creator?: string;
        streamId?: string;
        category?: string;
        exclude?: string;
        limit?: number;
        sort?: 'latest' | 'popular' | 'oldest';
        q?: string;
      } = {}
    ) => {
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(q))
        if (v !== undefined && v !== '') params.set(k, String(v));
      const qs = params.toString();
      return (
        await api.get<{ success: true; data: RecordingListResponse }>(
          `/recordings${qs ? `?${qs}` : ''}`
        )
      ).data;
    },
    history: async (limit = 6): Promise<RecordingDTO[]> =>
      (
        await api.get<{ success: true; data: { recordings: RecordingDTO[] } }>(
          `/recordings/history?limit=${limit}`
        )
      ).data.recordings,
    markWatched: async (id: string, progressSeconds?: number) => {
      await api.post(
        `/recordings/${id}/watch`,
        progressSeconds === undefined ? undefined : { progressSeconds }
      );
    },
    view: async (id: string) =>
      (await api.post<{ success: true; data: { viewCount: number } }>(`/recordings/${id}/view`))
        .data.viewCount,
    like: async (id: string, liked: boolean) =>
      (
        await request<{ success: true; data: { liked: boolean; likeCount: number } }>(
          `/recordings/${id}/like`,
          { method: liked ? 'PUT' : 'DELETE' }
        )
      ).data,
    chat: async (id: string, from = 0, limit = 300) =>
      (
        await api.get<{ success: true; data: ChatReplayPage }>(
          `/recordings/${id}/chat?from=${from}&limit=${limit}`
        )
      ).data,
    getWithViewer: async (id: string) =>
      (
        await api.get<{
          success: true;
          data: { recording: RecordingDTO; viewer: RecordingViewerState | null };
        }>(`/recordings/${id}`)
      ).data,
    clearHistory: async () => {
      await api.delete('/recordings/history');
    },
    mine: async (): Promise<RecordingDTO[]> =>
      (await api.get<{ success: true; data: { recordings: RecordingDTO[] } }>('/recordings/me'))
        .data.recordings,
    get: async (id: string): Promise<RecordingDTO> =>
      (await api.get<{ success: true; data: { recording: RecordingDTO } }>(`/recordings/${id}`))
        .data.recording,
    setPublished: async (id: string, published: boolean): Promise<RecordingDTO> =>
      (
        await api.patch<{ success: true; data: { recording: RecordingDTO } }>(`/recordings/${id}`, {
          published
        })
      ).data.recording,
    remove: async (id: string): Promise<void> => {
      await api.delete(`/recordings/${id}`);
    }
  },

  analytics: {
    overview: async (range: AnalyticsRange): Promise<AnalyticsOverview> =>
      (
        await api.get<{ success: true; data: AnalyticsOverview }>(
          `/analytics/overview?range=${range}`
        )
      ).data,
    stream: async (id: string): Promise<StreamAnalytics> =>
      (await api.get<{ success: true; data: StreamAnalytics }>(`/analytics/streams/${id}`)).data
  },

  notifications: {
    list: async (): Promise<NotificationListResponse> =>
      (await api.get<{ success: true; data: NotificationListResponse }>('/notifications')).data,
    unreadCount: async (): Promise<number> =>
      (await api.get<{ success: true; data: { unread: number } }>('/notifications/unread-count'))
        .data.unread,
    readAll: async (): Promise<void> => {
      await api.post('/notifications/read-all');
    },
    read: async (id: string): Promise<void> => {
      await api.post(`/notifications/${id}/read`);
    }
  },

  reports: {
    create: async (input: {
      targetType: 'STREAM' | 'MESSAGE' | 'USER';
      streamId?: string;
      messageId?: string;
      username?: string;
      reason: string;
      details?: string;
    }) => (await api.post<{ success: true; data: { id: string } }>('/reports', input)).data
  },

  admin: {
    overview: async () =>
      (await api.get<{ success: true; data: AdminOverview }>('/admin/overview')).data,
    dashboard: async () =>
      (await api.get<{ success: true; data: AdminDashboard }>('/admin/dashboard')).data,
    reports: async (q: Record<string, string | number | undefined> = {}) =>
      (await api.get<{ success: true; data: ReportPage }>(`/admin/reports${qs(q)}`)).data,
    closeReport: async (id: string, outcome: 'resolve' | 'dismiss', resolution?: string) => {
      await api.post(`/admin/reports/${id}/${outcome}`, resolution ? { resolution } : {});
    },
    bulkReports: async (ids: string[], action: 'resolve' | 'dismiss', resolution?: string) =>
      (
        await api.post<{ success: true; data: { updated: number } }>('/admin/reports/bulk', {
          ids,
          action,
          resolution
        })
      ).data.updated,
    claimReport: async (id: string, claim = true) => {
      await api.post(`/admin/reports/${id}/${claim ? 'claim' : 'unclaim'}`);
    },
    setPriority: async (id: string, priority: ReportPriority) => {
      await api.patch(`/admin/reports/${id}`, { priority });
    },
    deleteMessage: async (id: string) => {
      await api.post(`/admin/messages/${id}/delete`);
    },
    users: async (q: Record<string, string | number | undefined> = {}) =>
      (await api.get<{ success: true; data: AdminUserPage }>(`/admin/users${qs(q)}`)).data,
    user: async (id: string) =>
      (await api.get<{ success: true; data: AdminUserDetail }>(`/admin/users/${id}`)).data,
    suspend: async (
      id: string,
      input: {
        category: PlatformReasonCategory;
        reason?: string;
        durationHours?: number;
        resolveReportIds?: string[];
      }
    ) => {
      await api.post(`/admin/users/${id}/suspend`, input);
    },
    unsuspend: async (id: string) => {
      await api.post(`/admin/users/${id}/unsuspend`);
    },
    revokeSessions: async (id: string) =>
      (
        await api.post<{ success: true; data: { revoked: number } }>(
          `/admin/users/${id}/revoke-sessions`
        )
      ).data.revoked,
    verifyEmail: async (id: string) => {
      await api.post(`/admin/users/${id}/verify-email`);
    },
    liveStreams: async () =>
      (await api.get<{ success: true; data: { streams: StreamDTO[] } }>('/admin/streams')).data
        .streams,
    endStream: async (id: string, input: { category: PlatformReasonCategory; reason?: string }) => {
      await api.post(`/admin/streams/${id}/end`, input);
    },
    appeals: async (status?: 'PENDING' | 'APPROVED' | 'DENIED') =>
      (
        await api.get<{ success: true; data: { appeals: AccountAppealDTO[] } }>(
          `/admin/appeals${qs({ status })}`
        )
      ).data.appeals,
    resolveAppeal: async (id: string, approve: boolean, resolution?: string) =>
      (
        await api.post<{ success: true; data: { appeal: AccountAppealDTO } }>(
          `/admin/appeals/${id}/resolve`,
          { approve, resolution }
        )
      ).data.appeal,
    settings: async () =>
      (await api.get<{ success: true; data: PlatformSettingsDTO }>('/admin/settings')).data,
    updateSettings: async (patch: Partial<PlatformSettingsDTO>) =>
      (await api.patch<{ success: true; data: PlatformSettingsDTO }>('/admin/settings', patch))
        .data,
    categories: async () =>
      (
        await api.get<{ success: true; data: { categories: AdminCategoryDTO[] } }>(
          '/admin/categories'
        )
      ).data.categories,
    createCategory: async (input: { name: string; slug?: string }) => {
      await api.post('/admin/categories', input);
    },
    updateCategory: async (id: string, input: { name: string; slug?: string }) => {
      await api.patch(`/admin/categories/${id}`, input);
    },
    deleteCategory: async (id: string) => {
      await api.delete(`/admin/categories/${id}`);
    },
    staff: async () =>
      (await api.get<{ success: true; data: StaffListResponse }>('/admin/staff')).data,
    inviteStaff: async (email: string, role: StaffRole) =>
      (
        await api.post<{ success: true; data: { status: 'granted' | 'invited' } }>('/admin/staff', {
          email,
          role
        })
      ).data.status,
    setRole: async (userId: string, role: UserRole) => {
      await api.patch(`/admin/staff/${userId}`, { role });
    },
    cancelInvite: async (id: string) => {
      await api.delete(`/admin/staff/invites/${id}`);
    },
    audit: async (q: Record<string, string | number | undefined> = {}) =>
      (await api.get<{ success: true; data: AuditPage }>(`/admin/audit${qs(q)}`)).data,
    auditExportUrl: (q: Record<string, string | undefined> = {}) =>
      `${API_URL}/admin/audit/export${qs(q)}`
  },

  platform: {
    status: async () =>
      (await api.get<{ success: true; data: PlatformStatus }>('/platform/status')).data
  },

  account: {
    forgotPassword: async (email: string) =>
      (
        await api.post<{ success: true; data: { message: string } }>('/auth/forgot-password', {
          email
        })
      ).data,
    resetPassword: async (token: string, password: string) =>
      (
        await api.post<{ success: true; data: { message: string } }>('/auth/reset-password', {
          token,
          password
        })
      ).data,
    verifyEmail: async (token: string) =>
      (
        await api.post<{ success: true; data: { message: string } }>('/auth/verify-email', {
          token
        })
      ).data,
    resendVerification: async () => {
      await api.post('/auth/resend-verification');
    },
    changePassword: async (currentPassword: string, newPassword: string) =>
      (
        await api.post<{ success: true; data: { user: SafeUser; message: string } }>(
          '/auth/change-password',
          {
            currentPassword,
            newPassword
          }
        )
      ).data,
    logoutAll: async () => {
      await api.post('/auth/logout-all');
    },
    updateProfile: async (patch: {
      displayName?: string | null;
      bio?: string | null;
      links?: ProfileLink[];
    }) =>
      (await api.patch<{ success: true; data: { user: SafeUser } }>('/account/profile', patch)).data
        .user,
    uploadAvatar: async (file: File): Promise<SafeUser> => {
      const res = await fetch(`${API_URL}/account/avatar`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': file.type, 'X-Requested-With': 'XMLHttpRequest' },
        body: file
      });
      const data = await res.json().catch(() => null);
      if (!res.ok)
        throw new ApiError(
          data?.error?.message ?? 'Upload failed',
          data?.error?.code ?? 'UPLOAD_FAILED',
          res.status
        );
      return data.data.user;
    },
    uploadBanner: async (file: File): Promise<SafeUser> => {
      const res = await fetch(`${API_URL}/account/banner`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': file.type, 'X-Requested-With': 'XMLHttpRequest' },
        body: file
      });
      const data = await res.json().catch(() => null);
      if (!res.ok)
        throw new ApiError(
          data?.error?.message ?? 'Upload failed',
          data?.error?.code ?? 'UPLOAD_FAILED',
          res.status
        );
      return data.data.user;
    },
    removeBanner: async () =>
      (await api.delete<{ success: true; data: { user: SafeUser } }>('/account/banner')).data.user,
    removeAvatar: async () =>
      (await api.delete<{ success: true; data: { user: SafeUser } }>('/account/avatar')).data.user,
    deleteAccount: async (password: string) => {
      await request('/account', { method: 'DELETE', body: JSON.stringify({ password }) });
    },
    sessions: async () =>
      (await api.get<{ success: true; data: { sessions: SessionDTO[] } }>('/account/sessions')).data
        .sessions,
    revokeSession: async (id: string) =>
      (
        await api.delete<{ success: true; data: { revoked: boolean; current: boolean } }>(
          `/account/sessions/${id}`
        )
      ).data,
    revokeOtherSessions: async () =>
      (
        await api.post<{ success: true; data: { revoked: number } }>(
          '/account/sessions/revoke-others'
        )
      ).data.revoked,
    changeUsername: async (username: string) =>
      (
        await api.patch<{ success: true; data: { user: SafeUser } }>('/account/username', {
          username
        })
      ).data.user,
    requestEmailChange: async (email: string, password: string) =>
      (
        await api.post<{ success: true; data: { message: string } }>('/account/email', {
          email,
          password
        })
      ).data.message,
    confirmEmailChange: async (token: string) => {
      await api.post('/auth/confirm-email-change', { token });
    },
    preferences: async () =>
      (await api.get<{ success: true; data: UserPreferences }>('/account/preferences')).data,
    updatePreferences: async (patch: DeepPartial<UserPreferences>) =>
      (await api.patch<{ success: true; data: UserPreferences }>('/account/preferences', patch))
        .data,
    blocks: async () =>
      (await api.get<{ success: true; data: { blocks: BlockedUserDTO[] } }>('/account/blocks')).data
        .blocks,
    block: async (username: string) =>
      (
        await request<{ success: true; data: { blocks: BlockedUserDTO[] } }>(
          `/account/blocks/${encodeURIComponent(username)}`,
          { method: 'PUT' }
        )
      ).data.blocks,
    unblock: async (username: string) =>
      (
        await api.delete<{ success: true; data: { blocks: BlockedUserDTO[] } }>(
          `/account/blocks/${encodeURIComponent(username)}`
        )
      ).data.blocks,
    exportUrl: () => `${API_URL}/account/export`
  }
};
