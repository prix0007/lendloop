import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/legal/legal-page";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = { title: "Terms of Service · LendLoop" };

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      intro={`These terms apply when you use LendLoop (${LEGAL.appUrl}), operated by ${LEGAL.operator}. By creating an account or using the service, you agree to them. If you don't agree, please don't use LendLoop.`}
    >
      <section>
        <h2>1. What LendLoop is</h2>
        <p>
          LendLoop is a free noticeboard where neighbours list tools and arrange to borrow them from each other.
          LendLoop only connects members. We do not own, inspect, store, rent, insure or deliver any tool. We are
          not a party to any loan between members.
        </p>
      </section>

      <section>
        <h2>2. Eligibility and accounts</h2>
        <ul>
          <li>You must be at least 18 and able to enter a binding agreement.</li>
          <li>Keep your account secure. You are responsible for activity under it.</li>
          <li>Give accurate details, and use the service only in neighbourhoods you were invited to or approved for.</li>
        </ul>
      </section>

      <section>
        <h2>3. Lending and borrowing are at your own risk</h2>
        <ul>
          <li>
            <strong>Lenders</strong> are responsible for the tools they list. That covers their condition, safety,
            any instructions or safety equipment, and whether they are fit to lend at all.
          </li>
          <li>
            <strong>Borrowers</strong> are responsible for checking a tool before use, using it safely and as
            intended, following any instructions, and returning it on time and in the same condition.
          </li>
          <li>
            Loss, damage, injury, late returns and any other dispute are matters <strong>between the lender and the
            borrower</strong>. Please agree expectations, such as deposits or replacement, before handing anything over.
          </li>
          <li>Check whether your own insurance covers lending or borrowing equipment. LendLoop provides no insurance.</li>
        </ul>
      </section>

      <section>
        <h2>4. Acceptable use</h2>
        <p>Don&apos;t use LendLoop to:</p>
        <ul>
          <li>list anything illegal, recalled, stolen, dangerous to lend, or that you don&apos;t have the right to lend;</li>
          <li>harass, threaten, spam or discriminate against anyone, including in chat;</li>
          <li>collect other members&apos; information, or use it for anything other than arranging a loan;</li>
          <li>interfere with the service, probe its security without permission, or access other people&apos;s accounts.</li>
        </ul>
        <p>
          Neighbourhood admins and we may remove listings or messages, suspend members, or close accounts that
          break these terms.
        </p>
      </section>

      <section>
        <h2>5. Your content</h2>
        <p>
          You keep ownership of what you post. You give us permission to store it and show it to the members who
          need to see it in order to run the service. You are responsible for what you post.
        </p>
      </section>

      <section>
        <h2>6. No warranty</h2>
        <p>
          LendLoop is provided <strong>&ldquo;as is&rdquo; and &ldquo;as available&rdquo;</strong>, without
          warranties of any kind, express or implied. That includes fitness for a particular purpose,
          merchantability, non-infringement, and availability or freedom from errors. We make no promises about any
          member, listing, tool, or how a loan turns out. Notifications and reminders are a convenience, and may be
          delayed or not arrive.
        </p>
      </section>

      <section>
        <h2>7. Limitation of liability</h2>
        <p>To the maximum extent permitted by law:</p>
        <ul>
          <li>
            {LEGAL.operator} and the people who build and run LendLoop are <strong>not liable</strong> for any loss,
            damage, injury or death arising from any tool, loan, or meeting between members. Nor are they liable for
            any other member&apos;s conduct or content.
          </li>
          <li>
            We are not liable for indirect, incidental, special, consequential or punitive damages, or for lost
            profits, data or goodwill.
          </li>
          <li>
            Our total liability for any claim relating to the service is limited to the amount you paid us for it in
            the 12 months before the claim. LendLoop is free, so that amount is zero.
          </li>
        </ul>
        <p>
          Nothing in these terms excludes liability that cannot be excluded by law, such as liability for fraud, or
          for death or personal injury caused by our own negligence.
        </p>
      </section>

      <section>
        <h2>8. Indemnity</h2>
        <p>
          You agree to cover {LEGAL.operator} against claims, losses and costs (including reasonable legal fees)
          that arise from your listings, your loans, your conduct towards other members, or your breach of these
          terms.
        </p>
      </section>

      <section>
        <h2>9. Ending your use</h2>
        <p>
          You can stop using LendLoop and delete your account at any time. We may suspend or end access, or change
          or discontinue the service, at any time. Sections 3, 6, 7 and 8 continue to apply after your account ends.
        </p>
      </section>

      <section>
        <h2>10. Privacy</h2>
        <p>
          Our <Link href="/privacy" className="underline underline-offset-4">Privacy Policy</Link> explains how we
          handle your data.
        </p>
      </section>

      <section>
        <h2>11. Changes and contact</h2>
        <p>
          We may update these terms. When we do, we will change the date above, and for significant changes we will
          tell you in the app. Continuing to use LendLoop afterwards means you accept the new terms. If any part of
          these terms is unenforceable, the rest still applies. For questions, contact us through{" "}
          <a href={LEGAL.contactUrl} className="underline underline-offset-4" target="_blank" rel="noopener noreferrer">
            {LEGAL.operator}
          </a>
          .
        </p>
      </section>
    </LegalPage>
  );
}
