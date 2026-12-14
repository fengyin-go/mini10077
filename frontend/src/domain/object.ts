import type { EntryRow } from '@/data/types'

export const MODULE = 'object'
export const ENTITY = '文物'
export const NAME = '文物档案'
export const OPERATION_TERM = "开始修复"
export const FIELDS = ["文物编号", "文物名称", "年代", "材质", "保管人", "备注"]
export const REQUIRED_FIELDS = ["文物编号", "文物名称", "年代"]
export const STATUS_ORDER = ["待修复", "修复中", "已完工", "已归档"]
export const ACTION_RULES: Record<string, string> = {"开始修复": "修复中", "完成修复": "已完工", "归档文物": "已归档"}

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
