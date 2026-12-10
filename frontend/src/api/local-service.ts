import { MODULE_BY_KEY } from '@/data/modules'
import {
  allRows,
  clearBatchState,
  getBatchState,
  listRows,
  resetRows,
  saveBatchState,
  saveRows,
} from '@/data/local-store'
import type {
  ActionResult,
  BatchItem,
  BatchRunResult,
  BatchState,
  EntryRow,
  ModuleMeta,
  OverviewResult,
  PageResult,
} from '@/data/types'
import { domainFor } from '@/domain'

// 会写进数据的「往回走」动作：命中就把这条记录标成异常态，看板上能一眼看出来。
const NEGATIVE_ACTIONS = ['撤回', '撤销', '作废', '拒绝', '驳回', '停用', '忽略', '下线', '回滚']

export function moduleMeta(key: string): ModuleMeta {
  const meta = MODULE_BY_KEY.get(key)
  if (!meta) {
    throw new Error(`没有登记名为 ${key} 的业务模块`)
  }
  return meta
}

export function filterRows(rows: EntryRow[], filters: Record<string, string>): EntryRow[] {
  const pairs = Object.entries(filters).filter(([, value]) => value.trim() !== '')
  if (pairs.length === 0) {
    return rows
  }
  return rows.filter((row) =>
    pairs.every(([field, value]) => String(row[field] ?? '').includes(value.trim())),
  )
}

export function listEntries(key: string, filters: Record<string, string> = {}): PageResult {
  const matched = filterRows(listRows(key), filters)
  return { items: matched, total: matched.length, page: 1, size: matched.length }
}

export function createEntry(key: string, values: Record<string, string>): ActionResult {
  const meta = moduleMeta(key)
  const missing = domainFor(key).validate(values)
  if (missing.length) {
    return { ok: false, message: `缺少必填字段：${missing.join('、')}` }
  }
  const rows = listRows(key)
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const entry: EntryRow = {
    id,
    ...Object.fromEntries(meta.fields.map((field) => [field, values[field]?.trim() ?? ''])),
    status: meta.statuses[0],
    pending: true,
    abnormal: false,
  }
  saveRows(key, [...rows, entry])
  return { ok: true, message: `${meta.entity}已登记` }
}

export function runAction(key: string, id: number, action: string): ActionResult {
  return applyActionChecked(key, id, action)
}

// 带前置校验的动作执行：调用方可以传入办理前的记录内容指纹，
// 若记录在读取快照之后被其它窗口改动（撤回、改字段等），就不会覆盖别人的结果。
function applyActionChecked(
  key: string,
  id: number,
  action: string,
  expectedFingerprint?: string,
): ActionResult {
  const meta = moduleMeta(key)
  const target = domainFor(key).actionTarget(action)
  if (!target) {
    return { ok: false, message: `${meta.entity}没有登记「${action}」这个动作` }
  }
  const rows = listRows(key)
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) {
    return { ok: false, message: `没有找到编号为 ${id} 的${meta.entity}` }
  }
  const current = rows[index]
  if (expectedFingerprint !== undefined && contentFingerprint(meta, current) !== expectedFingerprint) {
    return {
      ok: false,
      conflict: true,
      status: String(current.status),
      message: `${meta.entity}在办理过程中已被修改，需重新复核`,
    }
  }
  const hold = meta.hold
  if (hold && action === hold.action) {
    const link = current[hold.match_field]
    if (!link || listRows(hold.source).some(row => row[hold.match_field] === link && row.status === hold.source_status)) {
      return { ok: false, message: hold.message }
    }
  }
  const lastStatus = meta.statuses[meta.statuses.length - 1]
  const updated: EntryRow = {
    ...current,
    status: target,
    pending: target !== lastStatus && target !== '已确认',
    abnormal: NEGATIVE_ACTIONS.some((verb) => action.startsWith(verb)),
  }
  const next = [...rows]
  next[index] = updated
  saveRows(key, next)
  return { ok: true, message: `${meta.entity}已${action}，当前状态「${target}」`, status: target }
}

