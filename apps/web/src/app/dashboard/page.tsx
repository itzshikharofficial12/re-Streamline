'use client';

import { useEffect, useState, useCallback, useId, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { SafeUser, Stream, StreamVisibility, StreamStatus } from '@streamline/types';
import { api, ApiError } from '../../lib/api';
import { Logo } from '../../components/Logo';

export default function DashboardPage() {
  const router = useRouter();

  // -------------------------------------------------------------
  // Authentication State
  // -------------------------------------------------------------
  const [user, setUser] = useState<SafeUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  // -------------------------------------------------------------
  // Streams State
  // -------------------------------------------------------------
  const [streams, setStreams] = useState<Stream[]>([]);
  const [streamsLoading, setStreamsLoading] = useState(true);
  const [streamsError, setStreamsError] = useState<string | null>(null);

  // -------------------------------------------------------------
  // Filters, Search & Sorting State
  // -------------------------------------------------------------
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | StreamStatus>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'title'>('newest');

  // -------------------------------------------------------------
  // Stream Creation Modal State
  // -------------------------------------------------------------
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newVisibility, setNewVisibility] = useState<StreamVisibility>('public');
  const [createLoading, setCreateLoading] = useState(false);
  const [createValidationError, setCreateValidationError] = useState<string | null>(null);

  // -------------------------------------------------------------
  // Stream Details Inspector Modal State
  // -------------------------------------------------------------
  const [inspectingStream, setInspectingStream] = useState<Stream | null>(null);
  const [copiedStreamId, setCopiedStreamId] = useState<string | null>(null);

  // -------------------------------------------------------------
  // Profile / Security Inspector Modal State
  // -------------------------------------------------------------
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);

  // -------------------------------------------------------------
  // Mobile Sidebar Drawer State
  // -------------------------------------------------------------
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // -------------------------------------------------------------
  // Notification Toasts
  // -------------------------------------------------------------
  const [toastMessage, setToastMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // -------------------------------------------------------------
  // Deleting Stream ID tracker
  // -------------------------------------------------------------
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Accessible Form IDs
  const titleFieldId = useId();
  const descriptionFieldId = useId();
  const visibilityFieldId = useId();

  // -------------------------------------------------------------
  // 1. Load Authenticated User Profile
  // -------------------------------------------------------------
  useEffect(() => {
    let mounted = true;

    async function loadUser() {
      try {
        const profile = await api.auth.getMe();
        if (mounted) {
          setUser(profile);
          setAuthLoading(false);
        }
      } catch (err: unknown) {
        if (!mounted) return;
        if (err instanceof ApiError && err.status === 401) {
          router.replace('/login');
          return;
        }
        setAuthError(err instanceof Error ? err.message : 'Failed to authenticate session');
        setAuthLoading(false);
      }
    }

    loadUser();

    return () => {
      mounted = false;
    };
  }, [router]);

  // -------------------------------------------------------------
  // 2. Fetch Streams from API
  // -------------------------------------------------------------
  const fetchStreams = useCallback(async () => {
    setStreamsLoading(true);
    setStreamsError(null);
    try {
      const data = await api.streams.list();
      setStreams(data.streams);
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace('/login');
        return;
      }
      setStreamsError(
        err instanceof ApiError ? err.message : 'Unable to load your streams. Please try again.'
      );
    } finally {
      setStreamsLoading(false);
    }
  }, [router]);

  useEffect(() => {
    if (user) {
      fetchStreams();
    }
  }, [user, fetchStreams]);

  // -------------------------------------------------------------
  // 3. Keyboard Shortcut for Search (⌘K or /)
  // -------------------------------------------------------------
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        document.getElementById('stream-search-input')?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // -------------------------------------------------------------
  // 4. Handle Logout
  // -------------------------------------------------------------
  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await api.auth.logout();
    } catch {
      // Ignore network errors on logout and navigate to login
    } finally {
      router.replace('/login');
    }
  };

  // -------------------------------------------------------------
  // 5. Handle Stream Creation
  // -------------------------------------------------------------
  const handleCreateStream = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateValidationError(null);

    const trimmedTitle = newTitle.trim();
    if (!trimmedTitle) {
      setCreateValidationError('Please provide a stream title.');
      return;
    }
    if (trimmedTitle.length > 100) {
      setCreateValidationError('Title cannot exceed 100 characters.');
      return;
    }

    setCreateLoading(true);
    try {
      const created = await api.streams.create({
        title: trimmedTitle,
        description: newDescription.trim() || undefined,
        visibility: newVisibility
      });

      // Prepend newly created stream and close modal
      setStreams((prev) => [created, ...prev]);
      setIsCreateOpen(false);
      setNewTitle('');
      setNewDescription('');
      setNewVisibility('public');
      setToastMessage({
        type: 'success',
        text: `Stream "${created.title}" created successfully!`
      });
      setTimeout(() => setToastMessage(null), 5000);
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        setCreateValidationError(err.message);
      } else {
        setCreateValidationError('Failed to create stream. Please check your network connection.');
      }
    } finally {
      setCreateLoading(false);
    }
  };

  // -------------------------------------------------------------
  // 6. Handle Stream Deletion
  // -------------------------------------------------------------
  const handleDeleteStream = async (stream: Stream) => {
    if (stream.status === 'live') {
      alert('Active live streams cannot be deleted. You must end the stream first.');
      return;
    }

    const confirmDelete = window.confirm(
      `Are you sure you want to delete "${stream.title}"? This action cannot be undone.`
    );
    if (!confirmDelete) return;

    setDeletingId(stream.id);
    try {
      await api.streams.delete(stream.id);
      setStreams((prev) => prev.filter((s) => s.id !== stream.id));
      if (inspectingStream?.id === stream.id) {
        setInspectingStream(null);
      }
      setToastMessage({
        type: 'success',
        text: 'Stream deleted successfully.'
      });
      setTimeout(() => setToastMessage(null), 4000);
    } catch (err: unknown) {
      setToastMessage({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Failed to delete stream.'
      });
    } finally {
      setDeletingId(null);
    }
  };

  // -------------------------------------------------------------
  // 7. Helpers & Derived Calculations
  // -------------------------------------------------------------
  const handleCopyId = (id: string) => {
    navigator.clipboard.writeText(id);
    setCopiedStreamId(id);
    setTimeout(() => setCopiedStreamId(null), 2000);
  };

  const formatDate = (isoString: string | null) => {
    if (!isoString) return '—';
    try {
      return new Date(isoString).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return isoString;
    }
  };

  // Status Counts derived strictly from actual stream data
  const totalStreamsCount = streams.length;
  const draftCount = streams.filter((s) => s.status === 'draft').length;
  const readyCount = streams.filter((s) => s.status === 'ready').length;
  const liveCount = streams.filter((s) => s.status === 'live').length;
  const endedCount = streams.filter((s) => s.status === 'ended').length;

  // Filtered & Sorted Stream List
  const filteredStreams = useMemo(() => {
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
  }, [streams, statusFilter, searchQuery, sortBy]);

  const isFiltering = searchQuery.trim().length > 0 || statusFilter !== 'all';

  // -------------------------------------------------------------
  // Full-Page Authentication Loading / Error States
  // -------------------------------------------------------------
  if (authLoading) {
    return (
      <main
        className="dashboard-shell"
        style={{ alignItems: 'center', justifyContent: 'center' }}
        aria-busy="true"
      >
        <div style={{ textAlign: 'center', padding: '2rem' }}>
          <div style={{ marginBottom: '1.25rem', display: 'inline-block' }}>
            <Logo variant="icon" size={36} />
          </div>
          <h1
            style={{
              fontSize: '1.25rem',
              fontWeight: 600,
              color: '#f5f7fa',
              marginBottom: '0.5rem'
            }}
          >
            Verifying Streamline session...
          </h1>
          <p style={{ color: '#929ba8', fontSize: '0.875rem' }}>
            Connecting to authenticated broadcaster gateway.
          </p>
        </div>
      </main>
    );
  }

  if (authError || !user) {
    return (
      <main className="dashboard-shell" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <div
          style={{
            maxWidth: '440px',
            width: '90%',
            backgroundColor: '#0b0d10',
            border: '1px solid #20252c',
            borderRadius: '8px',
            padding: '2rem',
            textAlign: 'center'
          }}
          role="alert"
        >
          <div style={{ marginBottom: '1rem', display: 'inline-block' }}>
            <Logo variant="icon" size={32} />
          </div>
          <h1
            style={{
              fontSize: '1.25rem',
              fontWeight: 600,
              color: '#f87171',
              marginBottom: '0.5rem'
            }}
          >
            Authentication Required
          </h1>
          <p
            style={{
              color: '#929ba8',
              fontSize: '0.875rem',
              marginBottom: '1.5rem',
              lineHeight: '1.5'
            }}
          >
            {authError ||
              'Your session has expired or is invalid. Please sign in to access your creator dashboard.'}
          </p>
          <Link
            href="/login"
            className="btn-primary-cyan"
            style={{ display: 'inline-flex', width: '100%' }}
          >
            Sign In to Streamline →
          </Link>
        </div>
      </main>
    );
  }

  // -------------------------------------------------------------
  // Main Authenticated Creator Dashboard View
  // -------------------------------------------------------------
  return (
    <div className="dashboard-shell">
      {/* Mobile Drawer Backdrop */}
      <div
        className={`sidebar-backdrop ${mobileNavOpen ? 'open' : ''}`}
        onClick={() => setMobileNavOpen(false)}
        aria-hidden="true"
      />

      {/* =========================================================
          1. Left Persistent Sidebar
          ========================================================= */}
      <aside
        className={`dashboard-sidebar ${mobileNavOpen ? 'open' : ''}`}
        aria-label="Creator Navigation"
      >
        {/* Brand Header */}
        <div className="dashboard-sidebar-header">
          <Link href="/dashboard" className="sidebar-brand-link" title="Streamline Dashboard Home">
            <Logo variant="full" size={24} />
          </Link>
          <button
            type="button"
            className="sidebar-close-btn"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close sidebar navigation"
          >
            ✕
          </button>
        </div>

        {/* Navigation List */}
        <div className="dashboard-sidebar-content">
          <div>
            <div className="sidebar-nav-group-label">Broadcasting</div>
            <ul className="sidebar-nav-list">
              <li>
                <Link
                  href="/dashboard"
                  className="sidebar-nav-item active"
                  onClick={() => {
                    setStatusFilter('all');
                    setSearchQuery('');
                    setMobileNavOpen(false);
                  }}
                >
                  <svg
                    className="sidebar-nav-icon"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <rect width="7" height="9" x="3" y="3" rx="1" />
                    <rect width="7" height="5" x="14" y="3" rx="1" />
                    <rect width="7" height="9" x="14" y="12" rx="1" />
                    <rect width="7" height="5" x="3" y="16" rx="1" />
                  </svg>
                  <span>Overview</span>
                </Link>
              </li>

              <li>
                <button
                  type="button"
                  className="sidebar-nav-item"
                  onClick={() => {
                    setStatusFilter('all');
                    setSearchQuery('');
                    setMobileNavOpen(false);
                    document
                      .getElementById('your-streams-section')
                      ?.scrollIntoView({ behavior: 'smooth' });
                  }}
                >
                  <svg
                    className="sidebar-nav-icon"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <path d="m22 8-6 4 6 4V8Z" />
                    <rect width="14" height="12" x="2" y="6" rx="2" />
                  </svg>
                  <span>My Streams</span>
                </button>
              </li>

              <li>
                <div className="sidebar-nav-item" style={{ cursor: 'not-allowed', opacity: 0.65 }}>
                  <svg
                    className="sidebar-nav-icon"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                  <span>Recordings</span>
                  <span className="sidebar-soon-badge">Soon</span>
                </div>
              </li>

              <li>
                <div className="sidebar-nav-item" style={{ cursor: 'not-allowed', opacity: 0.65 }}>
                  <svg
                    className="sidebar-nav-icon"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <path d="M3 3v18h18" />
                    <path d="m19 9-5 5-4-4-3 3" />
                  </svg>
                  <span>Analytics</span>
                  <span className="sidebar-soon-badge">Soon</span>
                </div>
              </li>
            </ul>
          </div>

          <div>
            <div className="sidebar-nav-group-label">Configuration</div>
            <ul className="sidebar-nav-list">
              <li>
                <button
                  type="button"
                  className="sidebar-nav-item"
                  onClick={() => {
                    setIsProfileModalOpen(true);
                    setMobileNavOpen(false);
                  }}
                >
                  <svg
                    className="sidebar-nav-icon"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <circle cx="12" cy="12" r="3" />
                    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
                  </svg>
                  <span>Settings</span>
                </button>
              </li>
            </ul>
          </div>
        </div>

        {/* Sidebar Footer (Help Center & Creator Profile) */}
        <div className="dashboard-sidebar-footer">
          <div className="sidebar-help-card">
            <h4>Help Center</h4>
            <p>Read streaming documentation & OBS ingestion specs.</p>
            <Link href="/about" className="sidebar-help-link">
              Platform Guide →
            </Link>
          </div>

          <div className="sidebar-profile-card">
            <div className="sidebar-profile-info" title={`Logged in as ${user.email}`}>
              <div className="sidebar-avatar-circle" aria-hidden="true">
                {user.username.slice(0, 2).toUpperCase()}
              </div>
              <div className="sidebar-user-meta">
                <span className="sidebar-username">{user.username}</span>
                <span className="sidebar-user-role">Creator</span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="sidebar-logout-btn"
              title="Sign out of Streamline"
              id="sidebar-sign-out-button"
            >
              {loggingOut ? '...' : 'Sign Out'}
            </button>
          </div>
        </div>
      </aside>

      {/* =========================================================
          2. Main Workspace Area
          ========================================================= */}
      <main className="dashboard-main">
        {/* Top Header Bar */}
        <header className="dashboard-topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu-toggle"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation sidebar"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            </button>

            {/* In-Dashboard Real-Time Search Bar */}
            <div className="dashboard-search-wrap">
              <svg
                className="search-input-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                id="stream-search-input"
                type="search"
                className="dashboard-search-input"
                placeholder="Search your streams..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search your streams by title or description"
              />
              <span className="search-shortcut-hint" aria-hidden="true">
                ⌘K
              </span>
            </div>
          </div>

          <div className="topbar-right">
            <div className="topbar-system-status">
              <span className="topbar-system-dot" aria-hidden="true" />
              <span>Studio Ingest: In Dev</span>
            </div>

            <button
              type="button"
              onClick={() => setIsProfileModalOpen(true)}
              className="topbar-user-badge"
              style={{ background: 'transparent', border: '1px solid #20252c', cursor: 'pointer' }}
              title="View Creator Account"
            >
              <span
                className="sidebar-avatar-circle"
                style={{ width: '22px', height: '22px', fontSize: '0.625rem' }}
              >
                {user.username.slice(0, 2).toUpperCase()}
              </span>
              <span>{user.username}</span>
            </button>
          </div>
        </header>

        {/* Dashboard Content Container */}
        <div className="dashboard-content">
          {/* Toast Notification Banner */}
          {toastMessage && (
            <aside role="status" aria-live="polite" className={`toast-banner ${toastMessage.type}`}>
              <span>{toastMessage.text}</span>
              <button
                type="button"
                onClick={() => setToastMessage(null)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'inherit',
                  cursor: 'pointer',
                  fontSize: '1rem'
                }}
                aria-label="Dismiss notification"
              >
                ✕
              </button>
            </aside>
          )}

          {/* Section 1: Dashboard Heading Area */}
          <section className="dashboard-heading-section" aria-labelledby="dashboard-main-heading">
            <div>
              <span className="dashboard-eyebrow">WELCOME BACK</span>
              <h1 id="dashboard-main-heading" className="dashboard-heading-title">
                Creator Dashboard
              </h1>
              <p className="dashboard-heading-desc">
                Manage your live broadcasts, stream keys, and visibility settings.
              </p>
            </div>

            <div className="dashboard-heading-actions">
              <button
                type="button"
                onClick={() => setIsCreateOpen(true)}
                className="btn-primary-cyan"
                id="create-stream-button"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  aria-hidden="true"
                >
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                <span>+ New Stream</span>
              </button>
            </div>
          </section>

          {/* Section 2: Summary Cards (4 Cards Grid) */}
          <section className="summary-cards-grid" aria-label="Stream Overview Statistics">
            {/* Card 1: Total Streams */}
            <article className="summary-card">
              <div className="summary-card-header">
                <span className="summary-card-label">Total Streams</span>
                <svg
                  className="summary-card-icon"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <path d="m22 8-6 4 6 4V8Z" />
                  <rect width="14" height="12" x="2" y="6" rx="2" />
                </svg>
              </div>
              <div className="summary-card-value">{streamsLoading ? '—' : totalStreamsCount}</div>
              <div className="summary-card-footer">
                <span>All broadcasts created</span>
              </div>
            </article>

            {/* Card 2: Currently Live */}
            <article className="summary-card">
              <div className="summary-card-header">
                <span className="summary-card-label">Currently Live</span>
                {liveCount > 0 ? (
                  <span className="summary-live-badge">
                    <span className="stream-live-dot" /> Live
                  </span>
                ) : (
                  <svg
                    className="summary-card-icon"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
                  </svg>
                )}
              </div>
              <div className="summary-card-value">{streamsLoading ? '—' : liveCount}</div>
              <div className="summary-card-footer">
                <span>Active broadcasting sessions</span>
              </div>
            </article>

            {/* Card 3: Total Views */}
            <article className="summary-card">
              <div className="summary-card-header">
                <span className="summary-card-label">Total Views</span>
                <span className="summary-card-badge">Coming soon</span>
              </div>
              <div className="summary-card-value" style={{ color: '#64748b' }}>
                —
              </div>
              <div className="summary-card-footer">
                <span>Viewer telemetry in dev</span>
              </div>
            </article>

            {/* Card 4: Total Watch Time */}
            <article className="summary-card">
              <div className="summary-card-header">
                <span className="summary-card-label">Total Watch Time</span>
                <span className="summary-card-badge">Coming soon</span>
              </div>
              <div className="summary-card-value" style={{ color: '#64748b' }}>
                —
              </div>
              <div className="summary-card-footer">
                <span>Duration metrics in dev</span>
              </div>
            </article>
          </section>

          {/* Section 3: Your Streams Section */}
          <section
            id="your-streams-section"
            className="streams-section"
            aria-labelledby="your-streams-heading"
          >
            <div className="streams-section-header">
              <div className="streams-section-heading">
                <h2 id="your-streams-heading">Your Streams</h2>
                <p>Manage, edit, and launch your broadcasts.</p>
              </div>

              <button
                type="button"
                onClick={fetchStreams}
                disabled={streamsLoading}
                className="btn-secondary-outline"
                title="Refresh stream list from API"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  style={{
                    animation: streamsLoading ? 'auth-spin 1s linear infinite' : 'none'
                  }}
                  aria-hidden="true"
                >
                  <polyline points="23 4 23 10 17 10" />
                  <polyline points="1 20 1 14 7 14" />
                  <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
                </svg>
                <span>{streamsLoading ? 'Refreshing...' : 'Refresh'}</span>
              </button>
            </div>

            {/* Toolbar: Status Filter Pills & Sort Dropdown */}
            <div className="streams-toolbar">
              <div
                className="status-filter-group"
                role="tablist"
                aria-label="Filter streams by lifecycle status"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === 'all'}
                  onClick={() => setStatusFilter('all')}
                  className={`status-filter-pill ${statusFilter === 'all' ? 'active' : ''}`}
                >
                  <span>All</span>
                  <span className="status-filter-count">{totalStreamsCount}</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === 'draft'}
                  onClick={() => setStatusFilter('draft')}
                  className={`status-filter-pill ${statusFilter === 'draft' ? 'active' : ''}`}
                >
                  <span>Draft</span>
                  <span className="status-filter-count">{draftCount}</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === 'ready'}
                  onClick={() => setStatusFilter('ready')}
                  className={`status-filter-pill ${statusFilter === 'ready' ? 'active' : ''}`}
                >
                  <span>Ready</span>
                  <span className="status-filter-count">{readyCount}</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === 'live'}
                  onClick={() => setStatusFilter('live')}
                  className={`status-filter-pill ${statusFilter === 'live' ? 'active' : ''}`}
                >
                  <span>Live</span>
                  <span className="status-filter-count">{liveCount}</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === 'ended'}
                  onClick={() => setStatusFilter('ended')}
                  className={`status-filter-pill ${statusFilter === 'ended' ? 'active' : ''}`}
                >
                  <span>Ended</span>
                  <span className="status-filter-count">{endedCount}</span>
                </button>
              </div>

              <div className="streams-toolbar-right">
                {isFiltering && (
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter('all');
                      setSearchQuery('');
                    }}
                    className="btn-secondary-outline"
                    style={{ fontSize: '0.75rem', padding: '0.25rem 0.5rem' }}
                  >
                    Reset filters
                  </button>
                )}
                <label
                  htmlFor="stream-sort-select"
                  style={{ fontSize: '0.8125rem', color: '#929ba8' }}
                >
                  Sort by:
                </label>
                <select
                  id="stream-sort-select"
                  className="sort-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'newest' | 'oldest' | 'title')}
                >
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                  <option value="title">Title (A–Z)</option>
                </select>
              </div>
            </div>

            {/* State A: Loading Skeletons */}
            {streamsLoading && (
              <div className="streams-list-container" role="status" aria-label="Loading streams">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="skeleton-row-card" aria-hidden="true">
                    <div className="skeleton-thumbnail-box" />
                    <div className="skeleton-text-col">
                      <div className="skeleton-bar" style={{ width: '25%', height: '18px' }} />
                      <div className="skeleton-bar" style={{ width: '60%', height: '22px' }} />
                      <div className="skeleton-bar" style={{ width: '40%', height: '14px' }} />
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <div className="skeleton-bar" style={{ width: '90px', height: '32px' }} />
                      <div className="skeleton-bar" style={{ width: '70px', height: '32px' }} />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* State B: Recoverable Error State */}
            {!streamsLoading && streamsError && (
              <div className="error-streams-card" role="alert">
                <h3>Error Loading Streams</h3>
                <p>{streamsError}</p>
                <button type="button" onClick={fetchStreams} className="btn-primary-cyan">
                  Retry Connection
                </button>
              </div>
            )}

            {/* State C: Initial Empty State (No Streams in Account) */}
            {!streamsLoading && !streamsError && streams.length === 0 && (
              <div className="empty-streams-card">
                <svg
                  className="empty-streams-icon"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  aria-hidden="true"
                >
                  <path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9" />
                  <path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5" />
                  <circle cx="12" cy="12" r="2" />
                  <path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5" />
                  <path d="M19.1 4.9C23 8.8 23 15.1 19.1 19" />
                </svg>
                <h3>No streams created yet</h3>
                <p>
                  Get started by creating your first broadcast. Set your stream title, description,
                  and visibility to prepare for broadcasting.
                </p>
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(true)}
                  className="btn-primary-cyan"
                >
                  + Create your first stream
                </button>
              </div>
            )}

            {/* State D: Filtered Empty State (No Streams Match Search/Filter) */}
            {!streamsLoading &&
              !streamsError &&
              streams.length > 0 &&
              filteredStreams.length === 0 && (
                <div className="filtered-empty-card">
                  <h3>No matching streams found</h3>
                  <p>
                    No streams match your filter criteria (
                    {statusFilter !== 'all' ? `status: ${statusFilter}` : ''}
                    {searchQuery ? ` search: "${searchQuery}"` : ''}).
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter('all');
                      setSearchQuery('');
                    }}
                    className="btn-secondary-outline"
                  >
                    Clear all filters
                  </button>
                </div>
              )}

            {/* State E: Successful Stream Rows */}
            {!streamsLoading && !streamsError && filteredStreams.length > 0 && (
              <div className="streams-list-container">
                {filteredStreams.map((stream) => (
                  <article key={stream.id} className="stream-row-card">
                    {/* Left: 16:9 Thumbnail Area with neutral video icon */}
                    <div className="stream-thumbnail-area" aria-hidden="true">
                      <svg
                        className="stream-thumbnail-icon"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                      >
                        <path d="m22 8-6 4 6 4V8Z" />
                        <rect width="14" height="12" x="2" y="6" rx="2" />
                      </svg>
                      {stream.status === 'live' && (
                        <div className="stream-thumbnail-live-tag">
                          <span className="stream-live-dot" /> LIVE
                        </div>
                      )}
                    </div>

                    {/* Center: Stream Metadata */}
                    <div className="stream-row-content">
                      <div className="stream-badges-row">
                        {/* Status Badge */}
                        <span
                          className={`badge-status badge-status-${stream.status}`}
                          title={`Lifecycle status: ${stream.status}`}
                        >
                          {stream.status === 'live' && <span className="stream-live-dot" />}
                          {stream.status}
                        </span>

                        {/* Visibility Badge */}
                        <span
                          className={`badge-visibility badge-visibility-${stream.visibility}`}
                          title={`Visibility: ${stream.visibility}`}
                        >
                          {stream.visibility}
                        </span>
                      </div>

                      <h3 className="stream-row-title" title={stream.title}>
                        {stream.title}
                      </h3>

                      <p className="stream-row-description">
                        {stream.description || 'No description provided.'}
                      </p>

                      <div className="stream-row-meta-line">
                        <span>Created {formatDate(stream.createdAt)}</span>
                        <span>•</span>
                        <span className="stream-meta-id" title={stream.id}>
                          ID: {stream.id.slice(0, 8)}...
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyId(stream.id)}
                          className="btn-secondary-outline"
                          style={{ fontSize: '0.6875rem', padding: '0.15rem 0.45rem' }}
                          title="Copy stream UUID"
                          aria-label={`Copy stream ID for ${stream.title}`}
                        >
                          {copiedStreamId === stream.id ? 'Copied!' : 'Copy ID'}
                        </button>
                      </div>
                    </div>

                    {/* Right: Action Buttons Group */}
                    <div className="stream-row-actions">
                      <button
                        type="button"
                        onClick={() => setInspectingStream(stream)}
                        className="btn-secondary-outline"
                        title="View stream details and technical metadata"
                      >
                        View Details
                      </button>

                      <Link
                        href={`/studio/${stream.id}`}
                        className="btn-secondary-outline"
                        title={`Open Creator Studio for "${stream.title}"`}
                      >
                        Open Studio
                      </Link>

                      <button
                        type="button"
                        onClick={() => handleDeleteStream(stream)}
                        disabled={deletingId === stream.id || stream.status === 'live'}
                        className="btn-secondary-outline btn-danger-outline"
                        title={
                          stream.status === 'live'
                            ? 'Cannot delete live broadcast'
                            : 'Delete stream'
                        }
                      >
                        {deletingId === stream.id ? 'Deleting...' : 'Delete'}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>

      {/* =========================================================
          Modal 1: Create Stream Dialog
          ========================================================= */}
      {isCreateOpen && (
        <div
          className="modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-stream-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !createLoading) {
              setIsCreateOpen(false);
            }
          }}
        >
          <div className="modal-content-panel">
            <div className="modal-header">
              <h2 id="create-stream-modal-title">Create New Stream</h2>
              <button
                type="button"
                onClick={() => !createLoading && setIsCreateOpen(false)}
                className="modal-close-btn"
                aria-label="Close creation dialog"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateStream}>
              <div className="modal-body">
                {createValidationError && (
                  <div
                    role="alert"
                    style={{
                      backgroundColor: 'rgba(239, 68, 68, 0.1)',
                      border: '1px solid rgba(239, 68, 68, 0.3)',
                      color: '#f87171',
                      padding: '0.65rem 0.85rem',
                      borderRadius: '6px',
                      fontSize: '0.8125rem',
                      marginBottom: '1.25rem'
                    }}
                  >
                    {createValidationError}
                  </div>
                )}

                <div className="modal-form-group">
                  <label htmlFor={titleFieldId}>
                    Stream Title <span style={{ color: '#22d3ee' }}>*</span>
                  </label>
                  <input
                    id={titleFieldId}
                    type="text"
                    className="modal-input"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="e.g. Building Streamline Live"
                    maxLength={100}
                    required
                    autoFocus
                  />
                  <div className="modal-char-count">{newTitle.length}/100 characters</div>
                </div>

                <div className="modal-form-group">
                  <label htmlFor={descriptionFieldId}>Description (Optional)</label>
                  <textarea
                    id={descriptionFieldId}
                    className="modal-textarea"
                    value={newDescription}
                    onChange={(e) => setNewDescription(e.target.value)}
                    placeholder="Tell your viewers what you'll be streaming..."
                    maxLength={1000}
                  />
                  <div className="modal-char-count">{newDescription.length}/1000 characters</div>
                </div>

                <div className="modal-form-group">
                  <label htmlFor={visibilityFieldId}>Visibility</label>
                  <select
                    id={visibilityFieldId}
                    className="modal-select"
                    value={newVisibility}
                    onChange={(e) => setNewVisibility(e.target.value as StreamVisibility)}
                  >
                    <option value="public">Public — Visible to everyone</option>
                    <option value="unlisted">Unlisted — Accessible only via direct link</option>
                    <option value="private">Private — Accessible only to you in dashboard</option>
                  </select>
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  disabled={createLoading}
                  className="btn-secondary-outline"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createLoading || !newTitle.trim()}
                  className="btn-primary-cyan"
                  id="confirm-create-stream-button"
                >
                  {createLoading ? 'Creating Stream...' : 'Create Stream'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================
          Modal 2: Stream Details Inspector Dialog
          ========================================================= */}
      {inspectingStream && (
        <div
          className="modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="inspect-stream-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setInspectingStream(null);
            }
          }}
        >
          <div className="modal-content-panel">
            <div className="modal-header">
              <h2 id="inspect-stream-modal-title">Stream Details</h2>
              <button
                type="button"
                onClick={() => setInspectingStream(null)}
                className="modal-close-btn"
                aria-label="Close details dialog"
              >
                ✕
              </button>
            </div>

            <div className="modal-body">
              <h3
                style={{
                  fontSize: '1.2rem',
                  marginBottom: '0.5rem',
                  color: '#f5f7fa',
                  fontWeight: 600
                }}
              >
                {inspectingStream.title}
              </h3>
              <p
                style={{
                  marginBottom: '1.5rem',
                  color: '#929ba8',
                  fontSize: '0.875rem',
                  lineHeight: '1.5'
                }}
              >
                {inspectingStream.description || 'No description provided.'}
              </p>

              <dl
                style={{
                  display: 'grid',
                  gridTemplateColumns: '120px 1fr',
                  gap: '0.75rem 1rem',
                  fontSize: '0.8125rem'
                }}
              >
                <dt style={{ color: '#64748b' }}>Stream ID</dt>
                <dd
                  style={{
                    wordBreak: 'break-all',
                    fontFamily: 'var(--font-mono)',
                    color: '#f5f7fa'
                  }}
                >
                  {inspectingStream.id}
                </dd>

                <dt style={{ color: '#64748b' }}>Status</dt>
                <dd>
                  <span className={`badge-status badge-status-${inspectingStream.status}`}>
                    {inspectingStream.status}
                  </span>
                </dd>

                <dt style={{ color: '#64748b' }}>Visibility</dt>
                <dd>
                  <span
                    className={`badge-visibility badge-visibility-${inspectingStream.visibility}`}
                  >
                    {inspectingStream.visibility}
                  </span>
                </dd>

                <dt style={{ color: '#64748b' }}>Created</dt>
                <dd style={{ color: '#f5f7fa' }}>{formatDate(inspectingStream.createdAt)}</dd>

                <dt style={{ color: '#64748b' }}>Updated</dt>
                <dd style={{ color: '#f5f7fa' }}>{formatDate(inspectingStream.updatedAt)}</dd>

                <dt style={{ color: '#64748b' }}>Started At</dt>
                <dd style={{ color: '#f5f7fa' }}>{formatDate(inspectingStream.startedAt)}</dd>

                <dt style={{ color: '#64748b' }}>Ended At</dt>
                <dd style={{ color: '#f5f7fa' }}>{formatDate(inspectingStream.endedAt)}</dd>
              </dl>

              <div
                style={{
                  marginTop: '1.5rem',
                  padding: '1rem',
                  backgroundColor: '#101216',
                  border: '1px solid #20252c',
                  borderRadius: '6px',
                  fontSize: '0.8125rem',
                  color: '#929ba8',
                  lineHeight: '1.5'
                }}
              >
                <strong style={{ color: '#22d3ee', display: 'block', marginBottom: '0.25rem' }}>
                  Broadcasting Roadmap Note
                </strong>
                Direct in-browser publishing via Creator Studio (WebRTC WHIP and MediaMTX) will
                connect to this stream in the upcoming live streaming milestone.
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                onClick={() => handleCopyId(inspectingStream.id)}
                className="btn-secondary-outline"
              >
                {copiedStreamId === inspectingStream.id ? 'Copied UUID' : 'Copy Stream ID'}
              </button>
              <button
                type="button"
                onClick={() => setInspectingStream(null)}
                className="btn-primary-cyan"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================
          Modal 3: Creator Profile & Security Details Dialog
          ========================================================= */}
      {isProfileModalOpen && (
        <div
          className="modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="creator-profile-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsProfileModalOpen(false);
            }
          }}
        >
          <div className="modal-content-panel">
            <div className="modal-header">
              <h2 id="creator-profile-modal-title">Authenticated Creator Profile</h2>
              <button
                type="button"
                onClick={() => setIsProfileModalOpen(false)}
                className="modal-close-btn"
                aria-label="Close profile dialog"
              >
                ✕
              </button>
            </div>

            <div className="modal-body">
              <p
                style={{
                  color: '#929ba8',
                  fontSize: '0.875rem',
                  marginBottom: '1.25rem',
                  lineHeight: '1.5'
                }}
              >
                Identity loaded securely from the Streamline backend API via HttpOnly JWT
                authentication.
              </p>

              <dl
                style={{
                  display: 'grid',
                  gridTemplateColumns: '120px 1fr',
                  gap: '0.75rem 1rem',
                  fontSize: '0.8125rem'
                }}
              >
                <dt style={{ color: '#64748b' }}>Creator ID</dt>
                <dd
                  style={{
                    wordBreak: 'break-all',
                    fontFamily: 'var(--font-mono)',
                    color: '#f5f7fa'
                  }}
                >
                  {user.id}
                </dd>

                <dt style={{ color: '#64748b' }}>Email</dt>
                <dd style={{ color: '#f5f7fa' }}>{user.email}</dd>

                <dt style={{ color: '#64748b' }}>Username</dt>
                <dd style={{ color: '#f5f7fa' }}>{user.username}</dd>

                <dt style={{ color: '#64748b' }}>Joined</dt>
                <dd style={{ color: '#f5f7fa' }}>{formatDate(user.createdAt)}</dd>
              </dl>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                onClick={handleLogout}
                disabled={loggingOut}
                className="btn-secondary-outline btn-danger-outline"
              >
                {loggingOut ? 'Signing out...' : 'Sign Out'}
              </button>
              <button
                type="button"
                onClick={() => setIsProfileModalOpen(false)}
                className="btn-primary-cyan"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
