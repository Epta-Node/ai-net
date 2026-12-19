import React from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ShieldX } from 'lucide-react';

/**
 * 403 route state (#731).
 *
 * Rendered when the API reports that the authenticated wallet may not access a
 * resource. Unlike 401 this is not fixed by signing in again, so the primary
 * action is to leave the page rather than to reconnect.
 */
export const ForbiddenPage: React.FC = () => {
  const { t } = useTranslation();

  return (
    <div
      role="alert"
      data-testid="forbidden-page"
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
      <ShieldX size={44} style={{ color: 'var(--status-danger-text, var(--danger))', marginBottom: 16 }} />
      <h1 style={{ fontSize: '2rem', fontWeight: 'bold', marginBottom: '1rem' }}>
        {t('page.forbidden.title', { defaultValue: 'Access denied' })}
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
        {t('page.forbidden.body', {
          defaultValue: 'You do not have permission to view this resource.',
        })}
      </p>

      <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', justifyContent: 'center' }}>
        <Link
          to="/dashboard"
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
          {t('page.forbidden.goDashboard', { defaultValue: 'Go to dashboard' })}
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
          {t('page.forbidden.goHome', { defaultValue: 'Back to home' })}
        </Link>
      </div>
    </div>
  );
};

export default ForbiddenPage;
