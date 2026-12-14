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
  round1,
  stepsOfObject,
} from './shared.ts'

export const MODULE = 'object'
export const ENTITY = '文物'
export const NAME = '文物档案'
export const OPERATION_TERM = '开始修复'
export const FIELDS = ['文物编号', '文物名称', '年代', '材质', '保管人', '备注']
export const REQUIRED_FIELDS = ['文物编号', '文物名称', '年代', '材质']
export const STATUS_ORDER = ['待修复', '修复中', '已完工', '已归档']
export const ACTION_RULES: Record<string, string> = { 开始修复: '修复中', 完成修复: '已完工', 归档文物: '已归档' }
export const ARTIFACT = '文物修复状态记录'

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['文物编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('文物编号须形如 OBJE-0001')
  if (code && findBy(ctx.rows('object'), '文物编号', code)) errors.push(`文物编号 ${code} 已存在，不能重复登记`)
  const keeper = String(values['保管人'] ?? '').trim()
  if (keeper && !onDuty(ctx, keeper)) errors.push(`保管人 ${keeper} 当前不在岗`)
  return errors
}

/** 该文物下仍未收尾的工序：待执行与执行中都算未收尾。 */
export function openSteps(ctx: DomainContext, objectCode: string): EntryRow[] {
  return stepsOfObject(ctx, objectCode).filter((row) => ['待执行', '执行中'].includes(cell(row, 'status')))
}

/** 该文物下已登记但尚未复核的材料使用。 */
export function unreviewedMaterials(ctx: DomainContext, objectCode: string): EntryRow[] {
  const stepCodes = new Set(stepsOfObject(ctx, objectCode).map((row) => cell(row, '工序编号')))
  return ctx
    .rows('material')
    .filter((row) => stepCodes.has(cell(row, '工序编号')) && cell(row, 'status') === '已登记')
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '文物编号')
  if (action === '开始修复') {
    const confirmed = ctx
      .rows('damage')
      .filter((item) => cell(item, '文物编号') === code && cell(item, 'status') === '已确认')
    if (!confirmed.length) return `文物 ${code} 还没有已确认病害，没有修复依据不能开始修复`
    if (!onDuty(ctx, ctx.actor)) return `操作人 ${ctx.actor} 当前不在岗，不能开始修复`
    return ''
  }
  if (action === '完成修复') {
    const steps = stepsOfObject(ctx, code)
    if (!steps.length) return `文物 ${code} 还没有登记任何工序，不能直接完成修复`
    const open = openSteps(ctx, code)
    if (open.length) return `文物 ${code} 还有 ${open.length} 道工序未收尾，不能完成修复`
    const done = steps.filter((item) => cell(item, 'status') === '已完成')
    if (!done.length) return `文物 ${code} 的工序全部作废，没有可完工的修复内容`
    const waiting = unreviewedMaterials(ctx, code)
    if (waiting.length) return `文物 ${code} 还有 ${waiting.length} 条材料使用未复核，不能完成修复`
    return ''
  }
  if (action === '归档文物') {
    const photos = ctx
      .rows('photo')
      .filter((item) => cell(item, '文物编号') === code && cell(item, 'status') === '已核对')
    if (!photos.length) return `文物 ${code} 还没有已核对的影像，不能归档`
    const tags = ctx
      .rows('tag')
      .filter((item) => cell(item, '文物编号') === code && cell(item, 'status') === '已核对')
    if (!tags.length) return `文物 ${code} 还没有已核对的定位记录，不能归档`
    const out = ctx
      .rows('position')
      .filter((item) => cell(item, '文物编号') === code && cell(item, 'status') === '已借出')
    if (out.length) return `文物 ${code} 仍在借出状态，归档前必须先回库`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '文物编号')
  if (action === '开始修复') {
    outcome.self['修复负责人'] = ctx.actor
    outcome.self['开始修复时间'] = ctx.now
    outcome.notes.push(`文物 ${code} 进入修复中，由 ${ctx.actor} 负责`)
    return outcome
  }
  if (action === '完成修复') {
    outcome.self['完工时间'] = ctx.now
    outcome.creates.push({
      module: 'audit',
      values: {
        审计编号: nextCode(ctx.rows('audit'), '审计编号', 'AUDI'),
        操作对象: code,
        操作类型: '文物完工',
        操作人: ctx.actor,
        操作时间: ctx.now,
        备注: `文物 ${code} 全部工序收尾并完成材料复核`,
      },
      dedupe: ['操作对象', '操作类型'],
      reason: '文物完工必须留下一条可核对的审计记录',
    })
    outcome.notes.push(`文物 ${code} 已完工，完工结论写入审计记录`)
    return outcome
  }
  if (action === '归档文物') {
    outcome.self['归档时间'] = ctx.now
    outcome.creates.push({
      module: 'audit',
      values: {
        审计编号: nextCode(ctx.rows('audit'), '审计编号', 'AUDI'),
        操作对象: code,
        操作类型: '文物归档',
        操作人: ctx.actor,
        操作时间: ctx.now,
        备注: `文物 ${code} 影像与定位均已核对，归入修复档案`,
      },
      dedupe: ['操作对象', '操作类型'],
      reason: '归档是修复档案的终点，必须留下审计依据',
    })
    outcome.notes.push(`文物 ${code} 已归档，归档依据写入审计记录`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['修复负责人'] = ''
  row['开始修复时间'] = ''
  row['完工时间'] = ''
  row['归档时间'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const code = cell(row, '文物编号')
  const steps = stepsOfObject(ctx, code)
  const done = countWhere(steps, (item) => cell(item, 'status') === '已完成')
  const damages = countWhere(ctx.rows('damage'), (item) => cell(item, '文物编号') === code && cell(item, 'status') === '已确认')
  return `病害 ${damages} 条 · 工序 ${done}/${steps.length} 已完成 · 保管人 ${cell(row, '保管人') || '未指定'}`
}

export function domainSnapshot(rows: EntryRow[], ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  let blockedStart = 0
  let blockedFinish = 0
  for (const row of rows) {
    const code = cell(row, '文物编号')
    if (cell(row, 'status') === '待修复' && guard(row, '开始修复', ctx)) blockedStart += 1
    if (cell(row, 'status') === '修复中' && guard(row, '完成修复', ctx)) blockedFinish += 1
  }
  const archived = rows.filter((row) => cell(row, 'status') === '已归档')
  const archivedRatio = rows.length ? round1((archived.length / rows.length) * 100) : 0
  const keepers = new Set(rows.map((row) => cell(row, '保管人')).filter(Boolean))
  return {
    ...base,
    blockedStart,
    blockedFinish,
    archivedRatio,
    keeperCount: keepers.size,
  }
}
