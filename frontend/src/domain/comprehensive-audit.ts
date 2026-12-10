/**
 * 综合安全审计服务 - 提供构建溯源审查台的核心审计能力
 * 整合跨模块数据，生成安全审计报告和合规检查清单
 */
import type { EntryRow } from '@/data/types'

// ===== 综合审计报告 =====

export type ComprehensiveAuditReport = {
  reportDate: string
  overview: {
    totalModules: number
    totalArtifacts: number
    totalDependencies: number
    totalVulnerabilities: number
    totalPatches: number
    totalDeployments: number
  }
  securityScore: number
  vulnerabilities: {
    critical: number
    high: number
    medium: number
    low: number
    info: number
  }
  complianceStatus: {
    licensesCompliant: number
    licensesNonCompliant: number
    licensesUnderReview: number
  }
  buildIntegrity: {
    signedArtifacts: number
    unsignedArtifacts: number
    signFailures: number
  }
  deploymentReadiness: {
    productionPassed: boolean
    stagingPassed: boolean
    pendingChecks: number
  }
  secretExposure: {
    totalExposures: number
    pendingRemediation: number
    remediated: number
  }
  recommendations: string[]
  riskLevel: '低' | '中' | '高' | '严重'
}

export function generateComprehensiveAudit(
  artifactRows: EntryRow[],
  depRows: EntryRow[],
  vulnRows: EntryRow[],
  patchRows: EntryRow[],
  licenseRows: EntryRow[],
  signRows: EntryRow[],
  deployRows: EntryRow[],
  secretsRows: EntryRow[],
): ComprehensiveAuditReport {
  // 统计漏洞级别
  const severityCount = (level: string) => vulnRows.filter(r => String(r['严重等级'] ?? '') === level).length

  // 统计许可证合规状态
  const licensesCompliant = licenseRows.filter(r => String(r['合规判定'] ?? '') === '合规').length
  const licensesNonCompliant = licenseRows.filter(r => String(r['合规判定'] ?? '') === '不合规').length
  const licensesUnderReview = licenseRows.filter(r => String(r['合规判定'] ?? '') === '需审查').length

  // 签名完整性
  const signedArtifacts = signRows.filter(r => String(r['验证结果'] ?? '') === '通过').length
  const signFailures = signRows.filter(r => String(r['验证结果'] ?? '') === '未通过').length
  const unsignedArtifacts = artifactRows.length - signedArtifacts

  // 部署就绪状态：只读取已确认（即本次确实通过批量确认）的部署验证记录，
  // 未确认、已撤回或批量之后新登记的记录不能作为通过依据。
  const confirmedDeployRows = deployRows.filter(r => r.status === '已确认')
  const productionDeploys = confirmedDeployRows.filter(r => String(r['部署环境'] ?? '') === '生产环境')
  const productionPassed = productionDeploys.every(r => String(r['通过标记'] ?? '') === '通过')
  const stagingDeploys = confirmedDeployRows.filter(r => String(r['部署环境'] ?? '') === '预发环境')
  const stagingPassed = stagingDeploys.every(r => String(r['通过标记'] ?? '') === '通过')

  // 密钥暴露
  const pendingRemediation = secretsRows.filter(r => String(r['处理方式'] ?? '') === '待处理').length
  const remediated = secretsRows.filter(r => String(r['处理方式'] ?? '') === '已移除' || String(r['处理方式'] ?? '') === '已脱敏' || String(r['处理方式'] ?? '') === '已轮换').length

  // 安全评分 (0-100)
  let score = 100
  score -= severityCount('严重') * 20
  score -= severityCount('高危') * 10
  score -= severityCount('中危') * 5
  score -= licensesNonCompliant * 15
  score -= licensesUnderReview * 5
  score -= signFailures * 10
  score -= pendingRemediation * 8
  score -= productionPassed ? 0 : 20
  score = Math.max(0, Math.min(100, score))

  const riskLevel: ComprehensiveAuditReport['riskLevel'] =
    score >= 85 ? '低' : score >= 65 ? '中' : score >= 40 ? '高' : '严重'

  // 建议
  const recommendations: string[] = []
  if (severityCount('严重') > 0) recommendations.push(`发现${severityCount('严重')}个严重级别漏洞需立即修复`)
  if (severityCount('高危') > 0) recommendations.push(`发现${severityCount('高危')}个高危级别漏洞建议尽快修复`)
  if (licensesNonCompliant > 0) recommendations.push(`存在${licensesNonCompliant}个不合规许可证需处理`)
  if (signFailures > 0) recommendations.push(`发现${signFailures}个签名验证失败，需排查完整性`)
  if (pendingRemediation > 0) recommendations.push(`存在${pendingRemediation}个待处理密钥暴露风险`)
  if (!productionPassed) recommendations.push('生产环境部署验证未全部通过，不建议发布')
  if (recommendations.length === 0) recommendations.push('当前构建安全态势良好，可以发布')

  return {
    reportDate: new Date().toISOString().split('T')[0],
    overview: {
      totalModules: 18,
      totalArtifacts: artifactRows.length,
      totalDependencies: depRows.length,
      totalVulnerabilities: vulnRows.length,
      totalPatches: patchRows.length,
      totalDeployments: deployRows.length,
    },
    securityScore: score,
    vulnerabilities: {
      critical: severityCount('严重'),
      high: severityCount('高危'),
      medium: severityCount('中危'),
      low: severityCount('低危'),
      info: severityCount('信息'),
    },
    complianceStatus: { licensesCompliant, licensesNonCompliant, licensesUnderReview },
    buildIntegrity: { signedArtifacts, unsignedArtifacts, signFailures },
    deploymentReadiness: {
      productionPassed,
      stagingPassed,
      pendingChecks: deployRows.filter(r => r.status === '待确认').length,
    },
    secretExposure: { totalExposures: secretsRows.length, pendingRemediation, remediated },
    recommendations,
    riskLevel,
  }
}

// ===== 依赖安全评分 =====

export type DepSecurityScore = {
  packageName: string
  version: string
  vulnCount: number
  maxSeverity: string
  licenseRisk: string
  patchApplied: boolean
  overallRisk: '安全' | '低风险' | '中风险' | '高风险'
}

export function calculateDepSecurityScores(depRows: EntryRow[], vulnRows: EntryRow[], patchRows: EntryRow[]): DepSecurityScore[] {
  const severityOrder = ['严重', '高危', '中危', '低危', '信息']
  return depRows.map(dep => {
    const pkg = String(dep['包名'] ?? '')
    const relatedVulns = vulnRows.filter(v => String(v['受影响包'] ?? '') === pkg)
    const maxSeverity = relatedVulns.reduce((max, v) => {
      const s = String(v['严重等级'] ?? '信息')
      return severityOrder.indexOf(s) < severityOrder.indexOf(max) ? s : max
    }, '信息')
    const vulnCount = relatedVulns.length
    const patched = patchRows.some(p => String(p['备注'] ?? '').includes(pkg))
    const licenseRisk = '低'
    let overallRisk: DepSecurityScore['overallRisk'] = '安全'
    if (maxSeverity === '严重') overallRisk = '高风险'
    else if (maxSeverity === '高危') overallRisk = '中风险'
    else if (maxSeverity === '中危' || vulnCount > 2) overallRisk = '低风险'
    return { packageName: pkg, version: String(dep['安装版本'] ?? ''), vulnCount, maxSeverity, licenseRisk, patchApplied: patched, overallRisk }
  })
}