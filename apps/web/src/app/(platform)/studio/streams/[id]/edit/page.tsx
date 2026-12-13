'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useRequireSession } from '@/lib/session';
import { StreamDetailsForm } from '@/components/studio/StreamDetailsForm';
import { PageSkeleton } from '@/components/app/primitives';
import { EmptyState } from '@/components/app/ui';

export default function EditStreamPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useRequireSession();
  const { data, isLoading } = useQuery({
    queryKey: ['streams', 'mine'],
    queryFn: api.streams.mine,
    enabled: !!user
  });
  if (!user || isLoading) return <PageSkeleton cards={0} />;
  const stream = data?.find((s) => s.id === id);
  if (!stream)
    return (
      <div className="sl-card">
        <EmptyState title="Stream not found">
          <Link href="/studio/streams" className="sl-btn" style={{ marginTop: 12 }}>
            Back to streams
          </Link>
        </EmptyState>
      </div>
    );
  // key: reset the form if the stream changes
  return <StreamDetailsForm key={stream.id} stream={stream} />;
}
