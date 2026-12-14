import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findBy,
  isLead,
  onDuty,
} from './shared.ts'

export const MODULE = 'shift'
export const ENTITY = '交接单'
export const NAME = '交接班'
export const OPERATION_TERM = '提交交接'
export const FIELDS = ['交接单号', '班次名称', '交班人', '接班人', '遗留事项', '备注']
export const REQUIRED_FIELDS = ['交接单号', '班次名称', '交班人', '接班人', '遗留事项']
export const STATUS_ORDER = ['待交接', '已交接', '已确认', '已撤回']
export const ACTION_RULES: Record<string, string> = { 提交交接: '已交接', 确认接班: '已确认', 撤回交接: '已撤回' }
export const ARTIFACT = '班次交接单'

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/** 把「DRAF-0001、DRAF-0002」解析成移交清单。 */
export function parseHandover(text: string): string[] {
  return String(text ?? '')
    .split(/[、,，;；\s]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['交接单号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('交接单号须形如 SHIF-0001')
  if (code && findBy(ctx.rows('shift'), '交接单号', code)) errors.push(`交接单号 ${code} 已存在，不能重复登记`)
  const from = String(values['交班人'] ?? '').trim()
  const to = String(values['接班人'] ?? '').trim()
  if (from && !onDuty(ctx, from)) errors.push(`交班人 ${from} 当前不在岗`)
  if (to && !onDuty(ctx, to)) errors.push(`接班人 ${to} 当前不在岗`)
  if (from && to && from === to) errors.push('交班人与接班人不能是同一个人')
  const list = parseHandover(String(values['遗留事项'] ?? ''))
  for (const item of list) {
    if (!findBy(ctx.rows('draft'), '草稿编号', item)) errors.push(`遗留事项里的草稿 ${item} 不存在`)
  }
  return errors
}

/** 移交清单里仍挂在交班人名下的草稿。 */
export function pendingDrafts(ctx: DomainContext, row: EntryRow): EntryRow[] {
  const from = cell(row, '交班人')
  const list = parseHandover(cell(row, '遗留事项'))
  return ctx
    .rows('draft')
    .filter((item) => list.includes(cell(item, '草稿编号')) && cell(item, '保存人') === from)
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '交接单号')
  const from = cell(row, '交班人')
  const to = cell(row, '接班人')
  if (action === '提交交接') {
    if (from === to) return `交接单 ${code} 的交班人与接班人不能是同一个人`
    if (!onDuty(ctx, from) || !onDuty(ctx, to)) return `交接单 ${code} 的交班人或接班人当前不在岗`
    const list = parseHandover(cell(row, '遗留事项'))
    if (!list.length) return `交接单 ${code} 的遗留事项不能为空`
    const missing = list.filter((item) => !findBy(ctx.rows('draft'), '草稿编号', item))
    if (missing.length) return `交接单 ${code} 的遗留事项里有不存在的草稿 ${missing[0]}`
    return ''
  }
  if (action === '确认接班') {
    if (ctx.actor !== to) return `只有接班人 ${to} 可以确认接班`
    return ''
  }
  if (action === '撤回交接') {
    if (ctx.actor !== from && !isLead(ctx, ctx.actor)) return `只有交班人 ${from} 或修复组长可以撤回交接`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '交接单号')
  const from = cell(row, '交班人')
  const to = cell(row, '接班人')
  const list = parseHandover(cell(row, '遗留事项'))
  if (action === '提交交接') {
    outcome.self['提交时间'] = ctx.now
    outcome.notes.push(`交接单 ${code} 已提交，移交 ${list.length} 份草稿给 ${to}`)
    return outcome
  }
  if (action === '确认接班') {
    outcome.self['确认时间'] = ctx.now
    const waiting = pendingDrafts(ctx, row)
    if (waiting.length) {
      outcome.patches.push({
        module: 'draft',
        match: { 保存人: from, status: '待提交' },
        matchIn: { field: '草稿编号', values: waiting.map((item) => cell(item, '草稿编号')) },
        changes: { 保存人: to },
        reason: '确认接班后移交清单里的待提交草稿改由接班人负责',
      })
      outcome.notes.push(`已把 ${waiting.length} 份待提交草稿转给 ${to}`)
    }
    outcome.notes.push(`交接单 ${code} 已确认接班`)
    return outcome
  }
  if (action === '撤回交接') {
    outcome.self['撤回原因'] = cell(row, '备注')
    outcome.patches.push({
      module: 'draft',
      match: { 保存人: to, status: '待提交' },
      matchIn: { field: '草稿编号', values: list },
      changes: { 保存人: from },
      reason: '撤回交接后移交清单里的草稿回到交班人名下',
    })
    outcome.notes.push(`交接单 ${code} 已撤回，移交清单回到 ${from} 名下`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['提交时间'] = ''
  row['确认时间'] = ''
  row['撤回原因'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const list = parseHandover(cell(row, '遗留事项'))
  const waiting = pendingDrafts(ctx, row).length
  return `班次 ${cell(row, '班次名称')} · 移交 ${list.length} 份 · 仍挂交班人 ${waiting} 份`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  let transferred = 0
  for (const row of rows) {
    transferred += parseHandover(cell(row, '遗留事项')).length
  }
  return {
    ...base,
    inFlight: countWhere(rows, (row) => cell(row, 'status') === '已交接'),
    handoverDrafts: transferred,
    waitingHandover: countWhere(rows, (row) => cell(row, 'status') === '待交接'),
  }
}
