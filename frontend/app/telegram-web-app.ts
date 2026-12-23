'use client';

export type TelegramWebApp = {
  initData: string;
  ready: () => void;
  expand: () => void;
};

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

const telegramSdkId = 'founders-telegram-web-app-sdk';
const telegramSdkUrl = 'https://telegram.org/js/telegram-web-app.js?63';
let telegramSdkPromise: Promise<TelegramWebApp | null> | null = null;

export function getTelegramWebApp() {
  if (typeof window === 'undefined') return null;
  return window.Telegram?.WebApp ?? null;
}

export function hasTelegramLaunchHint() {
  if (typeof window === 'undefined') return false;
  const query = new URLSearchParams(window.location.search);
  return query.get('telegram') === '1'
    || query.has('tgWebAppData')
    || /(?:^|[&#])tgWebAppData=/.test(window.location.hash);
}

export function loadTelegramWebAppSdk(timeoutMs = 4_000): Promise<TelegramWebApp | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return Promise.resolve(null);
  const available = getTelegramWebApp();
  if (available) return Promise.resolve(available);
  if (!hasTelegramLaunchHint()) return Promise.resolve(null);
  if (telegramSdkPromise) return telegramSdkPromise;

  const pending = new Promise<TelegramWebApp | null>((resolve, reject) => {
    let settled = false;
    let script = document.getElementById(telegramSdkId) as HTMLScriptElement | null;
    const created = !script;
    if (!script) {
      script = document.createElement('script');
      script.id = telegramSdkId;
      script.src = telegramSdkUrl;
      script.async = true;
      script.dataset.foundersTelegramSdk = 'true';
    }

    const cleanup = () => {
      window.clearTimeout(timeout);
      script?.removeEventListener('load', handleLoad);
      script?.removeEventListener('error', handleError);
    };
    const finish = () => {
      if (settled) return;
      const webApp = getTelegramWebApp();
      if (!webApp) {
        fail(new Error('Telegram SDK загрузился, но WebApp API недоступен.'));
        return;
      }
      settled = true;
      cleanup();
      resolve(webApp);
    };
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (script?.dataset.foundersTelegramSdk === 'true') script.remove();
      reject(error);
    };
    const handleLoad = () => finish();
    const handleError = () => fail(new Error('Не удалось загрузить Telegram WebApp SDK.'));
    const timeout = window.setTimeout(() => {
      if (getTelegramWebApp()) finish();
      else fail(new Error('Telegram WebApp SDK не ответил вовремя.'));
    }, Math.max(1_000, timeoutMs));

    script.addEventListener('load', handleLoad, { once: true });
    script.addEventListener('error', handleError, { once: true });
    if (created) document.head.appendChild(script);
    else if (getTelegramWebApp()) finish();
  });

  telegramSdkPromise = pending;
  void pending.catch(() => {
    if (telegramSdkPromise === pending) telegramSdkPromise = null;
  });
  return pending;
}

export function prepareTelegramWebApp(webApp: TelegramWebApp) {
  try { webApp.ready(); } catch { /* Telegram host may still be initializing. */ }
  try { webApp.expand(); } catch { /* Expansion is optional on older clients. */ }
}
