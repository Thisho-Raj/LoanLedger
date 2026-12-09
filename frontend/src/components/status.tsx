import { AlertTriangle, CheckCircle2, Clock, CircleDashed, CircleSlash } from "lucide-react";
import { Badge } from "./ui/feedback";
import type { DueStatus } from "@/lib/types";

export function DueBadge({ status }: { status: DueStatus["status"] | "projected" }) {
  switch (status) {
    case "paid":
      return (
        <Badge tone="principal">
          <CheckCircle2 aria-hidden /> Paid
        </Badge>
      );
    case "paid_late":
      return (
        <Badge tone="interest">
          <Clock aria-hidden /> Paid late
        </Badge>
      );
    case "partial":
      return (
        <Badge tone="overdue">
          <AlertTriangle aria-hidden /> Part-paid
        </Badge>
      );
    case "overdue":
      return (
        <Badge tone="overdue">
          <AlertTriangle aria-hidden /> Overdue
        </Badge>
      );
    case "upcoming":
      return (
        <Badge tone="outline">
          <CircleDashed aria-hidden /> Upcoming
        </Badge>
      );
    default:
      return (
        <Badge tone="outline" className="border-dashed text-ink-3">
          Projected
        </Badge>
      );
  }
}

export function LoanStatusBadge({ status, archived }: { status: "active" | "closed"; archived?: boolean }) {
  if (archived)
    return (
      <Badge tone="neutral">
        <CircleSlash aria-hidden /> Archived
      </Badge>
    );
  return status === "closed" ? (
    <Badge tone="principal">
      <CheckCircle2 aria-hidden /> Closed
    </Badge>
  ) : (
    <Badge tone="stamp">Active</Badge>
  );
}