export function resetModule(key: string): PageResult {
  resetRows(key)
  return listEntries(key)
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+@-]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export function exportEntries(
  key: string,
  filters: Record<string, string> = {},
): { filename: string; content: string } {
  const meta = moduleMeta(key)
  const header = ['id', ...meta.fields, 'status']
  const lines = [header.map(csvCell).join(',')]
  for (const row of filterRows(listRows(key), filters)) {
    lines.push([row.id, ...meta.fields.map((field) => row[field] ?? ''), row.status].map(csvCell).join(','))
  }
  return { filename: `${meta.key}.csv`, content: `\uFEFF${lines.join('\n')}` }
}

export function downloadEntries(key: string, filters: Record<string, string> = {}): void {
  const { filename, content } = exportEntries(key, filters)
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

export function loadOverview(): OverviewResult {
  const rows = allRows()
  const modules = [...MODULE_BY_KEY.values()].map((meta) => {
    const entries = rows[meta.key] ?? []
    return {
      name: meta.name,
      created: entries.length,
      pending: entries.filter((row) => row.pending).length,
      abnormal: entries.filter((row) => row.abnormal).length,
    }
  })
  const cards = [
    { label: '业务模块', value: modules.length },
    { label: '登记总量', value: modules.reduce((sum, item) => sum + item.created, 0) },
    { label: '待处理', value: modules.reduce((sum, item) => sum + item.pending, 0) },
    { label: '异常量', value: modules.reduce((sum, item) => sum + item.abnormal, 0) },
  ]
  return { cards, modules }
}

// ===== JSON 导出与导入 =====
export function exportAllToJSON(): string {
  return JSON.stringify(allRows(), null, 2)
}
export function downloadAllJSON(): void {
  const content = exportAllToJSON()
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a'); a.href = url; a.download = 'build-trace-desk-export.json'
  document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url)
}
export type ImportResult = { ok: boolean; message: string; imported: number; skipped: number }
export function importFromJSON(jsonString: string, overwrite = false): ImportResult {
  let parsed: unknown
  try { parsed = JSON.parse(jsonString) } catch { return { ok: false, message: 'JSON 解析失败', imported: 0, skipped: 0 } }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, message: '格式异常', imported: 0, skipped: 0 }
  const data = parsed as Record<string, unknown[]>; let imported = 0; let skipped = 0
  for (const [key, entries] of Object.entries(data)) {
    if (!MODULE_BY_KEY.has(key)) { skipped += (entries as unknown[]).length; continue }
    if (!Array.isArray(entries)) { skipped++; continue }
    const existing = overwrite ? [] : listRows(key); const valid: EntryRow[] = []
    for (const entry of entries) { if (entry && typeof entry === 'object' && 'id' in entry) { valid.push(entry as EntryRow); imported++ } else skipped++ }
    saveRows(key, overwrite ? valid : [...existing, ...valid])
  }
  return { ok: true, message: `导入成功${imported}条，跳过${skipped}条`, imported, skipped }
}
// ===== 批量操作 =====
// 批量办理与逐条办理必须走同一条流转：确认要用模块真正的「确认」动作（构建产物为「登记产物」），
// 不能把记录重新提交成「待确认」。原批范围在首次办理时固定下来并持久化，复办只处理这一批；
// 原批之后新登记的记录永远不跟着旧批确认。

const CONFIRMED_STATUS = '已确认'
const WITHDRAWN_STATUS = '已撤回'

function nowStamp(): string {
  return new Date().toISOString()
}

function batchIdStamp(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function rowIdentifier(meta: ModuleMeta, row: EntryRow): string {
  return String(row[meta.fields[0]] ?? '') || `ID ${row.id}`
}

// 记录内容指纹：只看业务字段，任何窗口改过字段都会与快照不一致；
// 状态单独比较，避免「办理成功」本身把指纹改掉、导致复办时误判为冲突。
function contentFingerprint(meta: ModuleMeta, row: EntryRow): string {
  const payload = meta.fields.map((field) => String(row[field] ?? '')).join('\u0001')
  let hash = 2166136261
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16)
}

