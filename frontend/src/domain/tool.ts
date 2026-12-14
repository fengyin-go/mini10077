import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findBy,
  isIntegerText,
  numberOf,
  onDuty,
} from './shared.ts'

export const MODULE = 'tool'
export const ENTITY = '工具'
export const NAME = '工具清单'
export const OPERATION_TERM = '领用工具'
export const FIELDS = ['工具编号', '工具名称', '数量', '保管人', '备注']
export const REQUIRED_FIELDS = ['工具编号', '工具名称', '数量', '保管人']
export const STATUS_ORDER = ['待领用', '已领用', '已归还', '已报损']
export const ACTION_RULES: Record<string, string> = { 领用工具: '已领用', 归还工具: '已归还', 登记报损: '已报损' }
export const ARTIFACT = '工具领用记录'

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['工具编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('工具编号须形如 TOOL-0001')
  if (code && findBy(ctx.rows('tool'), '工具编号', code)) errors.push(`工具编号 ${code} 已存在，不能重复登记`)
  const amount = String(values['数量'] ?? '').trim()
  if (amount && (!isIntegerText(amount) || Number(amount) < 1)) errors.push('数量须填写不小于 1 的整数')
  const keeper = String(values['保管人'] ?? '').trim()
  if (keeper && !onDuty(ctx, keeper)) errors.push(`保管人 ${keeper} 当前不在岗`)
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '工具编号')
  const keeper = cell(row, '保管人')
  if (action === '领用工具') {
    if (!onDuty(ctx, keeper)) return `保管人 ${keeper} 当前不在岗，工具 ${code} 不能领用`
    if (!onDuty(ctx, ctx.actor)) return `领用人 ${ctx.actor} 当前不在岗`
    if ((numberOf(row, '数量') || 0) < 1) return `工具 ${code} 的数量不足 1，不能领用`
    return ''
  }
  if (action === '归还工具') {
    if (cell(row, '备注').length < 4) return `工具 ${code} 归还必须写明归还情况`
    return ''
  }
  if (action === '登记报损') {
    if (cell(row, '备注').length < 6) return `工具 ${code} 报损必须写明原因`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '工具编号')
  if (action === '领用工具') {
    outcome.self['领用人'] = ctx.actor
    outcome.self['领用时间'] = ctx.now
    outcome.notes.push(`工具 ${code} 由 ${ctx.actor} 领用 ${cell(row, '数量')} 件`)
    return outcome
  }
  if (action === '归还工具') {
    outcome.self['归还时间'] = ctx.now
    outcome.notes.push(`工具 ${code} 已归还保管人 ${cell(row, '保管人')}`)
    return outcome
  }
  if (action === '登记报损') {
    outcome.self['报损原因'] = cell(row, '备注')
    outcome.notes.push(`工具 ${code} 已登记报损，不再计入可用数量`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['领用人'] = ''
  row['领用时间'] = ''
  row['归还时间'] = ''
  row['报损原因'] = ''
}

export function trace(row: EntryRow, _ctx: DomainContext): string {
  return `${cell(row, '工具名称')} · ${cell(row, '数量')} 件 · 保管人 ${cell(row, '保管人')}${cell(row, '领用人') ? ` · 领用人 ${cell(row, '领用人')}` : ''}`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  const out = rows.filter((row) => cell(row, 'status') === '已领用')
  return {
    ...base,
    outCount: out.length,
    outPieces: out.reduce((sum, row) => sum + (numberOf(row, '数量') || 0), 0),
    lostCount: countWhere(rows, (row) => cell(row, 'status') === '已报损'),
  }
}
