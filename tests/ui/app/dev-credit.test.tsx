/** Watermark: links to prix0007.dev in a new tab without leaking the opener or referrer. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { DevCredit } from "@/components/app/dev-credit";
import { Watermark, WATERMARK_TEXT } from "@/components/app/watermark";

afterEach(cleanup);

it("links to prix0007.dev safely", () => {
  render(<DevCredit />);
  const link = screen.getByRole("link", { name: /prix0007\.dev/ });
  expect(link).toHaveAttribute("href", "https://prix0007.dev");
  expect(link).toHaveAttribute("target", "_blank");
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
});

it("tiles a faint watermark that is invisible to assistive tech and never takes clicks", () => {
  render(<Watermark />);
  const mark = screen.getByTestId("watermark");
  expect(mark).toHaveAttribute("aria-hidden", "true");
  expect(mark.getAttribute("class")).toMatch(/pointer-events-none/);
  expect(mark.getAttribute("class")).toMatch(/print:hidden/);
  expect(mark.textContent).toContain(WATERMARK_TEXT);
});
