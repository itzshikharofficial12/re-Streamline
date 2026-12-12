'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { CategoryDTO, StreamDTO, StreamVisibility } from '@streamline/types';
import { api, ApiError } from '../../lib/api';
import { Alert, StatusPill } from './ui';
import { Icon } from './Icon';

export function CreateStreamForm() {
  const router = useRouter();
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [title, setTitle] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [visibility, setVisibility] = useState<StreamVisibility>('PUBLIC');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.streams
      .categories()
      .then(setCategories)
      .catch(() => undefined);
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const stream = await api.streams.create({
        title,
        categoryId: categoryId || null,
        visibility
      });
      router.push(`/studio/${stream.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the stream');
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit}>
      {error && <Alert kind="error">{error}</Alert>}
      <div className="sl-field">
        <label className="sl-label" htmlFor="new-title">
          Title
        </label>
        <input
          id="new-title"
          className="sl-input"
          required
          maxLength={100}
          placeholder="What are you streaming today?"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
      <div className="sl-form-2">
        <div className="sl-field">
          <label className="sl-label" htmlFor="new-category">
            Category
          </label>
          <select
            id="new-category"
            className="sl-input"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
          >
            <option value="">None</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="sl-field">
          <label className="sl-label" htmlFor="new-visibility">
            Visibility
          </label>
          <select
            id="new-visibility"
            className="sl-input"
            value={visibility}
            onChange={(e) => setVisibility(e.target.value as StreamVisibility)}
          >
            <option value="PUBLIC">Public</option>
            <option value="UNLISTED">Unlisted (link only)</option>
            <option value="PRIVATE">Private (only you)</option>
          </select>
        </div>
      </div>
      <button
        type="submit"
        className="sl-btn sl-btn-primary sl-btn-block"
        disabled={busy || !title.trim()}
      >
        <Icon name="plus" />
        {busy ? 'Creating…' : 'Create and open Studio'}
      </button>
    </form>
  );
}

export function StreamsTable({
  streams,
  onDelete
}: {
  streams: StreamDTO[];
  onDelete?: (s: StreamDTO) => void;
}) {
  return (
    <table className="sl-table">
      <thead>
        <tr>
          <th>Stream</th>
          <th>Status</th>
          <th className="right">Actions</th>
        </tr>
      </thead>
      <tbody>
        {streams.map((s) => (
          <tr key={s.id}>
            <td>
              <Link href={`/studio/${s.id}`} style={{ fontWeight: 500 }}>
                {s.title}
              </Link>
              <small>
                {s.status === 'LIVE' ? `${s.viewerCount} watching · ` : ''}
                {s.peakViewers > 0 ? `peak ${s.peakViewers} · ` : ''}
                {s.category?.name ?? 'No category'} · {s.visibility.toLowerCase()} ·{' '}
                {s.startedAt
                  ? `last live ${new Date(s.startedAt).toLocaleString()}`
                  : `created ${new Date(s.createdAt).toLocaleDateString()}`}
              </small>
            </td>
            <td>
              <StatusPill status={s.status} />
            </td>
            <td className="right">
              <div className="sl-row" style={{ justifyContent: 'flex-end', gap: 6 }}>
                <Link href={`/studio/${s.id}`} className="sl-btn sl-btn-sm">
                  Studio
                </Link>
                <Link href={`/watch/${s.id}`} className="sl-btn sl-btn-sm">
                  Watch
                </Link>
                {onDelete && s.status !== 'LIVE' && s.status !== 'STARTING' && (
                  <button
                    type="button"
                    className="sl-btn sl-btn-sm sl-btn-danger"
                    onClick={() => onDelete(s)}
                    aria-label={`Delete ${s.title}`}
                  >
                    <Icon name="trash" size={15} />
                  </button>
                )}
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
