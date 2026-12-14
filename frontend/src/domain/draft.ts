import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import {
  CODE_RE,
  baseSnapshot,
  cell,
  countWhere,
  emptyOutcome,
  findBy,
  isLead,
  onDuty,
  parseDateTime,
} from './shared.ts'

export const MODULE = 'draft'
export const ENTITY = '草稿'
export const NAME = '离线草稿'
export const OPERATION_TERM = '提交草稿'
export const FIELDS = ['草稿编号', '草稿类型', '保存时间', '保存人', '备注']
export const REQUIRED_FIELDS = ['草稿编号', '草稿类型', '保存时间', '保存人']
export const STATUS_ORDER = ['待提交', '已提交', '已丢弃', '已冲突']
export const ACTION_RULES: Record<string, string> = { 提交草稿: '已提交', 丢弃草稿: '已丢弃', 处理冲突: '已冲突' }
export const ARTIFACT = '离线补传记录'

/** 草稿类型到落地模块、编号字段与编号前缀的对应关系。 */
export const DRAFT_TARGETS: Record<string, { module: string; codeField: string; prefix: string }> = {
  病害: { module: 'damage', codeField: '病害编号', prefix: 'DAMA' },
  工序: { module: 'step', codeField: '工序编号', prefix: 'STEP' },
  材料使用: { module: 'material', codeField: '使用编号', prefix: 'MATE' },
  影像: { module: 'photo', codeField: '影像编号', prefix: 'PHOT' },
  环境记录: { module: 'microenv', codeField: '记录编号', prefix: 'MICR' },
  现场笔记: { module: 'note', codeField: '笔记编号', prefix: 'NOTE' },
  定位: { module: 'tag', codeField: '定位编号', prefix: 'LOCA' },
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/** 把「字段名=值；字段名=值」解析成补传内容。 */
export function parsePayload(text: string): Record<string, string> {
  const values: Record<string, string> = {}
  for (const part of String(text ?? '').split(/[；;]/)) {
    const index = part.indexOf('=')
    if (index <= 0) continue
    values[part.slice(0, index).trim()] = part.slice(index + 1).trim()
  }
  return values
}

export function validate(values: Record<string, string>, ctx: DomainContext): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!String(values[field] ?? '').trim()) errors.push(`缺少必填字段：${field}`)
  }
  const code = String(values['草稿编号'] ?? '').trim()
  if (code && !CODE_RE.test(code)) errors.push('草稿编号须形如 DRAF-0001')
  if (code && findBy(ctx.rows('draft'), '草稿编号', code)) errors.push(`草稿编号 ${code} 已存在，不能重复登记`)
  const kind = String(values['草稿类型'] ?? '').trim()
  if (kind && !DRAFT_TARGETS[kind]) errors.push(`草稿类型须为 ${Object.keys(DRAFT_TARGETS).join('、')} 之一`)
  const saved = String(values['保存时间'] ?? '').trim()
  if (saved && parseDateTime(saved) === null) errors.push('保存时间须写成 2026-12-13 09:30')
  const keeper = String(values['保存人'] ?? '').trim()
  if (keeper && !onDuty(ctx, keeper)) errors.push(`保存人 ${keeper} 当前不在岗`)
  const payload = String(values['草稿内容'] ?? '').trim()
  if (!payload) errors.push('缺少必填字段：草稿内容')
  else if (kind && DRAFT_TARGETS[kind]) {
    const parsed = parsePayload(payload)
    const link = parsed[DRAFT_TARGETS[kind].codeField]
    if (!link) errors.push(`草稿内容必须包含 ${DRAFT_TARGETS[kind].codeField}`)
    else if (!link.startsWith(`${DRAFT_TARGETS[kind].prefix}-`)) {
      errors.push(`${kind}类草稿的编号须以 ${DRAFT_TARGETS[kind].prefix}- 开头`)
    }
  }
  return errors
}

