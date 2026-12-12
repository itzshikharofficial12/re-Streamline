import { ComingSoon } from '../../../components/app/ui';

export default function NotificationsPage() {
  return (
    <ComingSoon
      icon="bell"
      title="Notifications"
      phase="a later phase"
      description="Stay in the loop when creators you follow go live."
      planned={[
        'In-app alerts when followed creators go live',
        'Recording ready and new follower alerts',
        'Email and push notifications (later)'
      ]}
    />
  );
}
