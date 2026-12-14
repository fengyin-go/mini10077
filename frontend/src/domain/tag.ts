import type { EntryRow } from '@/data/types'

export const MODULE = 'tag'
export const ENTITY = '定位'
export const NAME = '定位记录'
export const OPERATION_TERM = "上传定位"
export const FIELDS = ["定位编号", "文物编号", "经度", "纬度", "记录人", "备注"]
export const REQUIRED_FIELDS = ["定位编号", "文物编号", "经度"]
export const STATUS_ORDER = ["待上传", "已上传", "已核对", "已作废"]
export const ACTION_RULES: Record<string, string> = {"上传定位": "已上传", "完成核对": "已核对", "作废定位": "已作废"}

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
