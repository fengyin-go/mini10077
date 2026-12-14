import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  LEAD_ROLE,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findBy,
} from './shared.ts'

export const MODULE = 'member'
export const ENTITY = '人员'
export const NAME = '修复人员'
export const OPERATION_TERM = '安排休假'
export const FIELDS = ['人员编号', '姓名', '专业方向', '联系方式', '备注']
export const REQUIRED_FIELDS = ['人员编号', '姓名', '专业方向', '联系方式']
export const STATUS_ORDER = ['在岗', '休假', '已离岗']
export const ACTION_RULES: Record<string, string> = { 安排休假: '休假', 办理离岗: '已离岗' }
export const ARTIFACT = '修复人员名册'
/** 修复组里设置的专业方向。 */
export const ROLES = [LEAD_ROLE, '修复师', '资料员', '库管员', '保管员']

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['人员编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('人员编号须形如 MEMB-0001')
  if (code && findBy(ctx.rows('member'), '人员编号', code)) errors.push(`人员编号 ${code} 已存在，不能重复登记`)
  const name = String(values['姓名'] ?? '').trim()
  if (name && findBy(ctx.rows('member'), '姓名', name)) errors.push(`姓名 ${name} 已在名册中，不能重复登记`)
  const role = String(values['专业方向'] ?? '').trim()
  if (role && !ROLES.includes(role)) errors.push(`专业方向须为 ${ROLES.join('、')} 之一`)
  return errors
}

/** 该人员名下尚未收尾的工序。 */
export function openStepsOf(ctx: DomainContext, name: string): EntryRow[] {
  return ctx
    .rows('step')
    .filter((row) => cell(row, '操作人') === name && ['待执行', '执行中'].includes(cell(row, 'status')))
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const name = cell(row, '姓名')
  const code = cell(row, '人员编号')
  if (action === '安排休假') {
    const running = openStepsOf(ctx, name).filter((item) => cell(item, 'status') === '执行中')
    if (running.length) return `人员 ${name} 还有执行中工序 ${cell(running[0], '工序编号')}，需先交接再休假`
    return ''
  }
  if (action === '办理离岗') {
    const open = openStepsOf(ctx, name)
    if (open.length) return `人员 ${name} 还有 ${open.length} 道未收尾工序，不能办理离岗`
    const stores = ctx
      .rows('position')
      .filter((item) => cell(item, '责任人') === name && cell(item, 'status') === '在库')
    if (stores.length) return `人员 ${name} 仍是 ${stores.length} 处库位的责任人，不能办理离岗`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const name = cell(row, '姓名')
  const code = cell(row, '人员编号')
  if (action === '安排休假') {
    outcome.self['休假开始'] = ctx.today
    const open = openStepsOf(ctx, name)
    if (open.length) {
      outcome.patches.push({
        module: 'step',
        match: { 操作人: name },
        matchIn: { field: 'status', values: ['待执行', '执行中'] },
        changes: {
          操作人: ctx.actor,
          status: '待执行',
          备注: `原操作人 ${name} 休假，工序由 ${ctx.actor} 接手`,
        },
        reason: '人员休假后其名下未收尾工序必须重新指派',
      })
      outcome.notes.push(`已把 ${open.length} 道未收尾工序转给 ${ctx.actor}`)
    }
    outcome.notes.push(`人员 ${name}（${code}）已安排休假`)
    return outcome
  }
  if (action === '办理离岗') {
    outcome.self['离岗时间'] = ctx.now
    outcome.notes.push(`人员 ${name}（${code}）已离岗，名册保留备查`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['休假开始'] = ''
  row['离岗时间'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const name = cell(row, '姓名')
  const open = openStepsOf(ctx, name).length
  return `${cell(row, '专业方向')} · ${cell(row, 'status')} · 名下未收尾工序 ${open} 道`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  const onDutyCount = countWhere(rows, (row) => cell(row, 'status') === '在岗')
  return {
    ...base,
    onDutyRate: rows.length ? Math.round((onDutyCount / rows.length) * 100) : 0,
    leads: countWhere(rows, (row) => cell(row, '专业方向') === LEAD_ROLE && cell(row, 'status') === '在岗'),
    onDutyCount,
  }
}
