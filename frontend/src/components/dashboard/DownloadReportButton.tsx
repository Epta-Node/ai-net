import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { FileDown, FileJson } from 'lucide-react'
import { useTaskExport } from '../../hooks/useTaskExport'
import { PDFPreviewModal } from './PDFPreviewModal'

export interface DownloadReportButtonProps {
  taskId: string
  /** Task status; exports only exist for completed tasks. */
  status: string | undefined
}

const buttonClass =
  'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-[var(--surface-elevated)] hover:bg-[var(--surface-muted)] border border-[var(--border-strong)] transition focus-visible:ring-2 aria-disabled:opacity-50 aria-disabled:cursor-not-allowed'

/**
 * "Download Report" (PDF, previewed first) and "Download as JSON" for a task
 * (#1021).
 *
 * Until the task completes the backend answers 422, so both buttons are
 * `aria-disabled` with a "Task still running" tooltip rather than natively
 * `disabled`: a disabled button cannot be focused, which would hide the
 * explanation from keyboard and screen-reader users.
 */
export function DownloadReportButton({ taskId, status }: DownloadReportButtonProps) {
  const { t } = useTranslation()
  const tooltipId = useId()
  const disabledTooltip = t('export.taskStillRunning')
  const completed = status === 'completed'
  const { pending, progress, pdfUrl, downloadPdfReport, downloadJson, closePreview } = useTaskExport(taskId)
  const busy = pending !== null
  const blocked = !completed || busy

  const guard = (action: () => Promise<void>) => () => {
    if (blocked) return
    void action()
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="relative flex items-center gap-2 group">
        <button
          type="button"
          data-testid="download-report"
          className={buttonClass}
          aria-disabled={blocked || undefined}
          aria-describedby={!completed ? tooltipId : undefined}
          title={!completed ? disabledTooltip : undefined}
          onClick={guard(downloadPdfReport)}
        >
          <FileDown size={12} aria-hidden="true" />
          <span>{pending === 'pdf' ? t('export.preparingReport') : t('export.downloadReport')}</span>
        </button>
        <button
          type="button"
          data-testid="download-json"
          className={buttonClass}
          aria-disabled={blocked || undefined}
          aria-describedby={!completed ? tooltipId : undefined}
          title={!completed ? disabledTooltip : undefined}
          onClick={guard(downloadJson)}
        >
          <FileJson size={12} aria-hidden="true" />
          <span>{pending === 'json' ? t('export.downloadingJson') : t('export.downloadJson')}</span>
        </button>
        {!completed && (
          <span
            id={tooltipId}
            role="tooltip"
            className="pointer-events-none absolute right-0 top-full mt-1 whitespace-nowrap rounded-md border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2 py-1 text-[11px] opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
          >
            {disabledTooltip}
          </span>
        )}
      </div>

      {busy && (
        <div className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]" data-testid="download-progress">
          <div
            role="progressbar"
            aria-label={pending === 'pdf' ? t('export.reportProgress') : t('export.jsonProgress')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress ?? undefined}
            className="h-1.5 w-28 overflow-hidden rounded-full bg-[var(--surface-muted)]"
          >
            <div
              className="h-full bg-[var(--accent-secondary)] transition-[width]"
              style={{ width: progress === null ? '100%' : `${progress}%`, opacity: progress === null ? 0.4 : 1 }}
            />
          </div>
          <span aria-hidden="true">{progress === null ? '…' : `${progress}%`}</span>
        </div>
      )}

      {pdfUrl && <PDFPreviewModal blobUrl={pdfUrl} taskId={taskId} onClose={closePreview} />}
    </div>
  )
}

export default DownloadReportButton
