import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { setFormatting } from "@/lib/format";
import type { Preferences } from "@/lib/types";

type Theme = Preferences["theme"];

function applyTheme(t: Theme) {
  const dark = t === "dark" || (t === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#1f3a60" : "#1c3557");
}

export function useTheme() {
  const [theme, setThemeState] = React.useState<Theme>(() => {
    try {
      return (localStorage.getItem("ll-theme") as Theme) || "system";
    } catch {
      return "system";
    }
  });
  React.useEffect(() => {
    applyTheme(theme);
    if (theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = () => applyTheme("system");
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [theme]);
  const setTheme = React.useCallback((t: Theme) => {
    try {
      localStorage.setItem("ll-theme", t);
    } catch {
      /* storage blocked: theme still applies for this visit */
    }
    setThemeState(t);
  }, []);
  return { theme, setTheme };
}

export function usePreferences(enabled = true) {
  const q = useQuery({
    queryKey: ["preferences"],
    queryFn: () => api.get<Preferences>("/preferences"),
    enabled,
    staleTime: 10 * 60_000,
  });
  if (q.data) setFormatting(q.data.currency, q.data.locale);
  return q;
}

export function useSavePreferences() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: Preferences) => api.put<Preferences>("/preferences", p),
    onSuccess: (p) => {
      setFormatting(p.currency, p.locale);
      qc.setQueryData(["preferences"], p);
      qc.invalidateQueries();
    },
  });
}
