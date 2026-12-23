import { useCallback, useEffect, useRef, useState } from 'react'
import {
  downloadTaskExport,
  exportFilename,
  TaskExportError,
  type TaskExportFormat,
} from '../services/exportService'
import { downloadBlob } from '../utils/download'
import { useToast } from '../context/ToastContext'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'

export interface TaskExportState {
  /** Which export is in flight, if any. */
  pending: TaskExportFormat | null
  /** 0–100 while the size is known, `null` while it is not. */
  progress: number | null
  /** Object URL of the downloaded PDF, set once the preview can open. */
  pdfUrl: string | null
}

/** User-facing message for a failed export (#1021). */
export function exportErrorMessage(err: unknown, t: TFunction): string {
  if (err instanceof TaskExportError) {
    if (err.kind === 'forbidden') return t('export.error.forbidden')
    if (err.kind === 'network') return t('export.error.network')
    if (err.kind === 'not-found') return t('export.error.notFound')
    if (err.kind === 'not-completed') return t('export.taskStillRunning')
  }
  return t('export.error.generic')
}

/**
 * Drives the task report downloads (#1021): fetches the PDF into an object URL
 * for the preview modal, downloads JSON straight to disk, and reports progress
 * and errors (as toasts) along the way.
 */
export function useTaskExport(taskId: string) {
  const { showToast } = useToast()
  const { t } = useTranslation()
  const [state, setState] = useState<TaskExportState>({ pending: null, progress: null, pdfUrl: null })
  const abortRef = useRef<AbortController | null>(null)

  // Abort an in-flight download when the page unmounts.
  useEffect(() => () => abortRef.current?.abort(), [])

  const run = useCallback(
    async (format: TaskExportFormat): Promise<Blob | null> => {
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      setState((s) => ({ ...s, pending: format, progress: 0 }))
      try {
        return await downloadTaskExport(taskId, format, {
          signal: controller.signal,
          onProgress: (progress) => setState((s) => ({ ...s, progress })),
        })
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return null
        showToast(exportErrorMessage(err, t), 'error')
        return null
      } finally {
        if (abortRef.current === controller) abortRef.current = null
        setState((s) => ({ ...s, pending: null }))
      }
    },
    [taskId, showToast, t],
  )

  const downloadPdfReport = useCallback(async () => {
    const blob = await run('pdf')
    if (!blob) return
    const pdf = blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' })
    setState((s) => ({ ...s, pdfUrl: URL.createObjectURL(pdf) }))
  }, [run])

  const downloadJson = useCallback(async () => {
    const blob = await run('json')
    if (blob) downloadBlob(blob, exportFilename(taskId, 'json'))
  }, [run, taskId])

  /** Close the preview and release the PDF's object URL. */
  const closePreview = useCallback(() => {
    setState((s) => {
      if (s.pdfUrl) URL.revokeObjectURL(s.pdfUrl)
      return { ...s, pdfUrl: null }
    })
  }, [])

  return { ...state, downloadPdfReport, downloadJson, closePreview }
}
