'use client';

import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import type { ModActionType } from '@streamline/types';
import { api } from '@/lib/api';
import { Skeleton } from '@/components/app/primitives';
import { ACTION_LABELS, actionTone, ago, describeAction, type ModScope } from './shared';

export function LogTab({
  scope,
  onOpenUser
}: {
  scope: ModScope;
  onOpenUser: (u: string) => void;
}) {
  const [action, setAction] = useState<'' | ModActionType>('');
  const [target, setTarget] = useState('');
  const [applied, setApplied] = useState('');
  const query = useInfiniteQuery({
    queryKey: ['moderation', 'log', scope.channel ?? 'me', action, applied],
    queryFn: ({ pageParam }) =>
      api.moderation.log(
        { action: action || undefined, target: applied || undefined, before: pageParam, limit: 40 },
        scope.channel
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined
  });
  const rows = query.data?.pages.flatMap((p) => p.actions) ?? [];

  return (
    <section className="sl-panel">
      <div className="sl-panel-head">
        <h2>Activity log</h2>
        <span className="sl-muted">Every moderation action in this channel</span>
      </div>
      <div className="sl-content-bar sl-mod-bar">
        <select
          className="sl-input sl-content-sort"
          value={action}
          onChange={(e) => setAction(e.target.value as ModActionType | '')}
          aria-label="Filter by action"
        >
          <option value="">All actions</option>
          {(Object.keys(ACTION_LABELS) as ModActionType[]).map((a) => (
            <option key={a} value={a}>
              {ACTION_LABELS[a]}
            </option>
          ))}
        </select>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setApplied(target.trim().replace(/^@/, '').toLowerCase());
          }}
        >
          <label className="sl-content-search">
            <Search size={15} />
            <input
              value={target}
              onChange={(e) => {
                setTarget(e.target.value);
                if (!e.target.value) setApplied('');
              }}
              placeholder="Filter by user (Enter)"
              aria-label="Filter by user"
            />
          </label>
        </form>
      </div>
      {query.isLoading ? (
        <Skeleton height={200} />
      ) : rows.length === 0 ? (
        <div className="sl-mod-empty">
          <b>Nothing here yet</b>
          <span>
            Deletions, timeouts, bans, warnings, reviews and setting changes are recorded here.
          </span>
        </div>
      ) : (
        <ul className="sl-log">
          {rows.map((a) => {
            const { text, detail } = describeAction(a);
            return (
              <li key={a.id} className={`tone-${actionTone(a.action)}`}>
                <span className="sl-log-dot" aria-hidden="true" />
                <div>
                  <p>
                    {text}
                    {a.target && (
                      <button
                        type="button"
                        className="sl-linkish sl-log-open"
                        onClick={() => onOpenUser(a.target!)}
                      >
                        View user
                      </button>
                    )}
                  </p>
                  {detail && <small>{detail}</small>}
                </div>
                <time dateTime={a.createdAt} title={new Date(a.createdAt).toLocaleString()}>
                  {ago(a.createdAt)}
                </time>
              </li>
            );
          })}
        </ul>
      )}
      {query.hasNextPage && (
        <button
          type="button"
          className="sl-btn sl-btn-sm"
          style={{ justifySelf: 'center' }}
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {query.isFetchingNextPage ? 'Loading…' : 'Load older'}
        </button>
      )}
      <p className="sl-muted" style={{ margin: 0, fontSize: 12.5 }}>
        Kept as a record of decisions so they can be explained if a viewer asks. Visible to you and
        your moderators.
      </p>
    </section>
  );
}
