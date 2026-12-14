'use client';

import Link from 'next/link';
import { LegalDoc, Mail, useLegal } from '@/components/legal/LegalDoc';

export default function TermsPage() {
  const l = useLegal();
  return (
    <LegalDoc
      title="Terms of Service"
      intro={
        <p>
          These terms are the agreement between you and {l.operatorName} (&ldquo;StreamLine&rdquo;,
          &ldquo;we&rdquo;) for using StreamLine: watching, chatting, streaming and everything else
          on the service. By creating an account or using StreamLine you agree to them, to our{' '}
          <Link href="/guidelines">Community Guidelines</Link>, and to how we handle data in our{' '}
          <Link href="/privacy">Privacy Policy</Link>.
        </p>
      }
      sections={[
        {
          id: 'eligibility',
          title: '1. Who can use StreamLine',
          body: (
            <ul>
              <li>
                You must be at least <b>{l.minimumAge}</b> years old, or older if the law where you
                live requires it. If you are under 18, you confirm a parent or guardian agrees to
                these terms.
              </li>
              <li>
                You can&apos;t use StreamLine if we previously suspended you indefinitely, or if the
                law forbids it.
              </li>
              <li>
                One person per account. Keep your password secret; you are responsible for activity
                on your account.
              </li>
            </ul>
          )
        },
        {
          id: 'content',
          title: '2. Your content',
          body: (
            <>
              <p>
                You keep ownership of what you create: streams, replays, thumbnails, chat messages
                and profile details. You give StreamLine a worldwide, non-exclusive, royalty-free
                licence to host, store, transcode into different qualities, record, display and
                distribute that content so we can run the service, including replays you choose to
                keep. The licence ends when you delete the content or your account, except for
                copies kept briefly in backups or where the law requires us to keep them.
              </p>
              <p>
                You confirm you have the rights to everything you broadcast, including music, games,
                video and other people who appear on stream. Label mature content as 18+ and
                disclose paid promotion using the stream settings.
              </p>
            </>
          )
        },
        {
          id: 'rules',
          title: '3. Rules',
          body: (
            <p>
              Follow the <Link href="/guidelines">Community Guidelines</Link> and the law.
              Don&apos;t break or overload the service, scrape it at scale, get around restrictions
              (including by creating new accounts after a suspension), or access other people&apos;s
              accounts. Creators set extra rules for their own chats and can moderate them.
            </p>
          )
        },
        {
          id: 'moderation',
          title: '4. How we moderate',
          body: (
            <>
              <p>
                We act on content and accounts that break these terms or the law. We learn about
                problems from user reports, legal notices and our own review.
              </p>
              <ul>
                <li>
                  <b>People decide.</b> StreamLine staff review reports. Creators can turn on
                  AutoMod in their own chat: it uses word lists and patterns to <i>hold</i> messages
                  for the creator&apos;s moderators to review. It never suspends anyone by itself.
                </li>
                <li>
                  <b>What we can do:</b> remove content or chat messages, end a live stream, limit
                  features, or suspend an account for a set time (for example 24 hours to 30 days)
                  or until lifted. We choose the lightest action that fixes the problem, except for
                  severe harm such as child sexual exploitation or credible threats, which lead to
                  immediate suspension and, where required, a report to the authorities.
                </li>
                <li>
                  <b>Creators moderate their own chats:</b> they and their moderators can warn, time
                  out or ban people from that channel&apos;s chat. Those decisions are theirs, not
                  StreamLine&apos;s.
                </li>
              </ul>
            </>
          )
        },
        {
          id: 'appeals',
          title: '5. We tell you why, and you can ask for a review',
          body: (
            <ul>
              <li>
                When we suspend your account or end your stream, we email and notify you with the
                reason, the rule involved, how long it lasts, and how to contest it.
              </li>
              <li>
                Suspended accounts can request a review from the sign-in page, once per suspension.
                A person who did not make the original decision reviews it where possible, and you
                receive the outcome by email.
              </li>
              <li>
                Channel chat bans are reviewed by the creator: use &ldquo;Request unban&rdquo; in
                that channel&apos;s chat.
              </li>
              <li>
                If you are in the EU you may also use a certified out-of-court dispute settlement
                body, or go to court. Nothing here limits rights you have under the law.
              </li>
            </ul>
          )
        },
        {
          id: 'reporting',
          title: '6. Reporting illegal content and copyright',
          body: (
            <p>
              Use <b>Report</b> on any stream, chat message or channel. You can also send a notice
              without an account to <Mail to={l.legalEmail} />, as described on our{' '}
              <Link href="/legal">Legal & contact</Link> page. We remove content that infringes
              copyright when we receive a valid notice, and suspend repeat infringers.
            </p>
          )
        },
        {
          id: 'service',
          title: '7. The service',
          body: (
            <p>
              Live video depends on networks we don&apos;t control. We work to keep StreamLine
              available but can&apos;t promise it will always be uninterrupted. We may change or
              stop features, and may pause parts of the service for maintenance (we show a banner
              when we do). Replays are kept while the creator keeps them, but please keep your own
              copies of anything important.
            </p>
          )
        },
        {
          id: 'ending',
          title: '8. Ending your account',
          body: (
            <p>
              You can delete your account at any time in Settings. We may suspend or end accounts as
              described in section 4. Sections that by their nature should survive (such as licences
              for content already shared and limits of liability) continue after your account ends.
            </p>
          )
        },
        {
          id: 'liability',
          title: '9. Disclaimers and liability',
          body: (
            <p>
              StreamLine is provided &ldquo;as is&rdquo;. To the extent the law allows, we are not
              liable for indirect or consequential losses, or for content posted by other users.
              Some countries do not allow these limits; where that is the case they apply only as
              far as the law permits, and your statutory rights as a consumer are not affected.
            </p>
          )
        },
        {
          id: 'changes',
          title: '10. Changes',
          body: (
            <p>
              If we make important changes we will tell you in advance through a banner or email.
              Continuing to use StreamLine after a change means you accept the updated terms.
            </p>
          )
        },
        {
          id: 'contact',
          title: '11. Contact',
          body: (
            <p>
              {l.operatorName}. Support: <Mail to={l.contactEmail} />. Legal notices:{' '}
              <Mail to={l.legalEmail} />.
            </p>
          )
        }
      ]}
    />
  );
}
