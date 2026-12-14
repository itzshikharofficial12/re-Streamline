import Link from 'next/link';
import { Mail, type Legal } from '../legal';
import type { DocSection } from '../types';

export const reportsIntro = () => (
  <p>
    How to report something to StreamLine, what happens next, and how to contest a decision about
    your account or a channel ban.
  </p>
);

export const reportsSections = (l: Legal): DocSection[] => [
  {
    id: 'report',
    title: 'Reporting',
    body: (
      <>
        <p>
          Use <b>Report</b> on a stream, a chat message (⋯ menu) or a channel. Pick the closest
          reason and add details if they help. Reports are private: the person isn&apos;t told who
          reported them.
        </p>
        <p>
          Not signed in, or reporting on behalf of an organisation? Email <Mail to={l.legalEmail} />{' '}
          as described on <Link href="/docs/legal">Legal & contact</Link>.
        </p>
      </>
    )
  },
  {
    id: 'review',
    title: 'What happens to a report',
    body: (
      <ul>
        <li>
          Reports are reviewed by the StreamLine team, riskiest first: self-harm and violence are
          prioritised, and several reports about the same account move it up the queue.
        </li>
        <li>
          Depending on what we find we may remove a message, end a live stream, or suspend the
          account for a set time or until lifted. Some reports need no action.
        </li>
      </ul>
    )
  },
  {
    id: 'reasons',
    title: 'You are always told why',
    body: (
      <p>
        If we act on your account or stream, you get an email and a notification with the reason,
        how long it lasts and how to contest it. Creators who restrict you in their chat must also
        pick a reason, which you see in the chat and in your notifications.
      </p>
    )
  },
  {
    id: 'suspension',
    title: 'Appealing a suspension',
    body: (
      <ol>
        <li>Sign in as usual. You&apos;ll see the reason and when the suspension ends.</li>
        <li>
          Choose <b>Request a review</b> and explain what happened. You can do this once per
          suspension.
        </li>
        <li>
          The team reviews it and emails you the decision. If approved, your account is restored
          immediately.
        </li>
      </ol>
    )
  },
  {
    id: 'channel',
    title: 'Appealing a channel ban',
    body: (
      <p>
        Channel bans are the creator&apos;s decision. Open that channel&apos;s chat and choose{' '}
        <b>Request unban</b>. You&apos;ll be notified of their answer; after a denial you can ask
        again in 7 days. Timeouts end on their own.
      </p>
    )
  },
  {
    id: 'further',
    title: 'If you still disagree',
    body: (
      <p>
        Contact us at <Mail to={l.legalEmail} />. In the EU you can also use a certified
        out-of-court dispute settlement body. See the <Link href="/docs/terms#appeals">Terms</Link>.
      </p>
    )
  }
];
