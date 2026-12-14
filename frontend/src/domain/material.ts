import type { EntryRow } from '@/data/types'

export const MODULE = 'material'
export const ENTITY = '材料使用'
export const NAME = '材料使用'
export const OPERATION_TERM = "登记使用"
export const FIELDS = ["使用编号", "工序编号", "材料名称", "用量", "操作人", "备注"]
export const REQUIRED_FIELDS = ["使用编号", "工序编号", "材料名称"]
export const STATUS_ORDER = ["待登记", "已登记", "已复核", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"登记使用": "已登记", "提交复核": "已复核", "撤回使用": "已撤回"}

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
