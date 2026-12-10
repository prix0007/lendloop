/** Nav count cue: hidden at 0, exact up to 99, "99+" beyond. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CountBadge, formatCount } from "@/components/app/count-badge";

afterEach(cleanup);
const noun = (l: string) => `${l} requests waiting`;

describe("CountBadge", () => {
  it("formats counts and caps at 99+", () => {
    expect(formatCount(1)).toBe("1");
    expect(formatCount(99)).toBe("99");
    expect(formatCount(100)).toBe("99+");
    expect(formatCount(5000)).toBe("99+");
  });

  it("renders nothing for 0 or while loading", () => {
    const { container, rerender } = render(<CountBadge count={0} noun={noun} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<CountBadge count={undefined} noun={noun} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows 99+ with an accessible label", () => {
    render(<CountBadge count={140} noun={noun} />);
    expect(screen.getByLabelText("99+ requests waiting")).toHaveTextContent("99+");
  });
});
