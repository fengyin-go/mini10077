import type { EntryRow } from '@/data/types'

export const MODULE = 'scheme'
export const ENTITY = '修复方案'
export const NAME = '修复方案'
export const OPERATION_TERM = "提交审批"
export const FIELDS = ["方案编号", "文物编号", "方案要点", "编制人", "审批人", "备注"]
export const REQUIRED_FIELDS = ["方案编号", "文物编号", "方案要点"]
export const STATUS_ORDER = ["草稿", "待审批", "已批准", "已退回"]
export const ACTION_RULES: Record<string, string> = {"提交审批": "待审批", "批准方案": "已批准", "退回方案": "已退回"}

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
