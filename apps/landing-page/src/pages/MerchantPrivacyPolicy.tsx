import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Wordmark } from '../components/Brand';
import { Bullets, P, Section, Sub, useDocumentTitle } from '../components/Legal';
import { Footer } from '../sections/DownloadCta';

const EFFECTIVE_DATE = '8 December 2026';
const LAST_UPDATED = '8 December 2026';

const SECTIONS = [
  { id: 'introduction', title: '1. Introduction' },
  { id: 'who-uses', title: '2. Who This Policy Covers' },
  { id: 'information-we-collect', title: '3. Information We Collect' },
  { id: 'permissions', title: '4. Device Permissions' },
  { id: 'how-we-use', title: '5. How We Use Information' },
  { id: 'sharing', title: '6. Who We Share Information With' },
  { id: 'storage-security', title: '7. Storage and Security' },
  { id: 'retention', title: '8. Retention and Account Deletion' },
  { id: 'rights', title: '9. Your Rights and Choices' },
  { id: 'children', title: '10. Children' },
  { id: 'changes', title: '11. Changes to This Policy' },
  { id: 'contact', title: '12. Contact and Grievance Redressal' },
] as const;

const title = (id: (typeof SECTIONS)[number]['id']) => SECTIONS.find((s) => s.id === id)!.title;

const AT_A_GLANCE = [
  'The app is for merchant partners: businesses that refer guests to Lot More Wins outlets and earn commission on their bills.',
  'We collect your business and contact details, your UPI ID for payouts, and the bills of the guests you refer.',
  'The app uses no camera, location, microphone, contacts or photo access, and shows no advertising.',
  'We do not use third-party analytics or tracking tools in the app, and we do not sell personal information.',
  'You can delete your account in the app at any time (Profile → Delete account).',
];

const USES: [string, string][] = [
  ['Your account', 'To register you, verify your mobile number or email with a one-time code, sign you in and keep you signed in.'],
  ['Referrals and commission', 'To identify your QR code when an outlet scans it, record your referred guests’ bills, and credit your commission.'],
  ['Payouts', 'To pay your commission to your UPI ID and show your payout history.'],
  ['Programme administration', 'To approve new merchant partners, set rates, and correct mistakes in bills or wallets.'],
  ['Records and support', 'To show your wallet, referrals and payouts, and to answer your questions.'],
  ['Security', 'To protect accounts from misuse, for example by limiting repeated failed sign-in attempts.'],
  ['Legal duties', 'To keep accounting and tax records and to meet other legal requirements.'],
];

const CONTACT: [string, string][] = [
  ['Operating Legal Entity', '[Insert registered company or legal entity name]'],
  ['Address', '88, Candappa Mudaliyar Street, Pondicherry, Puducherry 605001'],
  ['Email', '[Insert official privacy or grievance email address]'],
  ['Phone', '[Insert official contact number]'],
  ['Grievance Officer', "[Insert designated officer's name or title, where applicable]"],
];

