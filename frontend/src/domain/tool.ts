import type { EntryRow } from '@/data/types'

export const MODULE = 'tool'
export const ENTITY = '工具'
export const NAME = '工具清单'
export const OPERATION_TERM = "领用工具"
export const FIELDS = ["工具编号", "工具名称", "数量", "保管人", "备注"]
export const REQUIRED_FIELDS = ["工具编号", "工具名称", "数量"]
export const STATUS_ORDER = ["待领用", "已领用", "已归还", "已报损"]
export const ACTION_RULES: Record<string, string> = {"领用工具": "已领用", "归还工具": "已归还", "登记报损": "已报损"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
