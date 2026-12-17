import { readWalletSession } from './walletSession'
import { getTraceparent } from './tracing'

/** Formats served by `GET /api/tasks/:id/export` (backend issue #1005). */
export type TaskExportFormat = 'pdf' | 'json'

export type TaskExportErrorKind = 'forbidden' | 'not-completed' | 'not-found' | 'network' | 'http'

/** A failed export download, classified so the UI can pick the right message. */
export class TaskExportError extends Error {
  readonly kind: TaskExportErrorKind
  readonly status: number

  constructor(kind: TaskExportErrorKind, status: number, message: string) {
    super(message)
    this.name = 'TaskExportError'
    this.kind = kind
    this.status = status
  }
}

export interface TaskExportOptions {
  /**
   * Download progress from 0 to 100, or `null` while the size is unknown (no
   * Content-Length), so the UI can show an indeterminate state instead of
   * jumping straight from 0 to 100.
   */
  onProgress?: (percent: number | null) => void
  signal?: AbortSignal
}

const BASE_URL = import.meta.env.VITE_API_BASE_URL || ''

export function taskExportUrl(taskId: string, format: TaskExportFormat): string {
  return `${BASE_URL}/api/tasks/${encodeURIComponent(taskId)}/export?format=${format}`
}

function classify(status: number): TaskExportError {
  switch (status) {
    case 403:
      return new TaskExportError('forbidden', status, 'You do not own this task')
    case 404:
      return new TaskExportError('not-found', status, 'Task not found')
    case 422:
      return new TaskExportError('not-completed', status, 'Task still running')
    default:
      return new TaskExportError('http', status, `Export failed (HTTP ${status})`)
  }
}

/**
 * Download a task export as a Blob (#1021).
 *
 * Uses XMLHttpRequest rather than fetch because only XHR exposes download
 * `progress` events, which drive the 0–100% indicator. The request carries the
 * same wallet Authorization header and traceparent as the rest of the API
 * client.
 */
export function downloadTaskExport(
  taskId: string,
  format: TaskExportFormat,
  { onProgress, signal }: TaskExportOptions = {},
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('GET', taskExportUrl(taskId, format))
    xhr.responseType = 'blob'
    xhr.setRequestHeader('traceparent', getTraceparent())
    const publicKey = readWalletSession()?.publicKey
    if (publicKey) xhr.setRequestHeader('Authorization', `Bearer ${publicKey}`)

    onProgress?.(0)

    xhr.onprogress = (event: ProgressEvent) => {
      if (!onProgress) return
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)))
      } else {
        onProgress(null)
      }
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100)
        resolve(xhr.response as Blob)
      } else {
        reject(classify(xhr.status))
      }
    }

    xhr.onerror = () => {
      reject(new TaskExportError('network', 0, 'Network error while downloading the export'))
    }

    xhr.onabort = () => {
      reject(new DOMException('Export download aborted', 'AbortError'))
    }

    if (signal) {
      if (signal.aborted) {
        xhr.abort()
        return
      }
      signal.addEventListener('abort', () => xhr.abort(), { once: true })
    }

    xhr.send()
  })
}

/** `report-<taskId>.pdf` / `task-<taskId>.json`, matching the backend's names. */
export function exportFilename(taskId: string, format: TaskExportFormat): string {
  return format === 'pdf' ? `report-${taskId}.pdf` : `task-${taskId}.json`
}
