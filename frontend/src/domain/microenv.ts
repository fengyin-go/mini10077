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
  numberOf,
  onDuty,
  round1,
} from './shared.ts'

export const MODULE = 'microenv'
export const ENTITY = '环境记录'
export const NAME = '环境记录'
export const OPERATION_TERM = '确认记录'
export const FIELDS = ['记录编号', '展厅名称', '温度值', '湿度值', '记录人', '备注']
export const REQUIRED_FIELDS = ['记录编号', '展厅名称', '温度值', '湿度值', '记录人']
export const STATUS_ORDER = ['待确认', '已确认', '超限', '已丢弃']
export const ACTION_RULES: Record<string, string> = { 确认记录: '已确认', 标记超限: '超限', 丢弃记录: '已丢弃' }
export const ARTIFACT = '展厅环境读数'

/** 修复展厅的温湿度控制区间；超出即视为超限。 */
export const TEMP_MIN = 16
export const TEMP_MAX = 26
export const HUMIDITY_MIN = 40
export const HUMIDITY_MAX = 62

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/** 读数超出区间的维度；都在区间内时返回空数组。 */
export function overDimensions(row: EntryRow): string[] {
  const dims: string[] = []
  const temperature = numberOf(row, '温度值')
  const humidity = numberOf(row, '湿度值')
  if (Number.isFinite(temperature) && (temperature < TEMP_MIN || temperature > TEMP_MAX)) dims.push('温度')
  if (Number.isFinite(humidity) && (humidity < HUMIDITY_MIN || humidity > HUMIDITY_MAX)) dims.push('湿度')
  return dims
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['记录编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('记录编号须形如 MICR-0001')
  if (code && findBy(ctx.rows('microenv'), '记录编号', code)) errors.push(`记录编号 ${code} 已存在，不能重复登记`)
  for (const field of ['温度值', '湿度值']) {
    const value = String(values[field] ?? '').trim()
    if (value && !isNumberText(value)) errors.push(`${field}须填写数字`)
  }
  const recorder = String(values['记录人'] ?? '').trim()
  if (recorder && !onDuty(ctx, recorder)) errors.push(`记录人 ${recorder} 当前不在岗`)
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '记录编号')
  const dims = overDimensions(row)
  if (action === '确认记录') {
    if (dims.length) return `记录 ${code} 的${dims.join('与')}已超出控制区间，不能按正常读数确认`
    return ''
  }
  if (action === '标记超限') {
    if (!dims.length) return `记录 ${code} 的温湿度都在控制区间内，不能标记超限`
    return ''
  }
  if (action === '丢弃记录') {
    if (cell(row, '备注').length < 4) return `记录 ${code} 丢弃必须写明原因`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '记录编号')
  if (action === '确认记录') {
    outcome.self['确认人'] = ctx.actor
    outcome.self['确认时间'] = ctx.now
    outcome.notes.push(`记录 ${code} 已确认，${cell(row, '展厅名称')} 条件正常`)
    return outcome
  }
  if (action === '标记超限') {
    const dims = overDimensions(row)
    outcome.self['超限原因'] = `${dims.join('与')}超出控制区间`
    outcome.creates.push({
      module: 'incident',
      values: {
        异常单号: nextCode(ctx.rows('incident'), '异常单号', 'INCI'),
        文物编号: '',
        异常类型: '环境超限',
        影响范围: cell(row, '展厅名称'),
        上报人: cell(row, '记录人') || ctx.actor,
        备注: `环境记录 ${code} 的${dims.join('与')}超出控制区间`,
      },
      dedupe: [],
      reason: '超限读数必须生成一张可跟进的异常单',
    })
    outcome.notes.push(`记录 ${code} 已标记超限，并生成展厅异常单`)
    return outcome
  }
  if (action === '丢弃记录') {
    outcome.self['丢弃原因'] = cell(row, '备注')
    outcome.notes.push(`记录 ${code} 已丢弃，不计入展厅条件统计`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['确认人'] = ''
  row['确认时间'] = ''
  row['超限原因'] = ''
  row['丢弃原因'] = ''
}

export function trace(row: EntryRow, _ctx: DomainContext): string {
  const dims = overDimensions(row)
  return `${cell(row, '展厅名称')} · 温度 ${cell(row, '温度值')} / 湿度 ${cell(row, '湿度值')} · ${dims.length ? `${dims.join('与')}超限` : '区间内'}`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  const confirmed = rows.filter((row) => cell(row, 'status') === '已确认')
  const mean = confirmed.length
    ? confirmed.reduce((sum, row) => sum + (numberOf(row, '温度值') || 0), 0) / confirmed.length
    : 0
  const over = countWhere(rows, (row) => cell(row, 'status') === '超限')
  return {
    ...base,
    overRate: rows.length ? Math.round((over / rows.length) * 100) : 0,
    meanTemperature: round1(mean),
    waitingConfirm: countWhere(rows, (row) => cell(row, 'status') === '待确认'),
  }
}
