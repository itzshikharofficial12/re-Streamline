'use client';

import Link from 'next/link';
import { LegalDoc, useLegal } from '@/components/legal/LegalDoc';

export default function GuidelinesPage() {
  const l = useLegal();
  return (
    <LegalDoc
      title="Community Guidelines"
      intro={
        <p>
          StreamLine is for creators and their communities. These rules apply to streams, replays,
          titles, thumbnails, profiles and chat. Creators can add stricter rules for their own
          chats. Breaking them can lead to the actions described at the end of this page.
        </p>
      }
      sections={[
        {
          id: 'respect',
          title: 'Respect people',
          body: (
            <ul>
              <li>
                No harassment, bullying, or encouraging others to target someone (including raids
                meant to harass).
              </li>
              <li>
                No hate: attacking or demeaning people based on race, ethnicity, nationality, caste,
                religion, sex, gender identity, sexual orientation, disability, age or serious
                illness.
              </li>
              <li>
                No sharing someone&apos;s private information (address, phone, documents) without
                consent.
              </li>
              <li>Don&apos;t impersonate other people, creators, brands or StreamLine staff.</li>
            </ul>
          )
        },
        {
          id: 'safety',
          title: 'Keep people safe',
          body: (
            <ul>
              <li>No threats, incitement to violence, or glorifying violent attacks.</li>
              <li>
                No promoting or encouraging suicide, self-harm or eating disorders. Talking about
                mental health and recovery is welcome. If you or someone else is in danger, contact
                local emergency services.
              </li>
              <li>
                No dangerous stunts or challenges that risk serious injury, especially on live
                streams.
              </li>
            </ul>
          )
        },
        {
          id: 'children',
          title: 'Protect children',
          body: (
            <p>
              Zero tolerance for any content that sexualises minors or puts children at risk. We
              remove it immediately, suspend the account indefinitely and report it to the relevant
              authorities (for example NCMEC in the US). Accounts must meet the minimum age of{' '}
              {l.minimumAge}.
            </p>
          )
        },
        {
          id: 'sexual',
          title: 'Sexual content',
          body: (
            <p>
              No nudity, pornography or sexually explicit acts, and no sharing intimate images of
              anyone without their consent (report these to us urgently, see{' '}
              <Link href="/legal">Legal & contact</Link>). Mature themes that are allowed, such as
              horror games or frank discussions, must be marked <b>18+</b> in the stream settings.
            </p>
          )
        },
        {
          id: 'illegal',
          title: 'Illegal and regulated activity',
          body: (
            <p>
              No selling or promoting illegal goods or services, weapons, drugs, or unlicensed
              gambling, and nothing else that breaks the law where you or your viewers are.
            </p>
          )
        },
        {
          id: 'spam',
          title: 'Spam, scams and fake engagement',
          body: (
            <ul>
              <li>No scams, phishing, malware links or misleading giveaways.</li>
              <li>
                No buying, selling or faking views, followers or chat activity (view-botting).
              </li>
              <li>No repetitive or unsolicited promotion in other people&apos;s chats.</li>
              <li>
                Disclose paid promotion with the stream&apos;s &ldquo;Includes paid promotion&rdquo;
                setting.
              </li>
            </ul>
          )
        },
        {
          id: 'ip',
          title: 'Other people’s work',
          body: (
            <p>
              Only stream content you have the rights to use. Rights holders can send us a notice
              (see <Link href="/legal">Legal & contact</Link>); repeat infringement leads to
              suspension.
            </p>
          )
        },
        {
          id: 'integrity',
          title: 'Harmful misinformation',
          body: (
            <p>
              No false information that can cause real-world harm, such as dangerous medical claims
              or lies about how to vote.
            </p>
          )
        },
        {
          id: 'enforcement',
          title: 'What happens if you break the rules',
          body: (
            <>
              <ul>
                <li>
                  <b>In a creator&apos;s chat:</b> the creator and their moderators can delete
                  messages, warn, time out or ban you from that chat. AutoMod may hold messages for
                  them to review.
                </li>
                <li>
                  <b>On StreamLine:</b> we may remove content, end a live stream, or suspend your
                  account for a set time or until lifted. Severe harm leads to immediate suspension.
                </li>
                <li>
                  <b>You are always told why</b>, and you can ask for a review. See{' '}
                  <Link href="/terms#appeals">Terms, section 5</Link>.
                </li>
              </ul>
              <p>
                See something that breaks these rules? Use <b>Report</b> on the stream, message or
                channel.
              </p>
            </>
          )
        }
      ]}
    />
  );
}
