import type { EntryRow } from '@/data/types'

export const MODULE = 'member'
export const ENTITY = '人员'
export const NAME = '修复人员'
export const OPERATION_TERM = "安排休假"
export const FIELDS = ["人员编号", "姓名", "专业方向", "联系方式", "备注"]
export const REQUIRED_FIELDS = ["人员编号", "姓名", "专业方向"]
export const STATUS_ORDER = ["在岗", "休假", "已离岗"]
export const ACTION_RULES: Record<string, string> = {"安排休假": "休假", "办理离岗": "已离岗"}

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
