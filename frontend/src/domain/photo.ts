import type { EntryRow } from '@/data/types'

export const MODULE = 'photo'
export const ENTITY = '影像'
export const NAME = '影像采集'
export const OPERATION_TERM = "上传影像"
export const FIELDS = ["影像编号", "文物编号", "拍摄部位", "拍摄人", "拍摄时间", "备注"]
export const REQUIRED_FIELDS = ["影像编号", "文物编号", "拍摄部位"]
export const STATUS_ORDER = ["待上传", "已上传", "已核对", "已作废"]
export const ACTION_RULES: Record<string, string> = {"上传影像": "已上传", "完成核对": "已核对", "作废影像": "已作废"}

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
