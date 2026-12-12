import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import enCommon from "@/locales/en/common.json";
import trCommon from "@/locales/tr/common.json";

export type SupportedLanguage = "tr" | "en";

export function detectDefaultLanguage(): SupportedLanguage {
  if (typeof navigator !== "undefined" && navigator.language) {
    return navigator.language.toLowerCase().startsWith("tr") ? "tr" : "en";
  }
  return "en";
}

export const resources = {
  en: { common: enCommon },
  tr: { common: trCommon },
} as const;

if (!i18n.isInitialized) {
  void i18n.use(initReactI18next).init({
    resources,
    lng: detectDefaultLanguage(),
    fallbackLng: "en",
    defaultNS: "common",
    interpolation: {
      escapeValue: false,
    },
  });
}

export default i18n;
