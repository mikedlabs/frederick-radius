import type { Metadata } from "next";
import { socialMetadata } from "@/lib/seo/social-metadata";
import Link from "next/link";
import AnalyticsOptOut from "@/components/privacy/AnalyticsOptOut";

export const metadata: Metadata = {
  alternates: { canonical: "/privacy" },
  title: "Privacy policy",
  description:
    "How Frederick Radius collects, uses, shares, retains, and protects information.",
  ...socialMetadata({
    title: "Privacy policy",
    description:
      "How Frederick Radius collects, uses, shares, retains, and protects information.",
    url: "/privacy",
  }),
};

const headingClass = "font-serif text-[20px] font-semibold tracking-tight";
const linkClass = "font-semibold underline underline-offset-2";

export default function PrivacyPage() {
  return (
    <div className="relative mx-auto w-full max-w-screen-md space-y-6 py-6">
      <header className="space-y-2">
        <p className="eyebrow" style={{ color: "var(--app-ink-3)" }}>
          Privacy policy
        </p>
        <h1
          className="font-serif text-[32px] font-semibold leading-tight tracking-tight"
          style={{ color: "var(--app-ink)" }}
        >
          What the app knows and why.
        </h1>
        <p className="text-[13px]" style={{ color: "var(--app-ink-3)" }}>
          Effective August 10, 2026
        </p>
      </header>

      <section className="space-y-5 text-[15px] leading-relaxed" style={{ color: "var(--app-ink-2)" }}>
        <p>
          Frederick Radius is designed to collect little personal information.
          This policy explains what is processed when you use the app, request
          beta access, sign in, or send something to us.
        </p>

        <div className="space-y-2">
          <h2 className={headingClass} style={{ color: "var(--app-ink)" }}>
            Information kept on your device
          </h2>
          <ul className="ml-5 list-disc space-y-2">
            <li>
              <strong style={{ color: "var(--app-ink)" }}>Saves and preferences.</strong>{" "}
              Saved places, home-town and browsing preferences, dismissed items,
              and similar settings are generally stored in your browser using
              local storage and small cookies.
            </li>
            <li>
              <strong style={{ color: "var(--app-ink)" }}>Location.</strong>{" "}
              If you grant browser location permission, the precise fix is kept
              in this browser session for up to 30 minutes and can be used on
              your device to center maps and rank nearby results. Frederick
              Radius does not save a history of those precise fixes in its app
              database. If you explicitly ask for a travel-time estimate, the
              app handles that one request as described below.
            </li>
          </ul>
          <p>
            Clearing this site&rsquo;s browser data removes device-only saves and
            preferences. If you sign in or follow a place, some choices may also
            be stored with your account so they can work across devices.
          </p>
        </div>

        <div className="space-y-2">
          <h2 className={headingClass} style={{ color: "var(--app-ink)" }}>
            Information you provide
          </h2>
          <ul className="ml-5 list-disc space-y-2">
            <li>
              <strong style={{ color: "var(--app-ink)" }}>Beta access.</strong>{" "}
              We store the email address you enter, the access code associated
              with it, and timestamps and counts used to issue, manage, secure,
              and revoke beta access.
            </li>
            <li>
              <strong style={{ color: "var(--app-ink)" }}>Sign-in and profile.</strong>{" "}
              If you choose to sign in, our authentication provider processes
              your email and session information. We may store app profile,
              saved, or followed-place records associated with your account.
            </li>
            <li>
              <strong style={{ color: "var(--app-ink)" }}>Feedback, corrections, claims, and submissions.</strong>{" "}
              We process the details you send, which may include your name,
              contact information, message, business relationship, and the page
              you were viewing, so we can review, publish, fix, or respond.
            </li>
            <li>
              <strong style={{ color: "var(--app-ink)" }}>Community reports and field markers.</strong>{" "}
              We store the category, text, selected map point, optional name,
              and any photo you submit. Approved material may be public. Do not
              include private personal information or people&rsquo;s faces unless
              you have the right to share them.
            </li>
          </ul>
        </div>

        <div className="space-y-2">
          <h2 className={headingClass} style={{ color: "var(--app-ink)" }}>
            Invite cards and in-app activity
          </h2>
          <p>
            Some testers join the beta by tapping a physical card with a phone.
            Tapping a card assigns this device an anonymous identifier and unlocks
            the app without any typing. The identifier is a random value. It is
            not your name, your email, or your account. It stays saved on this
            device for about a year so a returning device keeps the same
            identifier, unless you clear this site&rsquo;s data or turn logging
            off below.
          </p>
          <p>
            The pages you open and a few in-app actions, such as saving a place or
            opening the map, are recorded to a first-party log tied to that
            identifier. We do not record what you type into search or Ask in this
            log. We use it to see how the beta is used and to improve it. This
            record stays anonymous unless you choose to give us contact
            information, and we do not attach it to third-party advertising.
          </p>
          <p>
            You can turn this logging off at any time using the control below.
            Turning it off stops new activity from being recorded on this device
            and marks the identifier so anything already in transit is dropped.
          </p>
          <AnalyticsOptOut />
        </div>

        <div className="space-y-2">
          <h2 className={headingClass} style={{ color: "var(--app-ink)" }}>
            Notifications
          </h2>
          <p>
            Frederick Radius no longer sends push notifications. If you turned
            them on before they were retired, we may still hold the record
            created at that time: a browser-generated push endpoint and
            encryption keys, the topics you chose, basic device and browser
            labels, your selected home town and quiet hours if you set them,
            and delivery or interaction timestamps. The app no longer uses
            this information. The current version of the app also removes its
            push subscription from your browser. You can ask us to delete
            those records using the contact details below.
          </p>
        </div>

        <div className="space-y-2">
          <h2 className={headingClass} style={{ color: "var(--app-ink)" }}>
            Ask Radius and AI-assisted answers
          </h2>
          <p>
            When you submit a question to Ask Radius, our server processes the
            question and the local context needed to answer it. That context may
            include your selected town, distances calculated from a location you
            shared, followed places, interests, and fit settings such as budget,
            family, walking, or access needs.
          </p>
          <p>
            Some questions are sent through Vercel AI Gateway to an AI model
            provider, or directly to a configured model provider such as OpenAI
            or Anthropic. The model receives the question, relevant Frederick
            records, and the preference labels needed to compose the answer. It
            does not receive your email address or the precise browser location
            fix. We do not add Ask text to the first-party activity log described
            above. To reduce cost and waiting time, Radius may cache a generated
            answer and its supporting Frederick context for up to 24 hours; that
            cache is not attached to your account or activity profile. The
            gateway and model provider may retain request data under their own
            terms and our account settings.
          </p>
        </div>

        <div className="space-y-2">
          <h2 className={headingClass} style={{ color: "var(--app-ink)" }}>
            Technical, security, and measurement data
          </h2>
          <p>
            Hosting, security, analytics, and error-monitoring services may
            process IP address, approximate region derived by the hosting
            platform, request time, page or route, browser and device type,
            performance measurements, and error details. We use this information
            to operate the app, prevent abuse, understand aggregate use, and fix
            failures. We configure error monitoring not to intentionally collect
            user identity or form contents, but technical reports can sometimes
            contain unexpected data.
          </p>
          <p>
            Frederick Radius does not use this information for targeted
            advertising and does not attempt to build a history of your precise
            movements.
          </p>
          <p>
            Features that need server-side distance, walking-time, or
            reachability calculations send coordinates rounded to roughly 100
            meters. Find and Ask leave out device coordinates when you choose a
            town or the whole county. Those rounded coordinates are also used for request caches
            and are rounded again before route or reachability requests are sent
            to Mapbox. A map provider may additionally process IP address and
            map viewport, tile, or interaction data needed to serve the map.
          </p>
          <p>
            When you tap the travel-time control for a place, Frederick Radius
            sends an origin rounded to roughly 100 meters to Google Routes for
            that estimate. The origin stays out of the request URL, and Radius
            does not put that user-specific route result in its persistent app
            cache.
          </p>
        </div>

        <div className="space-y-2">
          <h2 className={headingClass} style={{ color: "var(--app-ink)" }}>
            Service providers and disclosures
          </h2>
          <p>
            We use service providers to host the app, store data, authenticate
            users, send email, measure aggregate use,
            monitor errors, and provide maps or place information. These
            providers currently include Vercel and Vercel AI Gateway, Supabase,
            Resend, Plausible, Sentry, Mapbox, Google, OpenAI, and Anthropic.
            Which model provider receives an Ask request depends on the service
            configuration at that time. They process information under their
            own terms and our configurations.
          </p>
          <p>
            Google may process information when Maps or Places content is
            requested or displayed, as described in the{" "}
            <a
              href="https://policies.google.com/privacy"
              target="_blank"
              rel="noopener noreferrer"
              className={linkClass}
              style={{ color: "var(--app-link)" }}
            >
              Google Privacy Policy
            </a>
            .
          </p>
          <p>
            We do not sell personal information or share it for cross-context
            behavioral advertising. We may disclose information when required by
            law, to protect rights or safety, to investigate abuse, or as part of
            a merger, financing, acquisition, or transfer of the project, subject
            to appropriate protections.
          </p>
        </div>

        <div className="space-y-2">
          <h2 className={headingClass} style={{ color: "var(--app-ink)" }}>
            Retention and security
          </h2>
          <p>
            We keep information only while it is reasonably needed for the
            purposes above, to resolve disputes, maintain security, or meet legal
            obligations. Public reports expire according to their category;
            rejected and operational records may remain for a limited period to
            prevent abuse and preserve an audit trail. Provider logs and backups
            follow provider retention schedules. A deletion request may not
            immediately remove data from encrypted backups, but restored data
            remains subject to the request.
          </p>
          <p>
            We use access controls, encryption in transit, restricted database
            permissions, and other reasonable safeguards. No online service can
            promise absolute security.
          </p>
        </div>

        <div className="space-y-2">
          <h2 className={headingClass} style={{ color: "var(--app-ink)" }}>
            Your choices and requests
          </h2>
          <p>
            You may ask what personal information we have about you, request a
            correction or deletion, or withdraw from beta access by emailing{" "}
            <a
              href="mailto:hello@frederickradius.app?subject=Privacy%20request"
              className={linkClass}
              style={{ color: "var(--app-link)" }}
            >
              hello@frederickradius.app
            </a>
            . We may need to verify the request. Some information may be kept
            when the law permits or requires it. You can also clear browser data,
            revoke location permission, unsubscribe from email, or sign out using
            the relevant controls.
          </p>
        </div>

        <div className="space-y-2">
          <h2 className={headingClass} style={{ color: "var(--app-ink)" }}>
            Children
          </h2>
          <p>
            Frederick Radius is a general-audience guide and is not directed to
            children under 13. We do not knowingly collect personal information
            from children under 13. Contact us if you believe a child submitted
            personal information so we can review and remove it.
          </p>
        </div>

        <div className="space-y-2">
          <h2 className={headingClass} style={{ color: "var(--app-ink)" }}>
            Independence, changes, and contact
          </h2>
          <p>
            Frederick Radius is an independent local guide, not a government
            service. If this policy changes, we will update the effective date
            above and provide additional notice when appropriate. Questions can
            be sent to{" "}
            <a href="mailto:hello@frederickradius.app?subject=Privacy%20question" className={linkClass} style={{ color: "var(--app-link)" }}>
              hello@frederickradius.app
            </a>
            . See also our{" "}
            <Link href="/terms" className={linkClass} style={{ color: "var(--app-link)" }}>
              Terms of use
            </Link>
            .
          </p>
        </div>
      </section>
    </div>
  );
}
