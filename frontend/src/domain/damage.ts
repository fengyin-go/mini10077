import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  approvedScheme,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findBy,
  onDuty,
  objectOpen,
} from './shared.ts'

export const MODULE = 'damage'
export const ENTITY = '病害'
export const NAME = '病害登记'
export const OPERATION_TERM = '确认病害'
export const FIELDS = ['病害编号', '文物编号', '病害类型', '病害位置', '记录人', '备注']
export const REQUIRED_FIELDS = ['病害编号', '文物编号', '病害类型', '病害位置', '记录人']
export const STATUS_ORDER = ['待确认', '已确认', '已处理', '已撤销']
export const ACTION_RULES: Record<string, string> = { 确认病害: '已确认', 标记处理: '已处理', 撤销病害: '已撤销' }
export const ARTIFACT = '已确认病害记录'
/** 病害类型只接受这几类现场可判读的现象。 */
export const DAMAGE_TYPES = ['起翘', '酥碱', '裂隙', '霉变', '缺失', '污染']

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['病害编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('病害编号须形如 DAMA-0001')
  if (code && findBy(ctx.rows('damage'), '病害编号', code)) errors.push(`病害编号 ${code} 已存在，不能重复登记`)
  const object = String(values['文物编号'] ?? '').trim()
  if (object && !findBy(ctx.rows('object'), '文物编号', object)) errors.push(`文物 ${object} 不存在`)
  const kind = String(values['病害类型'] ?? '').trim()
  if (kind && !DAMAGE_TYPES.includes(kind)) errors.push(`病害类型须为 ${DAMAGE_TYPES.join('、')} 之一`)
  const recorder = String(values['记录人'] ?? '').trim()
  if (recorder && !onDuty(ctx, recorder)) errors.push(`记录人 ${recorder} 当前不在岗`)
  return errors
}

/** 同一文物、同一位置、同一类型下已经确认过的病害。 */
export function twinDamage(ctx: DomainContext, row: EntryRow): EntryRow | undefined {
  return ctx.rows('damage').find((item) => {
    if (item === row) return false
    if (cell(item, 'status') !== '已确认') return false
    return (
      cell(item, '文物编号') === cell(row, '文物编号') &&
      cell(item, '病害位置') === cell(row, '病害位置') &&
      cell(item, '病害类型') === cell(row, '病害类型')
    )
  })
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '病害编号')
  const object = cell(row, '文物编号')
  if (action === '确认病害') {
    if (!objectOpen(ctx, object)) return `文物 ${object} 已完工或已归档，不能再确认病害`
    if (!onDuty(ctx, ctx.actor)) return `操作人 ${ctx.actor} 当前不在岗，不能确认病害`
    const twin = twinDamage(ctx, row)
    if (twin) return `文物 ${object} 的${cell(row, '病害位置')}已有同类型已确认病害 ${cell(twin, '病害编号')}`
    return ''
  }
  if (action === '标记处理') {
    if (!approvedScheme(ctx, object)) return `文物 ${object} 还没有已批准的修复方案，病害 ${code} 不能标记处理`
    return ''
  }
  if (action === '撤销病害') {
    if (cell(row, '备注').length < 4) return `病害 ${code} 撤销必须写明原因`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '病害编号')
  if (action === '确认病害') {
    outcome.self['确认人'] = ctx.actor
    outcome.self['确认时间'] = ctx.now
    outcome.notes.push(`病害 ${code} 已确认，纳入文物 ${cell(row, '文物编号')} 的修复依据`)
    return outcome
  }
  if (action === '标记处理') {
    outcome.self['处理人'] = ctx.actor
    outcome.self['处理时间'] = ctx.now
    outcome.notes.push(`病害 ${code} 已按方案处理完成`)
    return outcome
  }
  if (action === '撤销病害') {
    outcome.self['撤销原因'] = cell(row, '备注')
    outcome.notes.push(`病害 ${code} 已撤销，不再计入修复依据`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['确认人'] = ''
  row['确认时间'] = ''
  row['处理人'] = ''
  row['处理时间'] = ''
  row['撤销原因'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const object = cell(row, '文物编号')
  const scheme = approvedScheme(ctx, object)
  return `文物 ${object} · ${cell(row, '病害类型')}@${cell(row, '病害位置')} · ${scheme ? '已有生效方案' : '尚无生效方案'}`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  const byType: Record<string, number> = {}
  for (const row of rows) {
    if (cell(row, 'status') !== '已确认') continue
    const kind = cell(row, '病害类型')
    byType[kind] = (byType[kind] ?? 0) + 1
  }
  return {
    ...base,
    waitingConfirm: countWhere(rows, (row) => cell(row, 'status') === '待确认'),
    confirmedByType: byType,
    handledRate: rows.length
      ? Math.round((countWhere(rows, (row) => cell(row, 'status') === '已处理') / rows.length) * 100)
      : 0,
  }
}
