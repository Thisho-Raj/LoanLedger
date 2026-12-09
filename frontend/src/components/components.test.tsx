import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { TooltipProvider } from "./ui/misc";
import { Amount, SplitBar } from "./money";
import { VerificationMark } from "./stamp";
import { DueBadge } from "./status";
import { RepaymentBar } from "./ui/feedback";
import { setFormatting } from "@/lib/format";

setFormatting("INR", "en-IN");

describe("domain components", () => {
  it("renders an amount with dimmed paise", () => {
    const { container } = render(<Amount value="2740201.5" />);
    expect(container.textContent).toBe("₹27,40,201.50");
    expect(container.querySelector(".opacity-55")?.textContent).toBe(".50");
  });

  it("labels the split bar in text, not only colour", () => {
    render(<SplitBar principal="750" interest="250" />);
    expect(screen.getByText("Principal")).toBeInTheDocument();
    expect(screen.getByText("Interest")).toBeInTheDocument();
    expect(screen.getByText("75%")).toBeInTheDocument();
    expect(screen.queryByText("Fees & penalties")).toBeNull();
  });

  it("distinguishes verified from estimated by wording", () => {
    render(
      <TooltipProvider>
        <VerificationMark verified />
        <VerificationMark verified={false} />
      </TooltipProvider>,
    );
    expect(screen.getByText("Verified")).toBeInTheDocument();
    expect(screen.getByText("Estimated")).toBeInTheDocument();
  });

  it("gives overdue instalments a text label and icon", () => {
    render(<DueBadge status="overdue" />);
    expect(screen.getByText("Overdue")).toBeInTheDocument();
  });

  it("exposes progress to assistive tech", () => {
    render(<RepaymentBar percent={42.4} label="Home loan repaid" />);
    const bar = screen.getByRole("progressbar", { name: "Home loan repaid" });
    expect(bar).toHaveAttribute("aria-valuenow", "42");
  });

  it("clamps progress to 0-100", () => {
    render(<RepaymentBar percent={140} />);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
  });
});
