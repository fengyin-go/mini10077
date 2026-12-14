import type { EntryRow } from '@/data/types'

export const MODULE = 'audit'
export const ENTITY = '审计记录'
export const NAME = '审计记录'
export const OPERATION_TERM = "归档记录"
export const FIELDS = ["审计编号", "操作对象", "操作类型", "操作人", "操作时间", "备注"]
export const REQUIRED_FIELDS = ["审计编号", "操作对象", "操作类型"]
export const STATUS_ORDER = ["待归档", "已归档", "已作废"]
export const ACTION_RULES: Record<string, string> = {"归档记录": "已归档", "作废记录": "已作废"}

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
