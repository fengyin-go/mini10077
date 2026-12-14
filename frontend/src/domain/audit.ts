import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findBy,
  onDuty,
  parseDateTime,
} from './shared.ts'

export const MODULE = 'audit'
export const ENTITY = '审计记录'
export const NAME = '审计记录'
export const OPERATION_TERM = '归档记录'
export const FIELDS = ['审计编号', '操作对象', '操作类型', '操作人', '操作时间', '备注']
export const REQUIRED_FIELDS = ['审计编号', '操作对象', '操作类型', '操作人', '操作时间']
export const STATUS_ORDER = ['待归档', '已归档', '已作废']
export const ACTION_RULES: Record<string, string> = { 归档记录: '已归档', 作废记录: '已作废' }
export const ARTIFACT = '修复审计依据'

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['审计编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('审计编号须形如 AUDI-0001')
  if (code && findBy(ctx.rows('audit'), '审计编号', code)) errors.push(`审计编号 ${code} 已存在，不能重复登记`)
  const operator = String(values['操作人'] ?? '').trim()
  if (operator && !onDuty(ctx, operator)) errors.push(`操作人 ${operator} 当前不在岗`)
  const when = String(values['操作时间'] ?? '').trim()
  if (when && parseDateTime(when) === null) errors.push('操作时间须写成 2026-12-13 09:30')
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '审计编号')
  if (action === '归档记录') {
    const when = parseDateTime(cell(row, '操作时间'))
    const now = parseDateTime(ctx.now)
    if (when === null || now === null) return `审计记录 ${code} 的操作时间无法解析，不能归档`
    if (when > now) return `审计记录 ${code} 的操作时间晚于当前时间，不能归档`
    return ''
  }
  if (action === '作废记录') {
    if (cell(row, '备注').length < 4) return `审计记录 ${code} 作废必须写明原因`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '审计编号')
  if (action === '归档记录') {
    outcome.self['归档人'] = ctx.actor
    outcome.self['归档时间'] = ctx.now
    outcome.notes.push(`审计记录 ${code} 已归档，作为修复依据留存`)
    return outcome
  }
  if (action === '作废记录') {
    outcome.self['作废原因'] = cell(row, '备注')
    outcome.notes.push(`审计记录 ${code} 已作废，不再作为修复依据`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['归档人'] = ''
  row['归档时间'] = ''
  row['作废原因'] = ''
}

export function trace(row: EntryRow, _ctx: DomainContext): string {
  return `${cell(row, '操作类型')} · 对象 ${cell(row, '操作对象')} · 操作人 ${cell(row, '操作人')} · ${cell(row, '操作时间')}`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  const kinds: Record<string, number> = {}
  for (const row of rows) {
    const kind = cell(row, '操作类型')
    kinds[kind] = (kinds[kind] ?? 0) + 1
  }
  return {
    ...base,
    waitingArchive: countWhere(rows, (row) => cell(row, 'status') === '待归档'),
    archivedCount: countWhere(rows, (row) => cell(row, 'status') === '已归档'),
    byKind: kinds,
  }
}
