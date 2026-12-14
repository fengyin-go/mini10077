import type { EntryRow } from '@/data/types'

export const MODULE = 'microenv'
export const ENTITY = '环境记录'
export const NAME = '环境记录'
export const OPERATION_TERM = "确认记录"
export const FIELDS = ["记录编号", "展厅名称", "温度值", "湿度值", "记录人", "备注"]
export const REQUIRED_FIELDS = ["记录编号", "展厅名称", "温度值"]
export const STATUS_ORDER = ["待确认", "已确认", "超限", "已丢弃"]
export const ACTION_RULES: Record<string, string> = {"确认记录": "已确认", "标记超限": "超限", "丢弃记录": "已丢弃"}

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
