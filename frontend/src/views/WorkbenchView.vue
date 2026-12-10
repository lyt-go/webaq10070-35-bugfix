<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export-csv" type="button" @click="exportRows">
          导出CSV清单
        </button>
        <button class="btn" data-testid="export-json" type="button" @click="exportJSON">
          导出JSON
        </button>
        <button class="btn" data-testid="batch-confirm" type="button" @click="batchConfirmAll" :disabled="batchPending === 0 && !batchReopen">
          批量确认({{ batchPending }})
        </button>
        <button class="btn ghost" data-testid="batch-rollback" type="button" @click="batchRollbackAll" :disabled="confirmedCount === 0">
          批量撤回({{ confirmedCount }})
        </button>
      </div>
    </header>

    <details class="cross-module-panel" v-if="crossModuleData.length">
      <summary>跨模块关联数据</summary>
      <ul class="cross-list">
        <li v-for="item in crossModuleData" :key="item.label">
          <strong>{{ item.label }}</strong>：{{ item.value }}
        </li>
      </ul>
    </details>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <!-- 批量办理面板：显示原批范围、已处理结果与仍需复核项，可回到列表核对真正完成的记录 -->
    <section v-if="batch" class="batch-panel" data-testid="batch-panel" :data-batch-status="batch.status">
      <header class="batch-head">
        <div>
          <h3>批量办理 · {{ batch.action }}</h3>
          <p class="batch-meta">
            原批范围 {{ batch.scopeIds.length }} 条 · 已处理
            {{ batchDoneCount }} 条 · 仍需复核 {{ batchReviewCount }} 条 ·
            {{ batch.status === 'completed' ? '本批已完成' : batch.status === 'running' ? '本批办理中，可继续' : '本批中断，可继续办理' }}
          </p>
          <p v-if="batch.excludedIds.length" class="batch-warning" data-testid="batch-excluded">
            原批之后新登记 {{ batch.excludedIds.length }} 条记录未纳入本批，不会跟着旧批确认。
          </p>
        </div>
        <div class="batch-head-actions">
          <button
            v-if="batch.status !== 'completed'"
            class="btn primary"
            data-testid="batch-resume"
            type="button"
            @click="batchIsConfirm ? batchConfirmAll() : batchRollbackAll()"
          >
            {{ batchIsConfirm ? '继续办理' : '继续撤回' }}
          </button>
          <button class="btn ghost" data-testid="batch-discard" type="button" @click="discardBatchProgress">
            放弃本批
          </button>
        </div>
      </header>
      <table class="data-table batch-table">
        <thead>
          <tr><th>记录</th><th>原批状态</th><th>当前状态</th><th>依据</th><th>办理结果</th></tr>
        </thead>
        <tbody>
          <tr v-for="item in batch.items" :key="item.id" :data-testid="`batch-item-${item.id}`">
            <td>{{ item.identifier }}</td>
            <td>{{ item.snapshotStatus || '—' }}</td>
            <td>{{ item.currentStatus }}</td>
            <td>{{ item.basis }}</td>
            <td :data-outcome="item.outcome">{{ batchOutcomeLabel(item) }}</td>
          </tr>
        </tbody>
      </table>
    </section>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="meta.fields.slice(0, 3).includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="errorMessage" class="error-text" data-testid="message">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

import {
  createEntry,
  discardBatch,
  downloadEntries,
  downloadAllJSON,
  getBatch,
  listEntries,
  moduleMeta,
  runAction as applyAction,
  batchConfirm,
  batchRollback,
} from '@/api/local-service'
import { listRows } from '@/data/local-store'
import type { BatchItem, BatchState, EntryRow } from '@/data/types'

const props = defineProps<{ moduleKey: string }>()
const meta = moduleMeta(props.moduleKey)
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const filters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})
const batch = ref<BatchState | null>(null)

// 批量确认必须用模块真正的确认动作，不能把记录重新提交成「待确认」。
const confirmAction = meta.actions.find(
  (action) => action !== '提交确认' && meta.actionTargets[action] === '已确认',
) ?? meta.actions.find((action) => meta.actionTargets[action] === '已确认')

const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)
const confirmedCount = computed(() => rows.value.filter(r => r.status === '已确认').length)
const batchPending = computed(() => rows.value.filter(r => r.status === '待确认').length)
// 有未完成的原批时，批量入口仍然可用：审查者可以继续办理原批剩下的条目。
const batchReopen = computed(
  () => Boolean(batch.value && batch.value.status !== 'completed' && batch.value.action === confirmAction),
)
const batchIsConfirm = computed(() => batch.value?.action === confirmAction)
const batchDoneCount = computed(
  () => batch.value?.items.filter((item) => item.outcome === 'confirmed' || item.outcome === 'processed' || item.outcome === 'already-confirmed').length ?? 0,
)
const batchReviewCount = computed(
  () => batch.value?.items.filter((item) => item.basis === '仍需复核').length ?? 0,
)

