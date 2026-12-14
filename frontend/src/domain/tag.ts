import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findBy,
  isNumberText,
  nextCode,
  onDuty,
} from './shared.ts'

export const MODULE = 'tag'
export const ENTITY = '定位'
export const NAME = '定位记录'
export const OPERATION_TERM = '上传定位'
export const FIELDS = ['定位编号', '文物编号', '经度', '纬度', '记录人', '备注']
export const REQUIRED_FIELDS = ['定位编号', '文物编号', '经度', '纬度', '记录人']
export const STATUS_ORDER = ['待上传', '已上传', '已核对', '已作废']
export const ACTION_RULES: Record<string, string> = { 上传定位: '已上传', 完成核对: '已核对', 作废定位: '已作废' }
export const ARTIFACT = '采集点定位记录'

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/** 经纬度是否落在可用的地理范围内。 */
export function inRange(row: EntryRow): boolean {
  const lon = Number(cell(row, '经度'))
  const lat = Number(cell(row, '纬度'))
  if (!isNumberText(cell(row, '经度')) || !isNumberText(cell(row, '纬度'))) return false
  return lon >= -180 && lon <= 180 && lat >= -90 && lat <= 90
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['定位编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('定位编号须形如 LOCA-0001')
  if (code && findBy(ctx.rows('tag'), '定位编号', code)) errors.push(`定位编号 ${code} 已存在，不能重复登记`)
  const object = String(values['文物编号'] ?? '').trim()
  if (object && !findBy(ctx.rows('object'), '文物编号', object)) errors.push(`文物 ${object} 不存在`)
  const lon = String(values['经度'] ?? '').trim()
  const lat = String(values['纬度'] ?? '').trim()
  if (lon && (!isNumberText(lon) || Number(lon) < -180 || Number(lon) > 180)) errors.push('经度须在 -180 到 180 之间')
  if (lat && (!isNumberText(lat) || Number(lat) < -90 || Number(lat) > 90)) errors.push('纬度须在 -90 到 90 之间')
  const recorder = String(values['记录人'] ?? '').trim()
  if (recorder && !onDuty(ctx, recorder)) errors.push(`记录人 ${recorder} 当前不在岗`)
  return errors
}

/** 同一文物下已经核对过的采集点。 */
export function checkedPoints(ctx: DomainContext, objectCode: string): EntryRow[] {
  return ctx
    .rows('tag')
    .filter((row) => cell(row, '文物编号') === objectCode && cell(row, 'status') === '已核对')
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '定位编号')
  const object = cell(row, '文物编号')
  if (action === '上传定位') {
    if (!inRange(row)) return `定位 ${code} 的经纬度超出可用范围，不能上传`
    return ''
  }
  if (action === '完成核对') {
    const recorder = cell(row, '记录人')
    if (ctx.actor === recorder) return `记录人 ${recorder} 不能核对自己采集的定位`
    if (!onDuty(ctx, ctx.actor)) return `核对人 ${ctx.actor} 当前不在岗`
    const others = checkedPoints(ctx, object).filter((item) => item !== row)
    if (others.length) return `文物 ${object} 已有已核对采集点 ${cell(others[0], '定位编号')}，不能重复核对`
    return ''
  }
  if (action === '作废定位') {
    if (cell(row, '备注').length < 4) return `定位 ${code} 作废必须写明原因`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '定位编号')
  if (action === '上传定位') {
    outcome.self['上传时间'] = ctx.now
    outcome.notes.push(`定位 ${code} 已上传，等待资料员核对采集点`)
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
        操作类型: '定位核对',
        操作人: ctx.actor,
        操作时间: ctx.now,
        备注: `采集点 ${code}（${cell(row, '经度')}, ${cell(row, '纬度')}）已核对`,
      },
      dedupe: ['操作对象', '操作类型'],
      reason: '核对通过的采集点必须留下可追溯的审计依据',
    })
    outcome.notes.push(`定位 ${code} 已核对，核对依据写入审计记录`)
    return outcome
  }
  if (action === '作废定位') {
    outcome.self['作废原因'] = cell(row, '备注')
    outcome.notes.push(`定位 ${code} 已作废，不再作为采集点`)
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
  const points = checkedPoints(ctx, object).length
  return `文物 ${object} · 坐标 ${cell(row, '经度')}, ${cell(row, '纬度')} · 已核对采集点 ${points} 个`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  return {
    ...base,
    waitingUpload: countWhere(rows, (row) => cell(row, 'status') === '待上传'),
    waitingCheck: countWhere(rows, (row) => cell(row, 'status') === '已上传'),
    checkedCount: countWhere(rows, (row) => cell(row, 'status') === '已核对'),
  }
}
