import * as React from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { ApiError } from "@/lib/api";
import { AuthProvider, useAuth } from "@/hooks/auth";
import { useTheme } from "@/hooks/prefs";
import { AppShell } from "@/components/shell";
import { TooltipProvider } from "@/components/ui/misc";
import { Skeleton } from "@/components/ui/feedback";
import { AuthPage } from "@/pages/auth";

const Dashboard = React.lazy(() => import("@/pages/dashboard"));
const Loans = React.lazy(() => import("@/pages/loans"));
const LoanForm = React.lazy(() => import("@/pages/loan-form"));
const LoanDetail = React.lazy(() => import("@/pages/loan-detail"));
const Transactions = React.lazy(() => import("@/pages/transactions"));
const CalculatorPage = React.lazy(() => import("@/pages/calculator"));
const SimulatorPage = React.lazy(() => import("@/pages/simulator"));
const Analytics = React.lazy(() => import("@/pages/analytics"));
const Reports = React.lazy(() => import("@/pages/reports"));
const SettingsPage = React.lazy(() => import("@/pages/settings"));
const NotFound = React.lazy(() => import("@/pages/not-found"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
    },
  },
});

function PageFallback() {
  return (
    <div className="grid gap-4" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-36 w-full" />
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-64" />
        <Skeleton className="h-64" />
      </div>
    </div>
  );
}

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading)
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Skeleton className="h-10 w-40" />
      </div>
    );
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return <>{children}</>;
}

function GuestOnly({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (user) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function ThemedToaster() {
  const { theme } = useTheme();
  return <Toaster position="bottom-right" theme={theme} richColors={false} closeButton toastOptions={{ className: "font-sans" }} />;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={350} skipDelayDuration={250}>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<GuestOnly><AuthPage mode="login" /></GuestOnly>} />
              <Route path="/register" element={<GuestOnly><AuthPage mode="register" /></GuestOnly>} />
              <Route
                element={
                  <RequireAuth>
                    <AppShell />
                  </RequireAuth>
                }
              >
                {(
                  [
                    ["/", Dashboard],
                    ["/loans", Loans],
                    ["/loans/new", LoanForm],
                    ["/loans/:id", LoanDetail],
                    ["/loans/:id/edit", LoanForm],
                    ["/transactions", Transactions],
                    ["/calculator", CalculatorPage],
                    ["/simulator", SimulatorPage],
                    ["/analytics", Analytics],
                    ["/reports", Reports],
                    ["/settings", SettingsPage],
                    ["*", NotFound],
                  ] as const
                ).map(([path, C]) => (
                  <Route
                    key={path}
                    path={path}
                    element={
                      <React.Suspense fallback={<PageFallback />}>
                        <C />
                      </React.Suspense>
                    }
                  />
                ))}
              </Route>
            </Routes>
          </BrowserRouter>
          <ThemedToaster />
        </AuthProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}
