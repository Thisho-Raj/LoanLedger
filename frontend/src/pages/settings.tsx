import * as React from "react";
import { useNavigate } from "react-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { Download, Upload, Trash2 } from "lucide-react";
import { ApiError, api, download, request } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import type { Preferences, User } from "@/lib/types";
import { useAuth } from "@/hooks/auth";
import { usePreferences, useSavePreferences, useTheme } from "@/hooks/prefs";
import { PageHeader } from "@/components/page";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm";
import { Input, Select } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Panel, PanelHeader, Skeleton } from "@/components/ui/feedback";
import { Switch } from "@/components/ui/misc";

const CURRENCIES = [
  ["INR", "en-IN", "Indian rupee (₹)"],
  ["USD", "en-US", "US dollar ($)"],
  ["EUR", "en-IE", "Euro (€)"],
  ["GBP", "en-GB", "British pound (£)"],
  ["AED", "en-AE", "UAE dirham"],
  ["SGD", "en-SG", "Singapore dollar"],
  ["AUD", "en-AU", "Australian dollar"],
  ["CAD", "en-CA", "Canadian dollar"],
] as const;

function Row({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-rule px-4 py-4 first:border-t-0 sm:px-5">
      <div className="min-w-0 max-w-md">
        <p className="text-sm font-medium text-ink">{title}</p>
        {description && <p className="mt-0.5 text-[13px] text-ink-3">{description}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function PreferencesPanel({ prefs }: { prefs: Preferences }) {
  const save = useSavePreferences();
  const { theme, setTheme } = useTheme();
  const update = (patch: Partial<Preferences>) =>
    save.mutate({ ...prefs, ...patch }, { onSuccess: () => toast.success("Preferences saved"), onError: (e) => toast.error(e.message) });

  return (
    <>
      <Panel>
        <PanelHeader title="Display" />
        <div className="mt-2">
          <Row title="Currency" description={`Amounts show as ${formatMoney(1234567.89)}`}>
            <Select
              aria-label="Currency"
              className="w-56"
              value={prefs.currency}
              onChange={(e) => {
                const c = CURRENCIES.find(([code]) => code === e.target.value)!;
                update({ currency: c[0], locale: c[1] });
              }}
            >
              {CURRENCIES.map(([code, , label]) => (
                <option key={code} value={code}>{label}</option>
              ))}
            </Select>
          </Row>
          <Row title="Theme" description="Dark mode suits late-night statement sessions.">
            <Select
              aria-label="Theme"
              className="w-56"
              value={theme}
              onChange={(e) => {
                const t = e.target.value as Preferences["theme"];
                setTheme(t);
                update({ theme: t });
              }}
            >
              <option value="system">Match system</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </Select>
          </Row>
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="Reminders" description="Shown in the bell at the top of every page. LoanLedger doesn't send email or SMS." />
        <div className="mt-2">
          <Row title="Upcoming EMI" description="Remind me before a payment is due.">
            <div className="flex items-center gap-3">
              <Select
                aria-label="Days before due date"
                className="w-36"
                value={prefs.reminder_days_before}
                disabled={!prefs.notify_upcoming}
                onChange={(e) => update({ reminder_days_before: Number(e.target.value) })}
              >
                {[0, 1, 2, 3, 5, 7, 10, 14].map((d) => (
                  <option key={d} value={d}>{d === 0 ? "On the day" : `${d} days before`}</option>
                ))}
              </Select>
              <Switch aria-label="Upcoming EMI reminders" checked={prefs.notify_upcoming} onCheckedChange={(c) => update({ notify_upcoming: c })} />
            </div>
          </Row>
          <Row title="Overdue instalments" description="When an instalment passes its due date and grace period unpaid.">
            <Switch aria-label="Overdue alerts" checked={prefs.notify_overdue} onCheckedChange={(c) => update({ notify_overdue: c })} />
          </Row>
          <Row title="Interest rate changes" description="When a recorded rate change takes effect.">
            <Switch aria-label="Rate change notifications" checked={prefs.notify_rate_change} onCheckedChange={(c) => update({ notify_rate_change: c })} />
          </Row>
          <Row title="Repayment milestones" description="At 25%, 50% and 75% of principal repaid.">
            <Switch aria-label="Milestone notifications" checked={prefs.notify_milestones} onCheckedChange={(c) => update({ notify_milestones: c })} />
          </Row>
          <Row title="Loan closure" description="When a loan is fully repaid.">
            <Switch aria-label="Closure notifications" checked={prefs.notify_closure} onCheckedChange={(c) => update({ notify_closure: c })} />
          </Row>
        </div>
      </Panel>
    </>
  );
}

const pwSchema = z
  .object({
    current_password: z.string().min(1, "Enter your current password"),
    new_password: z
      .string()
      .min(10, "Use at least 10 characters")
      .refine((p) => /[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p), "Mix upper- and lower-case letters with a digit"),
    confirm: z.string(),
  })
  .refine((v) => v.new_password === v.confirm, { path: ["confirm"], message: "Passwords don't match" });

function AccountPanel() {
  const { user, refresh } = useAuth();
  const [name, setName] = React.useState(user?.display_name ?? "");
  const pw = useForm<z.infer<typeof pwSchema>>({ resolver: zodResolver(pwSchema), defaultValues: { current_password: "", new_password: "", confirm: "" } });
  const err = pw.formState.errors;
  return (
    <Panel>
      <PanelHeader title="Account" description={user?.email} />
      <div className="grid grid-cols-1 gap-6 p-4 sm:p-5 lg:grid-cols-2">
        <form
          className="grid grid-cols-1 content-start gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.put<User>("/account/profile", { display_name: name });
              await refresh();
              toast.success("Name updated");
            } catch (e2) {
              toast.error(e2 instanceof Error ? e2.message : "Couldn't save");
            }
          }}
        >
          <Field label="Display name" htmlFor="display_name">
            <Input id="display_name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Button type="submit" variant="secondary" className="justify-self-start">Save name</Button>
        </form>
        <form
          noValidate
          className="grid grid-cols-1 content-start gap-3"
          onSubmit={pw.handleSubmit(async (v) => {
            try {
              await api.post("/auth/change-password", { current_password: v.current_password, new_password: v.new_password });
              pw.reset();
              toast.success("Password changed", { description: "Other devices were signed out." });
            } catch (e) {
              if (e instanceof ApiError && e.status === 400) pw.setError("current_password", { message: e.message });
              else toast.error(e instanceof Error ? e.message : "Couldn't change password");
            }
          })}
        >
          <Field label="Current password" htmlFor="current_password" error={err.current_password?.message}>
            <Input id="current_password" type="password" autoComplete="current-password" {...pw.register("current_password")} />
          </Field>
          <Field label="New password" htmlFor="new_password" error={err.new_password?.message}>
            <Input id="new_password" type="password" autoComplete="new-password" {...pw.register("new_password")} />
          </Field>
          <Field label="Confirm new password" htmlFor="confirm" error={err.confirm?.message}>
            <Input id="confirm" type="password" autoComplete="new-password" {...pw.register("confirm")} />
          </Field>
          <Button type="submit" variant="secondary" loading={pw.formState.isSubmitting} className="justify-self-start">
            Change password
          </Button>
        </form>
      </div>
    </Panel>
  );
}