/** /merchant/privacy-policy: privacy policy of the Merchant Partner app (com.lotmorewins.merchant). */
export default function MerchantPrivacyPolicy() {
  useDocumentTitle('Merchant Partner App Privacy Policy | Lot More Wins');

  return (
    <div className="canvas-fill relative min-h-screen">
      <header className="relative mx-auto flex h-[4.5rem] max-w-stage items-center justify-between px-5 sm:px-8">
        <Link to="/" className="flex items-center gap-2 text-sm text-ivory-soft/80 transition-colors hover:text-gilt-bright">
          <ArrowLeft className="h-4 w-4" />
          Back to Lot More Wins
        </Link>
        <Wordmark label="Merchant Partner" />
      </header>

      <main className="relative mx-auto max-w-3xl px-5 pb-20 pt-8 sm:px-8">
        <p className="eyebrow">LotMore Wins Merchant Partner App</p>
        <h1 className="mt-3 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
          <span className="text-gilt-gradient">Privacy Policy</span>
        </h1>
        <dl className="mt-5 flex flex-wrap gap-x-8 gap-y-1 text-sm font-light text-ivory-muted">
          <div className="flex gap-2">
            <dt>Effective Date:</dt>
            <dd className="text-ivory-soft">{EFFECTIVE_DATE}</dd>
          </div>
          <div className="flex gap-2">
            <dt>Last Updated:</dt>
            <dd className="text-ivory-soft">{LAST_UPDATED}</dd>
          </div>
        </dl>

        <div className="panel mt-10 rounded-3xl p-6 sm:p-8">
          <p className="eyebrow">At a glance</p>
          <ul className="mt-4 space-y-2.5 text-sm font-light leading-relaxed text-ivory-soft/90">
            {AT_A_GLANCE.map((item) => (
              <li key={item} className="flex gap-3">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-gilt" />
                {item}
              </li>
            ))}
          </ul>
        </div>

        <nav aria-label="Contents" className="panel mt-6 rounded-3xl p-6 sm:p-8">
          <p className="eyebrow">Contents</p>
          <ol className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {SECTIONS.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`} className="text-ivory-soft/80 transition-colors hover:text-gilt-bright">
                  {section.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="mt-12 space-y-10 font-light leading-relaxed text-ivory-soft/90">
          <Section id="introduction" title={title('introduction')}>
            <P>
              This Privacy Policy explains how LotMore Wins (“we”, “our”, “us”) collects, uses, shares and protects information
              through the <span className="font-medium text-ivory">Lot More Wins Merchant</span> mobile application (the “App”,
              package com.lotmorewins.merchant) and the guest pages its links open on lotmorewins.com.
            </P>
            <P>
              The App is for merchant partners: businesses that refer guests to outlets in the LotMore Wins programme. A merchant
              partner shares their QR code or link; when the guest shows it at a participating outlet, the guest gets a discount and
              the merchant partner earns a commission, paid out to their UPI ID.
            </P>
            <P>
              The LotMore Wins Partner App and website are covered by our separate{' '}
              <Link to="/privacy-policy" className="text-gilt underline-offset-4 hover:text-gilt-bright hover:underline">
                Privacy Policy
              </Link>
              .
            </P>
          </Section>

          <Section id="who-uses" title={title('who-uses')}>
            <P>This Policy applies to:</P>
            <Bullets
              items={[
                'Merchant partners who register in the App, including partners whose accounts were moved over from the earlier HOPE Hub programme.',
                'Guests referred by a merchant partner, to the extent their details are recorded when their bill is made at an outlet.',
              ]}
            />
            <P>New merchant partner accounts are reviewed and approved by the LotMore Wins team before they can earn commission.</P>
          </Section>

          <Section id="information-we-collect" title={title('information-we-collect')}>
            <Sub title="3.1 Your account">
              <Bullets
                items={[
                  'Business name, contact person, business type, address, city and pincode.',
                  'Mobile number and, if you give it, email address.',
                  'Your UPI ID, used only to pay your commission.',
                  'Who referred you to the programme, if you tell us.',
                  'Your password, which we store only in a one-way encrypted (hashed) form that cannot be read back.',
                ]}
              />
            </Sub>
            <Sub title="3.2 Referrals, wallet and payouts">
              <Bullets
                items={[
                  'The bills of guests you refer: outlet, bill amount, guest discount, your commission, and the date and time.',
                  'Your referred guests’ names and mobile numbers, shown to you so you can see who you referred.',
                  'Your wallet entries (commission, payouts, corrections) and payout records, including the UPI transaction reference.',
                ]}
              />
            </Sub>
            <Sub title="3.3 One-time codes">
              <P>
                To register or reset your password we send a one-time code to your email address or, by WhatsApp, to your mobile
                number. Codes are stored only in hashed form and expire after a short time.
              </P>
            </Sub>
            <Sub title="3.4 Technical information">
              <Bullets
                items={[
                  'Server records of requests to our systems, such as IP address, time and errors, used for security and troubleshooting.',
                  'Records of failed sign-in attempts, used to block repeated guessing of passwords.',
                  'A sign-in key stored in the phone’s secure storage so you stay signed in. It is deleted when you sign out.',
                ]}
              />
              <P>The App does not use advertising identifiers, third-party analytics or tracking tools.</P>
            </Sub>
          </Section>

          <Section id="permissions" title={title('permissions')}>
            <P>
              The App does not ask for any special device permission. It does not access your camera, location, microphone,
              contacts, calls, SMS, photos or files. When you share your link, your phone’s own share sheet is used and you choose
              where it goes.
            </P>
          </Section>

          <Section id="how-we-use" title={title('how-we-use')}>
            <P>We use the information above only for these purposes:</P>
            <ol className="list-decimal space-y-1.5 pl-6 marker:text-gilt">
              {USES.map(([label, text]) => (
                <li key={label}>
                  <span className="font-medium text-ivory">{label}:</span> {text}
                </li>
              ))}
            </ol>
          </Section>

          <Section id="sharing" title={title('sharing')}>
            <P>We do not sell personal information. We share it only as follows:</P>
            <Bullets
              items={[
                'Guests who open your link see your business name and city, and the outlets where your discount applies. They never see your contact details, commission or wallet.',
                'Outlet staff see your business name, contact person, merchant code and city when they scan your QR code at billing.',
                'The LotMore Wins team: to approve accounts, run payouts, support you and correct records.',
                'Banks and UPI payment services, to send your payouts.',
                'Service providers who host our servers and database and deliver our email and WhatsApp messages. They may use the information only to provide these services to us.',
                'Authorities, auditors or legal advisers, when required by law or to protect our rights and users.',
              ]}
            />
            <P>
              Some of our service providers may store or process information on servers outside India. Where this happens it is done in
              line with applicable Indian law.
            </P>
          </Section>

          <Section id="storage-security" title={title('storage-security')}>
            <P>
              All information is sent between the App and our servers over encrypted connections (HTTPS). Passwords and one-time codes
              are stored only in hashed form, access to data is limited to people who need it, and every request is checked against the
              signed-in account, so one merchant partner cannot see another’s referrals or wallet.
            </P>
            <P>No system is completely secure. Keep your password private and do not share one-time codes with anyone.</P>
          </Section>

          <Section id="retention" title={title('retention')}>
            <P>
              We keep your account information while you take part in the programme. Bill, wallet and payout records are kept for as
              long as needed for accounting, tax, dispute resolution and fraud prevention, and as required by law.
            </P>
            <P>
              <span className="font-medium text-ivory">To delete your account</span>, open the App and go to Profile → Delete account,
              or contact us using the details in section 12. Your name, contact details, address, UPI ID and password are erased
              straight away and your QR code stops working. Bill, wallet and payout records are kept without your personal details for
              the period the law requires. If your wallet still holds money or a payout is being processed, it is paid out first.
            </P>
          </Section>

          <Section id="rights" title={title('rights')}>
            <P>Subject to applicable law, you may:</P>
            <Bullets
              items={[
                'Ask what information we hold about you.',
                'Correct your contact details and UPI ID yourself in the App, or ask us to correct anything else.',
                'Delete your account, as described above.',
                'Raise a grievance about how your information is handled.',
              ]}
            />
            <P>
              Guests whose details appear in a bill can contact us directly; requests are handled under our main{' '}
              <Link to="/privacy-policy" className="text-gilt underline-offset-4 hover:text-gilt-bright hover:underline">
                Privacy Policy
              </Link>
              .
            </P>
          </Section>

          <Section id="children" title={title('children')}>
            <P>The App is for businesses and is not meant for children. Accounts should be held only by adults acting for the business.</P>
          </Section>

          <Section id="changes" title={title('changes')}>
            <P>
              We may update this Policy when the App or the law changes. The new version will be published on this page with a new
              “Last Updated” date. Where required, we will tell merchant partners about important changes.
            </P>
          </Section>

          <Section id="contact" title={title('contact')}>
            <P>For privacy questions, account deletion requests or complaints, please contact:</P>
            <div className="panel rounded-3xl p-6 sm:p-8">
              <p className="eyebrow">Privacy and Grievance Contact</p>
              <p className="mt-2 text-lg font-semibold text-ivory">LotMore Wins</p>
              <dl className="mt-4 space-y-2 text-sm">
                {CONTACT.map(([label, value]) => (
                  <div key={label} className="sm:flex sm:gap-2">
                    <dt className="font-medium text-ivory">{label}:</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <P>
              Please include your business name, merchant code and registered mobile number. Never send your password or a one-time code. We will acknowledge and address
              grievances within the timelines required by applicable law.
            </P>
          </Section>

          <p className="border-t border-white/10 pt-8 text-center font-medium text-gilt-bright">
            LotMore Wins — More Connections. More Benefits. More Wins.
          </p>
        </div>
      </main>

      <Footer
        appName="Lot More Wins Merchant Partner App"
        privacyHref="/merchant/privacy-policy"
        otherApp={{ to: '/', label: 'Partner App' }}
      />
    </div>
  );
}
