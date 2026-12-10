import * as React from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/hooks/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";

const loginSchema = z.object({
  email: z.string().trim().min(1, "Enter your email or username"),
  password: z.string().min(1, "Enter your password"),
  display_name: z.string().optional(),
});

const registerSchema = z.object({
  email: z.string().trim().email("Enter a valid email address"),
  display_name: z.string().max(100).optional(),
  password: z
    .string()
    .min(10, "Use at least 10 characters")
    .refine((p) => /[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p), "Mix upper- and lower-case letters with a digit"),
});

type Values = { email: string; password: string; display_name?: string };

/** A passbook entry strip, drawn with real-looking sample lines (labelled as a sample). */
function SamplePage() {
  const rows = [
    ["05 Sep", "EMI · NACH", "38,767.70", "38,92,604.31", true],
    ["05 Oct", "EMI · NACH", "38,767.70", "38,81,887.04", true],
    ["15 Oct", "Prepayment", "3,00,000.00", "35,81,887.04", false],
    ["05 Nov", "EMI · NACH", "38,767.70", "35,68,947.18", true],
  ] as const;
  return (
    <figure aria-label="Sample passbook page" className="w-full max-w-md">
      <div className="rounded-lg border border-white/10 bg-[rgb(255_255_255/0.04)] p-5">
        <div className="mb-3 flex items-baseline justify-between text-[11px] uppercase tracking-[0.1em] text-cloth-ink-2">
          <span>Home loan</span>
          <span>Sample</span>
        </div>
        <table className="num w-full text-[13px] text-cloth-ink">
          <thead>
            <tr className="text-left text-[11px] text-cloth-ink-2">
              <th className="pb-2 font-medium">Date</th>
              <th className="pb-2 font-medium">Entry</th>
              <th className="pb-2 text-right font-medium">Paid</th>
              <th className="pb-2 text-right font-medium">Balance</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([d, e, p, b, v]) => (
              <tr key={d} className="border-t border-white/[0.07]">
                <td className="py-2 text-cloth-ink-2">{d}</td>
                <td className="py-2">
                  {e}
                  {v && (
                    <span className="ml-2 inline-block -rotate-[4deg] rounded-[3px] border-[1.5px] border-double border-[#8fb4e6] px-1 text-[9px] font-bold uppercase tracking-[0.08em] text-[#8fb4e6]">
                      Verified
                    </span>
                  )}
                </td>
                <td className="py-2 text-right">{p}</td>
                <td className="py-2 text-right">{b}</td>
              </tr>
            ))}
            <tr>
              <td colSpan={4} className="py-2">
                <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.1em] text-cloth-ink-2">
                  <span className="h-px flex-1 border-t border-dashed border-white/20" /> Today · projected below
                  <span className="h-px flex-1 border-t border-dashed border-white/20" />
                </div>
              </td>
            </tr>
            <tr className="text-cloth-ink-2/80">
              <td className="py-2">05 Dec</td>
              <td className="py-2">EMI</td>
              <td className="py-2 text-right">38,767.70</td>
              <td className="py-2 text-right">35,55,911.02</td>
            </tr>
          </tbody>
        </table>
      </div>
    </figure>
  );
}

export function AuthPage({ mode }: { mode: "login" | "register" }) {
  const { login, register: signUp } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation();
  const [error, setError] = React.useState<string | null>(null);
  const form = useForm<Values>({
    resolver: zodResolver(mode === "login" ? loginSchema : registerSchema),
    defaultValues: { email: "", password: "", display_name: "" },
  });
  const err = form.formState.errors;

  React.useEffect(() => {
    document.title = `${mode === "login" ? "Sign in" : "Create account"} · LoanLedger`;
  }, [mode]);

  const onSubmit = async (v: Values) => {
    setError(null);
    try {
      if (mode === "login") await login(v.email, v.password);
      else await signUp(v.email, v.password, v.display_name ?? "");
      navigate((loc.state as { from?: string } | null)?.from ?? "/", { replace: true });
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors.length) {
        for (const fe of e.fieldErrors) form.setError(fe.field as keyof Values, { message: fe.message });
      }
      setError(e instanceof Error ? e.message : "Something went wrong");
    }
  };

  return (
    <div className="grid grid-cols-1 min-h-dvh lg:grid-cols-[1fr_1.05fr]">
      <main className="flex items-center justify-center px-5 py-12 sm:px-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2.5">
            <svg viewBox="0 0 32 32" className="size-8" aria-hidden>
              <rect width="32" height="32" rx="6" fill="var(--cloth)" />
              <path d="M9 8h3v13h9v3H9z" fill="#ece6d6" />
              <path d="M15 8h8v2.4h-8zM15 12.4h8v2.4h-8zM15 16.8h8v2.4h-8z" fill="#8fb4e6" />
            </svg>
            <span className="text-lg font-semibold tracking-[-0.01em]">LoanLedger</span>
          </div>
          <h1 className="text-2xl font-semibold">{mode === "login" ? "Sign in to your ledger" : "Create your ledger"}</h1>
          <p className="mt-1.5 text-sm text-ink-3">
            {mode === "login"
              ? "Your loans, repayments and interest, reproduced from every payment you record."
              : "Track every loan you have, from the first disbursement to the last EMI."}
          </p>

          <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="mt-8 grid grid-cols-1 gap-4">
            {mode === "register" && (
              <Field label="Your name" htmlFor="display_name" optional>
                <Input id="display_name" autoComplete="name" {...form.register("display_name")} />
              </Field>
            )}
            <Field label={mode === "login" ? "Email or username" : "Email"} htmlFor="email" error={err.email?.message}>
              <Input
                id="email"
                type={mode === "login" ? "text" : "email"}
                autoComplete={mode === "login" ? "username" : "email"}
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={!!err.email}
                {...form.register("email")}
              />
            </Field>
            <Field
              label="Password"
              htmlFor="password"
              error={err.password?.message}
              hint={mode === "register" ? "At least 10 characters, with upper- and lower-case letters and a digit." : undefined}
            >
              <Input
                id="password"
                type="password"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                aria-invalid={!!err.password}
                {...form.register("password")}
              />
            </Field>
            {error && (
              <p role="alert" className="rounded-md bg-overdue-soft px-3 py-2 text-sm text-overdue">
                {error}
              </p>
            )}
            <Button type="submit" size="lg" loading={form.formState.isSubmitting} className="mt-1 w-full">
              {mode === "login" ? "Sign in" : "Create account"}
            </Button>
          </form>
          <p className="mt-6 text-sm text-ink-3">
            {mode === "login" ? (
              <>
                New here?{" "}
                <Link to="/register" className="font-medium text-stamp hover:underline">
                  Create an account
                </Link>
              </>
            ) : (
              <>
                Already have an account?{" "}
                <Link to="/login" className="font-medium text-stamp hover:underline">
                  Sign in
                </Link>
              </>
            )}
          </p>
        </div>
      </main>
      <aside className="cloth relative hidden flex-col justify-between overflow-hidden px-12 py-12 text-cloth-ink lg:flex">
        <p className="max-w-md text-[26px] font-semibold leading-snug tracking-[-0.015em]">
          Every balance is worked out from the payments you record. Nothing is typed in by hand.
        </p>
        <SamplePage />
        <p className="max-w-md text-[13px] leading-relaxed text-cloth-ink-2">
          Bank-verified lines carry the teller stamp. Estimates say so. LoanLedger never moves money; it only keeps the record.
        </p>
      </aside>
    </div>
  );
}
