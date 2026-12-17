import { useEffect, useId } from 'react'
import { useTranslation } from 'react-i18next'
import { createPortal } from 'react-dom'
import { Download, X } from 'lucide-react'
import { useFocusTrap } from '../../hooks/useFocusTrap'
import { downloadObjectUrl } from '../../utils/download'
import { exportFilename } from '../../services/exportService'

export interface PDFPreviewModalProps {
  /** Object URL of the PDF blob. The caller revokes it via `onClose`. */
  blobUrl: string
  taskId: string
  /** Called on Close / Esc / backdrop click; must revoke `blobUrl`. */
  onClose: () => void
}

/**
 * In-browser preview of a task's PDF report before saving it (#1021).
 * Focus is trapped while open and returned to the trigger on close.
 */
export function PDFPreviewModal({ blobUrl, taskId, onClose }: PDFPreviewModalProps) {
  const { t } = useTranslation()
  const ref = useFocusTrap<HTMLDivElement>(true)
  const titleId = useId()
  const filename = exportFilename(taskId, 'pdf')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return createPortal(
    <div
      data-testid="pdf-preview-backdrop"
      onClick={(e) => e.target === e.currentTarget && onClose()}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        display: 'grid',
        placeItems: 'center',
        background: 'var(--surface-scrim)',
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        style={{
          width: 'min(900px, calc(100vw - 32px))',
          height: 'min(85vh, 1000px)',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          padding: 16,
          background: 'var(--surface-elevated)',
          color: 'var(--text-primary)',
          border: '1px solid var(--border-primary)',
          borderRadius: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <h2 id={titleId} style={{ margin: 0, fontSize: '1rem' }}>
            {t('export.previewTitle')}
          </h2>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              data-testid="pdf-preview-download"
              onClick={() => downloadObjectUrl(blobUrl, filename)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-[var(--border-strong)] focus-visible:ring-2"
            >
              <Download size={14} aria-hidden="true" />
              {t('export.download')}
            </button>
            <button
              type="button"
              data-testid="pdf-preview-close"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-[var(--border-strong)] focus-visible:ring-2"
            >
              <X size={14} aria-hidden="true" />
              {t('export.close')}
            </button>
          </div>
        </div>
        <iframe
          src={blobUrl}
          title={t('export.previewFrameTitle', { id: taskId })}
          data-testid="pdf-preview-frame"
          style={{ flex: 1, width: '100%', border: '1px solid var(--border-primary)', borderRadius: 8 }}
        />
      </div>
    </div>,
    document.body,
  )
}

export default PDFPreviewModal
