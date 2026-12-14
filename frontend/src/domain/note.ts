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
} from './shared.ts'

export const MODULE = 'note'
export const ENTITY = '笔记'
export const NAME = '现场笔记'
export const OPERATION_TERM = '整理笔记'
export const FIELDS = ['笔记编号', '文物编号', '笔记内容', '记录人', '记录时间', '备注']
export const REQUIRED_FIELDS = ['笔记编号', '文物编号', '笔记内容', '记录人', '记录时间']
export const STATUS_ORDER = ['待整理', '已整理', '已归档', '已删除']
export const ACTION_RULES: Record<string, string> = { 整理笔记: '已整理', 归档笔记: '已归档', 删除笔记: '已删除' }
export const ARTIFACT = '现场笔记记录'

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['笔记编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('笔记编号须形如 NOTE-0001')
  if (code && findBy(ctx.rows('note'), '笔记编号', code)) errors.push(`笔记编号 ${code} 已存在，不能重复登记`)
  const object = String(values['文物编号'] ?? '').trim()
  if (object && !findBy(ctx.rows('object'), '文物编号', object)) errors.push(`文物 ${object} 不存在`)
  const content = String(values['笔记内容'] ?? '').trim()
  if (content && content.length < 10) errors.push('笔记内容至少写清 10 个字的现场情况')
  const recorder = String(values['记录人'] ?? '').trim()
  if (recorder && !onDuty(ctx, recorder)) errors.push(`记录人 ${recorder} 当前不在岗`)
  const when = String(values['记录时间'] ?? '').trim()
  if (when && parseDateTime(when) === null) errors.push('记录时间须写成 2026-12-13 09:30')
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '笔记编号')
  const object = cell(row, '文物编号')
  if (action === '整理笔记') {
    if (cell(row, '笔记内容').length < 10) return `笔记 ${code} 的内容不足 10 个字，不能整理`
    return ''
  }
  if (action === '归档笔记') {
    const target = findBy(ctx.rows('object'), '文物编号', object)
    if (!target) return `文物 ${object} 不存在，笔记 ${code} 不能归档`
    if (cell(target, 'status') === '待修复') return `文物 ${object} 尚未开始修复，笔记 ${code} 暂不归档`
    return ''
  }
  if (action === '删除笔记') {
    if (cell(row, '备注').length < 4) return `笔记 ${code} 删除必须写明原因`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '笔记编号')
  if (action === '整理笔记') {
    outcome.self['整理人'] = ctx.actor
    outcome.self['整理时间'] = ctx.now
    outcome.notes.push(`笔记 ${code} 已整理，可并入修复档案`)
    return outcome
  }
  if (action === '归档笔记') {
    outcome.self['归档时间'] = ctx.now
    outcome.creates.push({
      module: 'audit',
      values: {
        审计编号: nextCode(ctx.rows('audit'), '审计编号', 'AUDI'),
        操作对象: code,
        操作类型: '笔记归档',
        操作人: ctx.actor,
        操作时间: ctx.now,
        备注: `现场笔记 ${code} 已并入文物 ${cell(row, '文物编号')} 的修复档案`,
      },
      dedupe: ['操作对象', '操作类型'],
      reason: '归档笔记必须留下可追溯的审计依据',
    })
    outcome.notes.push(`笔记 ${code} 已归档，归档依据写入审计记录`)
    return outcome
  }
  if (action === '删除笔记') {
    outcome.self['删除原因'] = cell(row, '备注')
    outcome.notes.push(`笔记 ${code} 已删除，不再进入修复档案`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['整理人'] = ''
  row['整理时间'] = ''
  row['归档时间'] = ''
  row['删除原因'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const object = cell(row, '文物编号')
  const target = findBy(ctx.rows('object'), '文物编号', object)
  return `文物 ${object}（${target ? cell(target, 'status') : '未知'}）· 记录人 ${cell(row, '记录人')} · ${cell(row, '记录时间')}`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  return {
    ...base,
    waitingTidy: countWhere(rows, (row) => cell(row, 'status') === '待整理'),
    archivedCount: countWhere(rows, (row) => cell(row, 'status') === '已归档'),
    deletedCount: countWhere(rows, (row) => cell(row, 'status') === '已删除'),
  }
}