// 「提交确认」只是把记录交回待确认，不能拿来确认；优先取模块自己的确认动作。
function confirmActionFor(meta: ModuleMeta): string {
  const action = meta.actions.find(
    (item) => item !== '提交确认' && meta.actionTargets[item] === CONFIRMED_STATUS,
  )
  if (!action) throw new Error(`${meta.entity}没有可用于确认的动作`)
  return action
}

function withdrawActionFor(meta: ModuleMeta): string {
  const action = meta.actions.find((item) => meta.actionTargets[item] === WITHDRAWN_STATUS)
  if (!action) throw new Error(`${meta.entity}没有可用于撤回的动作`)
  return action
}

/** 当前模块持久化的批次状态（没有批次时返回 null）。 */
export function getBatch(key: string): BatchState | null {
  return getBatchState(key)
}

/** 放弃上一批的办理进度，下次从当前待确认范围重新开批。 */
export function discardBatch(key: string): void {
  clearBatchState(key)
}

export function batchConfirm(key: string): BatchRunResult {
  return runBatch(key, 'confirm')
}

export function batchRollback(key: string): BatchRunResult {
  return runBatch(key, 'rollback')
}

/**
 * 批量办理状态机。
 * - 首次调用：把当前「待确认」（撤回则为「已确认」）的记录固定为本批范围，并保存每条的快照。
 * - 中断后复办：沿用已持久化的原批范围；本批已办理完成的记录只核对、不重复办理；
 *   原批内已被其它窗口撤回/改动的记录标为冲突并转入复核；原批之后新登记的记录列入排除项。
 */
