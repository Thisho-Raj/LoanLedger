import * as React from "react";
import { NavLink, Outlet, useLocation, useMatch, useNavigate } from "react-router";
import * as D from "@radix-ui/react-dialog";
import {
  BarChart3,
  Calculator,
  FileText,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  Menu,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  Sun,
  TrendingDown,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/auth";
import { usePreferences, useTheme } from "@/hooks/prefs";
import { Button } from "./ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Tooltip } from "./ui/misc";
import { NotificationsBell } from "./notifications";
import { RecordPaymentProvider, useRecordPayment } from "./record-payment";

const NAV = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/loans", label: "My Loans", icon: Wallet },
  { to: "/transactions", label: "Transactions", icon: ListOrdered },
  { to: "/calculator", label: "Loan Calculator", icon: Calculator },
  { to: "/simulator", label: "Prepayment Simulator", icon: TrendingDown },
  { to: "/analytics", label: "Analytics", icon: BarChart3 },
  { to: "/reports", label: "Reports", icon: FileText },
  { to: "/settings", label: "Settings", icon: Settings },
];

function Wordmark({ compact }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="6" fill="var(--cloth-ink)" opacity="0.12" />
        <path d="M9 8h3v13h9v3H9z" fill="var(--cloth-ink)" />
        <path d="M15 8h8v2.4h-8zM15 12.4h8v2.4h-8zM15 16.8h8v2.4h-8z" fill="#8fb4e6" />
      </svg>
      {!compact && <span className="text-[15px] font-semibold tracking-[-0.01em] text-cloth-ink">LoanLedger</span>}
    </div>
  );
}

function NavItems({ collapsed, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  return (
    <ul className="grid grid-cols-1 gap-0.5">
      {NAV.map(({ to, label, icon: Icon, end }) => {
        const link = (
          <NavLink
            to={to}
            end={end}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                "group flex h-9 items-center gap-3 rounded-md px-2.5 text-sm pointer-coarse:h-11 text-cloth-ink-2 transition-colors duration-150",
                "hover:bg-white/[0.06] hover:text-cloth-ink focus-visible:outline-cloth-ink",
                isActive && "bg-white/[0.1] font-medium text-cloth-ink shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)]",
                collapsed && "justify-center px-0",
              )
            }
          >
            <Icon className="size-[18px] shrink-0" strokeWidth={1.75} aria-hidden />
            {collapsed ? <span className="sr-only">{label}</span> : <span className="truncate">{label}</span>}
          </NavLink>
        );
        return (
          <li key={to}>
            {collapsed ? (
              <Tooltip content={label} side="right">
                {link}
              </Tooltip>
            ) : (
              link
            )}
          </li>
        );
      })}
    </ul>
  );
}

function ThemeMenuItems() {
  const { theme, setTheme } = useTheme();
  const opts = [
    { v: "light" as const, label: "Light", icon: Sun },
    { v: "dark" as const, label: "Dark", icon: Moon },
    { v: "system" as const, label: "Match system", icon: Monitor },
  ];
  return (
    <>
      {opts.map(({ v, label, icon: Icon }) => (
        <DropdownMenuItem key={v} onSelect={() => setTheme(v)} aria-checked={theme === v} role="menuitemradio">
          <Icon /> {label}
          {theme === v && <span className="ml-auto text-xs text-ink-3">Current</span>}
        </DropdownMenuItem>
      ))}
    </>
  );
}

