import type { EntryRow } from '@/data/types'

export const MODULE = 'note'
export const ENTITY = '笔记'
export const NAME = '现场笔记'
export const OPERATION_TERM = "整理笔记"
export const FIELDS = ["笔记编号", "文物编号", "笔记内容", "记录人", "记录时间", "备注"]
export const REQUIRED_FIELDS = ["笔记编号", "文物编号", "笔记内容"]
export const STATUS_ORDER = ["待整理", "已整理", "已归档", "已删除"]
export const ACTION_RULES: Record<string, string> = {"整理笔记": "已整理", "归档笔记": "已归档", "删除笔记": "已删除"}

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
