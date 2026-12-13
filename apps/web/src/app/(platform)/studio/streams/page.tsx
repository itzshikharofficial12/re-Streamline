'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { StreamDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { useRequireSession } from '@/lib/session';
import { CreateStreamForm, StreamsTable } from '@/components/app/streams';
import { PageSkeleton } from '@/components/app/primitives';

/** "Go live" entry point: resumes an active broadcast, otherwise pick or create a stream. */
export default function StudioIndexPage() {
  const router = useRouter();
  const { user } = useRequireSession();
  const [streams, setStreams] = useState<StreamDTO[] | null>(null);

  useEffect(() => {
    if (!user) return;
    api.streams
      .mine()
      .then((list) => {
        const active = list.find((s) => s.status === 'LIVE' || s.status === 'STARTING');
        if (active) router.replace(`/studio/${active.id}`);
        else setStreams(list);
      })
      .catch(() => setStreams([]));
  }, [user, router]);

  if (!user || streams === null) return <PageSkeleton cards={0} />;

  return (
    <>
      <div className="sl-page-head">
        <div>
          <h2>Go live</h2>
          <p>Pick one of your streams or create a new one.</p>
        </div>
      </div>
      <div className="sl-grid-main">
        <div className="sl-card">
          <div className="sl-card-head">Your streams</div>
          {streams.length === 0 ? (
            <div className="sl-card-body sl-muted">
              No streams yet. Create one to open the Studio.
            </div>
          ) : (
            <div style={{ marginTop: 8 }}>
              <StreamsTable streams={streams} />
            </div>
          )}
        </div>
        <div className="sl-card">
          <div className="sl-card-head">New stream</div>
          <div className="sl-card-body">
            <CreateStreamForm />
          </div>
        </div>
      </div>
    </>
  );
}
