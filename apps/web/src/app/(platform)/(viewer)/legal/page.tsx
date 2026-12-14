'use client';

import Link from 'next/link';
import { LegalDoc, Mail, useLegal } from '@/components/legal/LegalDoc';

export default function LegalContactPage() {
  const l = useLegal();
  return (
    <LegalDoc
      title="Legal & contact"
      intro={
        <p>
          How to reach {l.operatorName}: for help, to report illegal content, for copyright notices
          and for requests from authorities.
        </p>
      }
      sections={[
        {
          id: 'contact',
          title: 'Points of contact',
          body: (
            <ul>
              <li>
                <b>Help and account questions:</b> <Mail to={l.contactEmail} />
              </li>
              <li>
                <b>Single point of contact for users and authorities</b> (EU Digital Services Act),
                legal notices and law-enforcement requests: <Mail to={l.legalEmail} />. We can be
                contacted in English.
              </li>
              <li>
                <b>Grievance Officer</b> (India, IT Rules 2021):{' '}
                {l.grievanceOfficer ?? 'to be appointed'}, <Mail to={l.grievanceEmail} />. We
                acknowledge complaints within 24 hours and aim to resolve them within 15 days.
              </li>
            </ul>
          )
        },
        {
          id: 'report',
          title: 'Report illegal content',
          body: (
            <>
              <p>
                Signed in? Use <b>Report</b> on the stream, chat message or channel: it reaches our
                team fastest. Otherwise email <Mail to={l.legalEmail} /> with:
              </p>
              <ul>
                <li>the link to the stream, replay or channel (and the time, for live content);</li>
                <li>why you believe it is illegal, and under which law if you know it;</li>
                <li>
                  your name and email (unless the report is about child sexual abuse material);
                </li>
                <li>a statement that the notice is accurate and made in good faith.</li>
              </ul>
              <p>We tell you what we decided and, if we act, the person affected is told why.</p>
            </>
          )
        },
        {
          id: 'urgent',
          title: 'Urgent: intimate images and child safety',
          body: (
            <p>
              For intimate images shared without consent (including AI-generated ones), or anything
              involving the sexual exploitation of a child, email <Mail to={l.legalEmail} /> with
              &ldquo;URGENT&rdquo; in the subject and the link. We prioritise these and aim to act
              within 24 hours. Child sexual abuse material is reported to the authorities.
            </p>
          )
        },
        {
          id: 'copyright',
          title: 'Copyright notices',
          body: (
            <>
              <p>
                Send to <Mail to={l.legalEmail} />:
              </p>
              <ul>
                <li>the work you own and the link to the infringing stream or replay;</li>
                <li>your contact details;</li>
                <li>a statement that you believe in good faith the use is not authorised;</li>
                <li>
                  a statement, under penalty of perjury, that the notice is accurate and you are
                  authorised to act;
                </li>
                <li>your physical or electronic signature.</li>
              </ul>
              <p>
                If your content was removed and you think that was a mistake, reply to our email
                with a counter-notice. Accounts that repeatedly infringe are suspended.
              </p>
            </>
          )
        },
        {
          id: 'authorities',
          title: 'Requests from authorities',
          body: (
            <p>
              Law-enforcement and government requests go to <Mail to={l.legalEmail} /> and must come
              from an official address with the legal basis. In emergencies involving a risk to
              life, say so in the subject.
            </p>
          )
        },
        {
          id: 'more',
          title: 'More',
          body: (
            <p>
              See the <Link href="/terms">Terms of Service</Link>,{' '}
              <Link href="/guidelines">Community Guidelines</Link> and{' '}
              <Link href="/privacy">Privacy Policy</Link>.
            </p>
          )
        }
      ]}
    />
  );
}
