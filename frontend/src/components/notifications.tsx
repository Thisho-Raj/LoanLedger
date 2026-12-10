import { Bell, AlertTriangle, CalendarClock, Percent, Flag, CheckCircle2 } from "lucide-react";
import { useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useNotifications } from "@/hooks/queries";
import type { NotificationItem } from "@/lib/types";
import { Button } from "./ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/misc";

const ICONS: Record<NotificationItem["kind"], { icon: typeof Bell; tone: string }> = {
  overdue: { icon: AlertTriangle, tone: "text-overdue" },
  upcoming_emi: { icon: CalendarClock, tone: "text-stamp" },
  rate_change: { icon: Percent, tone: "text-interest" },
  milestone: { icon: Flag, tone: "text-principal" },
  closure: { icon: CheckCircle2, tone: "text-principal" },
};

export function NotificationsBell() {
  const { data } = useNotifications();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const unread = data?.unread ?? 0;

  const markRead = async (n: NotificationItem) => {
    if (!n.read) {
      await api.post(`/notifications/${n.id}/read`);
      qc.invalidateQueries({ queryKey: ["notifications"] });
    }
    if (n.loan_id) navigate(`/loans/${n.loan_id}`);
  };
  const markAll = async () => {
    await api.post("/notifications/read-all");
    qc.invalidateQueries({ queryKey: ["notifications"] });
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}>
          <Bell />
          {unread > 0 && (
            <span className="num absolute right-1 top-1 flex min-w-4 items-center justify-center rounded-full bg-overdue px-1 text-[10px] font-bold leading-4 text-white ring-2 ring-paper">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(92vw,380px)] p-0">
        <div className="flex items-center justify-between border-b border-rule px-4 py-3">
          <h2 className="text-sm font-semibold text-ink">Notifications</h2>
          {unread > 0 && (
            <button onClick={markAll} className="touch-target text-xs font-medium text-stamp hover:underline">
              Mark all read
            </button>
          )}
        </div>
        <ul className="max-h-[60vh] overflow-y-auto">
          {(data?.items ?? []).length === 0 && (
            <li className="px-4 py-10 text-center text-sm text-ink-3">
              Nothing yet. Reminders for due EMIs, overdue instalments and rate changes appear here.
            </li>
          )}
          {data?.items.map((n) => {
            const { icon: Icon, tone } = ICONS[n.kind];
            return (
              <li key={n.id}>
                <button
                  onClick={() => markRead(n)}
                  className={cn(
                    "flex w-full gap-3 border-b border-rule px-4 py-3 text-left transition-colors last:border-0 hover:bg-sheet-2",
                    !n.read && "bg-stamp-soft/40",
                  )}
                >
                  <Icon className={cn("mt-0.5 size-4 shrink-0", tone)} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-2">
                      <span className={cn("text-[13px] text-ink", !n.read && "font-semibold")}>{n.title}</span>
                      {!n.read && <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-stamp" aria-label="Unread" />}
                    </span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-ink-3">{n.message}</span>
                    <span className="mt-1 block text-[11px] text-ink-3">{formatDate(n.created_at)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
