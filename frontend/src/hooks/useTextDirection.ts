import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { getTextDirection } from '../i18n/options';

export type TextDirection = 'ltr' | 'rtl';

/**
 * Returns the active language's writing direction and keeps `<html lang/dir>`
 * in sync (#732).
 *
 * `i18n/index.ts` already updates the document on `languageChanged`; this hook
 * lets individual layout components react to direction changes too (e.g. to
 * flip a chevron or pick a logical alignment) and covers the initial mount when
 * the app is rendered outside the browser bootstrap.
 */
export function useTextDirection(): TextDirection {
  const { i18n } = useTranslation();
  const language = i18n.resolvedLanguage ?? i18n.language ?? 'en';
  const direction = getTextDirection(language);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = language;
    document.documentElement.setAttribute('dir', direction);
    document.documentElement.style.setProperty('--text-direction', direction);
  }, [language, direction]);

  return direction;
}

export default useTextDirection;
