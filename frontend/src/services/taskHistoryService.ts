/**
 * Task list and cancellation calls for the task history page (#1017).
 *
 * `GET /api/tasks` and `DELETE /api/tasks/:id` scope by the `walletPublicKey`
 * header, so it is attached explicitly alongside the shared bearer header.
 */
import { apiClient } from './api';
import { readWalletSession } from './walletSession';
import {
  normalizeTaskRow,
  type RawTaskRow,
  type TaskSort,
  type TaskSummary,
} from '../utils/taskHistoryQuery';

export interface TaskListQuery {
  page: number;
  pageSize: number;
  /** Sent only when exactly one status is selected; the API takes one. */
  status?: string;
  q?: string;
  sort: TaskSort;
}

export interface TaskListPage {
  tasks: TaskSummary[];
  total: number;
  page: number;
  pageSize: number;
}

interface TaskListResponse {
  tasks?: RawTaskRow[];
  total?: number;
  page?: number;
  pageSize?: number;
}

function walletHeaders(): Record<string, string> {
  const publicKey = readWalletSession()?.publicKey;
  return publicKey ? { walletPublicKey: publicKey } : {};
}

export function buildTaskListPath(query: TaskListQuery): string {
  const params = new URLSearchParams({
    page: String(query.page),
    pageSize: String(query.pageSize),
  });
  if (query.status) params.set('status', query.status);
  if (query.q) params.set('q', query.q);
  // The API sorts by creation date only; other keys are applied client-side.
  if (query.sort.key === 'createdAt') params.set('sort', `createdAt:${query.sort.dir}`);
  return `/api/tasks?${params.toString()}`;
}

export async function fetchTaskPage(query: TaskListQuery): Promise<TaskListPage> {
  const body = await apiClient.get<TaskListResponse>(buildTaskListPath(query), {
    headers: walletHeaders(),
  });
  const rows = Array.isArray(body?.tasks) ? body.tasks : [];
  return {
    tasks: rows.map(normalizeTaskRow),
    total: typeof body?.total === 'number' ? body.total : rows.length,
    page: body?.page ?? query.page,
    pageSize: body?.pageSize ?? query.pageSize,
  };
}

export interface BulkCancelResult {
  cancelled: string[];
  failed: string[];
  /** Selected tasks that were not queued and so were left alone. */
  skipped: string[];
}

/** Cancels only the queued tasks in `tasks`; running/finished ones are skipped. */
export async function cancelQueuedTasks(tasks: readonly TaskSummary[]): Promise<BulkCancelResult> {
  const queued = tasks.filter((t) => t.status === 'queued');
  const skipped = tasks.filter((t) => t.status !== 'queued').map((t) => t.taskId);

  const results = await Promise.allSettled(
    queued.map((t) =>
      apiClient.delete(`/api/tasks/${encodeURIComponent(t.taskId)}`, { headers: walletHeaders() })
    )
  );

  const cancelled: string[] = [];
  const failed: string[] = [];
  results.forEach((result, i) => {
    (result.status === 'fulfilled' ? cancelled : failed).push(queued[i].taskId);
  });
  return { cancelled, failed, skipped };
}