function DataPanel() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { logout } = useAuth();
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [file, setFile] = React.useState<File | null>(null);
  const [restoring, setRestoring] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [password, setPassword] = React.useState("");
  const [typed, setTyped] = React.useState("");
  const [deleting, setDeleting] = React.useState(false);

  const restore = async () => {
    if (!file) return;
    setRestoring(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await request<{ restored_loans: number }>("/account/import", { method: "POST", body: fd, headers: { "X-Confirm-Replace": "yes" } });
      await qc.invalidateQueries();
      toast.success(`Restored ${r.restored_loans} ${r.restored_loans === 1 ? "loan" : "loans"}`);
      setFile(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Restore failed");
    } finally {
      setRestoring(false);
    }
  };

  return (
    <Panel>
      <PanelHeader title="Your data" />
      <div className="mt-2">
        <Row title="Download a backup" description="Every loan, transaction, rate change and preference as one JSON file.">
          <Button variant="secondary" onClick={() => download("/account/export", "loanledger-backup.json").catch((e) => toast.error(e.message))}>
            <Download /> Download backup
          </Button>
        </Row>
        <Row title="Restore from a backup" description="Replaces all your current loans with the ones in the file.">
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            aria-label="Backup file"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          <Button variant="secondary" onClick={() => fileRef.current?.click()}>
            <Upload /> Choose backup file
          </Button>
        </Row>
        <Row title="Delete account" description="Permanently deletes your account and every record in it.">
          <Button variant="danger" onClick={() => setDeleteOpen(true)}>
            <Trash2 /> Delete account
          </Button>
        </Row>
      </div>
      <ConfirmDialog
        open={!!file}
        onOpenChange={(o) => {
          if (!o) {
            setFile(null);
            if (fileRef.current) fileRef.current.value = "";
          }
        }}
        title="Replace all loans with this backup?"
        description={
          <>
            Every loan you have now will be deleted and replaced with the contents of <strong>{file?.name}</strong>. Download a backup first if
            you might need today's data.
          </>
        }
        confirmLabel="Replace and restore"
        destructive
        loading={restoring}
        onConfirm={restore}
      />
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={(o) => {
          setDeleteOpen(o);
          if (!o) {
            setPassword("");
            setTyped("");
          }
        }}
        title="Delete your account?"
        description="Your account, loans, transactions, reminders and audit history are deleted permanently. This can't be undone."
        confirmLabel="Delete everything"
        destructive
        loading={deleting}
        onConfirm={async () => {
          if (typed !== "DELETE") return toast.error('Type DELETE to confirm');
          setDeleting(true);
          try {
            await api.post("/account/delete", { password, confirm: "DELETE" });
            await logout().catch(() => {});
            navigate("/login");
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "Couldn't delete the account");
          } finally {
            setDeleting(false);
          }
        }}
      >
        <div className="mt-4 grid grid-cols-1 gap-3">
          <Field label="Password" htmlFor="del-pw">
            <Input id="del-pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Field label="Type DELETE to confirm" htmlFor="del-typed">
            <Input id="del-typed" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </Field>
        </div>
      </ConfirmDialog>
    </Panel>
  );
}

export default function SettingsPage() {
  const prefs = usePreferences();
  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid grid-cols-1 max-w-4xl gap-5">
        {prefs.data ? <PreferencesPanel prefs={prefs.data} /> : <Skeleton className="h-48" />}
        <AccountPanel />
        <DataPanel />
      </div>
    </>
  );
}
