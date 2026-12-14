'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import type { PlatformStatus } from '@streamline/types';
import { api } from '@/lib/api';

export type Legal = PlatformStatus['legal'];

export const LEGAL_FALLBACK: Legal = {
  operatorName: 'the StreamLine operator',
  contactEmail: null,
  legalEmail: null,
  grievanceOfficer: null,
  grievanceEmail: null,
  minimumAge: 13
};

/** Operator details from Admin → Settings (with safe fallbacks). */
export function useLegal(): Legal {
  const { data } = useQuery({
    queryKey: ['platform', 'status'],
    queryFn: api.platform.status,
    staleTime: 60_000
  });
  return data?.legal ?? LEGAL_FALLBACK;
}

export function Mail({
  to,
  fallback = 'the address on our Legal & contact page'
}: {
  to: string | null;
  fallback?: string;
}) {
  if (!to) return <Link href="/docs/legal">{fallback}</Link>;
  return <a href={`mailto:${to}`}>{to}</a>;
}
