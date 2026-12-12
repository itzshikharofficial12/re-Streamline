import { ComingSoon } from '../../../components/app/ui';

export default function AnalyticsPage() {
  return (
    <ComingSoon
      icon="chart"
      title="Analytics"
      phase="Phase 5"
      description="Understand your audience and how each broadcast performed."
      planned={[
        'Viewers over time and peak viewers',
        'Watch time and retention',
        'Chat activity and engagement',
        'Stream health: interruptions, bitrate, quality mix'
      ]}
    />
  );
}
