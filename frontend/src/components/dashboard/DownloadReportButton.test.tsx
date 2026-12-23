/**
 * Task report downloads (#1021). XMLHttpRequest is replaced by a fake that
 * emits progress events, so the 0 → 100% indicator can be asserted.
 */
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { DownloadReportButton } from './DownloadReportButton'

const { showToast } = vi.hoisted(() => ({ showToast: vi.fn() }))
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ showToast }) }))

class FakeXHR {
  static instances: FakeXHR[] = []
  method = ''
  url = ''
  status = 0
  responseType = ''
  response: unknown = null
  headers: Record<string, string> = {}
  onprogress: ((e: ProgressEvent) => void) | null = null
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  open(method: string, url: string) {
    this.method = method
    this.url = url
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value
  }
  send() {
    FakeXHR.instances.push(this)
  }
  abort() {
    this.onabort?.()
  }
  progress(loaded: number, total: number) {
    this.onprogress?.({ lengthComputable: true, loaded, total } as ProgressEvent)
  }
  respond(status: number, body: Blob | null) {
    this.status = status
    this.response = body
    this.onload?.()
  }
  fail() {
    this.onerror?.()
  }
}

const TASK_ID = 'task-123'
const latest = () => FakeXHR.instances[FakeXHR.instances.length - 1]
const progressbar = () => screen.getByRole('progressbar')

let createObjectURL: ReturnType<typeof vi.fn>
let revokeObjectURL: ReturnType<typeof vi.fn>

beforeEach(() => {
  FakeXHR.instances = []
  showToast.mockReset()
  vi.stubGlobal('XMLHttpRequest', FakeXHR)
  createObjectURL = vi.fn(() => 'blob:report')
  revokeObjectURL = vi.fn()
  URL.createObjectURL = createObjectURL as unknown as typeof URL.createObjectURL
  URL.revokeObjectURL = revokeObjectURL as unknown as typeof URL.revokeObjectURL
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('DownloadReportButton', () => {
  it('is aria-disabled with a "Task still running" tooltip until the task completes', () => {
    render(<DownloadReportButton taskId={TASK_ID} status="running" />)

    const button = screen.getByRole('button', { name: /download report/i })
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).toHaveAccessibleDescription('Task still running')
    expect(screen.getByRole('tooltip')).toHaveTextContent('Task still running')

    fireEvent.click(button)
    expect(FakeXHR.instances).toHaveLength(0)
  })

  it('shows progress rising from 0% to 100%, then previews the PDF in an iframe', async () => {
    render(<DownloadReportButton taskId={TASK_ID} status="completed" />)

    const button = screen.getByRole('button', { name: /download report/i })
    expect(button).not.toHaveAttribute('aria-disabled')
    fireEvent.click(button)

    const xhr = latest()
    expect(xhr.url).toBe(`/api/tasks/${TASK_ID}/export?format=pdf`)
    expect(xhr.responseType).toBe('blob')
    expect(progressbar()).toHaveAttribute('aria-valuenow', '0')

    act(() => xhr.progress(250, 1000))
    expect(progressbar()).toHaveAttribute('aria-valuenow', '25')
    act(() => xhr.progress(1000, 1000))
    expect(progressbar()).toHaveAttribute('aria-valuenow', '100')

    act(() => xhr.respond(200, new Blob(['%PDF'], { type: 'application/pdf' })))

    const frame = await screen.findByTestId('pdf-preview-frame')
    expect(frame.tagName).toBe('IFRAME')
    expect(frame).toHaveAttribute('src', 'blob:report')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('downloads report-<taskId>.pdf from the modal and revokes the URL on close', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    render(<DownloadReportButton taskId={TASK_ID} status="completed" />)

    fireEvent.click(screen.getByRole('button', { name: /download report/i }))
    act(() => latest().respond(200, new Blob(['%PDF'], { type: 'application/pdf' })))
    await screen.findByTestId('pdf-preview-frame')

    click.mockClear()
    fireEvent.click(screen.getByTestId('pdf-preview-download'))
    const downloaded = click.mock.contexts.at(-1) as HTMLAnchorElement | undefined
    expect(downloaded?.download).toBe(`report-${TASK_ID}.pdf`)
    expect(downloaded?.href).toBe('blob:report')
    expect(revokeObjectURL).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('pdf-preview-close'))
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:report')
    expect(screen.queryByRole('dialog')).toBeNull()
    click.mockRestore()
  })

  it('"Download as JSON" saves task-<taskId>.json', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const downloaded = () => click.mock.contexts.at(-1) as HTMLAnchorElement | undefined
    render(<DownloadReportButton taskId={TASK_ID} status="completed" />)

    fireEvent.click(screen.getByRole('button', { name: /download as json/i }))
    expect(latest().url).toBe(`/api/tasks/${TASK_ID}/export?format=json`)
    act(() => latest().respond(200, new Blob(['{}'], { type: 'application/json' })))

    await waitFor(() => expect(downloaded()?.download).toBe(`task-${TASK_ID}.json`))
    click.mockRestore()
  })

  it('shows "You do not own this task" for a 403', async () => {
    render(<DownloadReportButton taskId={TASK_ID} status="completed" />)

    fireEvent.click(screen.getByRole('button', { name: /download report/i }))
    act(() => latest().respond(403, null))

    await waitFor(() => expect(showToast).toHaveBeenCalledWith('You do not own this task', 'error'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows a toast on a network error', async () => {
    render(<DownloadReportButton taskId={TASK_ID} status="completed" />)

    fireEvent.click(screen.getByRole('button', { name: /download report/i }))
    act(() => latest().fail())

    await waitFor(() =>
      expect(showToast).toHaveBeenCalledWith(expect.stringMatching(/network error/i), 'error'),
    )
  })
})
