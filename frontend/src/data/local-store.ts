import { SEED_ROWS } from './seed'
import type { BatchState, EntryRow } from './types'

// 本地持久化：数据放在 localStorage 里，刷新、关掉再打开都还在。
const STORAGE_KEY = 'build-trace-desk:entries'
const BATCH_KEY = 'build-trace-desk:batches'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

// 多窗口/多标签页共享同一份 localStorage：每次读取都以最新内容为准，
// 内存中的 cache 只是一个可失效的缓存，别的窗口写入后会立即被感知到。
let cache: Record<string, EntryRow[]> | null = null
let cacheRaw: string | null = null

function readStorage(): Record<string, EntryRow[]> {
  const fallback = clone(SEED_ROWS)
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, EntryRow[]>
    return { ...fallback, ...parsed }
  } catch {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
}

export function allRows(): Record<string, EntryRow[]> {
  if (typeof window === 'undefined' || !window.localStorage) {
    if (cache === null) cache = readStorage()
    return cache
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (cache === null || raw !== cacheRaw) {
    cache = readStorage()
    cacheRaw = typeof window === 'undefined' ? null : window.localStorage.getItem(STORAGE_KEY)
  }
  return cache ?? readStorage()
}

export function listRows(key: string): EntryRow[] {
  return allRows()[key] ?? []
}

export function saveRows(key: string, rows: EntryRow[]): void {
  const next = { ...allRows(), [key]: rows }
  cache = next
  if (typeof window !== 'undefined' && window.localStorage) {
    const serialized = JSON.stringify(next)
    window.localStorage.setItem(STORAGE_KEY, serialized)
    cacheRaw = serialized
  }
}

export function resetRows(key: string): EntryRow[] {
  const rows = clone(SEED_ROWS[key] ?? [])
  saveRows(key, rows)
  return rows
}

export function storageKey(): string {
  return STORAGE_KEY
}

// ===== 批量办理状态持久化 =====
// 批次与业务数据分开存放，避免批量办理过程中刷新/关闭页面后丢失办理进度。

function readBatchStorage(): Record<string, BatchState> {
  if (typeof window === 'undefined' || !window.localStorage) return {}
  const raw = window.localStorage.getItem(BATCH_KEY)
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as Record<string, BatchState>
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

export function getBatchState(key: string): BatchState | null {
  return readBatchStorage()[key] ?? null
}

export function saveBatchState(key: string, state: BatchState | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  const all = readBatchStorage()
  if (state === null) delete all[key]
  else all[key] = state
  window.localStorage.setItem(BATCH_KEY, JSON.stringify(all))
}

export function clearBatchState(key: string): void {
  saveBatchState(key, null)
}

export function batchStorageKey(): string {
  return BATCH_KEY
}
