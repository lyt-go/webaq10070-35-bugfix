import type { EntryRow } from '@/data/types'

export const MODULE = 'deploy'
export const ENTITY = '部署验证'
export const NAME = '部署验证'
export const OPERATION_TERM = "确认部署"
export const FIELDS = ["部署环境", "验证脚本", "通过标记", "稿件标识", "经手编辑", "登记日期", "备注"]
export const REQUIRED_FIELDS = ["部署环境", "验证脚本", "通过标记"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"确认部署": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

const VALID_ENVS = ['开发环境', '测试环境', '预发环境', '生产环境', '全环境']
const VALID_MARKS = ['通过', '未通过', '跳过', '警告']
const SCRIPT_RE = /\.(sh|py|js|ts)$/

export function validate(values: Record<string, string>): string[] {
  const e: string[] = []
  for (const f of REQUIRED_FIELDS) { if (!values[f]?.trim()) e.push(f) }
  if (values['部署环境']?.trim() && !VALID_ENVS.includes(values['部署环境'].trim())) e.push(`部署环境必须为：${VALID_ENVS.join('、')}`)
  if (values['通过标记']?.trim() && !VALID_MARKS.includes(values['通过标记'].trim())) e.push(`通过标记必须为：${VALID_MARKS.join('、')}`)
  if (values['验证脚本']?.trim() && !SCRIPT_RE.test(values['验证脚本'].trim())) e.push('验证脚本文件格式应为 .sh/.py/.js/.ts')
  if (values['稿件标识']?.trim() && !/^DEPL-\d{4}$/.test(values['稿件标识'].trim())) e.push('稿件标识格式需为 DEPL-XXXX')
  return e
}

export function actionTarget(a: string): string | undefined { return ACTION_RULES[a] }

export function domainSnapshot(rows: EntryRow[]) {
  const b = Object.fromEntries(STATUS_ORDER.map(s => [s, rows.filter(r => r.status === s).length]))
  const ed: Record<string, number> = {}; for (const r of rows) { ed[String(r['部署环境'] ?? '未知')] = (ed[String(r['部署环境'] ?? '未知')] || 0) + 1 }
  const verified = verifiedDeployRows(rows)
  const passed = verified.filter(r => String(r['通过标记'] ?? '') === '通过').length
  const failed = verified.filter(r => String(r['通过标记'] ?? '') === '未通过').length
  const warned = verified.filter(r => String(r['通过标记'] ?? '') === '警告').length
  return { module: MODULE, entity: ENTITY, artifact: `${ENTITY}状态记录`, count: rows.length, abnormal: rows.filter(r => r.abnormal).length, byStatus: b, envDist: ed, passed, failed, warned, passRate: verified.length > 0 ? ((passed / verified.length) * 100).toFixed(1) + '%' : '0%' }
}

export function deploysByEnv(rows: EntryRow[]): Record<string, number> { const d: Record<string, number> = {}; for (const r of rows) { d[String(r['部署环境'] ?? '未知')] = (d[String(r['部署环境'] ?? '未知')] || 0) + 1 } return d }
export function failedDeploys(rows: EntryRow[]): EntryRow[] { return rows.filter(r => String(r['通过标记'] ?? '') === '未通过') }
export function deploysByEditor(rows: EntryRow[]): Record<string, number> { const d: Record<string, number> = {}; for (const r of rows) { d[String(r['经手编辑'] ?? '未知')] = (d[String(r['经手编辑'] ?? '未知')] || 0) + 1 } return d }

// 跨模块：检查部署环境与构建配置中的生效环境是否一致
export function checkDeployEnvAgainstConfig(deployEnv: string, configRows: EntryRow[]): boolean { return configRows.some(r => String(r['生效环境'] ?? '') === deployEnv || String(r['生效环境'] ?? '') === '全环境') }

// 按验证脚本分组统计
export function deploysByScript(rows: EntryRow[]): Record<string, number> { const d: Record<string, number> = {}; for (const r of rows) { d[String(r['验证脚本'] ?? '未知')] = (d[String(r['验证脚本'] ?? '未知')] || 0) + 1 } return d }

// 下游部署验证只认「已确认」的记录：未确认、已撤回、原批外新登记的都不算通过依据。
export function verifiedDeployRows(rows: EntryRow[]): EntryRow[] {
  return rows.filter(r => r.status === '已确认')
}

// 生产环境部署结果统计（只统计本次确实通过确认的记录）
export function productionDeployStatus(rows: EntryRow[]): { total: number; passed: number; failed: number; needsAttention: boolean } {
  const prod = verifiedDeployRows(rows).filter(r => String(r['部署环境'] ?? '') === '生产环境')
  const passed = prod.filter(r => String(r['通过标记'] ?? '') === '通过').length
  const failed = prod.filter(r => String(r['通过标记'] ?? '') === '未通过').length
  return { total: prod.length, passed, failed, needsAttention: failed > 0 }
}

// 按日期统计部署频率
export function deployFrequencyByDate(rows: EntryRow[]): Record<string, number> { const d: Record<string, number> = {}; for (const r of rows) { d[String(r['登记日期'] ?? '未知')] = (d[String(r['登记日期'] ?? '未知')] || 0) + 1 } return d }

// 部署环境就绪率分析
export function envReadiness(rows: EntryRow[]): { env: string; deployed: number; passed: number; ready: boolean }[] {
  const verified = verifiedDeployRows(rows)
  const envs = [...new Set(verified.map(r => String(r['部署环境'] ?? '')))]
  return envs.map(env => {
    const deploys = verified.filter(r => String(r['部署环境'] ?? '') === env)
    const passed = deploys.filter(r => String(r['通过标记'] ?? '') === '通过').length
    return { env, deployed: deploys.length, passed, ready: deploys.length > 0 && deploys.every(r => String(r['通过标记'] ?? '') === '通过') }
  })
}