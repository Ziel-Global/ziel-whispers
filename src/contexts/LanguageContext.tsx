import { createContext, useContext, useEffect, useMemo, useState, useCallback, ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { DirectionProvider } from "@radix-ui/react-direction";
import i18n, { SupportedLanguage } from "@/i18n";
import { useAuth } from "@/contexts/AuthContext";
import { installArabicToastErrorInterceptor } from "@/lib/errorTranslator";

const STORAGE_KEY = "ziel_ui_language";

interface LanguageContextValue {
  language: SupportedLanguage;
  dir: "ltr" | "rtl";
  isRtl: boolean;
  isArabic: boolean;
  canSwitchLanguage: boolean;
  setLanguage: (lang: SupportedLanguage) => void;
  toggleLanguage: () => void;
}

const LanguageContext = createContext<LanguageContextValue>({
  language: "en",
  dir: "ltr",
  isRtl: false,
  isArabic: false,
  canSwitchLanguage: false,
  setLanguage: () => {},
  toggleLanguage: () => {},
});

export function useLanguage() {
  return useContext(LanguageContext);
}

function readStoredLanguage(): SupportedLanguage {
  if (typeof window === "undefined") return "en";
  const saved = window.localStorage.getItem(STORAGE_KEY);
  return saved === "ar" ? "ar" : "en";
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const { tenant, isSSA, session } = useAuth();
  const location = useLocation();
  const [preferredLanguage, setPreferredLanguage] = useState<SupportedLanguage>(readStoredLanguage);

  useEffect(() => {
    installArabicToastErrorInterceptor();
  }, []);

  const isPublicOrAdminRoute =
    location.pathname === "/login" || location.pathname.startsWith("/super-admin");

  // Arabic switcher is enabled ONLY when signed into a non-SSA tenant whose arabic_enabled flag is ON
  // and never on /login or /super-admin/*
  const canSwitchLanguage = Boolean(
    session && !isSSA && !isPublicOrAdminRoute && tenant?.arabic_enabled
  );

  const activeLanguage: SupportedLanguage = canSwitchLanguage ? preferredLanguage : "en";
  const dir: "ltr" | "rtl" = activeLanguage === "ar" ? "rtl" : "ltr";

  useEffect(() => {
    if (i18n.language !== activeLanguage) {
      i18n.changeLanguage(activeLanguage);
    }
    if (typeof document !== "undefined") {
      document.documentElement.lang = activeLanguage;
      document.documentElement.dir = dir;
    }
  }, [activeLanguage, dir]);

  const setLanguage = useCallback(
    (next: SupportedLanguage) => {
      if (!canSwitchLanguage && next === "ar") return;
      setPreferredLanguage(next);
      if (typeof window !== "undefined") {
        window.localStorage.setItem(STORAGE_KEY, next);
      }
    },
    [canSwitchLanguage]
  );

  const toggleLanguage = useCallback(() => {
    setLanguage(activeLanguage === "ar" ? "en" : "ar");
  }, [activeLanguage, setLanguage]);

  const value = useMemo<LanguageContextValue>(
    () => ({
      language: activeLanguage,
      dir,
      isRtl: dir === "rtl",
      isArabic: activeLanguage === "ar",
      canSwitchLanguage,
      setLanguage,
      toggleLanguage,
    }),
    [activeLanguage, dir, canSwitchLanguage, setLanguage, toggleLanguage]
  );

  return (
    <LanguageContext.Provider value={value}>
      <DirectionProvider dir={dir}>{children}</DirectionProvider>
    </LanguageContext.Provider>
  );
}
