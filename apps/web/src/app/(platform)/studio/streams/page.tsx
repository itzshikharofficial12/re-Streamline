'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { StreamDTO } from '@streamline/types';
import { api } from '@/lib/api';
import { useRequireSession } from '@/lib/session';
import Link from 'next/link';
import { StreamsTable } from '@/components/app/streams';
import { Plus } from 'lucide-react';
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
          <h2>Streams</h2>
          <p>Pick a stream to go live, or create a new one.</p>
        </div>
        <Link href="/studio/streams/new" className="sl-btn sl-btn-primary">
          <Plus size={16} />
          Create stream
        </Link>
      </div>
      <div className="sl-card">
        {streams.length === 0 ? (
          <div className="sl-empty" style={{ padding: '48px 24px' }}>
            <b>No streams yet</b>
            <span>Create your first stream to go live.</span>
            <Link
              href="/studio/streams/new"
              className="sl-btn sl-btn-primary"
              style={{ marginTop: 14 }}
            >
              <Plus size={16} />
              Create stream
            </Link>
          </div>
        ) : (
          <StreamsTable streams={streams} />
        )}
      </div>
    </>
  );
}
