'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Dashboard } from './dashboard';
import { parseDashboardDeepLink } from './dashboard-deep-link';
import { LoginScreen } from './login-screen';
import { TelegramAuthScreen } from './telegram-auth-screen';
import { getTelegramWebApp, hasTelegramLaunchHint, loadTelegramWebAppSdk, prepareTelegramWebApp } from './telegram-web-app';
import type { DashboardDeepLink, SessionUser } from './types';

type SessionResponse = { authenticated: boolean; user?: SessionUser };
type TelegramState = 'inactive' | 'loading' | 'unlinked' | 'error';

export default function Home() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [telegramMode, setTelegramMode] = useState(false);
  const [telegramState, setTelegramState] = useState<TelegramState>('inactive');
  const [telegramMessage, setTelegramMessage] = useState('');
  const [dashboardDeepLink, setDashboardDeepLink] = useState<DashboardDeepLink>({});
  const telegramAuthInFlightRef = useRef(false);

  const refreshSession = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/session', { cache: 'no-store', credentials: 'include' });
      const data = await response.json() as SessionResponse;
      setUser(data.authenticated && data.user ? data.user : null);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const authenticateTelegram = useCallback(async () => {
    if (telegramAuthInFlightRef.current) return;
    const webApp = getTelegramWebApp();
    if (!webApp?.initData) {
      setTelegramState('error');
      setTelegramMessage('Telegram не передал данные запуска. Закройте это окно и откройте Founders Core кнопкой внутри бота.');
      setLoading(false);
      return;
    }

    telegramAuthInFlightRef.current = true;
    prepareTelegramWebApp(webApp);
    setTelegramState('loading');
    setTelegramMessage('');
    setLoading(true);
    try {
      const response = await fetch('/api/auth/telegram', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ initData: webApp.initData }),
      });
      const data = await response.json() as { authenticated?: boolean; user?: SessionUser; error?: string };
      if (!response.ok) {
        setUser(null);
        setTelegramMessage(data.error || 'Telegram-аккаунт не привязан к сотруднику.');
        setTelegramState(response.status === 403 ? 'unlinked' : 'error');
        return;
      }

      if (data.user) {
        setUser(data.user);
      } else {
        const sessionResponse = await fetch('/api/session', { cache: 'no-store', credentials: 'include' });
        const session = await sessionResponse.json() as SessionResponse;
        if (!sessionResponse.ok || !session.authenticated || !session.user) throw new Error('Сервер не создал сеанс сотрудника.');
        setUser(session.user);
      }
      setTelegramState('inactive');
    } catch (caught) {
      setUser(null);
      setTelegramState('error');
      setTelegramMessage(caught instanceof Error ? caught.message : 'Нет соединения с сервером.');
    } finally {
      telegramAuthInFlightRef.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    async function initialize() {
      const deepLink = parseDashboardDeepLink(window.location.search);
      setDashboardDeepLink(deepLink);
      if (deepLink.section || deepLink.action) {
        const cleanedUrl = new URL(window.location.href);
        cleanedUrl.searchParams.delete('section');
        cleanedUrl.searchParams.delete('action');
        window.history.replaceState(window.history.state, '', `${cleanedUrl.pathname}${cleanedUrl.search}${cleanedUrl.hash}`);
      }
      const hinted = hasTelegramLaunchHint();
      let webApp = getTelegramWebApp();
      if (hinted || webApp?.initData) setTelegramMode(true);

      if (hinted && !webApp?.initData) {
        try {
          await loadTelegramWebAppSdk();
          webApp = getTelegramWebApp();
        } catch (caught) {
          if (!cancelled) {
            setTelegramState('error');
            setTelegramMessage(caught instanceof Error ? caught.message : 'Не удалось запустить Telegram Mini App.');
            setLoading(false);
          }
          return;
        }
        for (let attempt = 0; attempt < 10 && !webApp?.initData; attempt += 1) {
          await new Promise<void>((resolve) => {
            retryTimer = setTimeout(resolve, 250);
          });
          if (cancelled) return;
          webApp = getTelegramWebApp();
        }
      }

      if (cancelled) return;
      if (webApp?.initData) {
        await authenticateTelegram();
        return;
      }
      if (hinted) {
        setTelegramState('error');
        setTelegramMessage('Откройте Founders Core кнопкой Mini App внутри Telegram-бота — обычная ссылка не содержит защищённых данных входа.');
        setLoading(false);
        return;
      }

      try {
        const response = await fetch('/api/session', { cache: 'no-store', credentials: 'include' });
        const data = await response.json() as SessionResponse;
        if (!cancelled) setUser(data.authenticated && data.user ? data.user : null);
      } catch {
        if (!cancelled) setUser(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    initialize();
    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [authenticateTelegram]);

  useEffect(() => {
    function clearExpiredSession() {
      if (telegramMode) {
        setTelegramState('loading');
        setTelegramMessage('Обновляем защищённый сеанс Telegram…');
        void authenticateTelegram();
        return;
      }
      setUser(null);
    }
    window.addEventListener('founders:unauthorized', clearExpiredSession);
    return () => window.removeEventListener('founders:unauthorized', clearExpiredSession);
  }, [authenticateTelegram, telegramMode]);

  if (telegramState !== 'inactive') return <TelegramAuthScreen state={telegramState} message={telegramMessage} onRetry={telegramState === 'loading' ? undefined : telegramState === 'unlinked' ? authenticateTelegram : () => window.location.reload()} />;
  if (loading) {
    return <main className="auth-screen"><div className="auth-card auth-loading"><span className="brand-mark">FC</span><p>Загружаем рабочее пространство…</p></div></main>;
  }
  if (!user) return <LoginScreen onAuthenticated={refreshSession} />;
  return <Dashboard key={user.id} user={user} initialDeepLink={dashboardDeepLink} onSignedOut={() => {
    setUser(null);
    if (telegramMode) {
      setTelegramState('error');
      setTelegramMessage('Сеанс завершён. Закройте Mini App и откройте Founders Core повторно из бота.');
    }
  }} />;
}
