import * as object from './object'
import * as damage from './damage'
import * as scheme from './scheme'
import * as step from './step'
import * as material from './material'
import * as photo from './photo'
import * as microenv from './microenv'
import * as position from './position'
import * as borrow from './borrow'
import * as review from './review'
import * as draft from './draft'
import * as shift from './shift'
import * as incident from './incident'
import * as tool from './tool'
import * as exportlog from './exportlog'
import * as summary from './summary'
import * as note from './note'
import * as tag from './tag'
import * as audit from './audit'
import * as member from './member'

const DOMAINS = {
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

export function domainFor(key: string) {
  const domain = DOMAINS[key as keyof typeof DOMAINS]
  if (!domain) throw new Error(`没有登记名为 ${key} 的本地领域模块`)
  return domain
}