function ThemeButton() {
  const { theme } = useTheme();
  const Icon = theme === "dark" ? Moon : theme === "light" ? Sun : Monitor;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Change theme">
          <Icon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <ThemeMenuItems />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserMenu() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const initials = (user?.display_name || user?.email || "?")
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]!.toUpperCase())
    .join("");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className="pressable touch-target flex size-9 items-center justify-center rounded-full border border-rule-2 bg-sheet-2 text-xs font-semibold text-ink-2 hover:text-ink"
          aria-label="Account menu"
        >
          {initials}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-60">
        <div className="px-2.5 py-2">
          <p className="truncate text-sm font-medium text-ink">{user?.display_name || "Signed in"}</p>
          <p className="truncate text-xs text-ink-3">{user?.email}</p>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate("/settings")}>
          <Settings /> Settings
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={async () => {
            await logout();
            navigate("/login");
          }}
        >
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function TopBar({ onMenu }: { onMenu: () => void }) {
  const record = useRecordPayment();
  // On a loan's own page, the global action records against that loan.
  const onLoan = useMatch("/loans/:id/*");
  const loanId = onLoan && onLoan.params.id !== "new" ? onLoan.params.id : undefined;
  return (
    <header className="sticky top-0 z-30 border-b border-rule bg-paper">
      <div className="mx-auto flex h-14 max-w-[1320px] items-center gap-2 px-4 sm:px-6">
        <Button variant="ghost" size="icon" className="-ml-2 lg:hidden" onClick={onMenu} aria-label="Open navigation">
          <Menu />
        </Button>
        <div className="flex-1" />
        <Button onClick={() => record.open({ loanId })} className="max-sm:px-3">
          <Plus /> Record payment
        </Button>
        <NotificationsBell />
        <ThemeButton />
        <UserMenu />
      </div>
    </header>
  );
}

export function AppShell() {
  usePreferences();
  const [collapsed, setCollapsed] = React.useState(() => {
    try {
      return localStorage.getItem("ll-sidebar") === "collapsed";
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const location = useLocation();

  React.useEffect(() => setMobileOpen(false), [location.pathname]);
  const toggle = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem("ll-sidebar", c ? "open" : "collapsed");
      } catch {
        /* ignore */
      }
      return !c;
    });
  };

  return (
    <RecordPaymentProvider>
      <a
        href="#main"
        className="fixed left-3 top-3 z-[60] -translate-y-20 rounded-md bg-stamp px-3 py-2 text-sm font-medium text-stamp-ink focus:translate-y-0"
      >
        Skip to content
      </a>
      <div className="flex min-h-dvh">
        <aside
          className={cn(
            "cloth sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-black/20 transition-[width] duration-200 ease-[var(--ease-out)] lg:flex",
            collapsed ? "w-[68px]" : "w-[244px]",
          )}
          aria-label="Main navigation"
        >
          <div className={cn("flex h-14 items-center border-b border-white/[0.07]", collapsed ? "justify-center" : "px-4")}>
            <NavLink to="/" aria-label="LoanLedger dashboard" className="rounded-md focus-visible:outline-cloth-ink">
              <Wordmark compact={collapsed} />
            </NavLink>
          </div>
          <nav className="flex-1 overflow-y-auto p-3">
            <NavItems collapsed={collapsed} />
          </nav>
          <div className={cn("border-t border-white/[0.07] p-3", collapsed && "flex justify-center")}>
            <button
              onClick={toggle}
              className="pressable flex h-9 w-full items-center gap-3 rounded-md px-2.5 text-sm text-cloth-ink-2 hover:bg-white/[0.06] hover:text-cloth-ink focus-visible:outline-cloth-ink"
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!collapsed}
            >
              {collapsed ? <PanelLeftOpen className="mx-auto size-[18px]" /> : <PanelLeftClose className="size-[18px]" />}
              {!collapsed && "Collapse"}
            </button>
          </div>
        </aside>

        <D.Root open={mobileOpen} onOpenChange={setMobileOpen}>
          <D.Portal>
            <D.Overlay className="fixed inset-0 z-50 bg-[rgb(12_20_32/0.45)] animate-[overlay-in_200ms_ease-out] lg:hidden" />
            <D.Content
              className="cloth fixed inset-y-0 left-0 z-50 flex w-[272px] flex-col shadow-pop animate-[sheet-in_260ms_var(--ease-drawer)] lg:hidden"
              aria-describedby={undefined}
            >
              <D.Title className="sr-only">Navigation</D.Title>
              <div className="flex h-14 items-center border-b border-white/[0.07] px-4">
                <Wordmark />
              </div>
              <nav className="flex-1 overflow-y-auto p-3">
                <NavItems onNavigate={() => setMobileOpen(false)} />
              </nav>
            </D.Content>
          </D.Portal>
        </D.Root>

        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar onMenu={() => setMobileOpen(true)} />
          <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1320px] flex-1 px-4 pb-16 pt-6 focus:outline-none sm:px-6 sm:pt-8">
            <Outlet />
          </main>
        </div>
      </div>
    </RecordPaymentProvider>
  );
}
