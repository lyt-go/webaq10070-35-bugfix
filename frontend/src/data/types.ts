/** 工作台的记录、分页结果与操作回执。 */

export type EntryRow = {
  id: number
  status: string
  pending: boolean
  abnormal: boolean
  [field: string]: string | number | boolean
}

export type ModuleMeta = {
  key: string
  name: string
  entity: string
  desc: string
  fields: string[]
  statuses: string[]
  actions: string[]
  actionTargets: Record<string, string>
  hold?: { action: string; source: string; match_field: string; source_status: string; message: string } | null
  metrics: string[]
}

export type PageResult = {
  items: EntryRow[]
  total: number
  page: number
  size: number
}

export type ActionResult = {
  ok: boolean
  message: string
  /** 记录在操作前已被其它窗口修改时置为 true，调用方应转人工复核。 */
  conflict?: boolean
  /** 操作完成后记录的当前状态（操作失败时是读取到的实际状态）。 */
  status?: string
}

/** 批量办理单条记录时的结果。 */
export type BatchItemOutcome =
  | 'unprocessed'
  | 'confirmed'
  | 'processed'
  | 'already-confirmed'
  | 'conflict'
  | 'changed'
  | 'missing'
  | 'withdrawn'
  | 'failed'

/** 原批中的一条记录：保留进入批次时的快照，复办时据此判断是否仍可沿用原批依据。 */
export type BatchItem = {
  id: number
  identifier: string
  snapshotStatus: string
  currentStatus: string
  fingerprint: string
  outcome: BatchItemOutcome
  basis: '已有依据' | '仍需复核' | '未办'
  message: string
  confirmedByBatch: boolean
  updatedAt: string
}

/** 一个模块的当前批次（持久化在 localStorage，刷新/中断后可继续办理）。 */
export type BatchState = {
  id: string
  moduleKey: string
  action: string
  targetStatus: string
  createdAt: string
  updatedAt: string
  status: 'running' | 'interrupted' | 'completed'
  scopeIds: number[]
  /** 开批时每条原批记录的状态与内容指纹快照：复办时据此识别冲突，不受办理过程中其他窗口改动影响。 */
  openStatuses: Record<string, string>
  snapshots: Record<string, string>
  /** 开批时模块里已存在的记录 ID：复办时据此区分「原批外新登记」与本来就不在范围内的记录。 */
  knownIds: number[]
  maxScopeId: number
  items: BatchItem[]
  /** 复办时发现、但不属于原批范围的新登记记录，绝不跟着旧批确认。 */
  excludedIds: number[]
  message: string
}

export type BatchRunResult = {
  ok: boolean
  batchId: string
  action: string
  targetStatus: string
  /** 本次运行实际确认（或撤回）的条数。 */
  processed: number
  /** 本次仍需复核/失败的条数。 */
  failed: number
  errors: string[]
  /** 本批此前已处理、本次无需重复办理的条数。 */
  alreadyProcessed: number
  /** 原批已有确认依据、无需再办理的条数。 */
  alreadyConfirmed: number
  /** 仍需复核的条数。 */
  needsReview: number
  /** 原批范围之外的新登记记录（未纳入本次办理）。 */
  excluded: EntryRow[]
  /** 本次批次里确实完成、且当前仍为目标的记录 ID（供部署验证等下游只读这些记录）。 */
  confirmedIds: number[]
  results: BatchItem[]
  batch: BatchState
  message: string
}

export type OverviewResult = {
  cards: { label: string; value: number }[]
  modules: { name: string; created: number; pending: number; abnormal: number }[]
}
