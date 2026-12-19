import { useTranslation } from 'react-i18next'
import { Star } from 'lucide-react'
import styles from './AgentTable.module.css'
import { formatDecimal } from '../../utils/format'

interface ReputationStarsProps {
  /** Reputation score on a 0-5 scale. */
  value: number
}

/**
 * Renders a 0-5 star reputation rating. Each whole point fills a star; a
 * fractional remainder fills the next star proportionally via a clip overlay.
 */
export function ReputationStars({ value }: ReputationStarsProps) {
  const { t, i18n } = useTranslation()
  const clamped = Math.max(0, Math.min(5, value))
  const formatted = formatDecimal(clamped, i18n.language, 1)
  const label = t('a11y.ratingOutOfFive', { value: formatted })

  return (
    <span
      className={styles.stars}
      role="img"
      aria-label={label}
      title={label}
      data-testid="reputation-stars"
    >
      {Array.from({ length: 5 }, (_, i) => {
        const fill = Math.max(0, Math.min(1, clamped - i))
        return (
          <span key={i} className={styles.starWrap}>
            <Star size={14} className={styles.starBg} aria-hidden="true" />
            {fill > 0 && (
              <span className={styles.starFill} style={{ width: `${fill * 100}%` }}>
                <Star size={14} className={styles.starFg} aria-hidden="true" />
              </span>
            )}
          </span>
        )
      })}
      <span className={styles.starValue}>{formatted}</span>
    </span>
  )
}