export function runBatch(key: string, mode: 'confirm' | 'rollback'): BatchRunResult {
  const meta = moduleMeta(key)
  const action = mode === 'confirm' ? confirmActionFor(meta) : withdrawActionFor(meta)
  const targetStatus = meta.actionTargets[action] ?? (mode === 'confirm' ? CONFIRMED_STATUS : WITHDRAWN_STATUS)
  const sourceStatus = mode === 'confirm' ? meta.statuses[1] : CONFIRMED_STATUS
  const rowsBefore = listRows(key)
  const existing = getBatchState(key)
  // 已完成的那一批不再复办：下一次点击批量入口视为开新批，只收当前待确认的记录。
  const resumable = existing && existing.action === action && existing.status !== 'completed' ? existing : null

  const existingIds = rowsBefore.map((row) => Number(row.id))
  const scopeIds = resumable
    ? [...resumable.scopeIds]
    : rowsBefore.filter((row) => row.status === sourceStatus).map((row) => Number(row.id))
  const scopeSet = new Set(scopeIds)
  const maxScopeId = resumable ? resumable.maxScopeId : Math.max(0, ...existingIds)
  // 兼容旧版本保存的批次（没有 knownIds）：退化为按开批时的最大 ID 判断新登记。
  const knownIds = resumable ? (resumable.knownIds ?? existingIds.filter((id) => id <= maxScopeId)) : existingIds
  const knownSet = new Set(knownIds)
  // 原批范围之外、且开批时还不存在的记录，才是真正的新登记，复办时排除在外。
  const newIds = resumable
    ? new Set(rowsBefore.filter((row) => !scopeSet.has(Number(row.id)) && !knownSet.has(Number(row.id))).map((row) => Number(row.id)))
    : new Set<number>()
  const priorItems = new Map<number, BatchItem>((resumable?.items ?? []).map((item) => [item.id, item]))

  // 开批快照：首次开批时从当前数据采集；复办时沿用持久化的快照。
  // 办理过程中的撤回/改字段会与快照不一致，从而被识别为冲突，而不是被悄悄覆盖。
  const openStatuses: Record<string, string> = {}
  const snapshots: Record<string, string> = {}
  for (const id of scopeIds) {
    const prior = priorItems.get(id)
    const row = rowsBefore.find((entry) => Number(entry.id) === id)
    const storedStatus = resumable?.openStatuses?.[String(id)]
    const storedFingerprint = resumable?.snapshots?.[String(id)]
    openStatuses[String(id)] = prior?.snapshotStatus ?? storedStatus ?? (row ? String(row.status) : '')
    snapshots[String(id)] = prior?.fingerprint ?? storedFingerprint ?? (row ? contentFingerprint(meta, row) : '')
  }

  if (scopeIds.length === 0) {
    // 没有可办理的记录：保留上一批的结果供核对，不覆盖、也不伪造一个空批次。
    const emptyState = resumable ?? existing
    return {
      ok: true,
      batchId: emptyState?.id ?? '',
      action,
      targetStatus,
      processed: 0,
      failed: 0,
      errors: [],
      alreadyProcessed: 0,
      alreadyConfirmed: 0,
      needsReview: 0,
      excluded: [],
      confirmedIds: [],
      results: [],
      batch: emptyState as BatchState,
      message: `没有待${mode === 'confirm' ? '确认' : '撤回'}的${meta.name}记录`,
    }
  }

  const results: BatchItem[] = []
  const errors: string[] = []
  const addedByBatch = new Set<number>()
  const counts = { processed: 0, alreadyProcessed: 0, alreadyConfirmed: 0, failed: 0 }
  let needsReview = 0

  const excludedRows = resumable ? rowsBefore.filter((row) => newIds.has(Number(row.id))) : []
  // 先落一份「进行中」的批次：办理中途关闭页面也能凭它继续办理，不会丢掉已处理的条目。
  const draft: BatchState = {
    id: resumable?.id ?? `batch-${batchIdStamp()}`,
    moduleKey: key,
    action,
    targetStatus,
    createdAt: resumable?.createdAt ?? nowStamp(),
    updatedAt: nowStamp(),
    status: 'running',
    scopeIds,
    openStatuses,
    snapshots,
    knownIds,
    maxScopeId,
    items: [],
    excludedIds: excludedRows.map((row) => Number(row.id)),
    message: '批量办理进行中',
  }
  const persistDraft = () => {
    draft.updatedAt = nowStamp()
    draft.items = [...results]
    saveBatchState(key, draft)
  }
  const pushResult = (item: BatchItem) => {
    results.push(item)
    persistDraft()
  }
  persistDraft()

  for (const id of scopeIds) {
    const row = listRows(key).find((entry) => Number(entry.id) === id)
    const prior = priorItems.get(id)
    const identifier = prior?.identifier ?? (row ? rowIdentifier(meta, row) : `ID ${id}`)
    const openStatus = openStatuses[String(id)]
    const openFingerprint = snapshots[String(id)]
    const liveFingerprint = row ? contentFingerprint(meta, row) : ''
    const fingerprint = liveFingerprint || openFingerprint
    const base = {
      id,
      identifier,
      snapshotStatus: openStatus,
      currentStatus: row ? String(row.status) : '已不存在',
      fingerprint,
      updatedAt: nowStamp(),
    }

    // 1) 本批此前已办理完成：只核对现状，绝不重复办理，也不会被同路径的新登记冒名顶替。
    if (prior?.confirmedByBatch && (prior.outcome === 'confirmed' || prior.outcome === 'processed')) {
      if (row && row.status === targetStatus && liveFingerprint === openFingerprint) {
        counts.alreadyProcessed++
        addedByBatch.add(id)
        pushResult({ ...base, outcome: 'already-confirmed', basis: '已有依据', confirmedByBatch: true, message: `${identifier} 已于本批办理完成，无需重复办理` })
      } else {
        counts.failed++
        needsReview++
        errors.push(`${identifier}: 本批办理后记录被改动，需重新复核`)
        pushResult({
          ...base,
          outcome: row && row.status === WITHDRAWN_STATUS ? 'withdrawn' : 'changed',
          basis: '仍需复核',
          confirmedByBatch: false,
          message: `${identifier} 在本批办理后被改到「${row ? String(row.status) : '已不存在'}」，需重新复核`,
        })
      }
      continue
    }

    // 2) 原批已有依据（开批时已是目标状态）：沿用原结果，不再办理。
    if (openStatus === targetStatus) {
      if (row && row.status === targetStatus) {
        counts.alreadyConfirmed++
        pushResult({ ...base, outcome: 'already-confirmed', basis: '已有依据', confirmedByBatch: false, message: `${identifier} 已有确认依据，沿用原批结果` })
      } else {
        counts.failed++
        needsReview++
        errors.push(`${identifier}: 原批依据对应的状态已变化`)
        pushResult({
          ...base,
          outcome: row && row.status === WITHDRAWN_STATUS ? 'withdrawn' : 'changed',
          basis: '仍需复核',
          confirmedByBatch: false,
          message: `${identifier} 原批依据已失效，当前为「${row ? String(row.status) : '已不存在'}」，需重新复核`,
        })
      }
      continue
    }

    // 3) 开批后这条记录被改动（撤回、改字段、或缺记录）：转人工复核，不覆盖别人的结果。
    if (!row || row.status !== sourceStatus || liveFingerprint !== openFingerprint) {
      counts.failed++
      needsReview++
      const withdrawn = row ? row.status === WITHDRAWN_STATUS : false
      errors.push(`${identifier}: ${row ? `当前状态「${row.status}」` : '记录已不存在'}，与原批快照不一致`)
      pushResult({
        ...base,
        outcome: !row ? 'missing' : withdrawn ? 'withdrawn' : 'conflict',
        basis: '仍需复核',
        confirmedByBatch: false,
        message: `${identifier} ${row ? `当前为「${row.status}」` : '已不存在'}，与原批快照不一致，需重新复核`,
      })
      continue
    }

    // 4) 正常办理：用开批快照做前置校验，防止覆盖其它窗口在这期间对字段的改动。
    const applied = applyActionChecked(key, id, action, openFingerprint)
    if (applied.ok) {
      counts.processed++
      addedByBatch.add(id)
      pushResult({
        ...base,
        currentStatus: applied.status ?? targetStatus,
        outcome: mode === 'confirm' ? 'confirmed' : 'processed',
        basis: '已有依据',
        confirmedByBatch: true,
        message: `${identifier} 已${action}，当前状态「${applied.status ?? targetStatus}」`,
      })
      continue
    }

    counts.failed++
    needsReview++
    errors.push(`${identifier}: ${applied.message}`)
    const latest = listRows(key).find((entry) => Number(entry.id) === id)
    pushResult({
      ...base,
      currentStatus: latest ? String(latest.status) : '已不存在',
      outcome: applied.conflict ? 'conflict' : 'failed',
      basis: '仍需复核',
      confirmedByBatch: false,
      message: applied.conflict ? `${identifier} 在办理过程中被其他窗口修改，需重新复核` : `${identifier} 办理失败：${applied.message}`,
    })
  }

  const excluded = excludedRows
  const completed = results.length > 0 && results.every((item) => item.basis !== '仍需复核')
  const verb = mode === 'confirm' ? '批量确认' : '批量撤回'
  const summary =
    (counts.failed ? `${verb}：成功${counts.processed}条，失败${counts.failed}条` : `${verb}完成：处理${counts.processed}条`) +
    (counts.alreadyProcessed ? `，本批此前已完成${counts.alreadyProcessed}条` : '') +
    (counts.alreadyConfirmed ? `，已有依据${counts.alreadyConfirmed}条` : '') +
    (excluded.length ? `，原批外新登记${excluded.length}条未纳入` : '')

  const state: BatchState = {
    ...draft,
    updatedAt: nowStamp(),
    status: completed ? 'completed' : 'interrupted',
    scopeIds,
    openStatuses,
    snapshots,
    knownIds,
    maxScopeId,
    items: results,
    excludedIds: excluded.map((row) => Number(row.id)),
    message: summary,
  }
  saveBatchState(key, state)

  const confirmedIds = results
    .filter((item) => addedByBatch.has(item.id) && (item.outcome === 'confirmed' || item.outcome === 'processed' || item.outcome === 'already-confirmed'))
    .map((item) => item.id)

  return {
    ok: counts.failed === 0,
    batchId: state.id,
    action,
    targetStatus,
    processed: counts.processed,
    failed: counts.failed,
    errors,
    alreadyProcessed: counts.alreadyProcessed,
    alreadyConfirmed: counts.alreadyConfirmed,
    needsReview,
    excluded,
    confirmedIds,
    results,
    batch: state,
    message: summary,
  }
}

