import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'

/** 领域模块共用的取值、解析与台账查询工具；具体业务规则留在各模块文件里。 */

export const CODE_RE = /^[A-Z]{4}-\d{4}$/
const DATE_TIME_RE = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const SPAN_RE = /^(\d{4}-\d{2}-\d{2}) 至 (\d{4}-\d{2}-\d{2})$/

/** 修复组里承担审批与复核的岗位。 */
export const LEAD_ROLE = '修复组长'

/** 读出单元格文本；数字、布尔都会转成可比较的字符串。 */
export function cell(row: EntryRow, field: string): string {
  const value = row[field]
  if (value === undefined || value === null) return ''
  return String(value).trim()
}

/** 读出数值；不是数字时返回 NaN，交给调用方判断。 */
export function numberOf(row: EntryRow, field: string): number {
  const text = cell(row, field)
  if (!/^-?\d+(\.\d+)?$/.test(text)) return Number.NaN
  return Number(text)
}

export function findBy(rows: EntryRow[], field: string, value: string): EntryRow | undefined {
  const target = String(value ?? '').trim()
  return rows.find((row) => cell(row, field) === target)
}

export function findAll(rows: EntryRow[], field: string, value: string): EntryRow[] {
  const target = String(value ?? '').trim()
  return rows.filter((row) => cell(row, field) === target)
}

export function countWhere(rows: EntryRow[], predicate: (row: EntryRow) => boolean): number {
  return rows.reduce((sum, row) => sum + (predicate(row) ? 1 : 0), 0)
}

export function isNumberText(value: string): boolean {
  return /^-?\d+(\.\d+)?$/.test(String(value ?? '').trim())
}

export function isIntegerText(value: string): boolean {
  return /^\d+$/.test(String(value ?? '').trim())
}

/** 解析 2026-12-13 09:30；非法日期（13 月、32 日）返回 null。 */
export function parseDateTime(value: string): number | null {
  const match = DATE_TIME_RE.exec(String(value ?? '').trim())
  if (!match) return null
  const [, year, month, day, hour, minute] = match.map(Number)
  const stamp = Date.UTC(year, month - 1, day, hour, minute)
  const back = new Date(stamp)
  if (
    back.getUTCFullYear() !== year ||
    back.getUTCMonth() !== month - 1 ||
    back.getUTCDate() !== day ||
    back.getUTCHours() !== hour ||
    back.getUTCMinutes() !== minute
  ) {
    return null
  }
  return stamp
}

/** 解析 2026-12-13。 */
export function parseDate(value: string): number | null {
  const match = DATE_RE.exec(String(value ?? '').trim())
  if (!match) return null
  const [, year, month, day] = match.map(Number)
  const stamp = Date.UTC(year, month - 1, day)
  const back = new Date(stamp)
  if (back.getUTCFullYear() !== year || back.getUTCMonth() !== month - 1 || back.getUTCDate() !== day) {
    return null
  }
  return stamp
}

/** 解析「2026-12-01 至 2026-12-31」形式的借展期限。 */
export function parseSpan(value: string): [number, number] | null {
  const match = SPAN_RE.exec(String(value ?? '').trim())
  if (!match) return null
  const start = parseDate(match[1])
  const end = parseDate(match[2])
  if (start === null || end === null || end < start) return null
  return [start, end]
}

/** 两段时间之间的小时数；结束早于开始时返回 null。 */
export function hoursBetween(start: string, end: string): number | null {
  const from = parseDateTime(start)
  const to = parseDateTime(end)
  if (from === null || to === null || to <= from) return null
  return (to - from) / 3600000
}

export function nextCode(rows: EntryRow[], field: string, prefix: string): string {
  const pattern = new RegExp(`^${prefix}-(\\d{4})$`)
  let highest = 0
  for (const row of rows) {
    const match = pattern.exec(cell(row, field))
    if (match) highest = Math.max(highest, Number(match[1]))
  }
  return `${prefix}-${String(highest + 1).padStart(4, '0')}`
}

