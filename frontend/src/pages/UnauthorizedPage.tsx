import React from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';

/**
 * 401 route state (#731).
 *
 * Rendered when the API reports an expired/invalid session or a route requires
 * authentication. The primary action sends the visitor into the connect-wallet
 * flow; the attempted location is preserved so the connect flow can return.
 */
export const UnauthorizedPage: React.FC = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;

  return (
    <div
      role="alert"
      aria-live="assertive"
      data-testid="unauthorized-page"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '60vh',
        padding: '2rem',
        textAlign: 'center',
        color: 'var(--text-primary)',
      }}
    >
      <ShieldAlert size={44} style={{ color: 'var(--status-warning)', marginBottom: 16 }} />
      <h1 style={{ fontSize: '2rem', fontWeight: 'bold', marginBottom: '1rem' }}>
        {t('page.unauthorized.title', { defaultValue: 'Sign in required' })}
      </h1>
      <p
        style={{
          fontSize: '1rem',
          color: 'var(--text-secondary)',
          maxWidth: '480px',
          marginBottom: '2rem',
          lineHeight: 1.5,
        }}
      >
        {t('page.unauthorized.body', {
          defaultValue: 'Your session expired or you are not signed in. Connect your wallet to continue.',
        })}
      </p>

      <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', justifyContent: 'center' }}>
        <Link
          to="/wallet"
          state={from ? { from } : undefined}
          style={{
            padding: '0.6rem 1.25rem',
            borderRadius: '6px',
            backgroundColor: 'var(--accent-info)',
            color: 'var(--text-inverse, var(--text-primary))',
            fontWeight: 500,
            fontSize: '0.9rem',
            textDecoration: 'none',
          }}
        >
          {t('wallet.connectWithFreighter', { defaultValue: 'Connect wallet' })}
        </Link>
        <Link
          to="/"
          style={{
            padding: '0.6rem 1.25rem',
            borderRadius: '6px',
            border: '1px solid var(--border-color)',
            color: 'var(--text-primary)',
            fontWeight: 500,
            fontSize: '0.9rem',
            textDecoration: 'none',
          }}
        >
          {t('page.unauthorized.goHome', { defaultValue: 'Back to home' })}
        </Link>
      </div>
    </div>
  );
};

export default UnauthorizedPage;