export function guard(row: EntryRow, action: string, ctx: DomainContext): string {
  const code = cell(row, '草稿编号')
  const kind = cell(row, '草稿类型')
  const target = DRAFT_TARGETS[kind]
  if (action === '提交草稿') {
    if (!target) return `草稿类型 ${kind || '空'} 无法对应到任何业务模块`
    const payload = parsePayload(cell(row, '草稿内容'))
    if (!payload[target.codeField]) return `草稿内容缺少 ${target.codeField}，无法定位落地记录`
    if (cell(row, '保存人') !== ctx.actor && !isLead(ctx, ctx.actor)) {
      return `草稿由 ${cell(row, '保存人')} 保存，只有本人或修复组长可以提交`
    }
    return ''
  }
  if (action === '处理冲突') {
    if (cell(row, '冲突标记') !== '有') return `草稿 ${code} 没有待处理的冲突，不能标记冲突`
    if (cell(row, '备注').length < 6) return `草稿 ${code} 处理冲突必须写明处理结论`
    return ''
  }
  if (action === '丢弃草稿') {
    if (cell(row, '备注').length < 4) return `草稿 ${code} 丢弃必须写明原因`
    return ''
  }
  return ''
}

export function effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome {
  const outcome = emptyOutcome()
  const code = cell(row, '草稿编号')
  const kind = cell(row, '草稿类型')
  const target = DRAFT_TARGETS[kind]
  if (action === '提交草稿' && target) {
    const payload = parsePayload(cell(row, '草稿内容'))
    const linkCode = payload[target.codeField]
    const existing = findBy(ctx.rows(target.module), target.codeField, linkCode)
    outcome.self['提交时间'] = ctx.now
    outcome.self['落地编号'] = linkCode
    if (existing) {
      const drift = Object.entries(payload).filter(([field, value]) => cell(existing, field) !== value)
      outcome.self['冲突标记'] = drift.length ? '有' : '无'
      outcome.notes.push(
        drift.length
          ? `目标记录 ${linkCode} 已存在且有 ${drift.length} 个字段不一致，草稿标记为待处理冲突`
          : `目标记录 ${linkCode} 已存在且内容一致，未重复写入`,
      )
      return outcome
    }
    outcome.creates.push({
      module: target.module,
      values: { ...payload, [target.codeField]: linkCode },
      dedupe: [],
      reason: `草稿 ${code} 提交后落地为${kind}记录`,
    })
    outcome.self['冲突标记'] = '无'
    outcome.notes.push(`草稿 ${code} 已落地为${kind} ${linkCode}`)
    return outcome
  }
  if (action === '处理冲突') {
    outcome.self['处理结论'] = cell(row, '备注')
    outcome.self['冲突标记'] = '已处理'
    outcome.notes.push(`草稿 ${code} 的冲突已登记处理结论，可在目标记录更正后重新提交`)
    return outcome
  }
  if (action === '丢弃草稿') {
    outcome.self['丢弃原因'] = cell(row, '备注')
    outcome.notes.push(`草稿 ${code} 已丢弃`)
    return outcome
  }
  return outcome
}

export function seed(row: EntryRow, _ctx: DomainContext): void {
  row['提交时间'] = ''
  row['冲突标记'] = '无'
  row['落地编号'] = ''
  row['处理结论'] = ''
}

export function trace(row: EntryRow, ctx: DomainContext): string {
  const kind = cell(row, '草稿类型')
  const target = DRAFT_TARGETS[kind]
  const link = target ? parsePayload(cell(row, '草稿内容'))[target.codeField] : ''
  const landed = target && link ? findBy(ctx.rows(target.module), target.codeField, link) : undefined
  return `类型 ${kind || '未知'} · 目标 ${link || '未知'} · ${landed ? `已落地（${cell(landed, 'status')}）` : '尚未落地'}`
}

export function domainSnapshot(rows: EntryRow[], _ctx: DomainContext) {
  const base = baseSnapshot(MODULE, ENTITY, ARTIFACT, rows, STATUS_ORDER)
  const waiting = rows.filter((row) => ['待提交', '已冲突'].includes(cell(row, 'status')))
  const byKind: Record<string, number> = {}
  for (const row of waiting) {
    const kind = cell(row, '草稿类型')
    byKind[kind] = (byKind[kind] ?? 0) + 1
  }
  return {
    ...base,
    waitingByKind: byKind,
    waitingTotal: waiting.length,
    conflictCount: countWhere(rows, (row) => cell(row, '冲突标记') === '有'),
  }
}
