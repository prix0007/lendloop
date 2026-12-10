/** Watermark: links to prix0007.dev in a new tab without leaking the opener or referrer. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { DevCredit } from "@/components/app/dev-credit";

afterEach(cleanup);

it("links to prix0007.dev safely", () => {
  render(<DevCredit />);
  const link = screen.getByRole("link", { name: /prix0007\.dev/ });
  expect(link).toHaveAttribute("href", "https://prix0007.dev");
  expect(link).toHaveAttribute("target", "_blank");
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
});