export function revisionOf(row: EntryRow): number {
  const value = Number(cell(row, '修订版本'))
  return Number.isFinite(value) && value > 0 ? Math.trunc(value) : 1
}

export function emptyOutcome(): DomainOutcome {
  return { self: {}, creates: [], patches: [], notes: [] }
}

export type SnapshotBase = {
  module: string
  entity: string
  artifact: string
  count: number
  abnormal: number
  byStatus: Record<string, number>
}

export function baseSnapshot(
  module: string,
  entity: string,
  artifact: string,
  rows: EntryRow[],
  statusOrder: string[],
): SnapshotBase {
  return {
    module,
    entity,
    artifact,
    count: rows.length,
    abnormal: countWhere(rows, (row) => row.abnormal === true),
    byStatus: Object.fromEntries(
      statusOrder.map((status) => [status, countWhere(rows, (row) => cell(row, 'status') === status)]),
    ),
  }
}

/** 数值保留一位小数，供用量、占比这类累计口径统一显示。 */
export function round1(value: number): number {
  return Math.round(value * 10) / 10
}

/** 摘要：行数加内容指纹，导出冻结后用于发现目标记录被改写。 */
export function digestOf(values: string[]): string {
  let hash = 2166136261
  for (const value of values) {
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index)
      hash = Math.imul(hash, 16777619) >>> 0
    }
    hash ^= 10
    hash = Math.imul(hash, 16777619) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

/** 人员是否在岗；修复师、资料员、库管员都走同一份在岗名册。 */
export function onDuty(ctx: DomainContext, name: string): boolean {
  if (!name.trim()) return false
  return ctx.rows('member').some((row) => cell(row, '姓名') === name.trim() && cell(row, 'status') === '在岗')
}

/** 人员是否承担修复组长岗位。 */
export function isLead(ctx: DomainContext, name: string): boolean {
  if (!name.trim()) return false
  return ctx.rows('member').some((row) => cell(row, '姓名') === name.trim() && cell(row, '专业方向') === LEAD_ROLE)
}

export function objectExists(ctx: DomainContext, objectCode: string): boolean {
  return Boolean(findBy(ctx.rows('object'), '文物编号', objectCode))
}

/** 文物是否仍可继续修复：已完工与已归档的文物不再接受新工序。 */
export function objectOpen(ctx: DomainContext, objectCode: string): boolean {
  const object = findBy(ctx.rows('object'), '文物编号', objectCode)
  if (!object) return false
  const status = cell(object, 'status')
  return status === '待修复' || status === '修复中'
}

/** 某件文物上已确认的病害。 */
export function confirmedDamages(ctx: DomainContext, objectCode: string): EntryRow[] {
  return ctx
    .rows('damage')
    .filter((row) => cell(row, '文物编号') === objectCode && cell(row, 'status') === '已确认')
}

/** 某件文物当前生效的修复方案。 */
export function approvedScheme(ctx: DomainContext, objectCode: string): EntryRow | undefined {
  return ctx
    .rows('scheme')
    .find((row) => cell(row, '文物编号') === objectCode && cell(row, 'status') === '已批准')
}

export function stepsOfObject(ctx: DomainContext, objectCode: string): EntryRow[] {
  return findAll(ctx.rows('step'), '文物编号', objectCode)
}

export function materialsOfStep(ctx: DomainContext, stepCode: string): EntryRow[] {
  return findAll(ctx.rows('material'), '工序编号', stepCode)
}

/** 某件文物当前在库的位置记录。 */
export function inStorePosition(ctx: DomainContext, objectCode: string): EntryRow | undefined {
  return ctx
    .rows('position')
    .find((row) => cell(row, '文物编号') === objectCode && cell(row, 'status') === '在库')
}

/** 某件文物是否还有未归还的借展单。 */
export function openBorrow(ctx: DomainContext, objectCode: string): EntryRow | undefined {
  return ctx
    .rows('borrow')
    .find((row) => cell(row, '文物编号') === objectCode && ['待审批', '已批准'].includes(cell(row, 'status')))
}
