import { ComingSoon } from '../../../components/app/ui';

export default function RecordingsPage() {
  return (
    <ComingSoon
      icon="film"
      title="Recordings"
      phase="Phase 5"
      description="Every broadcast saved automatically so viewers can watch it later."
      planned={[
        'Automatic recording to object storage (MinIO / S3)',
        'Replay past broadcasts with the same multi-quality player',
        'Publish, hide or delete recordings'
      ]}
    />
  );
}
