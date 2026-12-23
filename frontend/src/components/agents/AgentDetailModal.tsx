import { useTranslation } from 'react-i18next'
import { BarChart3, ExternalLink } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { AgentRecord } from '../../types/api'
import { ReputationStars } from './ReputationStars'
import { AgentReputationTrend } from './AgentReputationTrend'
import { StatusChip } from '../common/StatusChip'
import { useAgentReputation } from '../../hooks/useAgentReputation'
import { formatDecimal } from '../../utils/format'
import styles from './AgentDetailModal.module.css'
import { Modal } from './Modal'

const STELLAR_EXPLORER = 'https://stellar.expert/explorer/testnet'

interface AgentDetailModalProps {
  agent: AgentRecord | null
  onClose: () => void
  inline?: boolean
}

export function AgentDetailModal({ agent, onClose }: AgentDetailModalProps) {
  const { t, i18n } = useTranslation()
  // Fetch reputation history for this agent (Issue #629)
  const { data: reputation } = useAgentReputation(agent?.id ?? '')

  if (!agent) return null

  return (
    <Modal
      open={!!agent}
      onClose={onClose}
      title={agent ? t('a11y.detailsFor', { name: agent.name }) : ''}
      data-testid="agent-detail-modal"
    >
      {agent && (
        <>
          <div className={styles.header}>
            <div>
              <h2 className={styles.title}>{agent.name}</h2>
              <code className={styles.id} title={agent.id}>
                {agent.id}
              </code>
            </div>
          </div>

          <dl className={styles.grid}>
          <div className={styles.field}>
            <dt>{t('common.status')}</dt>
            <dd>
              <StatusChip status={agent.status} />
            </dd>
          </div>

          <div className={styles.field}>
            <dt>{t('common.price')}</dt>
            <dd className={styles.value}>{formatDecimal(agent.price, i18n.language, 2)} XLM</dd>
          </div>

          <div className={styles.field}>
            <dt>{t('common.reputation')}</dt>
            <dd>
              <ReputationStars value={agent.reputation} />
            </dd>
          </div>

        {agent.endpoint && (
          <div className={styles.fieldWide}>
            <dt>{t('common.capabilities')}</dt>
            <dd className={styles.pills}>
              {agent.capabilities.length === 0 ? (
                <span className={styles.value}>—</span>
              ) : (
                agent.capabilities.map((cap) => (
                  <span key={cap} className={styles.pill}>
                    {cap}
                  </span>
                ))
              )}
            </dd>
          </div>
        )}

        <div className={styles.fieldWide}>
          <dt>Registration Transaction</dt>
          <dd>
            {agent.registrationTxHash ? (
              <a
                className={styles.txLink}
                href={`${STELLAR_EXPLORER}/tx/${agent.registrationTxHash}`}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="registration-tx-link"
              >
                <span className={styles.mono}>{agent.registrationTxHash}</span>
                <ExternalLink size={14} aria-hidden="true" />
              </a>
            ) : (
              <span className={styles.value}>Not available</span>
            )}
          </dd>
        </div>
      </dl>
    </div>
  )

          {agent.endpoint && (
            <div className={styles.fieldWide}>
              <dt>{t('agent.modal.endpoint')}</dt>
              <dd className={styles.mono}>{agent.endpoint}</dd>
            </div>
          )}

          <div className={styles.fieldWide}>
            <dt>{t('agent.modal.registrationTx')}</dt>
            <dd>
              {agent.registrationTxHash ? (
                <a
                  className={styles.txLink}
                  href={`${STELLAR_EXPLORER}/tx/${agent.registrationTxHash}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="registration-tx-link"
                >
                  <span className={styles.mono}>{agent.registrationTxHash}</span>
                  <ExternalLink size={14} aria-hidden="true" />
                </a>
              ) : (
                <span className={styles.value}>{t('common.notAvailable')}</span>
              )}
            </dd>
          </div>

          <div className={styles.fieldWide}>
            <dt>{t('agent.modal.lastSeen')}</dt>
            <dd className={styles.mono}>
              {agent.lastSeenAt ?? t('common.notAvailable')}
            </dd>
          </div>
          </dl>

          <Link
            className={styles.txLink}
            to={`/agents/${encodeURIComponent(agent.id)}/analytics`}
            data-testid="agent-analytics-link"
          >
            <BarChart3 size={14} aria-hidden="true" />
            {t('agent.modal.viewAnalytics')}
          </Link>

          {reputation && reputation.history && reputation.history.length > 0 && (
            <section aria-label={t('agent.modal.reputationTrend', { defaultValue: 'Reputation trend' })}>
              <AgentReputationTrend history={reputation.history} />
            </section>
          )}
        </>
      )}
    </Modal>
  )
}
