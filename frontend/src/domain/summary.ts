import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findBy,
  isIntegerText,
  isLead,
  nextCode,
  numberOf,
  onDuty,
  stepsOfObject,
} from './shared.ts'

export const MODULE = 'summary'
export const ENTITY = '小结'
export const NAME = '修复小结'
export const OPERATION_TERM = '提交小结'
export const FIELDS = ['小结编号', '文物编号', '小结内容', '编制人', '备注']
export const REQUIRED_FIELDS = ['小结编号', '文物编号', '小结内容', '编制人']
export const STATUS_ORDER = ['草稿', '已提交', '已审核', '已退回']
export const ACTION_RULES: Record<string, string> = { 提交小结: '已提交', 审核通过: '已审核', 退回小结: '已退回' }
export const ARTIFACT = '修复小结口径'

export type DerivedCounts = {
  handledDamages: number
  finishedSteps: number
  reviewedMaterials: number
}

/** 按台账重新推导某件文物的小结口径。 */
export function deriveCounts(ctx: DomainContext, objectCode: string): DerivedCounts {
  const stepCodes = new Set(stepsOfObject(ctx, objectCode).map((row) => cell(row, '工序编号')))
  return {
    handledDamages: countWhere(
      ctx.rows('damage'),
      (row) => cell(row, '文物编号') === objectCode && cell(row, 'status') === '已处理',
    ),
    finishedSteps: countWhere(
      stepsOfObject(ctx, objectCode),
      (row) => cell(row, 'status') === '已完成',
    ),
    reviewedMaterials: countWhere(
      ctx.rows('material'),
      (row) => stepCodes.has(cell(row, '工序编号')) && cell(row, 'status') === '已复核',
    ),
  }
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['小结编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('小结编号须形如 SUMM-0001')
  if (code && findBy(ctx.rows('summary'), '小结编号', code)) errors.push(`小结编号 ${code} 已存在，不能重复登记`)
  const object = String(values['文物编号'] ?? '').trim()
  if (object && !findBy(ctx.rows('object'), '文物编号', object)) errors.push(`文物 ${object} 不存在`)
  const content = String(values['小结内容'] ?? '').trim()
  if (content && content.length < 10) errors.push('小结内容至少写清 10 个字的修复过程')
  const writer = String(values['编制人'] ?? '').trim()
  if (writer && !onDuty(ctx, writer)) errors.push(`编制人 ${writer} 当前不在岗`)
  for (const field of ['已处理病害数', '已完工工序数']) {
    const value = String(values[field] ?? '').trim()
    if (value && !isIntegerText(value)) errors.push(`${field}须填写整数`)
  }
  if (object) {
    const twin = ctx.rows('summary').find((row) => {
      return cell(row, '文物编号') === object && ['已提交', '已审核'].includes(cell(row, 'status'))
    })
    if (twin) errors.push(`文物 ${object} 已有生效小结 ${cell(twin, '小结编号')}`)
  }
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '小结编号')
  const object = cell(row, '文物编号')
  if (action === '提交小结') {
    const derived = deriveCounts(ctx, object)
    const handled = numberOf(row, '已处理病害数')
    const finished = numberOf(row, '已完工工序数')
    if (handled !== derived.handledDamages) {
      return `已处理病害数 ${cell(row, '已处理病害数')} 与台账推导 ${derived.handledDamages} 不一致`
    }
    if (finished !== derived.finishedSteps) {
      return `已完工工序数 ${cell(row, '已完工工序数')} 与台账推导 ${derived.finishedSteps} 不一致`
    }
    return ''
  }
  if (action === '审核通过') {
    const writer = cell(row, '编制人')
    if (ctx.actor === writer) return '编制人不能审核自己的小结'
    if (!isLead(ctx, ctx.actor)) return `审核人 ${ctx.actor} 不是修复组长`
    if (!onDuty(ctx, ctx.actor)) return `审核人 ${ctx.actor} 当前不在岗`
    return ''
  }
  if (action === '退回小结') {
    if (cell(row, '备注').length < 6) return `小结 ${code} 退回必须写明退回原因`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '小结编号')
  if (action === '提交小结') {
    const derived = deriveCounts(ctx, cell(row, '文物编号'))
    outcome.self['推导口径'] = `病害 ${derived.handledDamages} / 工序 ${derived.finishedSteps} / 材料 ${derived.reviewedMaterials}`
    outcome.self['提交时间'] = ctx.now
    outcome.notes.push(`小结 ${code} 已提交，口径与台账一致`)
    return outcome
  }
  if (action === '审核通过') {
    const exportCode = nextCode(ctx.rows('exportlog'), '导出编号', 'EXPT')
    outcome.creates.push({
      module: 'exportlog',
      values: {
        导出编号: exportCode,
        导出范围: `修复小结:${code}`,
        导出时间: '',
        导出人: cell(row, '编制人'),
        备注: `小结 ${code} 审核通过后生成`,
      },
      dedupe: ['导出范围'],
      reason: '审核通过的小结必须生成一份可送达的导出记录',
    })
    outcome.self['审核人'] = ctx.actor
    outcome.self['审核时间'] = ctx.now
    outcome.notes.push(`已生成小结导出单 ${exportCode}`)
    return outcome
  }
  if (action === '退回小结') {
    outcome.self['退回原因'] = cell(row, '备注')
    outcome.notes.push(`小结 ${code} 已退回，编制人需按台账重新核对`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, ctx: DomainContext): void {
  const object = cell(row, '文物编号')
  if (object) {
    const derived = deriveCounts(ctx, object)
    if (!cell(row, '已处理病害数')) row['已处理病害数'] = String(derived.handledDamages)
    if (!cell(row, '已完工工序数')) row['已完工工序数'] = String(derived.finishedSteps)
    row['推导口径'] = `病害 ${derived.handledDamages} / 工序 ${derived.finishedSteps} / 材料 ${derived.reviewedMaterials}`
  } else {
    row['推导口径'] = ''
  }
  row['提交时间'] = ''
  row['审核人'] = ''
  row['审核时间'] = ''
  row['退回原因'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const derived = deriveCounts(ctx, cell(row, '文物编号'))
  return `文物 ${cell(row, '文物编号')} · 台账推导 病害 ${derived.handledDamages} / 工序 ${derived.finishedSteps} / 材料 ${derived.reviewedMaterials}`
}

export function domainSnapshot(rows: EntryRow[], ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  let drift = 0
  for (const row of rows) {
    if (!['已提交', '已审核'].includes(cell(row, 'status'))) continue
    const derived = deriveCounts(ctx, cell(row, '文物编号'))
    if (
      numberOf(row, '已处理病害数') !== derived.handledDamages ||
      numberOf(row, '已完工工序数') !== derived.finishedSteps
    ) {
      drift += 1
    }
  }
  return {
    ...base,
    waitingReview: countWhere(rows, (row) => cell(row, 'status') === '已提交'),
    driftedSummaries: drift,
    reviewedCount: countWhere(rows, (row) => cell(row, 'status') === '已审核'),
  }
}
