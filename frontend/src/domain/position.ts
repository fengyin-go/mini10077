import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findBy,
  onDuty,
  openBorrow,
} from './shared.ts'

export const MODULE = 'position'
export const ENTITY = '位置'
export const NAME = '位置记录'
export const OPERATION_TERM = '借出文物'
export const FIELDS = ['位置编号', '文物编号', '库房名称', '层架号', '责任人', '备注']
export const REQUIRED_FIELDS = ['位置编号', '文物编号', '库房名称', '层架号', '责任人']
export const STATUS_ORDER = ['在库', '已借出', '已归还', '已注销']
export const ACTION_RULES: Record<string, string> = { 借出文物: '已借出', 归还文物: '已归还', 注销位置: '已注销' }
export const ARTIFACT = '文物存放位置记录'

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['位置编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('位置编号须形如 POSI-0001')
  if (code && findBy(ctx.rows('position'), '位置编号', code)) errors.push(`位置编号 ${code} 已存在，不能重复登记`)
  const object = String(values['文物编号'] ?? '').trim()
  if (object && !findBy(ctx.rows('object'), '文物编号', object)) errors.push(`文物 ${object} 不存在`)
  if (object) {
    const twin = ctx
      .rows('position')
      .find((row) => cell(row, '文物编号') === object && cell(row, 'status') === '在库')
    if (twin) errors.push(`文物 ${object} 已有在库位置 ${cell(twin, '位置编号')}，不能重复入库`)
  }
  const owner = String(values['责任人'] ?? '').trim()
  if (owner && !onDuty(ctx, owner)) errors.push(`责任人 ${owner} 当前不在岗`)
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '位置编号')
  const object = cell(row, '文物编号')
  if (action === '借出文物') {
    if (!onDuty(ctx, cell(row, '责任人'))) return `责任人 ${cell(row, '责任人')} 当前不在岗，位置 ${code} 不能出库`
    if (cell(row, '备注').length < 4) return `位置 ${code} 出库必须写明去向`
    return ''
  }
  if (action === '归还文物') {
    if (cell(row, '备注').length < 4) return `位置 ${code} 回库必须写明接收层架`
    return ''
  }
  if (action === '注销位置') {
    if (cell(row, '备注').length < 4) return `位置 ${code} 注销必须写明原因`
    if (openBorrow(ctx, object)) return `文物 ${object} 还有未归还的借展单，位置 ${code} 不能注销`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '位置编号')
  if (action === '借出文物') {
    outcome.self['借出时间'] = ctx.now
    outcome.notes.push(`位置 ${code} 已出库，去向：${cell(row, '备注')}`)
    return outcome
  }
  if (action === '归还文物') {
    outcome.self['归还时间'] = ctx.now
    outcome.notes.push(`位置 ${code} 已回库，接收层架：${cell(row, '备注')}`)
    return outcome
  }
  if (action === '注销位置') {
    outcome.self['注销原因'] = cell(row, '备注')
    outcome.notes.push(`位置 ${code} 已注销，不再作为文物存放点`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['借出时间'] = ''
  row['归还时间'] = ''
  row['注销原因'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const object = cell(row, '文物编号')
  const borrow = openBorrow(ctx, object)
  return `文物 ${object} · ${cell(row, '库房名称')} ${cell(row, '层架号')} · ${borrow ? `借展单 ${cell(borrow, '借展单号')}` : '无在途借展'}`
}

export function domainSnapshot(rows: EntryRow[], ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  let orphan = 0
  for (const row of rows) {
    if (cell(row, 'status') !== '已借出') continue
    if (!openBorrow(ctx, cell(row, '文物编号'))) orphan += 1
  }
  return {
    ...base,
    outCount: countWhere(rows, (row) => cell(row, 'status') === '已借出'),
    orphanOut: orphan,
    storeCount: new Set(rows.map((row) => cell(row, '库房名称'))).size,
  }
}
