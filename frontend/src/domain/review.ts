import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findBy,
  nextCode,
  onDuty,
  parseDateTime,
  stepsOfObject,
} from './shared.ts'

export const MODULE = 'review'
export const ENTITY = '复核单'
export const NAME = '专家复核'
export const OPERATION_TERM = '提交复核'
export const FIELDS = ['复核单号', '文物编号', '复核意见', '复核人', '复核时间', '备注']
export const REQUIRED_FIELDS = ['复核单号', '文物编号', '复核意见', '复核人']
export const STATUS_ORDER = ['待复核', '已复核', '需返工', '已确认']
export const ACTION_RULES: Record<string, string> = { 提交复核: '已复核', 标记返工: '需返工', 确认复核: '已确认' }
export const ARTIFACT = '专家复核结论'

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['复核单号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('复核单号须形如 REVI-0001')
  if (code && findBy(ctx.rows('review'), '复核单号', code)) errors.push(`复核单号 ${code} 已存在，不能重复登记`)
  const object = String(values['文物编号'] ?? '').trim()
  if (object && !findBy(ctx.rows('object'), '文物编号', object)) errors.push(`文物 ${object} 不存在`)
  const opinion = String(values['复核意见'] ?? '').trim()
  if (opinion && opinion.length < 10) errors.push('复核意见至少写清 10 个字的结论')
  const reviewer = String(values['复核人'] ?? '').trim()
  if (reviewer && !onDuty(ctx, reviewer)) errors.push(`复核人 ${reviewer} 当前不在岗`)
  const when = String(values['复核时间'] ?? '').trim()
  if (when && parseDateTime(when) === null) errors.push('复核时间须写成 2026-12-13 09:30')
  return errors
}

/** 该文物下已完成、可以被返工的工序。 */
export function finishedSteps(ctx: DomainContext, objectCode: string): EntryRow[] {
  return stepsOfObject(ctx, objectCode).filter((row) => cell(row, 'status') === '已完成')
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '复核单号')
  const object = cell(row, '文物编号')
  if (action === '提交复核') {
    const target = findBy(ctx.rows('object'), '文物编号', object)
    if (!target || cell(target, 'status') === '待修复') return `文物 ${object} 尚未开始修复，复核单 ${code} 不能提交`
    if (cell(row, '复核意见').length < 10) return `复核单 ${code} 的复核意见不足 10 个字，不能提交`
    return ''
  }
  if (action === '标记返工') {
    if (cell(row, '备注').length < 6) return `复核单 ${code} 标记返工必须写明返工范围`
    if (!finishedSteps(ctx, object).length) return `文物 ${object} 没有已完成的工序，复核单 ${code} 无需返工`
    return ''
  }
  if (action === '确认复核') {
    if (!onDuty(ctx, ctx.actor)) return `复核人 ${ctx.actor} 当前不在岗`
    const pending = ctx
      .rows('review')
      .find((item) => item !== row && cell(item, '文物编号') === object && cell(item, 'status') === '需返工')
    if (pending) return `文物 ${object} 还有返工中的复核单 ${cell(pending, '复核单号')}，不能确认复核`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '复核单号')
  const object = cell(row, '文物编号')
  if (action === '提交复核') {
    outcome.self['提交时间'] = ctx.now
    outcome.notes.push(`复核单 ${code} 已提交专家复核`)
    return outcome
  }
  if (action === '标记返工') {
    outcome.self['返工范围'] = cell(row, '备注')
    const steps = finishedSteps(ctx, object)
    outcome.patches.push({
      module: 'step',
      match: { 文物编号: object, status: '已完成' },
      changes: { status: '待执行', 备注: `复核单 ${code} 标记返工，工序需重新执行` },
      reason: '返工结论必须让已完成的工序回到可执行状态',
    })
    outcome.notes.push(`复核单 ${code} 已标记返工，${steps.length} 道已完成工序退回待执行`)
    return outcome
  }
  if (action === '确认复核') {
    outcome.self['确认时间'] = ctx.now
    outcome.creates.push({
      module: 'audit',
      values: {
        审计编号: nextCode(ctx.rows('audit'), '审计编号', 'AUDI'),
        操作对象: code,
        操作类型: '复核确认',
        操作人: ctx.actor,
        操作时间: ctx.now,
        备注: `文物 ${object} 的复核结论已确认`,
      },
      dedupe: ['操作对象', '操作类型'],
      reason: '复核确认是修复档案的关键节点，必须留下审计依据',
    })
    outcome.notes.push(`复核单 ${code} 已确认，结论写入审计记录`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['提交时间'] = ''
  row['返工范围'] = ''
  row['确认时间'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const object = cell(row, '文物编号')
  const steps = stepsOfObject(ctx, object)
  const done = countWhere(steps, (item) => cell(item, 'status') === '已完成')
  return `文物 ${object} · 工序 ${done}/${steps.length} 已完成 · 复核人 ${cell(row, '复核人')}`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  const rework = new Set(
    rows.filter((row) => cell(row, 'status') === '需返工').map((row) => cell(row, '文物编号')),
  )
  return {
    ...base,
    waitingReview: countWhere(rows, (row) => cell(row, 'status') === '待复核'),
    reworkObjects: rework.size,
    confirmedCount: countWhere(rows, (row) => cell(row, 'status') === '已确认'),
  }
}
