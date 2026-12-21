import React from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';

export const NotFoundPage: React.FC = () => {
    const { t } = useTranslation();
    const { pathname } = useLocation();

    return (
        <div style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: '60vh',
            padding: '2rem',
            textAlign: 'center',
            color: 'var(--text-primary)',
            backgroundColor: 'var(--bg-primary)'
        }}>

            <h1 style={{
                fontSize: '2.5rem',
                fontWeight: 'bold',
                marginBottom: '1rem',
                color: 'var(--text-primary)'
            }}>
            {t('page.notFound.title')}
            </h1>

            <p style={{
                fontSize: '1rem',
                color: 'var(--text-secondary)',
                maxWidth: '480px',
                marginBottom: '2rem',
                lineHeight: '1.5'
            }}>
            {t('page.notFound.body')}
            </p>

            <div style={{
                display: 'flex',
                gap: '1rem',
                flexWrap: 'wrap',
                justifyContent: 'center'
            }}>

                <Link to="/dashboard" style={{
                padding: '0.6rem 1.25rem',
                borderRadius: '6px',
                backgroundColor: 'var(--accent-info)',
                color: 'var(--text-primary, var(--text-inverse))',
                fontWeight: '500',
                fontSize: '0.9rem',
                textDecoration: 'none',
                display: 'inline-block'
            }}>
            {t('page.notFound.goDashboard')}
            </Link>

            <Link to="/tasks" style={{
                padding: '0.6rem 1.25rem',
                borderRadius: '6px',
                border: '1px solid var(--border-color)',
                backgroundColor: 'transparent',
                color: 'var(--text-primary)',
                fontWeight: '500',
                fontSize: '0.9rem',
                textDecoration: 'none',
                display: 'inline-block'
            }}>
            Tasks
            </Link>
            <Link to="/agents" style={{
                padding: '0.6rem 1.25rem',
                borderRadius: '6px',
                border: '1px solid var(--border-color)',
                backgroundColor: 'transparent',
                color: 'var(--text-primary)',
                fontWeight: '500',
                fontSize: '0.9rem',
                textDecoration: 'none',
                display: 'inline-block'
            }}>
            Agents
            </Link>
            <Link to="/wallet" style={{
                padding: '0.6rem 1.25rem',
                borderRadius: '6px',
                border: '1px solid var(--border-color)',
                backgroundColor: 'transparent',
                color: 'var(--text-primary)',
                fontWeight: '500',
                fontSize: '0.9rem',
                textDecoration: 'none',
                display: 'inline-block'
            }}>
            Wallet
            </Link>
            <Link to="/" style={{
                padding: '0.6rem 1.25rem',
                borderRadius: '6px',
                border: '1px solid var(--border-color)',
                backgroundColor: 'transparent',
                color: 'var(--text-primary)',
                fontWeight: '500',
                fontSize: '0.9rem',
                textDecoration: 'none',
                display: 'inline-block'
            }}>
            {t('page.notFound.goHome')}
            </Link>
        </div>
            <p style={{ marginTop: '1.5rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                Requested path: <code>{pathname}</code>
            </p>
    </div>
    );
};

export default NotFoundPage;
