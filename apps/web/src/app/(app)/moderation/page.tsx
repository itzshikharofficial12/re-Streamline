import { ComingSoon } from '../../../components/app/ui';

export default function ModerationPage() {
  return (
    <ComingSoon
      icon="shield"
      title="Moderation"
      phase="Phase 4"
      description="Keep your chat friendly with tools for you and your moderators."
      planned={[
        'Delete messages, time out and ban users',
        'Assign moderators for your channel',
        'Slow mode, followers-only chat and link blocking'
      ]}
    />
  );
}
