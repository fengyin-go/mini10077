import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findBy,
  isLead,
  isNumberText,
  numberOf,
  onDuty,
  round1,
} from './shared.ts'

export const MODULE = 'material'
export const ENTITY = '材料使用'
export const NAME = '材料使用'
export const OPERATION_TERM = '登记使用'
export const FIELDS = ['使用编号', '工序编号', '材料名称', '用量', '操作人', '备注']
export const REQUIRED_FIELDS = ['使用编号', '工序编号', '材料名称', '用量', '操作人']
export const STATUS_ORDER = ['待登记', '已登记', '已复核', '已撤回']
export const ACTION_RULES: Record<string, string> = { 登记使用: '已登记', 提交复核: '已复核', 撤回使用: '已撤回' }
export const ARTIFACT = '已复核材料使用记录'

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['使用编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('使用编号须形如 MATE-0001')
  if (code && findBy(ctx.rows('material'), '使用编号', code)) errors.push(`使用编号 ${code} 已存在，不能重复登记`)
  const step = String(values['工序编号'] ?? '').trim()
  if (step && !findBy(ctx.rows('step'), '工序编号', step)) errors.push(`工序 ${step} 不存在`)
  const amount = String(values['用量'] ?? '').trim()
  if (amount && (!isNumberText(amount) || Number(amount) <= 0)) errors.push('用量须填写大于 0 的数字')
  const operator = String(values['操作人'] ?? '').trim()
  if (operator && !onDuty(ctx, operator)) errors.push(`操作人 ${operator} 当前不在岗`)
  return errors
}

/** 同一工序下同名材料已经生效的记录。 */
export function sameMaterial(ctx: DomainContext, row: EntryRow): EntryRow | undefined {
  return ctx.rows('material').find((item) => {
    if (item === row) return false
    if (!['已登记', '已复核'].includes(cell(item, 'status'))) return false
    return cell(item, '工序编号') === cell(row, '工序编号') && cell(item, '材料名称') === cell(row, '材料名称')
  })
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '使用编号')
  const step = cell(row, '工序编号')
  if (action === '登记使用') {
    const target = findBy(ctx.rows('step'), '工序编号', step)
    if (!target || cell(target, 'status') !== '执行中') return `工序 ${step} 不在执行中，材料使用 ${code} 不能登记`
    const twin = sameMaterial(ctx, row)
    if (twin) return `工序 ${step} 的${cell(row, '材料名称')}已有生效记录 ${cell(twin, '使用编号')}`
    return ''
  }
  if (action === '提交复核') {
    const operator = cell(row, '操作人')
    if (ctx.actor === operator) return `操作人 ${operator} 不能复核自己的材料使用`
    if (!isLead(ctx, ctx.actor)) return `复核人 ${ctx.actor} 不是修复组长`
    if (!onDuty(ctx, ctx.actor)) return `复核人 ${ctx.actor} 当前不在岗`
    return ''
  }
  if (action === '撤回使用') {
    if (cell(row, '备注').length < 4) return `材料使用 ${code} 撤回必须写明原因`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '使用编号')
  if (action === '登记使用') {
    outcome.self['登记时间'] = ctx.now
    outcome.notes.push(`材料使用 ${code} 已登记，用量 ${cell(row, '用量')}`)
    return outcome
  }
  if (action === '提交复核') {
    outcome.self['复核人'] = ctx.actor
    outcome.self['复核时间'] = ctx.now
    outcome.notes.push(`材料使用 ${code} 已由 ${ctx.actor} 复核`)
    return outcome
  }
  if (action === '撤回使用') {
    outcome.self['撤回原因'] = cell(row, '备注')
    outcome.notes.push(`材料使用 ${code} 已撤回，不再计入工序用料`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['登记时间'] = ''
  row['复核人'] = ''
  row['复核时间'] = ''
  row['撤回原因'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const step = findBy(ctx.rows('step'), '工序编号', cell(row, '工序编号'))
  const object = step ? cell(step, '文物编号') : '未知'
  return `工序 ${cell(row, '工序编号')} · 文物 ${object} · ${cell(row, '材料名称')} ${cell(row, '用量')}`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  const effective = rows.filter((row) => ['已登记', '已复核'].includes(cell(row, 'status')))
  const total = effective.reduce((sum, row) => sum + (numberOf(row, '用量') || 0), 0)
  return {
    ...base,
    waitingReview: countWhere(rows, (row) => cell(row, 'status') === '已登记'),
    effectiveAmount: round1(total),
    effectiveCount: effective.length,
  }
}
