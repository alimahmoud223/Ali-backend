import i18next from "i18next";
import middleware from "i18next-http-middleware";
import en from "../locales/en.js";
import ar from "../locales/ar.js";

export const supportedLanguages = ["en", "ar"];
export const fallbackLanguage = "en";

i18next.use(middleware.LanguageDetector).init({
  resources: {
    en: { translation: en },
    ar: { translation: ar },
  },
  fallbackLng: fallbackLanguage,
  preload: supportedLanguages,
  supportedLngs: supportedLanguages,
  detection: {
    order: ["header"],
    lookupHeader: "accept-language",
    caches: false,
  },
  interpolation: {
    escapeValue: false,
  },
});

export { i18next, middleware as i18nMiddleware };
