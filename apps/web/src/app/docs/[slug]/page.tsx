'use client';

import { notFound, useParams } from 'next/navigation';
import { DocPage } from '@/components/docs/DocPage';
import { docBySlug } from '@/components/docs/registry';

export default function DocRoute() {
  const { slug } = useParams<{ slug: string }>();
  const doc = docBySlug(slug);
  if (!doc) notFound();
  return <DocPage doc={doc} />;
}
