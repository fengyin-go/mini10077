import type { DomainContext, DomainOutcome, EntryRow } from '../data/types.ts'
import * as object from './object.ts'
import * as damage from './damage.ts'
import * as scheme from './scheme.ts'
import * as step from './step.ts'
import * as material from './material.ts'
import * as photo from './photo.ts'
import * as microenv from './microenv.ts'
import * as position from './position.ts'
import * as borrow from './borrow.ts'
import * as review from './review.ts'
import * as draft from './draft.ts'
import * as shift from './shift.ts'
import * as incident from './incident.ts'
import * as tool from './tool.ts'
import * as exportlog from './exportlog.ts'
import * as summary from './summary.ts'
import * as note from './note.ts'
import * as tag from './tag.ts'
import * as audit from './audit.ts'
import * as member from './member.ts'

/** 领域快照的公共部分；各模块再追加自己的派生指标。 */
export type DomainSnapshot = {
  module: string
  entity: string
  artifact: string
  count: number
  abnormal: number
  byStatus: Record<string, number>
}

/** 每个业务模块领域文件对外的统一契约。 */
export type DomainModule = {
  MODULE: string
  ENTITY: string
  NAME: string
  OPERATION_TERM: string
  FIELDS: string[]
  REQUIRED_FIELDS: string[]
  STATUS_ORDER: string[]
  ACTION_RULES: Record<string, string>
  ARTIFACT: string
  actionTarget(action: string): string | undefined
  validate(values: Record<string, string>, ctx: DomainContext): string[]
  guard(row: EntryRow, action: string, ctx: DomainContext): string
  effects(row: EntryRow, action: string, ctx: DomainContext): DomainOutcome
  seed(row: EntryRow, ctx: DomainContext): void
  trace(row: EntryRow, ctx: DomainContext): string
  domainSnapshot(rows: EntryRow[], ctx: DomainContext): DomainSnapshot
}

const DOMAINS: Record<string, DomainModule> = {
  object,
  damage,
  scheme,
  step,
  material,
  photo,
  microenv,
  position,
  borrow,
  review,
  draft,
  shift,
  incident,
  tool,
  exportlog,
  summary,
  note,
  tag,
  audit,
  member,
}

export function domainFor(key: string): DomainModule {
  const domain = DOMAINS[key]
  if (!domain) throw new Error(`没有登记名为 ${key} 的本地领域模块`)
  return domain
}

export function domainKeys(): string[] {
  return Object.keys(DOMAINS)
}
