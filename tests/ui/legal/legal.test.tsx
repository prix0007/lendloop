/** Legal pages: public privacy policy and terms with the no-liability clauses, linked from footers. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import PrivacyPage from "@/app/privacy/page";
import TermsPage from "@/app/terms/page";
import { LegalLinks } from "@/components/legal/legal-links";

afterEach(cleanup);

describe("legal pages", () => {
  it("privacy policy names what is collected, the processors and deletion", () => {
    render(<PrivacyPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Privacy Policy" })).toBeInTheDocument();
    for (const name of ["What we collect", "Who processes it", "How long we keep it", "Your choices and rights"]) {
      expect(screen.getByRole("heading", { level: 2, name })).toBeInTheDocument();
    }
    for (const processor of ["Clerk", "Convex", "Fly.io", "Resend"]) {
      expect(screen.getByText(processor)).toBeInTheDocument();
    }
    expect(screen.getByText(/We do not sell your data/)).toBeInTheDocument();
  });

  it("terms carry own-risk lending, no warranty and limitation of liability", () => {
    render(<TermsPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Terms of Service" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Lending and borrowing are at your own risk/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /No warranty/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Limitation of liability/ })).toBeInTheDocument();
    expect(screen.getByText(/not a party to any loan between members/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/privacy");
  });

  it("external contact links open safely", () => {
    render(<TermsPage />);
    for (const link of screen.getAllByRole("link", { name: "prix0007.dev" })) {
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
  });

  it("footer links point at both pages", () => {
    render(<LegalLinks />);
    const nav = screen.getByRole("navigation", { name: "Legal" });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy");
    expect(screen.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms");
  });
});
