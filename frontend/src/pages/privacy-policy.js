import Link from 'next/link';
import Head from 'next/head';

const LAST_UPDATED = 'December 13, 2026';

function Section({ id, title, children }) {
  return (
    <section id={id} className="scroll-mt-24">
      <h2 className="font-display text-xl font-semibold text-ink-900">{title}</h2>
      <div className="mt-3 flex flex-col gap-3 text-sm leading-relaxed text-gray-600">{children}</div>
    </section>
  );
}

export default function PrivacyPolicyPage() {
  return (
    <>
      <Head>
        <title>Privacy Policy — AI Marketing Team</title>
        <meta name="description" content="Privacy Policy for the AI Marketing Team platform." />
      </Head>

      <div className="min-h-screen bg-gray-50">
        <header className="border-b border-gray-200 bg-white">
          <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary-500 font-display text-base font-bold text-white">
              A
            </div>
            <span className="font-display text-base font-semibold text-ink-900">AI Marketing Team</span>
          </div>
        </header>

        <main className="mx-auto max-w-3xl px-4 py-10">
          <h1 className="font-display text-3xl font-bold text-ink-900">Privacy Policy</h1>
          <p className="mt-2 text-sm text-gray-500">Last updated: {LAST_UPDATED}</p>

          <p className="mt-6 text-sm leading-relaxed text-gray-600">
            AI Marketing Team (&ldquo;we,&rdquo; &ldquo;us,&rdquo; or &ldquo;our&rdquo;) provides an AI-powered marketing
            platform that helps businesses plan, generate, and manage advertising and social media content, including
            content and campaigns run through third-party platforms such as Meta (Facebook and Instagram) and Google
            Ads. This Privacy Policy explains what information we collect, how we use it, who we share it with, and
            the choices you have.
          </p>
          <p className="mt-3 text-sm leading-relaxed text-gray-600">
            By creating an account or otherwise using our platform (the &ldquo;Service&rdquo;), you agree to the
            collection and use of information as described in this policy.
          </p>

          <nav className="mt-8 rounded-xl border border-gray-200 bg-white p-5">
            <p className="text-xs font-medium uppercase tracking-wide text-gray-400">On this page</p>
            <ul className="mt-3 grid gap-1.5 text-sm text-primary-600 sm:grid-cols-2">
              {[
                ['information-we-collect', 'Information we collect'],
                ['connected-platforms', 'Connected platforms (Meta, Google)'],
                ['store-reporting', 'Online store purchase reporting'],
                ['how-we-use-information', 'How we use information'],
                ['ai-processing', 'AI-generated content'],
                ['sharing', 'How we share information'],
                ['data-retention', 'Data retention'],
                ['security', 'Security'],
                ['your-rights', 'Your rights and choices'],
                ['cookies', 'Cookies and similar technologies'],
                ['childrens-privacy', "Children's privacy"],
                ['international', 'International data transfers'],
                ['changes', 'Changes to this policy'],
                ['contact', 'Contact us'],
              ].map(([id, label]) => (
                <li key={id}>
                  <a href={`#${id}`} className="hover:underline">
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <div className="mt-10 flex flex-col gap-10">
            <Section id="information-we-collect" title="1. Information we collect">
              <p>We collect the following categories of information:</p>
              <p>
                <strong className="text-ink-900">Account information.</strong> When you create an account, we collect
                your name, email address, and password (stored in encrypted/hashed form — we never store your
                password in plain text).
              </p>
              <p>
                <strong className="text-ink-900">Business and organization information.</strong> To generate relevant
                content and campaigns, we collect information you provide about your business, such as your website,
                industry, country, business description, target market, and products or services.
              </p>
              <p>
                <strong className="text-ink-900">Content you create or upload.</strong> This includes product
                information, images, brand assets, campaign goals, and any text or media you upload or generate
                through the Service.
              </p>
              <p>
                <strong className="text-ink-900">Connected account information.</strong> If you connect a third-party
                account (such as a Meta Ad Account, Facebook Page, Instagram account, or Google Ads account), we
                receive information from that platform as described in{' '}
                <a href="#connected-platforms" className="text-primary-600 hover:underline">
                  Section 2
                </a>
                .
              </p>
              <p>
                <strong className="text-ink-900">Campaign and performance data.</strong> Once you run a campaign
                through the Service, we collect performance data returned by the connected ad platform — for example,
                spend, impressions, clicks, conversions, and similar metrics — so we can display reporting and
                generate recommendations.
              </p>
              <p>
                <strong className="text-ink-900">Usage information.</strong> We automatically collect certain
                technical information when you use the Service, such as log data, device and browser information,
                and general usage patterns, to help us maintain and improve the Service.
              </p>
            </Section>

            <Section id="connected-platforms" title="2. Connected platforms (Meta and Google)">
              <p>
                Our Service integrates with Meta&rsquo;s Marketing API and Google Ads API so that you can create and
                manage real advertising campaigns directly from our platform. When you choose to connect a Meta or
                Google account:
              </p>
              <ul className="ml-5 list-disc">
                <li>
                  You authorize us, through the platform&rsquo;s own login and permission screen, to access specific
                  data and take specific actions on your behalf — for example, reading your connected ad accounts and
                  Pages, and creating campaigns, ad sets, and ads that you review and approve within our Service.
                </li>
                <li>
                  We receive and store an access token that lets our Service act on your behalf. Access tokens are
                  encrypted at rest and are never displayed in full within the Service or shared with any party other
                  than the platform that issued them.
                </li>
                <li>
                  We only request the specific permissions needed to provide the features you use (for example,
                  managing ads, reading Page or ad account information). We do not access Facebook, Instagram, or
                  Google data unrelated to the advertising features you use in our Service.
                </li>
                <li>
                  You can disconnect a connected account at any time from within the Service, which revokes our
                  ability to access that platform on your behalf going forward. You can also revoke access directly
                  from your Meta or Google account settings at any time.
                </li>
              </ul>
              <p>
                Our use of information received from Meta Platforms, Inc. is subject to the{' '}
                <a
                  href="https://developers.facebook.com/devpolicy/"
                  target="_blank"
                  rel="noreferrer"
                  className="text-primary-600 hover:underline"
                >
                  Meta Platform Terms
                </a>{' '}
                and{' '}
                <a
                  href="https://www.facebook.com/about/privacy/"
                  target="_blank"
                  rel="noreferrer"
                  className="text-primary-600 hover:underline"
                >
                  Meta&rsquo;s Data Policy
                </a>
                , in addition to this Privacy Policy.
              </p>
            </Section>

            <Section id="store-reporting" title="2a. Online store purchase reporting (Shopify)">
              <p>
                If a business connects its online store (for example a Shopify store), we receive its orders so the
                business can report real purchases to Meta and Google Ads. We act on the business&rsquo;s instructions: the
                business (the workspace owner) decides whether to turn reporting on, separately for Meta and for Google,
                and confirms when it does. Nothing is sent to either platform until it does, and it can switch either off
                at any time.
              </p>
              <p>When reporting to Meta is on, for each order we send Meta:</p>
              <ul className="list-disc pl-5">
                <li>the shopper&rsquo;s email, phone, name, city, state, postcode, country and the store&rsquo;s customer id, each hashed (scrambled);</li>
                <li>the shopper&rsquo;s IP address and browser details (user agent), unhashed;</li>
                <li>Meta&rsquo;s ad-click id, when the shopper came from a Meta ad;</li>
                <li>the order total and currency, each product&rsquo;s id, quantity and price, the order number and time, and the page address of the order.</li>
              </ul>
              <p>When reporting to Google Ads is on, for each order that came from a Google ad click we send Google:</p>
              <ul className="list-disc pl-5">
                <li>Google&rsquo;s ad-click id (gclid, gbraid or wbraid);</li>
                <li>the order total and currency, the order number and the time of the order;</li>
                <li>the shopper&rsquo;s email and phone, hashed.</li>
              </ul>
              <p>
                Hashing is not anonymization: Meta and Google can match a hash to their own users, so we treat all of
                this as personal data. We use it only to report purchases for conversion measurement and ad
                optimization, and for nothing else.
              </p>
              <p>
                We erase a shopper&rsquo;s personal details from our systems 30 days after the order is reported, at
                once if reporting is switched off, and when a shopper asks (through Shopify) for their data to be erased.
                The order number, total and date remain so the business&rsquo;s order list still adds up. Data already sent
                to Meta or Google is held by them under their own policies (
                <a href="https://www.facebook.com/privacy/policy/" target="_blank" rel="noopener noreferrer" className="text-primary-600 hover:underline">Meta</a>
                ,{' '}
                <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer" className="text-primary-600 hover:underline">Google</a>
                ) and we cannot recall it.
              </p>
              <p>
                The business is responsible for having a lawful basis, and any consent the law or the store platform
                requires, to share its shoppers&rsquo; information with Meta and Google, and for telling its shoppers.
                Shoppers who want to see or erase their data should ask the store, or Shopify, which passes the request to us.
              </p>
            </Section>

            <Section id="how-we-use-information" title="3. How we use information">
              <p>We use the information we collect to:</p>
              <ul className="ml-5 list-disc">
                <li>Provide, operate, and maintain the Service, including generating campaign drafts, creative assets, and recommendations;</li>
                <li>Create and manage advertising campaigns on connected platforms at your direction;</li>
                <li>Display performance reporting and analytics back to you;</li>
                <li>Communicate with you about your account, updates, or support requests;</li>
                <li>Detect, investigate, and prevent fraud, abuse, or security incidents; and</li>
                <li>Comply with legal obligations.</li>
              </ul>
            </Section>

            <Section id="ai-processing" title="4. AI-generated content">
              <p>
                Certain features of the Service use third-party AI providers to generate text, images, or campaign
                recommendations based on the business information and instructions you provide. Content you submit
                for this purpose (such as a product description or a campaign goal) is sent to our AI providers
                solely to generate the requested output, and is handled under those providers&rsquo; own data
                processing terms. We do not permit our AI providers to use your data to train models for their own,
                unrelated purposes.
              </p>
            </Section>

            <Section id="sharing" title="5. How we share information">
              <p>We do not sell your personal information. We share information only in the following circumstances:</p>
              <ul className="ml-5 list-disc">
                <li>
                  <strong className="text-ink-900">Connected platforms.</strong> With Meta and Google, strictly to
                  carry out the actions you request (e.g., creating a campaign you approved).
                </li>
                <li>
                  <strong className="text-ink-900">Service providers.</strong> With vendors who help us operate the
                  Service, such as cloud hosting, media storage, and AI content generation providers, under
                  contractual obligations to protect your data.
                </li>
                <li>
                  <strong className="text-ink-900">Legal requirements.</strong> If required to do so by law, or in
                  response to valid legal requests.
                </li>
                <li>
                  <strong className="text-ink-900">Business transfers.</strong> In connection with a merger,
                  acquisition, or sale of assets, subject to the same privacy commitments described here.
                </li>
              </ul>
            </Section>

            <Section id="data-retention" title="6. Data retention">
              <p>
                We retain your information for as long as your account is active or as needed to provide the
                Service. If you delete your account, we delete or anonymize your personal information within a
                reasonable period, except where we are required to retain it for legal, tax, or security purposes.
                Disconnecting a Meta or Google account immediately stops our ability to access that platform, and we
                delete the associated access token.
              </p>
            </Section>

            <Section id="security" title="7. Security">
              <p>
                We use industry-standard measures to protect your information, including encryption of stored access
                tokens and passwords, role-based access controls, and secure network transport (HTTPS/TLS) for data
                in transit. No method of transmission or storage is 100% secure, so while we work to protect your
                information, we cannot guarantee absolute security.
              </p>
            </Section>

            <Section id="your-rights" title="8. Your rights and choices">
              <p>Depending on where you live, you may have the right to:</p>
              <ul className="ml-5 list-disc">
                <li>Access, correct, or delete the personal information we hold about you;</li>
                <li>Object to or restrict certain processing of your information;</li>
                <li>Request a copy of your information in a portable format; and</li>
                <li>Withdraw consent where processing is based on consent (for example, by disconnecting a linked account).</li>
              </ul>
              <p>
                To exercise any of these rights, contact us using the details in{' '}
                <a href="#contact" className="text-primary-600 hover:underline">
                  Section 13
                </a>
                . You can also manage or delete connected platform data directly from within the Service under
                Settings.
              </p>
            </Section>

            <Section id="cookies" title="9. Cookies and similar technologies">
              <p>
                We use essential cookies and similar technologies (such as local storage) to keep you signed in and
                remember your session. We do not use these technologies for third-party advertising or cross-site
                tracking of visitors to our own website.
              </p>
            </Section>

            <Section id="childrens-privacy" title="10. Children's privacy">
              <p>
                The Service is intended for business use by adults and is not directed to children. We do not
                knowingly collect personal information from anyone under the age of 16. If you believe a child has
                provided us with personal information, please contact us so we can delete it.
              </p>
            </Section>

            <Section id="international" title="11. International data transfers">
              <p>
                Your information may be processed and stored in countries other than your own, including countries
                that may have different data protection laws. Where required, we use appropriate safeguards for such
                transfers.
              </p>
            </Section>

            <Section id="changes" title="12. Changes to this policy">
              <p>
                We may update this Privacy Policy from time to time. If we make material changes, we will update the
                &ldquo;Last updated&rdquo; date above and, where appropriate, notify you directly. Your continued use
                of the Service after a change becomes effective constitutes acceptance of the revised policy.
              </p>
            </Section>

            <Section id="contact" title="13. Contact us">
              <p>
                If you have questions about this Privacy Policy or how we handle your information, please contact us
                at{' '}
                <a href="mailto:privacy@yourdomain.com" className="text-primary-600 hover:underline">
                  privacy@yourdomain.com
                </a>
                .
              </p>
              <p className="rounded-lg border border-accent-400/40 bg-accent-50/40 p-3 text-xs text-accent-600">
                Replace the email address above with your real support/contact address before publishing this page.
              </p>
            </Section>
          </div>

          <div className="mt-12 border-t border-gray-200 pt-6 text-center text-xs text-gray-400">
            <Link href="/" className="hover:underline">
              ← Back to AI Marketing Team
            </Link>
          </div>
        </main>
      </div>
    </>
  );
}

// Must always render instantly and completely for any visitor - no
// dependency on auth state. See _app.js for what this opts out of.
PrivacyPolicyPage.publicPage = true;
