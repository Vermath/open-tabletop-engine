# Translations

The interface follows the browser's language, and the **Language** picker on the sign-in page and in **Manage → Account** overrides it. English and Spanish are available.

Spanish covers joining a table, campaign setup, the workspace, the map and its tools, chat and dice, the character sheet and creator, combat, rests, party rolls, notifications and the Ember Vault. Everything else shows in English, including rules text, messages from the server, most preparation and administration panels, and anything your table wrote.

## Mark text

English is the key, so code stays readable and a missing translation still makes sense.

```tsx
import { t } from "./i18n.js";

<button aria-label={t("End combat")}>{t("Round {0}", round)}</button>
```

- Translate whole sentences. Don't join pieces, because word order changes.
- Write a table label once as plain text and call `t(label)` where it is shown.
- Add a note after `##` when one English word needs two translations: `t("Save##roll")` shows "Save".
- Don't call `t` at the top level of a module. Languages load before the first render, not before the first import.
- Compare IDs, never translated text.

## Translate

Edit `apps/web/src/locales/es.ts`. `i18n.test.ts` fails when a marked string has no Spanish, a translation loses a value such as `{0}`, or a translation is no longer used.

To add a language, copy that file, add its name to `locales` in `i18n.ts`, load it in `loadLocale`, and cover it in the test. Changing language reloads the page.

Tests that read component source use `readUiSource`, which puts the English text back in place.
