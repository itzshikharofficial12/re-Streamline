'use client';

import Link from 'next/link';
import type { StreamDTO } from '@streamline/types';
import { thumbStyle } from './ui';
import { Icon } from './Icon';

/** Status label in creator terms: Live / Starting / Scheduled / Draft / Ended. */
export function streamState(s: StreamDTO): {
  label: string;
  tone: 'live' | 'ok' | 'muted' | 'info';
} {
  if (s.status === 'LIVE') return { label: 'Live', tone: 'live' };
  if (s.status === 'STARTING') return { label: 'Starting', tone: 'info' };
  if (s.scheduledFor && new Date(s.scheduledFor).getTime() > Date.now())
    return { label: 'Scheduled', tone: 'info' };
  if (s.status === 'ENDED') return { label: 'Ended', tone: 'muted' };
  return { label: 'Draft', tone: 'ok' };
}

export function StreamsTable({
  streams,
  onDelete
}: {
  streams: StreamDTO[];
  onDelete?: (s: StreamDTO) => void;
}) {
  return (
    <table className="sl-table sl-streams-table">
      <thead>
        <tr>
          <th>Stream</th>
          <th>Status</th>
          <th>Visibility</th>
          <th>Date</th>
          <th className="right">Peak</th>
          <th className="right">Actions</th>
        </tr>
      </thead>
      <tbody>
        {streams.map((s) => {
          const st = streamState(s);
          const date =
            s.scheduledFor && st.label === 'Scheduled'
              ? s.scheduledFor
              : (s.startedAt ?? s.createdAt);
          return (
            <tr key={s.id}>
              <td>
                <Link href={`/studio/${s.id}`} className="sl-stream-cell">
                  <span className="sl-stream-thumb" style={thumbStyle(s.id)}>
                    {s.thumbnailUrl && <img src={s.thumbnailUrl} alt="" loading="lazy" />}
                  </span>
                  <span className="sl-stream-text">
                    <b>{s.title}</b>
                    <small>
                      {s.description?.slice(0, 80) || (s.category?.name ?? 'No category')}
                      {s.isMature ? ' · 18+' : ''}
                    </small>
                  </span>
                </Link>
              </td>
              <td>
                <span className={`sl-state sl-state-${st.tone}`}>{st.label}</span>
              </td>
              <td className="sl-muted" style={{ textTransform: 'capitalize' }}>
                {s.visibility.toLowerCase()}
              </td>
              <td className="sl-muted" style={{ whiteSpace: 'nowrap' }}>
                {st.label === 'Scheduled' ? 'Starts ' : st.label === 'Draft' ? 'Created ' : ''}
                {new Date(date).toLocaleDateString(undefined, {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric'
                })}
              </td>
              <td className="right">
                {s.status === 'LIVE' ? s.viewerCount : s.peakViewers || '—'}
              </td>
              <td className="right">
                <div
                  className="sl-row"
                  style={{ justifyContent: 'flex-end', gap: 6, flexWrap: 'nowrap' }}
                >
                  <Link href={`/studio/${s.id}`} className="sl-btn sl-btn-sm">
                    {s.status === 'LIVE' || s.status === 'STARTING' ? 'Manage' : 'Go live'}
                  </Link>
                  {s.status === 'ENDED' && (
                    <Link href={`/studio/analytics/${s.id}`} className="sl-btn sl-btn-sm">
                      Stats
                    </Link>
                  )}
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
          );
        })}
      </tbody>
    </table>
  );
}

/** Compact stream rows for narrow spaces (dashboard): thumbnail, title, state, date, actions. */
export function StreamsList({
  streams,
  onDelete
}: {
  streams: StreamDTO[];
  onDelete?: (s: StreamDTO) => void;
}) {
  return (
    <div className="sl-slist">
      {streams.map((s) => {
        const st = streamState(s);
        const when =
          st.label === 'Scheduled'
            ? `Starts ${new Date(s.scheduledFor!).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`
            : st.label === 'Live'
              ? `${s.viewerCount} watching`
              : s.startedAt
                ? new Date(s.startedAt).toLocaleDateString(undefined, {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric'
                  })
                : `Created ${new Date(s.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
        return (
          <div key={s.id} className="sl-slist-row">
            <Link href={`/studio/${s.id}`} className="sl-stream-cell">
              <span className="sl-stream-thumb" style={thumbStyle(s.id)}>
                {s.thumbnailUrl && <img src={s.thumbnailUrl} alt="" loading="lazy" />}
              </span>
              <span className="sl-stream-text">
                <b>{s.title}</b>
                <small>
                  <span className={`sl-state sl-state-${st.tone}`}>{st.label}</span>
                  <span>{when}</span>
                  {s.peakViewers > 0 && st.label !== 'Live' && <span>· peak {s.peakViewers}</span>}
                </small>
              </span>
            </Link>
            <div className="sl-row" style={{ gap: 6, flexWrap: 'nowrap' }}>
              <Link href={`/studio/${s.id}`} className="sl-btn sl-btn-sm">
                {s.status === 'LIVE' || s.status === 'STARTING' ? 'Manage' : 'Go live'}
              </Link>
              {s.status === 'ENDED' && (
                <Link href={`/studio/analytics/${s.id}`} className="sl-btn sl-btn-sm">
                  Stats
                </Link>
              )}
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
          </div>
        );
      })}
    </div>
  );
}