const OUTCOME_LABELS: Record<BatchItem['outcome'], string> = {
  unprocessed: '未办',
  confirmed: '已确认',
  processed: '已办理',
  'already-confirmed': '已有依据（沿用）',
  conflict: '冲突，仍需复核',
  changed: '状态变化，仍需复核',
  missing: '记录已不存在',
  withdrawn: '已撤回，仍需复核',
  failed: '办理失败',
}

function batchOutcomeLabel(item: BatchItem): string {
  return OUTCOME_LABELS[item.outcome] ?? item.outcome
}

// 跨模块关联数据展示
const crossModuleData = computed(() => {
  const items: { label: string; value: string }[] = []
  try {
    if (meta.key === 'dep') {
      const vulnRows = listRows('vuln')
      const relatedCount = rows.value.filter(r => vulnRows.some(v => String(v['受影响包'] ?? '') === String(r['包名'] ?? ''))).length
      items.push({ label: '关联漏洞包数', value: String(relatedCount) })
      items.push({ label: '漏洞记录总数', value: String(vulnRows.length) })
    }
    if (meta.key === 'vuln') {
      const depRows = listRows('dep')
      items.push({ label: '依赖清单数', value: String(depRows.length) })
    }
    if (meta.key === 'artifact') {
      const signRows = listRows('sign')
      const relatedSigns = rows.value.filter(r => signRows.some(s => String(s['签名对象'] ?? '') === String(r['产物路径'] ?? ''))).length
      items.push({ label: '关联签名验证数', value: String(relatedSigns) })
    }
    if (meta.key === 'sign') {
      const artifactRows = listRows('artifact')
      items.push({ label: '构建产物数', value: String(artifactRows.length) })
    }
    if (meta.key === 'config') {
      const envRows = listRows('env_var')
      items.push({ label: '环境变量数', value: String(envRows.length) })
    }
    if (meta.key === 'license') {
      const depRows = listRows('dep')
      items.push({ label: '依赖清单数', value: String(depRows.length) })
    }
    if (meta.key === 'monitor') {
      const alertCount = rows.value.filter(r => (Number(r['当前值']) || 0) > (Number(r['阈值']) || Infinity)).length
      items.push({ label: '告警项数', value: String(alertCount) })
    }
  } catch { /* ignore */ }
  return items
})

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function exportJSON() {
  errorMessage.value = ''
  try { downloadAllJSON() } catch (error) { errorMessage.value = error instanceof Error ? error.message : 'JSON导出失败' }
}

function describeBatchResult(result: ReturnType<typeof batchConfirm>): string {
  const text = result.failed
    ? `${result.message}；${result.errors.slice(0, 3).join('；')}`
    : result.message
  return result.failed
    ? `${text}。可在上方批量办理面板逐条查看仍需复核的记录，处理后再点「继续办理」。`
    : text
}

async function batchConfirmAll() {
  errorMessage.value = ''
  try {
    const result = batchConfirm(meta.key)
    batch.value = result.batch ?? getBatch(meta.key)
    errorMessage.value = describeBatchResult(result)
    await reload()
  } catch (error) { errorMessage.value = error instanceof Error ? error.message : '批量确认失败' }
}

async function batchRollbackAll() {
  errorMessage.value = ''
  try {
    const result = batchRollback(meta.key)
    batch.value = result.batch ?? getBatch(meta.key)
    errorMessage.value = describeBatchResult(result)
    await reload()
  } catch (error) { errorMessage.value = error instanceof Error ? error.message : '批量撤回失败' }
}

async function discardBatchProgress() {
  discardBatch(meta.key)
  batch.value = null
  errorMessage.value = '已放弃本批办理进度，下次将从当前待确认范围重新开批'
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  try {
    const result = await applyAction(meta.key, Number(row.id), action)
    if (!result.ok) throw new Error(result.message)
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
    batch.value = getBatch(meta.key)
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

// 其它窗口的改动会写入同一份 localStorage：监听 storage 事件立刻回读，
// 同时用轮询兜底同标签页内被其它视图改动的批次进度。
function onStorage(event: StorageEvent) {
  if (event.key === null || event.key.startsWith('build-trace-desk:')) void reload()
}

onMounted(() => {
  void reload()
  window.addEventListener('storage', onStorage)
})

onUnmounted(() => {
  window.removeEventListener('storage', onStorage)
})
</script>
