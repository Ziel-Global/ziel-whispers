import { createContext, useContext, useEffect, useMemo, useState, useCallback, ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { DirectionProvider } from "@radix-ui/react-direction";
import i18n, { SupportedLanguage } from "@/i18n";
import { useAuth } from "@/contexts/AuthContext";
import { installToastErrorInterceptor } from "@/lib/errorTranslator";

const STORAGE_KEY = "ziel_ui_language";

interface LanguageContextValue {
  language: SupportedLanguage;
  availableLanguages: SupportedLanguage[];
  dir: "ltr" | "rtl";
  isRtl: boolean;
  isArabic: boolean;
  isFrench: boolean;
  canSwitchLanguage: boolean;
  setLanguage: (lang: SupportedLanguage) => void;
  toggleLanguage: () => void;
}

const LanguageContext = createContext<LanguageContextValue>({
  language: "en",
  availableLanguages: ["en"],
  dir: "ltr",
  isRtl: false,
  isArabic: false,
  isFrench: false,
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
  if (saved === "ar" || saved === "fr") return saved;
  return "en";
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const { tenant, isSSA, session } = useAuth();
  const location = useLocation();
  const [preferredLanguage, setPreferredLanguage] = useState<SupportedLanguage>(readStoredLanguage);

  useEffect(() => {
    installToastErrorInterceptor();
  }, []);

  const isPublicOrAdminRoute =
    location.pathname === "/login" || location.pathname.startsWith("/super-admin");

  // Language switcher is enabled ONLY when signed into a non-SSA tenant with at least one
  // additional language enabled by Platform Admin, and never on /login or /super-admin/*
  const availableLanguages = useMemo<SupportedLanguage[]>(() => {
    const langs: SupportedLanguage[] = ["en"];
    if (session && !isSSA && !isPublicOrAdminRoute) {
      if (tenant?.arabic_enabled) langs.push("ar");
      if (tenant?.french_enabled) langs.push("fr");
    }
    return langs;
  }, [session, isSSA, isPublicOrAdminRoute, tenant?.arabic_enabled, tenant?.french_enabled]);

  const canSwitchLanguage = availableLanguages.length > 1;
  const activeLanguage: SupportedLanguage = availableLanguages.includes(preferredLanguage)
    ? preferredLanguage
    : "en";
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
      if (!availableLanguages.includes(next)) return;
      setPreferredLanguage(next);
      if (typeof window !== "undefined") {
        window.localStorage.setItem(STORAGE_KEY, next);
      }
    },
    [availableLanguages]
  );

  const toggleLanguage = useCallback(() => {
    if (availableLanguages.length <= 1) return;
    const currentIndex = availableLanguages.indexOf(activeLanguage);
    const nextLang = availableLanguages[(currentIndex + 1) % availableLanguages.length];
    setLanguage(nextLang);
  }, [availableLanguages, activeLanguage, setLanguage]);

  const value = useMemo<LanguageContextValue>(
    () => ({
      language: activeLanguage,
      availableLanguages,
      dir,
      isRtl: dir === "rtl",
      isArabic: activeLanguage === "ar",
      isFrench: activeLanguage === "fr",
      canSwitchLanguage,
      setLanguage,
      toggleLanguage,
    }),
    [activeLanguage, availableLanguages, dir, canSwitchLanguage, setLanguage, toggleLanguage]
  );

  return (
    <LanguageContext.Provider value={value}>
      <DirectionProvider dir={dir}>{children}</DirectionProvider>
    </LanguageContext.Provider>
  );
}
