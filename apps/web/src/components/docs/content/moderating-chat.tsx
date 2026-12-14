import Link from 'next/link';
import type { Legal } from '../legal';
import type { DocSection } from '../types';

export const moderatingChatIntro = () => (
  <p>
    You decide the rules of your own chat. Creator Studio → <b>Moderation</b> has everything:
    filters, people, a review queue, unban requests and a full activity log. Your moderators can use
    it for your channel too.
  </p>
);

export const moderatingChatSections = (_l: Legal): DocSection[] => [
  {
    id: 'live',
    title: 'Moderating during a stream',
    body: (
      <ul>
        <li>
          Hover a message and open <b>⋯</b> to delete it, <b>warn</b>, <b>time out</b> or <b>ban</b>{' '}
          the person. Warnings, timeouts and bans need a reason; the person is told it.
        </li>
        <li>
          A <b>First message</b> tag highlights people chatting in your channel for the first time.
        </li>
        <li>
          <b>Held for review</b> at the top of the chat shows messages AutoMod held: ✓ allows, ✗
          removes.
        </li>
      </ul>
    )
  },
  {
    id: 'filters',
    title: 'Filters and rules',
    body: (
      <ul>
        <li>
          <b>AutoMod</b> (Off, Low, Medium, High) holds risky messages instead of posting them. Low
          catches hate, threats and self-harm encouragement; High also catches profanity and spam.
          It understands look-alike spellings.
        </li>
        <li>
          <b>Blocked terms</b>: words or phrases that are never posted (use <code>*</code> as a
          wildcard). <b>Allowed terms</b>: words AutoMod should leave alone.
        </li>
        <li>
          <b>Who can chat</b>: followers only (with a minimum follow time), minimum account age,
          verified email.
        </li>
        <li>
          <b>Pace</b>: slow mode, unique chat (no repeats), chat delay so moderators see messages
          first.
        </li>
        <li>
          <b>Chat rules</b>: viewers must agree to them before their first message.
        </li>
      </ul>
    )
  },
  {
    id: 'shield',
    title: 'Shield Mode for raids',
    body: (
      <p>
        One switch on the Moderation overview applies strict settings at once: slow mode, followers
        of 10+ minutes only, accounts older than a week with a verified email, unique chat, no links
        and AutoMod on High. Turning it off restores your previous settings. Your moderators can
        turn it on too.
      </p>
    )
  },
  {
    id: 'people',
    title: 'Moderators and VIPs',
    body: (
      <ul>
        <li>
          <b>Moderators</b> can delete messages, warn, time out and ban viewers, review held
          messages and answer unban requests. Only you can change settings and your team.
        </li>
        <li>
          <b>VIPs</b> are trusted chatters: they skip slow mode, filters and requirements, but
          can&apos;t moderate.
        </li>
        <li>
          Open any viewer&apos;s <b>user card</b> to see account age, follow date, recent messages,
          past actions and private moderator notes.
        </li>
      </ul>
    )
  },
  {
    id: 'appeals',
    title: 'Unban requests and the activity log',
    body: (
      <p>
        Banned viewers can send one unban request from your chat; answer it in <b>Unban requests</b>
        . After a denial they can ask again in 7 days. The <b>Activity log</b> records every action,
        who took it and why.
      </p>
    )
  },
  {
    id: 'platform',
    title: 'When to involve StreamLine',
    body: (
      <p>
        Your tools only control your chat. For threats, child-safety issues or anything illegal, use{' '}
        <b>Report</b> so the StreamLine team can act on the account. See{' '}
        <Link href="/docs/reports-and-appeals">Reports & appeals</Link>.
      </p>
    )
  }
];
