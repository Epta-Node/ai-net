import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { downloadTaskExport, exportFilename, TaskExportError } from './exportService'
import { writeWalletSession, clearWalletSession } from './walletSession'

class FakeXHR {
  static last: FakeXHR
  status = 0
  response: unknown = null
  responseType = ''
  url = ''
  headers: Record<string, string> = {}
  onprogress: ((e: ProgressEvent) => void) | null = null
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  open(_m: string, url: string) {
    this.url = url
  }
  setRequestHeader(k: string, v: string) {
    this.headers[k] = v
  }
  send() {
    FakeXHR.last = this
  }
  abort() {
    this.onabort?.()
  }
}

beforeEach(() => vi.stubGlobal('XMLHttpRequest', FakeXHR))
afterEach(() => {
  vi.unstubAllGlobals()
  clearWalletSession()
})

describe('downloadTaskExport', () => {
  it('sends the wallet Authorization header and resolves the blob', async () => {
    writeWalletSession({ publicKey: 'GOWNER', method: 'freighter', network: null })
    const blob = new Blob(['x'])
    const done = downloadTaskExport('t/1', 'pdf')
    expect(FakeXHR.last.url).toBe('/api/tasks/t%2F1/export?format=pdf')
    expect(FakeXHR.last.headers.Authorization).toBe('Bearer GOWNER')
    FakeXHR.last.status = 200
    FakeXHR.last.response = blob
    FakeXHR.last.onload?.()
    await expect(done).resolves.toBe(blob)
  })

  it('reports null progress when the size is unknown', () => {
    const onProgress = vi.fn()
    void downloadTaskExport('t1', 'json', { onProgress }).catch(() => {})
    FakeXHR.last.onprogress?.({ lengthComputable: false, loaded: 10, total: 0 } as ProgressEvent)
    expect(onProgress).toHaveBeenLastCalledWith(null)
  })

  it.each([
    [403, 'forbidden'],
    [404, 'not-found'],
    [422, 'not-completed'],
    [500, 'http'],
  ])('classifies HTTP %i as %s', async (status, kind) => {
    const done = downloadTaskExport('t1', 'pdf')
    FakeXHR.last.status = status
    FakeXHR.last.onload?.()
    const err = await done.catch((e) => e)
    expect(err).toBeInstanceOf(TaskExportError)
    expect(err.kind).toBe(kind)
  })

  it('aborts via AbortSignal', async () => {
    const controller = new AbortController()
    const done = downloadTaskExport('t1', 'pdf', { signal: controller.signal })
    controller.abort()
    await expect(done).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('exportFilename', () => {
  it('matches the backend names', () => {
    expect(exportFilename('abc', 'pdf')).toBe('report-abc.pdf')
    expect(exportFilename('abc', 'json')).toBe('task-abc.json')
  })
})