/**
 * 本次确实通过的确认记录：只认本批批量办理真正确认、且当前仍为已确认的记录。
 * 部署验证等下游只读取这些记录，新登记或已撤回的旧记录不会被算进来。
 */
export function confirmedByCurrentBatch(key: string): EntryRow[] {
  const state = getBatchState(key)
  if (!state || state.targetStatus !== CONFIRMED_STATUS) return []
  const eligible = new Set(
    state.items
      .filter((item) => item.confirmedByBatch && (item.outcome === 'confirmed' || item.outcome === 'processed' || item.outcome === 'already-confirmed'))
      .map((item) => item.id),
  )
  return listRows(key).filter((row) => eligible.has(Number(row.id)) && row.status === CONFIRMED_STATUS)
}

export function cleanDrafts(key: string): { removed: number } {
  const r = listRows(key); saveRows(key, r.filter(row => row.status !== '草稿')); return { removed: r.filter(row => row.status === '草稿').length }
}
// ===== 跨模块综合报告 =====
export type CrossModuleReport = { moduleStats: { key: string; name: string; total: number; confirmed: number; pending: number; abnormal: number }[]; totalEntries: number; totalConfirmed: number; totalPending: number; totalAbnormal: number; overallHealth: string }
export function generateCrossModuleReport(): CrossModuleReport {
  const rows = allRows(); const ms: CrossModuleReport['moduleStats'] = []
  let te = 0, tc = 0, tp = 0, ta = 0
  for (const [, meta] of MODULE_BY_KEY) {
    const e = rows[meta.key] ?? []; const c = e.filter(r => r.status === '已确认').length
    te += e.length; tc += c; tp += e.filter(r => r.pending).length; ta += e.filter(r => r.abnormal).length
    ms.push({ key: meta.key, name: meta.name, total: e.length, confirmed: c, pending: e.filter(r => r.pending).length, abnormal: e.filter(r => r.abnormal).length })
  }
  const ar = te > 0 ? ta / te : 0; const cr = te > 0 ? tc / te : 0
  let oh = '良好'; if (ar > 0.2) oh = '严重异常'; else if (ar > 0.1 || cr < 0.5) oh = '需关注'; else if (cr < 0.8) oh = '一般'
  return { moduleStats: ms, totalEntries: te, totalConfirmed: tc, totalPending: tp, totalAbnormal: ta, overallHealth: oh }
}
// ===== 跨模块安全关联操作 =====
export function confirmDepAndCheckVuln(depId: number): ActionResult {
  const r = runAction('dep', depId, '确认清单'); if (!r.ok) return r
  const depRows = listRows('dep'); const d = depRows.find(dr => Number(dr.id) === depId)
  if (!d) return { ok: true, message: '依赖清单已确认' }
  const pkg = String(d['包名'] ?? ''); const vulnRows = listRows('vuln')
  const related = vulnRows.filter(v => String(v['受影响包'] ?? '') === pkg && v.status !== '已撤回')
  return { ok: true, message: `依赖清单已确认，发现${related.length}条关联漏洞记录` }
}
