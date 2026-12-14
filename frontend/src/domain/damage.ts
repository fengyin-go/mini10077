import type { EntryRow } from '@/data/types'

export const MODULE = 'damage'
export const ENTITY = '病害'
export const NAME = '病害登记'
export const OPERATION_TERM = "确认病害"
export const FIELDS = ["病害编号", "文物编号", "病害类型", "病害位置", "记录人", "备注"]
export const REQUIRED_FIELDS = ["病害编号", "文物编号", "病害类型"]
export const STATUS_ORDER = ["待确认", "已确认", "已处理", "已撤销"]
export const ACTION_RULES: Record<string, string> = {"确认病害": "已确认", "标记处理": "已处理", "撤销病害": "已撤销"}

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
