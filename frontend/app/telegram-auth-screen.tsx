'use client';

type TelegramAuthScreenProps = {
  state: 'loading' | 'unlinked' | 'error';
  message?: string;
  onRetry?: () => void;
};

export function TelegramAuthScreen({ state, message, onRetry }: TelegramAuthScreenProps) {
  const loading = state === 'loading';
  const unlinked = state === 'unlinked';

  return (
    <main className="auth-screen telegram-auth-screen">
      <div className="auth-machine auth-machine-left" aria-hidden="true" />
      <div className="auth-machine auth-machine-right" aria-hidden="true" />
      <section className="auth-card telegram-auth-card" aria-live="polite">
        <div className="auth-card-edge" aria-hidden="true" />
        <div className="auth-brand">
          <span className="brand-mark">FC</span>
          <span><strong>FOUNDERS CORE</strong><small>TELEGRAM STAFF ACCESS</small></span>
          <b>MINI APP</b>
        </div>
        <div className={`telegram-auth-symbol ${state}`} aria-hidden="true">{loading ? '···' : unlinked ? '↗' : '!'}</div>
        <div className="auth-copy telegram-auth-copy">
          <p className="eyebrow">SECURE ACCESS // TELEGRAM</p>
          <h1>{loading ? 'Проверяем доступ' : unlinked ? 'Нужна привязка' : 'Не удалось войти'}</h1>
          <p>{loading
            ? 'Сверяем Telegram-аккаунт с профилем сотрудника.'
            : unlinked
              ? message || 'Этот Telegram ещё не привязан к сотруднику Founders Core. Попросите владельца выдать одноразовый код в разделе «Команда».'
              : message || 'Откройте приложение повторно из бота. Если ошибка останется — сообщите владельцу.'}</p>
        </div>
        {unlinked && <p className="telegram-reopen-note">После привязки закройте Mini App и снова откройте Founders Core из бота — так Telegram выдаст свежие данные входа.</p>}
        {!loading && onRetry && <button className="primary-button auth-submit" type="button" onClick={onRetry}>{unlinked ? 'Проверить привязку' : 'Повторить проверку'}</button>}
        <p className="auth-footnote"><span>●</span> ДОСТУП ТОЛЬКО ДЛЯ СОТРУДНИКОВ</p>
      </section>
    </main>
  );
}
