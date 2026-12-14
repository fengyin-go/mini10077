import type { EntryRow } from '@/data/types'

export const MODULE = 'position'
export const ENTITY = '位置'
export const NAME = '位置记录'
export const OPERATION_TERM = "借出文物"
export const FIELDS = ["位置编号", "文物编号", "库房名称", "层架号", "责任人", "备注"]
export const REQUIRED_FIELDS = ["位置编号", "文物编号", "库房名称"]
export const STATUS_ORDER = ["在库", "已借出", "已归还", "已注销"]
export const ACTION_RULES: Record<string, string> = {"借出文物": "已借出", "归还文物": "已归还", "注销位置": "已注销"}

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
