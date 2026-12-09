import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, setUnauthorizedHandler } from "@/lib/api";
import type { User } from "@/lib/types";

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, displayName: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<unknown>;
}

const Ctx = React.createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const qc = useQueryClient();
  const me = useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        return (await api.get<{ user: User }>("/auth/me")).user;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  });

  React.useEffect(() => {
    setUnauthorizedHandler(() => {
      qc.setQueryData(["me"], null);
    });
  }, [qc]);

  // Drop every cached query except the session itself: clear() would detach this
  // hook's observer, so the new user would never reach the UI.
  const resetFor = (user: User | null) => {
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
    qc.setQueryData(["me"], user);
  };

  const value: AuthState = {
    user: me.data ?? null,
    loading: me.isPending,
    login: async (email, password) => {
      const r = await api.post<{ user: User }>("/auth/login", { email, password });
      resetFor(r.user);
    },
    register: async (email, password, display_name) => {
      const r = await api.post<{ user: User }>("/auth/register", { email, password, display_name });
      resetFor(r.user);
    },
    logout: async () => {
      try {
        await api.post("/auth/logout");
      } finally {
        resetFor(null);
      }
    },
    refresh: () => me.refetch(),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = React.useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}
