import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  baseSnapshot,
  cell,
  confirmedDamages,
  countWhere,
  emptyOutcome,
  findBy,
  isLead,
  onDuty,
} from './shared.ts'

export const MODULE = 'scheme'
export const ENTITY = '修复方案'
export const NAME = '修复方案'
export const OPERATION_TERM = '提交审批'
export const FIELDS = ['方案编号', '文物编号', '方案要点', '编制人', '审批人', '备注']
export const REQUIRED_FIELDS = ['方案编号', '文物编号', '方案要点', '编制人']
export const STATUS_ORDER = ['草稿', '待审批', '已批准', '已退回']
export const ACTION_RULES: Record<string, string> = { 提交审批: '待审批', 批准方案: '已批准', 退回方案: '已退回' }
export const ARTIFACT = '已批准修复方案'

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['方案编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('方案编号须形如 SCHE-0001')
  if (code && findBy(ctx.rows('scheme'), '方案编号', code)) errors.push(`方案编号 ${code} 已存在，不能重复登记`)
  const object = String(values['文物编号'] ?? '').trim()
  if (object && !findBy(ctx.rows('object'), '文物编号', object)) errors.push(`文物 ${object} 不存在`)
  const points = String(values['方案要点'] ?? '').trim()
  if (points && points.length < 10) errors.push('方案要点至少写清 10 个字的修复做法')
  const writer = String(values['编制人'] ?? '').trim()
  if (writer && !onDuty(ctx, writer)) errors.push(`编制人 ${writer} 当前不在岗`)
  const approver = String(values['审批人'] ?? '').trim()
  if (approver && !isLead(ctx, approver)) errors.push(`审批人 ${approver} 不是修复组长`)
  return errors
}

/** 同文物下除本行以外的其它方案。 */
function siblings(ctx: DomainContext, row: EntryRow): EntryRow[] {
  return ctx
    .rows('scheme')
    .filter((item) => item !== row && cell(item, '文物编号') === cell(row, '文物编号'))
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '方案编号')
  const object = cell(row, '文物编号')
  if (action === '提交审批') {
    const target = findBy(ctx.rows('object'), '文物编号', object)
    if (!target || cell(target, 'status') !== '修复中') return `文物 ${object} 尚未开始修复，方案 ${code} 不能提交审批`
    if (!confirmedDamages(ctx, object).length) return `文物 ${object} 还没有已确认病害，方案 ${code} 缺少编制依据`
    const waiting = siblings(ctx, row).filter((item) => cell(item, 'status') === '待审批')
    if (waiting.length) return `文物 ${object} 已有待审批方案 ${cell(waiting[0], '方案编号')}，不能同时提交两份`
    return ''
  }
  if (action === '批准方案') {
    const writer = cell(row, '编制人')
    const approver = cell(row, '审批人') || ctx.actor
    if (approver === writer) return '编制人不能批准自己编制的修复方案'
    if (!isLead(ctx, approver)) return `审批人 ${approver} 不是修复组长`
    if (!onDuty(ctx, approver)) return `审批人 ${approver} 当前不在岗`
    const effective = siblings(ctx, row).filter((item) => cell(item, 'status') === '已批准')
    if (effective.length) return `文物 ${object} 已有生效方案 ${cell(effective[0], '方案编号')}，不能再批准第二份`
    return ''
  }
  if (action === '退回方案') {
    if (cell(row, '备注').length < 6) return `方案 ${code} 退回必须写明退回原因`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '方案编号')
  const object = cell(row, '文物编号')
  if (action === '提交审批') {
    outcome.self['提交时间'] = ctx.now
    outcome.notes.push(`方案 ${code} 已提交审批，等待修复组长核准`)
    return outcome
  }
  if (action === '批准方案') {
    outcome.self['审批人'] = cell(row, '审批人') || ctx.actor
    outcome.self['批准时间'] = ctx.now
    const others = siblings(ctx, row).filter((item) => ['草稿', '待审批'].includes(cell(item, 'status')))
    if (others.length) {
      outcome.patches.push({
        module: 'scheme',
        match: { 文物编号: object },
        matchIn: { field: 'status', values: ['草稿', '待审批'] },
        changes: { status: '已退回', 备注: `方案 ${code} 已批准，同文物在编方案一并退回` },
        reason: '一份方案生效后，同文物其它在编方案不能再占审批位',
      })
      outcome.notes.push(`已连带退回 ${others.length} 份同文物在编方案`)
    }
    outcome.notes.push(`方案 ${code} 已批准，文物 ${object} 的工序可以开始`)
    return outcome
  }
  if (action === '退回方案') {
    outcome.self['退回原因'] = cell(row, '备注')
    outcome.notes.push(`方案 ${code} 已退回，编制人需按意见重编`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['提交时间'] = ''
  row['批准时间'] = ''
  row['退回原因'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const object = cell(row, '文物编号')
  const damages = confirmedDamages(ctx, object).length
  const effective = ctx
    .rows('scheme')
    .find((item) => cell(item, '文物编号') === object && cell(item, 'status') === '已批准')
  return `文物 ${object} · 依据病害 ${damages} 条 · ${effective ? `生效方案 ${cell(effective, '方案编号')}` : '尚无生效方案'}`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  const objects = new Set(rows.map((row) => cell(row, '文物编号')))
  let withoutBasis = 0
  for (const object of objects) {
    if (!rows.some((row) => cell(row, '文物编号') === object && cell(row, 'status') === '已批准')) withoutBasis += 1
  }
  return {
    ...base,
    waitingApprove: countWhere(rows, (row) => cell(row, 'status') === '待审批'),
    objectsWithoutScheme: withoutBasis,
    effectiveCount: countWhere(rows, (row) => cell(row, 'status') === '已批准'),
  }
}
