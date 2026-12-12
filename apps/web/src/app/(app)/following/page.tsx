import { ComingSoon } from '../../../components/app/ui';

export default function FollowingPage() {
  return (
    <ComingSoon
      icon="heart"
      title="Following"
      phase="Phase 3"
      description="Follow creators to see when they go live and catch up on their latest broadcasts."
      planned={[
        'Follow and unfollow creators',
        'A feed of followed creators who are live now',
        'Their most recent broadcasts'
      ]}
    />
  );
}
