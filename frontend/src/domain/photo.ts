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

export const MODULE = 'photo'
export const ENTITY = '影像'
export const NAME = '影像采集'
export const OPERATION_TERM = '上传影像'
export const FIELDS = ['影像编号', '文物编号', '拍摄部位', '拍摄人', '拍摄时间', '备注']
export const REQUIRED_FIELDS = ['影像编号', '文物编号', '拍摄部位', '拍摄人', '拍摄时间']
export const STATUS_ORDER = ['待上传', '已上传', '已核对', '已作废']
export const ACTION_RULES: Record<string, string> = { 上传影像: '已上传', 完成核对: '已核对', 作废影像: '已作废' }
export const ARTIFACT = '已核对影像记录'

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['影像编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('影像编号须形如 PHOT-0001')
  if (code && findBy(ctx.rows('photo'), '影像编号', code)) errors.push(`影像编号 ${code} 已存在，不能重复登记`)
  const object = String(values['文物编号'] ?? '').trim()
  if (object && !findBy(ctx.rows('object'), '文物编号', object)) errors.push(`文物 ${object} 不存在`)
  const shooter = String(values['拍摄人'] ?? '').trim()
  if (shooter && !onDuty(ctx, shooter)) errors.push(`拍摄人 ${shooter} 当前不在岗`)
  const when = String(values['拍摄时间'] ?? '').trim()
  if (when && parseDateTime(when) === null) errors.push('拍摄时间须写成 2026-12-13 09:30')
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '影像编号')
  const object = cell(row, '文物编号')
  if (action === '上传影像') {
    const shot = parseDateTime(cell(row, '拍摄时间'))
    const now = parseDateTime(ctx.now)
    if (shot === null || now === null) return `影像 ${code} 的拍摄时间无法解析，不能上传`
    if (shot > now) return `影像 ${code} 的拍摄时间晚于当前时间，不能上传`
    return ''
  }
  if (action === '完成核对') {
    const shooter = cell(row, '拍摄人')
    if (ctx.actor === shooter) return `拍摄人 ${shooter} 不能核对自己拍的影像`
    if (!onDuty(ctx, ctx.actor)) return `核对人 ${ctx.actor} 当前不在岗`
    const target = findBy(ctx.rows('object'), '文物编号', object)
    if (!target || cell(target, 'status') === '待修复') return `文物 ${object} 尚未开始修复，影像 ${code} 不能核对`
    return ''
  }
  if (action === '作废影像') {
    if (cell(row, '备注').length < 4) return `影像 ${code} 作废必须写明原因`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '影像编号')
  if (action === '上传影像') {
    outcome.self['上传时间'] = ctx.now
    outcome.notes.push(`影像 ${code} 已上传，等待资料员核对`)
    return outcome
  }
  if (action === '完成核对') {
    outcome.self['核对人'] = ctx.actor
    outcome.self['核对时间'] = ctx.now
    outcome.creates.push({
      module: 'audit',
      values: {
        审计编号: nextCode(ctx.rows('audit'), '审计编号', 'AUDI'),
        操作对象: code,
        操作类型: '影像核对',
        操作人: ctx.actor,
        操作时间: ctx.now,
        备注: `影像 ${code} 拍摄部位 ${cell(row, '拍摄部位')} 已核对`,
      },
      dedupe: ['操作对象', '操作类型'],
      reason: '核对通过的影像必须留下可追溯的审计依据',
    })
    outcome.notes.push(`影像 ${code} 已核对，核对依据写入审计记录`)
    return outcome
  }
  if (action === '作废影像') {
    outcome.self['作废原因'] = cell(row, '备注')
    outcome.notes.push(`影像 ${code} 已作废，不再计入归档依据`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['上传时间'] = ''
  row['核对人'] = ''
  row['核对时间'] = ''
  row['作废原因'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const object = cell(row, '文物编号')
  const target = findBy(ctx.rows('object'), '文物编号', object)
  return `文物 ${object}（${target ? cell(target, 'status') : '未知'}）· 部位 ${cell(row, '拍摄部位')} · 拍摄 ${cell(row, '拍摄时间')}`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  const checked = countWhere(rows, (row) => cell(row, 'status') === '已核对')
  return {
    ...base,
    waitingUpload: countWhere(rows, (row) => cell(row, 'status') === '待上传'),
    waitingCheck: countWhere(rows, (row) => cell(row, 'status') === '已上传'),
    checkedRate: rows.length ? Math.round((checked / rows.length) * 100) : 0,
  }
}
