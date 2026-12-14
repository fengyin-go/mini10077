import type { EntryRow } from '@/data/types'

export const MODULE = 'borrow'
export const ENTITY = '借展单'
export const NAME = '借展登记'
export const OPERATION_TERM = "批准借展"
export const FIELDS = ["借展单号", "文物编号", "借展单位", "借出时间", "经办人", "备注"]
export const REQUIRED_FIELDS = ["借展单号", "文物编号", "借展单位"]
export const STATUS_ORDER = ["待审批", "已批准", "已归还", "已撤销"]
export const ACTION_RULES: Record<string, string> = {"批准借展": "已批准", "登记归还": "已归还", "撤销借展": "已撤销"}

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
