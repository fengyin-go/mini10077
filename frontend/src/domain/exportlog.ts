import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  baseSnapshot,
  cell,
  countWhere,
  digestOf,
  emptyOutcome,
  findBy,
  numberOf,
  onDuty,
  parseDateTime,
} from './shared.ts'

export const MODULE = 'exportlog'
export const ENTITY = '导出记录'
export const NAME = '导出记录'
export const OPERATION_TERM = '发起导出'
export const FIELDS = ['导出编号', '导出范围', '导出时间', '导出人', '备注']
export const REQUIRED_FIELDS = ['导出编号', '导出范围', '导出人']
export const STATUS_ORDER = ['待导出', '已导出', '已失败', '已作废']
export const ACTION_RULES: Record<string, string> = { 发起导出: '已导出', 重试导出: '已失败', 作废导出: '已作废' }
export const ARTIFACT = '冻结导出快照'

/** 导出范围前缀到落地模块、编号字段与可导出状态的对应关系。 */
export const EXPORT_TARGETS: Record<string, { module: string; codeField: string; ready: string[] }> = {
  修复小结: { module: 'summary', codeField: '小结编号', ready: ['已审核'] },
  文物档案: { module: 'object', codeField: '文物编号', ready: ['已完工', '已归档'] },
  专家复核: { module: 'review', codeField: '复核单号', ready: ['已确认'] },
  异常上报: { module: 'incident', codeField: '异常单号', ready: ['已闭环'] },
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/** 把「修复小结:SUMM-0001」解析成目标模块与记录。 */
export function resolveTarget(
  ctx: DomainContext,
  scope: string,
): { module: string; codeField: string; ready: string[]; row: EntryRow } | undefined {
  const [prefix, code] = String(scope ?? '').split(':')
  const target = EXPORT_TARGETS[String(prefix ?? '').trim()]
  if (!target || !code) return undefined
  const row = findBy(ctx.rows(target.module), target.codeField, code.trim())
  if (!row) return undefined
  return { ...target, row }
}

/** 目标记录当前内容的指纹，冻结后用于发现被改写。 */
export function fingerprintOf(row: EntryRow): string {
  const fields = Object.keys(row)
    .filter((key) => !['id', 'pending', 'abnormal', '修订版本', '最后写入时间'].includes(key))
    .sort()
  return digestOf(fields.map((key) => `${key}=${cell(row, key)}`))
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['导出编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('导出编号须形如 EXPT-0001')
  if (code && findBy(ctx.rows('exportlog'), '导出编号', code)) errors.push(`导出编号 ${code} 已存在，不能重复登记`)
  const scope = String(values['导出范围'] ?? '').trim()
  if (scope && !EXPORT_TARGETS[scope.split(':')[0]?.trim() ?? '']) {
    errors.push(`导出范围须写成「${Object.keys(EXPORT_TARGETS).join('、')}」之一加冒号与编号`)
  } else if (scope && !resolveTarget(ctx, scope)) {
    errors.push(`导出范围 ${scope} 指向的记录不存在`)
  }
  const when = String(values['导出时间'] ?? '').trim()
  if (when && parseDateTime(when) === null) errors.push('导出时间须写成 2026-12-13 09:30')
  const exporter = String(values['导出人'] ?? '').trim()
  if (exporter && !onDuty(ctx, exporter)) errors.push(`导出人 ${exporter} 当前不在岗`)
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '导出编号')
  const scope = cell(row, '导出范围')
  const target = resolveTarget(ctx, scope)
  if (action === '发起导出') {
    if (!target) return `导出范围 ${scope} 指向的记录不存在，导出单 ${code} 不能发起`
    if (!target.ready.includes(cell(target.row, 'status'))) {
      return `目标记录 ${scope} 尚未达到可导出的状态（需 ${target.ready.join('或')}）`
    }
    if (!onDuty(ctx, cell(row, '导出人'))) return `导出人 ${cell(row, '导出人')} 当前不在岗`
    return ''
  }
  if (action === '重试导出') {
    if (cell(row, '备注').length < 6) return `导出单 ${code} 重试必须写明重试原因`
    if (!target) return `导出范围 ${scope} 指向的记录已不存在，导出单 ${code} 无法重试`
    if (fingerprintOf(target.row) === cell(row, '快照摘要')) {
      return `目标记录 ${scope} 与冻结摘要一致，导出单 ${code} 无需重试`
    }
    return ''
  }
  if (action === '作废导出') {
    if (cell(row, '备注').length < 4) return `导出单 ${code} 作废必须写明原因`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '导出编号')
  const scope = cell(row, '导出范围')
  const target = resolveTarget(ctx, scope)
  if (action === '发起导出' && target) {
    outcome.self['导出时间'] = ctx.now
    outcome.self['快照摘要'] = fingerprintOf(target.row)
    outcome.self['冻结'] = '是'
    outcome.self['失败原因'] = ''
    outcome.notes.push(`导出单 ${code} 已冻结 ${scope} 的当前内容并完成导出`)
    return outcome
  }
  if (action === '重试导出') {
    outcome.self['失败原因'] = '目标记录在冻结后被改动，本次重试未覆盖原快照'
    outcome.self['失败次数'] = String((numberOf(row, '失败次数') || 0) + 1)
    outcome.self['冻结'] = '否'
    outcome.notes.push(`导出单 ${code} 重试未覆盖原快照，已记为失败`)
    return outcome
  }
  if (action === '作废导出') {
    outcome.self['作废原因'] = cell(row, '备注')
    outcome.self['冻结'] = '否'
    outcome.notes.push(`导出单 ${code} 已作废，冻结摘要失效`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['快照摘要'] = ''
  row['冻结'] = '否'
  row['失败原因'] = ''
  row['失败次数'] = '0'
  row['作废原因'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const scope = cell(row, '导出范围')
  const target = resolveTarget(ctx, scope)
  const frozen = cell(row, '快照摘要')
  const drift = target && frozen ? fingerprintOf(target.row) !== frozen : false
  return `范围 ${scope} · ${target ? `目标${cell(target.row, 'status')}` : '目标缺失'} · ${frozen ? (drift ? '内容已变化' : '内容未变') : '尚未冻结'}`
}

export function domainSnapshot(rows: EntryRow[], ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  let drifted = 0
  for (const row of rows) {
    if (cell(row, '冻结') !== '是') continue
    const target = resolveTarget(ctx, cell(row, '导出范围'))
    if (target && fingerprintOf(target.row) !== cell(row, '快照摘要')) drifted += 1
  }
  return {
    ...base,
    frozen: countWhere(rows, (row) => cell(row, '冻结') === '是'),
    waitingExport: countWhere(rows, (row) => cell(row, 'status') === '待导出'),
    driftedFrozen: drifted,
  }
}
