'use client';

import Link from 'next/link';
import { LegalDoc, Mail, useLegal } from '@/components/legal/LegalDoc';

export default function PrivacyPage() {
  const l = useLegal();
  return (
    <LegalDoc
      title="Privacy Policy"
      intro={
        <p>
          This explains what personal data StreamLine collects, why, how long we keep it, and your
          rights. {l.operatorName} is responsible for this data (the &ldquo;controller&rdquo;).
          Questions: <Mail to={l.contactEmail} />.
        </p>
      }
      sections={[
        {
          id: 'collect',
          title: 'What we collect',
          body: (
            <ul>
              <li>
                <b>Account:</b> email address, username, display name, password (stored only as an
                Argon2 hash), avatar and bio.
              </li>
              <li>
                <b>What you create:</b> streams (titles, descriptions, thumbnails), replays, chat
                messages, follows, reports you file.
              </li>
              <li>
                <b>Technical:</b> sign-in sessions (with the time they were last used), and
                short-lived identifiers used to count live viewers. We use only the cookies needed
                to keep you signed in; your theme choice is stored in your browser.
              </li>
              <li>
                <b>Safety records:</b> reports about you, moderation actions by StreamLine staff or
                by creators in their chats (including private notes their moderators keep), and
                appeals.
              </li>
            </ul>
          )
        },
        {
          id: 'why',
          title: 'Why we use it',
          body: (
            <ul>
              <li>
                To run StreamLine: accounts, live video, replays, chat, notifications (performing
                our contract with you).
              </li>
              <li>
                To keep the community safe and enforce our rules (our legitimate interest, and legal
                obligations).
              </li>
              <li>To comply with the law, for example answering valid legal requests.</li>
              <li>
                To send account emails such as verification, password resets and notices about
                actions on your account.
              </li>
            </ul>
          )
        },
        {
          id: 'share',
          title: 'Who we share it with',
          body: (
            <p>
              Public things are public: your username, profile, streams, replays and chat messages
              can be seen by others. We use service providers to host data and send email, under
              contracts that limit how they use it. We disclose data to authorities only when the
              law requires it or to protect someone from serious harm. We don&apos;t sell personal
              data.
            </p>
          )
        },
        {
          id: 'retention',
          title: 'How long we keep it',
          body: (
            <ul>
              <li>
                Account data: until you delete your account. Deleting your account removes your
                profile, streams, replays, messages and moderation records tied to it.
              </li>
              <li>Replays: until the creator deletes them (or deletes their account).</li>
              <li>
                Safety records may be kept longer where the law requires it, or to handle an open
                appeal or legal claim.
              </li>
            </ul>
          )
        },
        {
          id: 'rights',
          title: 'Your rights',
          body: (
            <p>
              Depending on where you live you can ask to access, correct, delete or export your
              data, and object to or restrict some uses. You can edit your profile and delete your
              account in <Link href="/settings">Settings</Link>; for anything else write to{' '}
              <Mail to={l.contactEmail} />. You can also complain to your data protection authority.
            </p>
          )
        },
        {
          id: 'children',
          title: 'Children',
          body: (
            <p>
              StreamLine is not for children under {l.minimumAge}. If you believe a child under that
              age has an account, tell us and we will remove it.
            </p>
          )
        },
        {
          id: 'security',
          title: 'Security',
          body: (
            <p>
              Passwords are hashed with Argon2, sessions use secure HTTP-only cookies, and live
              video links are signed and expire. No system is perfectly secure; tell us at{' '}
              <Mail to={l.legalEmail} /> if you find a vulnerability.
            </p>
          )
        },
        {
          id: 'changes',
          title: 'Changes',
          body: <p>We&apos;ll announce important changes in the app before they take effect.</p>
        }
      ]}
    />
  );
}
