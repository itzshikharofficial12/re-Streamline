import Link from 'next/link';
import type { Legal } from '../legal';
import type { DocSection } from '../types';

export const gettingStartedIntro = (l: Legal) => (
  <p>
    StreamLine is a live video platform: watch creators live, chat with them, catch up on replays,
    and go live yourself straight from your browser. This guide covers the basics in five minutes.
    You need to be {l.minimumAge} or older to create an account.
  </p>
);

export const gettingStartedSections = (l: Legal): DocSection[] => [
  {
    id: 'account',
    title: 'Create your account',
    body: (
      <>
        <ol>
          <li>
            Choose <b>Sign up</b>, enter your name, email and a password of at least 8 characters.
          </li>
          <li>
            Confirm you are {l.minimumAge} or older and agree to the{' '}
            <Link href="/docs/terms">Terms</Link> and{' '}
            <Link href="/docs/guidelines">Community Guidelines</Link>.
          </li>
          <li>
            Open the link in the verification email. Some channels only let verified accounts chat.
          </li>
        </ol>
        <p>
          Change your display name, avatar, bio and password in <b>Settings</b>. You can also sign
          out of all devices or delete your account there.
        </p>
      </>
    )
  },
  {
    id: 'watch',
    title: 'Find something to watch',
    body: (
      <ul>
        <li>
          <b>Home</b> shows who is live now, the latest replays and categories.
        </li>
        <li>
          <b>Explore</b> lets you browse every live stream and replay by category, or search.
        </li>
        <li>
          <b>Following</b> collects the channels you follow: who is live, their recent replays and
          suggestions.
        </li>
        <li>
          Video adapts to your connection automatically. Use the quality menu in the player to pick
          one yourself.
        </li>
      </ul>
    )
  },
  {
    id: 'rewind',
    title: 'Rewind a live stream',
    body: (
      <p>
        Missed something? Drag the bar above the player controls to go back up to 20 minutes. The
        time behind live shows next to it. Press <b>LIVE</b> to jump back to the live moment: its
        dot is red when you&apos;re live and grey when you&apos;re behind.
      </p>
    )
  },
  {
    id: 'replays',
    title: 'Watching replays',
    body: (
      <ul>
        <li>
          <b>Chat replay</b> plays the original live chat alongside the video. Click a timestamp to
          jump to that moment.
        </li>
        <li>
          StreamLine remembers where you stopped and <b>resumes</b> there next time. Your sidebar
          shows what you watched recently.
        </li>
        <li>
          <b>Share</b> can start the link at the current time (it adds <code>?t=</code> to the
          link).
        </li>
        <li>
          <b>Like</b> replays you enjoyed, switch to <b>Theater</b> for a bigger player, and turn{' '}
          <b>Autoplay</b> on or off in <i>Up next</i>.
        </li>
        <li>
          Keyboard: Space or K to play/pause, ← → (or J/L) to seek, 0–9 to jump, M to mute, F for
          fullscreen.
        </li>
      </ul>
    )
  },
  {
    id: 'follow',
    title: 'Follow channels and get notified',
    body: (
      <p>
        Press <b>Follow</b> on a stream or channel page. When that creator goes live you get a
        notification (the bell in the top bar). Creators can also schedule streams; upcoming ones
        appear on their channel with a countdown.
      </p>
    )
  },
  {
    id: 'chat',
    title: 'Chat',
    body: (
      <>
        <p>
          Sign in to chat on any live stream. Some channels set rules: you may need to agree to the
          chat rules, wait between messages (slow mode), follow for a while first, or have a
          verified email. The <b>ⓘ</b> button in the chat shows the rules in place.
        </p>
        <p>
          Use <b>⋯ → Report message</b> on anything that breaks the rules. See{' '}
          <Link href="/docs/reports-and-appeals">Reports & appeals</Link>.
        </p>
      </>
    )
  },
  {
    id: 'mature',
    title: '18+ streams and paid promotion',
    body: (
      <p>
        Creators mark mature streams as <b>18+</b>; you&apos;ll be asked to confirm your age before
        it plays. Streams that include sponsored content show <b>Includes paid promotion</b>.
      </p>
    )
  },
  {
    id: 'next',
    title: 'Next steps',
    body: (
      <ul>
        <li>
          Want to stream? Read <Link href="/docs/going-live">Going live</Link>.
        </li>
        <li>
          Running a community? Read <Link href="/docs/moderating-chat">Moderating your chat</Link>.
        </li>
      </ul>
    )
  }
];
