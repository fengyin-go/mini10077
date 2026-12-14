import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  approvedScheme,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findBy,
  materialsOfStep,
  onDuty,
  parseDateTime,
} from './shared.ts'

export const MODULE = 'step'
export const ENTITY = '工序'
export const NAME = '工序记录'
export const OPERATION_TERM = '开始工序'
export const FIELDS = ['工序编号', '文物编号', '工序名称', '操作人', '操作时间', '备注']
export const REQUIRED_FIELDS = ['工序编号', '文物编号', '工序名称', '操作人']
export const STATUS_ORDER = ['待执行', '执行中', '已完成', '已作废']
export const ACTION_RULES: Record<string, string> = { 开始工序: '执行中', 完成工序: '已完成', 作废工序: '已作废' }
export const ARTIFACT = '工序执行记录'

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['工序编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('工序编号须形如 STEP-0001')
  if (code && findBy(ctx.rows('step'), '工序编号', code)) errors.push(`工序编号 ${code} 已存在，不能重复登记`)
  const object = String(values['文物编号'] ?? '').trim()
  if (object && !findBy(ctx.rows('object'), '文物编号', object)) errors.push(`文物 ${object} 不存在`)
  const operator = String(values['操作人'] ?? '').trim()
  if (operator && !onDuty(ctx, operator)) errors.push(`操作人 ${operator} 当前不在岗`)
  const when = String(values['操作时间'] ?? '').trim()
  if (when && parseDateTime(when) === null) errors.push('操作时间须写成 2026-12-13 09:30')
  return errors
}

/** 同一文物下正在执行的其它工序。 */
export function runningSteps(ctx: DomainContext, objectCode: string): EntryRow[] {
  return ctx
    .rows('step')
    .filter((row) => cell(row, '文物编号') === objectCode && cell(row, 'status') === '执行中')
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '工序编号')
  const object = cell(row, '文物编号')
  if (action === '开始工序') {
    const target = findBy(ctx.rows('object'), '文物编号', object)
    if (!target || cell(target, 'status') !== '修复中') return `文物 ${object} 不在修复中，工序 ${code} 不能开始`
    if (!approvedScheme(ctx, object)) return `文物 ${object} 还没有已批准的修复方案，工序 ${code} 不能开始`
    const running = runningSteps(ctx, object).filter((item) => item !== row)
    if (running.length) return `文物 ${object} 已有执行中工序 ${cell(running[0], '工序编号')}，同一件文物一次只做一道`
    if (!onDuty(ctx, cell(row, '操作人'))) return `操作人 ${cell(row, '操作人')} 当前不在岗，工序 ${code} 不能开始`
    return ''
  }
  if (action === '完成工序') {
    const reviewed = materialsOfStep(ctx, code).filter((item) => cell(item, 'status') === '已复核')
    if (!reviewed.length) return `工序 ${code} 还没有已复核的材料使用，不能完成`
    return ''
  }
  if (action === '作废工序') {
    if (cell(row, '备注').length < 4) return `工序 ${code} 作废必须写明原因`
    const reviewed = materialsOfStep(ctx, code).filter((item) => cell(item, 'status') === '已复核')
    if (reviewed.length) return `工序 ${code} 已有 ${reviewed.length} 条已复核材料，不能作废`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '工序编号')
  if (action === '开始工序') {
    outcome.self['实际开始时间'] = ctx.now
    outcome.notes.push(`工序 ${code} 开始执行，操作人 ${cell(row, '操作人')}`)
    return outcome
  }
  if (action === '完成工序') {
    outcome.self['完成时间'] = ctx.now
    const waiting = materialsOfStep(ctx, code).filter((item) => cell(item, 'status') === '待登记')
    if (waiting.length) {
      outcome.patches.push({
        module: 'material',
        match: { 工序编号: code },
        matchIn: { field: 'status', values: ['待登记'] },
        changes: { status: '已撤回', 备注: `工序 ${code} 已完成，未登记的材料使用一并撤回` },
        reason: '工序收尾后仍停在待登记的材料使用不能再补登',
      })
      outcome.notes.push(`已连带撤回 ${waiting.length} 条未登记的材料使用`)
    }
    outcome.notes.push(`工序 ${code} 已完成，材料使用全部复核`)
    return outcome
  }
  if (action === '作废工序') {
    outcome.self['作废原因'] = cell(row, '备注')
    outcome.notes.push(`工序 ${code} 已作废，不再计入文物完工进度`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['实际开始时间'] = ''
  row['完成时间'] = ''
  row['作废原因'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const code = cell(row, '工序编号')
  const object = cell(row, '文物编号')
  const materials = materialsOfStep(ctx, code)
  const reviewed = countWhere(materials, (item) => cell(item, 'status') === '已复核')
  const scheme = approvedScheme(ctx, object)
  return `文物 ${object} · 方案 ${scheme ? cell(scheme, '方案编号') : '未批准'} · 材料复核 ${reviewed}/${materials.length}`
}

export function domainSnapshot(rows: EntryRow[], ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  let blockedStart = 0
  let waitingMaterial = 0
  for (const row of rows) {
    if (cell(row, 'status') === '待执行' && guard(row, '开始工序', ctx)) blockedStart += 1
    waitingMaterial += countWhere(materialsOfStep(ctx, cell(row, '工序编号')), (item) => cell(item, 'status') === '待登记')
  }
  return {
    ...base,
    blockedStart,
    waitingMaterial,
    runningCount: countWhere(rows, (row) => cell(row, 'status') === '执行中'),
  }
}
