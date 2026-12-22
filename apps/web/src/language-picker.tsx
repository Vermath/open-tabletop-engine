import { chooseLocale, locale, locales, t, type Locale } from "./i18n.js";

/** Reloads the page, so every label changes at once. */
export function LanguagePicker() {
  return <label className="mini-form language-picker">
    <span>{t("Language")}</span>
    <select aria-label={t("Language")} value={locale()} onChange={(event) => chooseLocale(event.target.value as Locale)}>
      {Object.entries(locales).map(([id, name]) => <option key={id} value={id} lang={id}>{name}</option>)}
    </select>
    {locale() !== "en" && <small className="mini-form-meta">{t("Rules text and some GM tools are in English.")}</small>}
  </label>;
}
