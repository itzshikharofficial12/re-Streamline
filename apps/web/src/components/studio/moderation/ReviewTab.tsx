'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, X } from 'lucide-react';
import { api } from '@/lib/api';
import { Avatar } from '@/components/app/ui';
import { Skeleton, toast } from '@/components/app/primitives';
import { ago, errText, type ModScope } from './shared';

export function ReviewTab({
  scope,
  onOpenUser
}: {
  scope: ModScope;
  onOpenUser: (username: string) => void;
}) {
  const qc = useQueryClient();
  const key = ['moderation', 'held', scope.channel ?? 'me'];
  const { data } = useQuery({
    queryKey: key,
    queryFn: () => api.moderation.held(scope.channel),
    refetchInterval: 5000
  });
  const [busy, setBusy] = useState(false);

  const review = async (ids: string[], approve: boolean) => {
    setBusy(true);
    const results = await Promise.allSettled(
      ids.map((id) => api.moderation.review(id, approve, scope.channel))
    );
    setBusy(false);
    const failed = results.filter((r) => r.status === 'rejected');
    if (failed.length) toast.error(errText((failed[0] as PromiseRejectedResult).reason));
    else if (ids.length > 1)
      toast.success(`${approve ? 'Allowed' : 'Denied'} ${ids.length} messages.`);
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ['moderation', 'overview'] });
  };

  if (!data) return <Skeleton height={240} />;

  return (
    <section className="sl-panel">
      <div className="sl-panel-head">
        <h2>Review queue</h2>
        {data.length > 1 && (
          <div className="sl-row" style={{ gap: 8 }}>
            <button
              type="button"
              className="sl-btn sl-btn-sm"
              disabled={busy}
              onClick={() =>
                void review(
                  data.map((m) => m.id),
                  true
                )
              }
            >
              <Check size={14} /> Allow all
            </button>
            <button
              type="button"
              className="sl-btn sl-btn-sm sl-btn-danger"
              disabled={busy}
              onClick={() =>
                void review(
                  data.map((m) => m.id),
                  false
                )
              }
            >
              <X size={14} /> Deny all
            </button>
          </div>
        )}
      </div>
      <p className="sl-muted" style={{ margin: 0, fontSize: 13.5 }}>
        AutoMod holds risky messages here. Only moderators see them. Allow to post the message in
        chat, or deny to remove it. You can also review them inside the live chat.
      </p>
      {data.length === 0 ? (
        <div className="sl-mod-empty">
          <Check size={22} />
          <b>All caught up</b>
          <span>No messages are waiting for review.</span>
        </div>
      ) : (
        <ul className="sl-mod-list">
          {data.map((m) => (
            <li key={m.id} className="sl-held-item">
              <Avatar name={m.user.username} size={34} />
              <div className="sl-held-body">
                <div className="sl-held-meta">
                  <button
                    type="button"
                    className="sl-linkish"
                    onClick={() => onOpenUser(m.user.username)}
                  >
                    @{m.user.username}
                  </button>
                  <span className="sl-held-reason">{m.heldReason}</span>
                  <span className="sl-muted">{ago(m.createdAt)}</span>
                  {m.streamTitle && (
                    <Link href={`/watch/${m.streamId}`} className="sl-muted sl-held-stream">
                      in “{m.streamTitle}”
                    </Link>
                  )}
                </div>
                <p>{m.body}</p>
              </div>
              <div className="sl-held-actions">
                <button
                  type="button"
                  className="sl-btn sl-btn-sm"
                  disabled={busy}
                  onClick={() => void review([m.id], true)}
                >
                  <Check size={14} /> Allow
                </button>
                <button
                  type="button"
                  className="sl-btn sl-btn-sm sl-btn-danger"
                  disabled={busy}
                  onClick={() => void review([m.id], false)}
                >
                  <X size={14} /> Deny
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
