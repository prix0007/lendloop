import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = { title: "Privacy Policy · LendLoop" };

/** Describes the data practices that the code actually implements (schema, processors, deletion). */
export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      intro={`LendLoop (${LEGAL.appUrl}) is a neighbourhood tool-lending board operated by ${LEGAL.operator}. This policy explains what we collect, why, who processes it, and the choices you have.`}
    >
      <section>
        <h2>What we collect</h2>
        <ul>
          <li>
            <strong>Account details:</strong> your email address and first name, through our sign-in provider. We
            never see your password.
          </li>
          <li>
            <strong>What you add:</strong> tools you list (name, category, condition, description), borrow requests
            and their dates and status, chat messages, reports, and any neighbourhood request (its name and the
            reason you give).
          </li>
          <li>
            <strong>Membership and activity:</strong> which neighbourhoods you belong to and your role there. We
            also keep an audit log of security-relevant actions, such as approvals, role changes and removals.
          </li>
        </ul>
        <p>
          We do not collect your surname, phone number, home address, location or payment details. We use no
          advertising or analytics trackers.
        </p>
      </section>

      <section>
        <h2>Why we use it</h2>
        <ul>
          <li>To run the service: show listings, handle borrow requests, deliver chat and keep neighbourhoods separate.</li>
          <li>
            To notify you about your loans by email, such as new requests, decisions, returns and overdue reminders.
            These emails include only your first name, the tool name and the dates.
          </li>
          <li>To keep the service safe: prevent abuse, investigate reports, and keep an audit trail of admin actions.</li>
        </ul>
        <p>We do not sell your data or use it for advertising.</p>
      </section>

      <section>
        <h2>Who processes it</h2>
        <ul>
          <li><strong>Clerk</strong>: sign-in and account management.</li>
          <li><strong>Convex</strong>: the database and server functions where your data is stored.</li>
          <li><strong>Fly.io</strong>: hosting for the web app and our notification service (n8n).</li>
          <li><strong>Resend</strong>: delivery of notification emails.</li>
        </ul>
        <p>These providers process data on our behalf. Some of them process it in the United States.</p>
      </section>

      <section>
        <h2>Who can see what</h2>
        <ul>
          <li>Other members of your neighbourhood see your first name, your listings and the loans you are part of.</li>
          <li>
            If a neighbourhood enables its public preview, anyone can see the names and categories of its available
            tools. They don&apos;t see who owns them.
          </li>
          <li>Neighbourhood admins and platform admins can see what they need to moderate and support the service.</li>
        </ul>
      </section>

      <section>
        <h2>Cookies</h2>
        <p>
          We use only the cookies our sign-in provider needs to keep you signed in. There are no tracking or
          advertising cookies.
        </p>
      </section>

      <section>
        <h2>How long we keep it</h2>
        <p>
          We keep your data while your account exists. Our notification service keeps message logs for at most 7
          days. When you delete your account, we replace your name and email with an anonymous placeholder,
          withdraw your memberships and pending requests, and remove queued notifications. Shared records such as
          past loans, chat history and audit entries remain, attributed to &ldquo;Deleted user&rdquo;, so other
          members&apos; history stays accurate.
        </p>
      </section>

      <section>
        <h2>Your choices and rights</h2>
        <ul>
          <li>You can update your name and email, or delete your account, from your account settings.</li>
          <li>You can ask us for a copy of your data, or ask us to correct or erase it.</li>
          <li>Depending on where you live, you may have further rights under local data-protection law.</li>
        </ul>
        <p>
          To make a request, contact us through{" "}
          <a href={LEGAL.contactUrl} className="underline underline-offset-4" target="_blank" rel="noopener noreferrer">
            {LEGAL.operator}
          </a>
          .
        </p>
      </section>

      <section>
        <h2>Security</h2>
        <p>
          Data is encrypted in transit. Access is checked on every request, and messages between our services are
          signed. No system is perfectly secure, but we will tell affected users about a breach as the law requires.
        </p>
      </section>

      <section>
        <h2>Children</h2>
        <p>LendLoop is not intended for anyone under 18, and we do not knowingly collect their data.</p>
      </section>

      <section>
        <h2>Changes</h2>
        <p>
          If we change this policy, we will update the date above. For significant changes we will tell you in the
          app.
        </p>
      </section>
    </LegalPage>
  );
}
