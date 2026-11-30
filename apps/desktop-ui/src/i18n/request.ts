import {getRequestConfig} from 'next-intl/server';

import {EN_MESSAGES} from './locales';

/**
 * Next's server-side i18n config. Vestigial: the app is offline and the locale
 * now lives in the client (see ./locales.ts + ./i18n-provider.tsx), so this
 * only supplies English as the initial render's catalogue. Removed with Next.
 */
export default getRequestConfig(async () => {
  return { locale: 'en', messages: EN_MESSAGES };
});
