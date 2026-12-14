import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findBy,
  inStorePosition,
  onDuty,
  parseDateTime,
} from './shared.ts'

export const MODULE = 'borrow'
export const ENTITY = '借展单'
export const NAME = '借展登记'
export const OPERATION_TERM = '批准借展'
export const FIELDS = ['借展单号', '文物编号', '借展单位', '借出时间', '经办人', '备注']
export const REQUIRED_FIELDS = ['借展单号', '文物编号', '借展单位', '借出时间', '经办人']
export const STATUS_ORDER = ['待审批', '已批准', '已归还', '已撤销']
export const ACTION_RULES: Record<string, string> = { 批准借展: '已批准', 登记归还: '已归还', 撤销借展: '已撤销' }
export const ARTIFACT = '已批准借展单'

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['借展单号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('借展单号须形如 BORR-0001')
  if (code && findBy(ctx.rows('borrow'), '借展单号', code)) errors.push(`借展单号 ${code} 已存在，不能重复登记`)
  const object = String(values['文物编号'] ?? '').trim()
  if (object && !findBy(ctx.rows('object'), '文物编号', object)) errors.push(`文物 ${object} 不存在`)
  const when = String(values['借出时间'] ?? '').trim()
  if (when && parseDateTime(when) === null) errors.push('借出时间须写成 2026-12-13 09:30')
  const handler = String(values['经办人'] ?? '').trim()
  if (handler && !onDuty(ctx, handler)) errors.push(`经办人 ${handler} 当前不在岗`)
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '借展单号')
  const object = cell(row, '文物编号')
  if (action === '批准借展') {
    if (!inStorePosition(ctx, object)) return `文物 ${object} 没有在库位置，借展单 ${code} 不能批准`
    const others = ctx.rows('borrow').filter((item) => {
      if (item === row) return false
      return cell(item, '文物编号') === object && ['待审批', '已批准'].includes(cell(item, 'status'))
    })
    if (others.length) return `文物 ${object} 已有未归还借展单 ${cell(others[0], '借展单号')}`
    if (!onDuty(ctx, cell(row, '经办人'))) return `经办人 ${cell(row, '经办人')} 当前不在岗`
    return ''
  }
  if (action === '登记归还') {
    const out = parseDateTime(cell(row, '借出时间'))
    const now = parseDateTime(ctx.now)
    if (out === null || now === null) return `借展单 ${code} 的借出时间无法解析，不能登记归还`
    if (now <= out) return `借展单 ${code} 的借出时间尚未到达，不能登记归还`
    return ''
  }
  if (action === '撤销借展') {
    if (cell(row, '备注').length < 4) return `借展单 ${code} 撤销必须写明原因`
    const out = ctx
      .rows('position')
      .find((item) => cell(item, '文物编号') === object && cell(item, 'status') === '已借出')
    if (out) return `文物 ${object} 已经出库，借展单 ${code} 只能先登记归还再撤销`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '借展单号')
  const object = cell(row, '文物编号')
  if (action === '批准借展') {
    outcome.self['批准时间'] = ctx.now
    outcome.patches.push({
      module: 'position',
      match: { 文物编号: object, status: '在库' },
      changes: { status: '已借出', 备注: `借展单 ${code} 已批准，文物出库至 ${cell(row, '借展单位')}` },
      reason: '借展批准后位置记录必须同步出库',
    })
    outcome.notes.push(`借展单 ${code} 已批准，位置记录同步出库`)
    return outcome
  }
  if (action === '登记归还') {
    outcome.self['归还时间'] = ctx.now
    outcome.patches.push({
      module: 'position',
      match: { 文物编号: object, status: '已借出' },
      changes: { status: '已归还', 备注: `借展单 ${code} 已归还，文物回库` },
      reason: '借展归还后位置记录必须同步回库',
    })
    outcome.notes.push(`借展单 ${code} 已归还，位置记录同步回库`)
    return outcome
  }
  if (action === '撤销借展') {
    outcome.self['撤销原因'] = cell(row, '备注')
    outcome.notes.push(`借展单 ${code} 已撤销，文物留在库内`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['批准时间'] = ''
  row['归还时间'] = ''
  row['撤销原因'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const object = cell(row, '文物编号')
  const store = inStorePosition(ctx, object)
  return `文物 ${object} · 借展单位 ${cell(row, '借展单位')} · ${store ? `在库 ${cell(store, '库房名称')}` : '当前不在库'}`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  const units = new Set(rows.map((row) => cell(row, '借展单位')).filter(Boolean))
  return {
    ...base,
    waitingApprove: countWhere(rows, (row) => cell(row, 'status') === '待审批'),
    outObjects: countWhere(rows, (row) => cell(row, 'status') === '已批准'),
    unitCount: units.size,
  }
}
