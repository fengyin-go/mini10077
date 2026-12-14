import type { EntryRow } from '@/data/types'

export const MODULE = 'draft'
export const ENTITY = '草稿'
export const NAME = '离线草稿'
export const OPERATION_TERM = "提交草稿"
export const FIELDS = ["草稿编号", "草稿类型", "保存时间", "保存人", "备注"]
export const REQUIRED_FIELDS = ["草稿编号", "草稿类型", "保存时间"]
export const STATUS_ORDER = ["待提交", "已提交", "已丢弃", "已冲突"]
export const ACTION_RULES: Record<string, string> = {"提交草稿": "已提交", "丢弃草稿": "已丢弃", "处理冲突": "已冲突"}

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
