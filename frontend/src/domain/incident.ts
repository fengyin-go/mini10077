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
} from './shared.ts'

export const MODULE = 'incident'
export const ENTITY = '异常单'
export const NAME = '异常上报'
export const OPERATION_TERM = '接手处理'
export const FIELDS = ['异常单号', '文物编号', '异常类型', '影响范围', '上报人', '备注']
export const REQUIRED_FIELDS = ['异常单号', '异常类型', '影响范围', '上报人']
export const STATUS_ORDER = ['待处理', '处理中', '已闭环', '已升级']
export const ACTION_RULES: Record<string, string> = { 接手处理: '处理中', 闭环异常: '已闭环', 升级异常: '已升级' }
export const ARTIFACT = '现场异常单'
/** 异常类型只接受这几类现场可判读的情况。 */
export const INCIDENT_TYPES = ['环境超限', '病害恶化', '材料异常', '工序中断', '影像缺失', '位置异常']

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['异常单号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('异常单号须形如 INCI-0001')
  if (code && findBy(ctx.rows('incident'), '异常单号', code)) errors.push(`异常单号 ${code} 已存在，不能重复登记`)
  const object = String(values['文物编号'] ?? '').trim()
  if (object && !findBy(ctx.rows('object'), '文物编号', object)) errors.push(`文物 ${object} 不存在`)
  const kind = String(values['异常类型'] ?? '').trim()
  if (kind && !INCIDENT_TYPES.includes(kind)) errors.push(`异常类型须为 ${INCIDENT_TYPES.join('、')} 之一`)
  const reporter = String(values['上报人'] ?? '').trim()
  if (reporter && !onDuty(ctx, reporter)) errors.push(`上报人 ${reporter} 当前不在岗`)
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '异常单号')
  if (action === '接手处理') {
    if (!onDuty(ctx, ctx.actor)) return `处理人 ${ctx.actor} 当前不在岗，异常单 ${code} 不能接手`
    return ''
  }
  if (action === '闭环异常') {
    if (cell(row, '备注').length < 6) return `异常单 ${code} 闭环必须写明处理结论`
    return ''
  }
  if (action === '升级异常') {
    if (cell(row, '备注').length < 6) return `异常单 ${code} 升级必须写明升级原因`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '异常单号')
  if (action === '接手处理') {
    outcome.self['处理人'] = ctx.actor
    outcome.self['接手时间'] = ctx.now
    outcome.notes.push(`异常单 ${code} 由 ${ctx.actor} 接手处理`)
    return outcome
  }
  if (action === '闭环异常') {
    outcome.self['闭环时间'] = ctx.now
    outcome.creates.push({
      module: 'audit',
      values: {
        审计编号: nextCode(ctx.rows('audit'), '审计编号', 'AUDI'),
        操作对象: code,
        操作类型: '异常闭环',
        操作人: ctx.actor,
        操作时间: ctx.now,
        备注: `异常单 ${code} 处理结论：${cell(row, '备注')}`,
      },
      dedupe: ['操作对象', '操作类型'],
      reason: '异常闭环必须留下处理结论的审计依据',
    })
    outcome.notes.push(`异常单 ${code} 已闭环，处理结论写入审计记录`)
    return outcome
  }
  if (action === '升级异常') {
    outcome.self['升级原因'] = cell(row, '备注')
    outcome.creates.push({
      module: 'audit',
      values: {
        审计编号: nextCode(ctx.rows('audit'), '审计编号', 'AUDI'),
        操作对象: code,
        操作类型: '异常升级',
        操作人: ctx.actor,
        操作时间: ctx.now,
        备注: `异常单 ${code} 升级原因：${cell(row, '备注')}`,
      },
      dedupe: ['操作对象', '操作类型'],
      reason: '异常升级必须留下可追溯的升级依据',
    })
    outcome.notes.push(`异常单 ${code} 已升级，升级原因写入审计记录`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['处理人'] = ''
  row['接手时间'] = ''
  row['闭环时间'] = ''
  row['升级原因'] = ''
}

export function trace(row: EntryRow, _ctx: DomainContext): string {
  const object = cell(row, '文物编号')
  return `${cell(row, '异常类型')} · 影响 ${cell(row, '影响范围')}${object ? ` · 文物 ${object}` : ' · 展厅级'}`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  const open = rows.filter((row) => !['已闭环'].includes(cell(row, 'status')))
  return {
    ...base,
    waiting: countWhere(rows, (row) => cell(row, 'status') === '待处理'),
    openCount: open.length,
    escalated: countWhere(rows, (row) => cell(row, 'status') === '已升级'),
  }
}
