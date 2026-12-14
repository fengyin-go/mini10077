import type { EntryRow } from '@/data/types'

export const MODULE = 'step'
export const ENTITY = '工序'
export const NAME = '工序记录'
export const OPERATION_TERM = "开始工序"
export const FIELDS = ["工序编号", "文物编号", "工序名称", "操作人", "操作时间", "备注"]
export const REQUIRED_FIELDS = ["工序编号", "文物编号", "工序名称"]
export const STATUS_ORDER = ["待执行", "执行中", "已完成", "已作废"]
export const ACTION_RULES: Record<string, string> = {"开始工序": "执行中", "完成工序": "已完成", "作废工序": "已作废"}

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
