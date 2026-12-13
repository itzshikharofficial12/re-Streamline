'use client';

import { useRequireSession } from '@/lib/session';
import { StreamDetailsForm } from '@/components/studio/StreamDetailsForm';
import { PageSkeleton } from '@/components/app/primitives';

export default function CreateStreamPage() {
  const { user } = useRequireSession();
  if (!user) return <PageSkeleton cards={0} />;
  return <StreamDetailsForm />;
}
