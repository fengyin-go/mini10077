import type { EntryRow } from '@/data/types'

export const MODULE = 'review'
export const ENTITY = '复核单'
export const NAME = '专家复核'
export const OPERATION_TERM = "提交复核"
export const FIELDS = ["复核单号", "文物编号", "复核意见", "复核人", "复核时间", "备注"]
export const REQUIRED_FIELDS = ["复核单号", "文物编号", "复核意见"]
export const STATUS_ORDER = ["待复核", "已复核", "需返工", "已确认"]
export const ACTION_RULES: Record<string, string> = {"提交复核": "已复核", "标记返工": "需返工", "确认复核": "已确认"}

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
