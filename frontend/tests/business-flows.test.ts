import test from 'node:test'
import assert from 'node:assert/strict'

import { listRows, useMemoryStore } from '../src/data/local-store.ts'
import {
  createEntry,
  exportEntries,
  listEntries,
  moduleSnapshot,
  runAction,
  setSession,
  traceEntry,
} from '../src/api/local-service.ts'
import { deriveCounts } from '../src/domain/summary.ts'

function fresh(actor = '林砚', now = '2026-12-13 09:00') {
  useMemoryStore()
  setSession({ actor, now })
}

function idOf(key: string, field: string, value: string): number {
  const row = listRows(key).find((item) => String(item[field]) === value)
  if (!row) throw new Error(`找不到 ${key} 的 ${field}=${value}`)
  return Number(row.id)
}

function field(key: string, id: number, name: string): string {
  const row = listRows(key).find((item) => Number(item.id) === id)
  return row ? String(row[name] ?? '') : ''
}

function status(key: string, id: number): string {
  const row = listRows(key).find((item) => Number(item.id) === id)
  return row ? String(row.status) : ''
}

function mutate(key: string, fieldName: string, value: string, changes: Record<string, string>): void {
  const row = listRows(key).find((item) => String(item[fieldName]) === value)
  if (!row) throw new Error(`找不到 ${key} 的 ${fieldName}=${value}`)
  Object.assign(row, changes)
}

test('种子小结口径与台账推导一致', () => {
  fresh()
  for (const row of listRows('summary')) {
    const derived = deriveCounts(
      { rows: listRows, now: '2026-12-13 09:00', today: '2026-12-13', actor: '林砚' },
      String(row['文物编号']),
    )
    assert.equal(Number(row['已处理病害数']), derived.handledDamages, `${row['小结编号']} 已处理病害数`)
    assert.equal(Number(row['已完工工序数']), derived.finishedSteps, `${row['小结编号']} 已完工工序数`)
  }
})

test('没有已确认病害的文物不能开始修复', () => {
  fresh()
  const created = createEntry('object', {
    文物编号: 'OBJE-0010',
    文物名称: '素面陶鬲',
    年代: '新石器时代',
    材质: '陶',
    保管人: '苏棠',
    备注: '新入库',
  })
  assert.equal(created.ok, true, created.message)
  const objectId = idOf('object', '文物编号', 'OBJE-0010')
  const result = runAction('object', objectId, '开始修复')
  assert.equal(result.ok, false)
  assert.match(result.message, /已确认病害/)
  assert.equal(status('object', objectId), '待修复')
})

test('确认病害后才能开始修复，重复确认同位置同类型被拒', () => {
  fresh()
  const damageId = idOf('damage', '病害编号', 'DAMA-0003')
  assert.equal(runAction('damage', damageId, '确认病害').ok, true)
  const objectId = idOf('object', '文物编号', 'OBJE-0002')
  assert.equal(runAction('object', objectId, '开始修复').ok, true)
  assert.equal(status('object', objectId), '修复中')
  const twin = createEntry('damage', {
    病害编号: 'DAMA-0010',
    文物编号: 'OBJE-0002',
    病害类型: '裂隙',
    病害位置: '口沿',
    记录人: '沈青',
    备注: '同一处裂隙重复登记',
  })
  assert.equal(twin.ok, true, twin.message)
  const twinId = idOf('damage', '病害编号', 'DAMA-0010')
  const result = runAction('damage', twinId, '确认病害')
  assert.equal(result.ok, false)
  assert.match(result.message, /同类型已确认病害/)
})

test('方案批准后同文物在编方案一并退回', () => {
  fresh()
  const damageId = idOf('damage', '病害编号', 'DAMA-0003')
  assert.equal(runAction('damage', damageId, '确认病害').ok, true)
  const objectId = idOf('object', '文物编号', 'OBJE-0002')
  assert.equal(runAction('object', objectId, '开始修复').ok, true)
  const first = createEntry('scheme', {
    方案编号: 'SCHE-0009',
    文物编号: 'OBJE-0002',
    方案要点: '口沿裂隙先做清洁再补配',
    编制人: '沈青',
    审批人: '林砚',
    备注: '',
  })
  assert.equal(first.ok, true, first.message)
  const second = createEntry('scheme', {
    方案编号: 'SCHE-0010',
    文物编号: 'OBJE-0002',
    方案要点: '口沿裂隙直接补配并做旧',
    编制人: '沈青',
    审批人: '林砚',
    备注: '',
  })
  assert.equal(second.ok, true, second.message)
  const firstId = idOf('scheme', '方案编号', 'SCHE-0009')
  const secondId = idOf('scheme', '方案编号', 'SCHE-0010')
  assert.equal(runAction('scheme', firstId, '提交审批').ok, true)
  const blocked = runAction('scheme', secondId, '提交审批')
  assert.equal(blocked.ok, false)
  assert.match(blocked.message, /待审批方案/)
  const approved = runAction('scheme', firstId, '批准方案')
  assert.equal(approved.ok, true, approved.message)
  assert.equal(status('scheme', firstId), '已批准')
  assert.equal(status('scheme', secondId), '已退回')
})

test('编制人不能批准自己编制的方案', () => {
  fresh()
  const damageId = idOf('damage', '病害编号', 'DAMA-0003')
  assert.equal(runAction('damage', damageId, '确认病害').ok, true)
  const objectId = idOf('object', '文物编号', 'OBJE-0002')
  assert.equal(runAction('object', objectId, '开始修复').ok, true)
  const created = createEntry('scheme', {
    方案编号: 'SCHE-0011',
    文物编号: 'OBJE-0002',
    方案要点: '口沿裂隙采用可逆材料补配',
    编制人: '林砚',
    审批人: '',
    备注: '',
  })
  assert.equal(created.ok, true, created.message)
  const schemeId = idOf('scheme', '方案编号', 'SCHE-0011')
  assert.equal(runAction('scheme', schemeId, '提交审批').ok, true)
  const result = runAction('scheme', schemeId, '批准方案')
  assert.equal(result.ok, false)
  assert.match(result.message, /不能批准自己/)
})

test('工序开始要求已批准方案，且同一文物一次只做一道', () => {
  fresh()
  const stepId = idOf('step', '工序编号', 'STEP-0003')
  const notStarted = runAction('step', stepId, '开始工序')
  assert.equal(notStarted.ok, false)
  assert.match(notStarted.message, /不在修复中/)
  const damageId = idOf('damage', '病害编号', 'DAMA-0003')
  assert.equal(runAction('damage', damageId, '确认病害').ok, true)
  const objectId = idOf('object', '文物编号', 'OBJE-0002')
  assert.equal(runAction('object', objectId, '开始修复').ok, true)
  const blocked = runAction('step', stepId, '开始工序')
  assert.equal(blocked.ok, false)
  assert.match(blocked.message, /已批准的修复方案/)
  const schemeId = idOf('scheme', '方案编号', 'SCHE-0002')
  assert.equal(runAction('scheme', schemeId, '提交审批').ok, true)
  assert.equal(runAction('scheme', schemeId, '批准方案').ok, true)
  assert.equal(runAction('step', stepId, '开始工序').ok, true)
  assert.equal(status('step', stepId), '执行中')
  const other = createEntry('step', {
    工序编号: 'STEP-0009',
    文物编号: 'OBJE-0002',
    工序名称: '补配做旧',
    操作人: '沈青',
    操作时间: '2026-12-13 10:00',
    备注: '',
  })
  assert.equal(other.ok, true, other.message)
  const otherId = idOf('step', '工序编号', 'STEP-0009')
  const result = runAction('step', otherId, '开始工序')
  assert.equal(result.ok, false)
  assert.match(result.message, /一次只做一道/)
})

test('完成工序要求材料复核，并连带撤回未登记的材料使用', () => {
  fresh()
  const stepId = idOf('step', '工序编号', 'STEP-0002')
  const blocked = runAction('step', stepId, '完成工序')
  assert.equal(blocked.ok, false)
  assert.match(blocked.message, /已复核的材料使用/)
  const waiting = createEntry('material', {
    使用编号: 'MATE-0009',
    工序编号: 'STEP-0002',
    材料名称: '加固纱',
    用量: '2',
    操作人: '沈青',
    备注: '',
  })
  assert.equal(waiting.ok, true, waiting.message)
  const materialId = idOf('material', '使用编号', 'MATE-0002')
  const review = runAction('material', materialId, '提交复核')
  assert.equal(review.ok, true, review.message)
  const done = runAction('step', stepId, '完成工序')
  assert.equal(done.ok, true, done.message)
  assert.equal(status('step', stepId), '已完成')
  assert.equal(status('material', idOf('material', '使用编号', 'MATE-0009')), '已撤回')
})

test('操作人不能复核自己的材料使用', () => {
  fresh('沈青')
  const materialId = idOf('material', '使用编号', 'MATE-0002')
  const result = runAction('material', materialId, '提交复核')
  assert.equal(result.ok, false)
  assert.match(result.message, /不能复核自己/)
})

test('环境读数超限生成异常单，区间内不能标记超限', () => {
  fresh('苏棠')
  const overId = idOf('microenv', '记录编号', 'MICR-0002')
  const result = runAction('microenv', overId, '标记超限')
  assert.equal(result.ok, true, result.message)
  assert.equal(status('microenv', overId), '超限')
  const incident = listRows('incident').find((item) => String(item['影响范围']) === '二号修复室' && String(item['异常类型']) === '环境超限')
  assert.ok(incident, '应当生成展厅异常单')
  const normalId = idOf('microenv', '记录编号', 'MICR-0003')
  const blocked = runAction('microenv', normalId, '标记超限')
  assert.equal(blocked.ok, false)
  assert.match(blocked.message, /不能标记超限/)
  assert.equal(runAction('microenv', normalId, '确认记录').ok, true)
})

test('借展批准与归还同步位置记录', () => {
  fresh('秦朔')
  const borrowId = idOf('borrow', '借展单号', 'BORR-0002')
  const positionId = idOf('position', '位置编号', 'POSI-0002')
  assert.equal(status('position', positionId), '在库')
  const approved = runAction('borrow', borrowId, '批准借展')
  assert.equal(approved.ok, true, approved.message)
  assert.equal(status('position', positionId), '已借出')
  const early = runAction('borrow', borrowId, '登记归还')
  assert.equal(early.ok, false)
  assert.match(early.message, /尚未到达/)
  setSession({ now: '2026-12-21 09:00' })
  const back = runAction('borrow', borrowId, '登记归还')
  assert.equal(back.ok, true, back.message)
  assert.equal(status('position', positionId), '已归还')
})

test('交接班确认把草稿转给接班人，撤回再退回交班人', () => {
  fresh('沈青')
  const shiftId = idOf('shift', '交接单号', 'SHIF-0001')
  const draftId = idOf('draft', '草稿编号', 'DRAF-0001')
  assert.equal(runAction('shift', shiftId, '提交交接').ok, true)
  assert.equal(field('draft', draftId, '保存人'), '沈青')
  const wrong = runAction('shift', shiftId, '确认接班')
  assert.equal(wrong.ok, false)
  assert.match(wrong.message, /只有接班人/)
  setSession({ actor: '许岚' })
  const confirm = runAction('shift', shiftId, '确认接班')
  assert.equal(confirm.ok, true, confirm.message)
  assert.equal(field('draft', draftId, '保存人'), '许岚')
  setSession({ actor: '沈青' })
  const revoke = runAction('shift', shiftId, '撤回交接')
  assert.equal(revoke.ok, true, revoke.message)
  assert.equal(field('draft', draftId, '保存人'), '沈青')
  assert.equal(status('shift', shiftId), '已撤回')
})

test('草稿提交落地为业务记录，重复提交不再写第二遍', () => {
  fresh('沈青')
  const draftId = idOf('draft', '草稿编号', 'DRAF-0001')
  const before = listRows('damage').length
  const first = runAction('draft', draftId, '提交草稿')
  assert.equal(first.ok, true, first.message)
  assert.equal(status('draft', draftId), '已提交')
  assert.equal(listRows('damage').length, before + 1)
  assert.equal(field('draft', draftId, '冲突标记'), '无')
  const again = runAction('draft', draftId, '提交草稿')
  assert.equal(again.ok, false)
  assert.match(again.message, /不能执行/)
})

test('草稿内容不合法时整次动作不落盘', () => {
  fresh('沈青')
  mutate('draft', '草稿编号', 'DRAF-0001', {
    草稿内容: '病害编号=DAMA-0006；文物编号=OBJE-9999；病害类型=污染；病害位置=腹部；记录人=沈青',
  })
  const draftId = idOf('draft', '草稿编号', 'DRAF-0001')
  const before = listRows('damage').length
  const result = runAction('draft', draftId, '提交草稿')
  assert.equal(result.ok, false)
  assert.match(result.message, /内容不合法/)
  assert.equal(status('draft', draftId), '待提交')
  assert.equal(listRows('damage').length, before)
})

test('冲突草稿必须先登记处理结论', () => {
  fresh('沈青')
  const draftId = idOf('draft', '草稿编号', 'DRAF-0003')
  const result = runAction('draft', draftId, '处理冲突')
  assert.equal(result.ok, true, result.message)
  assert.equal(status('draft', draftId), '已冲突')
  assert.equal(field('draft', draftId, '冲突标记'), '已处理')
})

test('小结提交校验口径，审核通过生成导出单', () => {
  fresh('沈青')
  const summaryId = idOf('summary', '小结编号', 'SUMM-0001')
  const submit = runAction('summary', summaryId, '提交小结')
  assert.equal(submit.ok, true, submit.message)
  setSession({ actor: '林砚' })
  const before = listRows('exportlog').length
  const review = runAction('summary', summaryId, '审核通过')
  assert.equal(review.ok, true, review.message)
  assert.equal(listRows('exportlog').length, before + 1)
  const created = listRows('exportlog').find((item) => String(item['导出范围']) === '修复小结:SUMM-0001')
  assert.ok(created)
  assert.equal(String(created.status), '待导出')
})

test('小结口径与台账不一致时不能提交', () => {
  fresh('沈青')
  mutate('summary', '小结编号', 'SUMM-0001', { 已处理病害数: '9' })
  const summaryId = idOf('summary', '小结编号', 'SUMM-0001')
  const result = runAction('summary', summaryId, '提交小结')
  assert.equal(result.ok, false)
  assert.match(result.message, /已处理病害数/)
})

test('导出冻结摘要，目标改动后重试记为失败', () => {
  fresh('许岚')
  const exportId = idOf('exportlog', '导出编号', 'EXPT-0002')
  const run = runAction('exportlog', exportId, '发起导出')
  assert.equal(run.ok, true, run.message)
  assert.equal(field('exportlog', exportId, '冻结'), '是')
  assert.notEqual(field('exportlog', exportId, '快照摘要'), '')
  mutate('object', '文物编号', 'OBJE-0004', { 备注: '归档后补记尺寸' })
  const retry = runAction('exportlog', exportId, '重试导出')
  assert.equal(retry.ok, true, retry.message)
  assert.equal(status('exportlog', exportId), '已失败')
  assert.equal(field('exportlog', exportId, '失败次数'), '1')
})

test('未达到可导出状态的记录不能发起导出', () => {
  fresh('许岚')
  const exportId = idOf('exportlog', '导出编号', 'EXPT-0001')
  const result = runAction('exportlog', exportId, '发起导出')
  assert.equal(result.ok, false)
  assert.match(result.message, /尚未达到可导出的状态/)
})

test('复核标记返工把已完成工序退回待执行', () => {
  fresh('林砚')
  const reviewId = idOf('review', '复核单号', 'REVI-0001')
  mutate('review', '复核单号', 'REVI-0001', { 备注: '除锈残留需返工' })
  const stepId = idOf('step', '工序编号', 'STEP-0001')
  const result = runAction('review', reviewId, '标记返工')
  assert.equal(result.ok, true, result.message)
  assert.equal(status('step', stepId), '待执行')
})

test('人员休假把未收尾工序转给接手人', () => {
  fresh('林砚')
  const member = createEntry('member', {
    人员编号: 'MEMB-0009',
    姓名: '孙林',
    专业方向: '修复师',
    联系方式: '13800000009',
    备注: '',
  })
  assert.equal(member.ok, true, member.message)
  const step = createEntry('step', {
    工序编号: 'STEP-0010',
    文物编号: 'OBJE-0003',
    工序名称: '画心复检',
    操作人: '孙林',
    操作时间: '2026-12-13 10:00',
    备注: '',
  })
  assert.equal(step.ok, true, step.message)
  const memberId = idOf('member', '人员编号', 'MEMB-0009')
  const stepId = idOf('step', '工序编号', 'STEP-0010')
  const leave = runAction('member', memberId, '安排休假')
  assert.equal(leave.ok, true, leave.message)
  assert.equal(field('step', stepId, '操作人'), '林砚')
  assert.equal(status('member', memberId), '休假')
})

test('影像与定位核对都会写入审计记录', () => {
  fresh('许岚')
  const photoId = idOf('photo', '影像编号', 'PHOT-0002')
  const before = listRows('audit').length
  const result = runAction('photo', photoId, '完成核对')
  assert.equal(result.ok, true, result.message)
  assert.equal(listRows('audit').length, before + 1)
  setSession({ actor: '林砚' })
  const tagId = idOf('tag', '定位编号', 'LOCA-0002')
  const tag = runAction('tag', tagId, '完成核对')
  assert.equal(tag.ok, true, tag.message)
  assert.equal(status('tag', tagId), '已核对')
})

test('归档文物要求影像与定位都已核对', () => {
  fresh('林砚')
  const objectId = idOf('object', '文物编号', 'OBJE-0003')
  const blocked = runAction('object', objectId, '归档文物')
  assert.equal(blocked.ok, false)
  assert.match(blocked.message, /已核对的定位记录/)
  const tagId = idOf('tag', '定位编号', 'LOCA-0002')
  assert.equal(runAction('tag', tagId, '完成核对').ok, true)
  const archived = runAction('object', objectId, '归档文物')
  assert.equal(archived.ok, true, archived.message)
  assert.equal(status('object', objectId), '已归档')
})

test('异常闭环必须写明处理结论并留下审计记录', () => {
  fresh('林砚')
  const incidentId = idOf('incident', '异常单号', 'INCI-0001')
  assert.equal(runAction('incident', incidentId, '接手处理').ok, true)
  const before = listRows('audit').length
  const closed = runAction('incident', incidentId, '闭环异常')
  assert.equal(closed.ok, true, closed.message)
  assert.equal(status('incident', incidentId), '已闭环')
  assert.equal(listRows('audit').length, before + 1)
})

test('文物完工要求工序全部收尾', () => {
  fresh('林砚')
  const objectId = idOf('object', '文物编号', 'OBJE-0001')
  const result = runAction('object', objectId, '完成修复')
  assert.equal(result.ok, false)
  assert.match(result.message, /未收尾/)
})

test('修订版本不符时动作被拒', () => {
  fresh('林砚')
  const damageId = idOf('damage', '病害编号', 'DAMA-0003')
  const result = runAction('damage', damageId, '确认病害', 99)
  assert.equal(result.ok, false)
  assert.match(result.message, /已被他人更新/)
  assert.equal(status('damage', damageId), '待确认')
})

test('重复编号登记被拒', () => {
  fresh('林砚')
  const result = createEntry('object', {
    文物编号: 'OBJE-0001',
    文物名称: '重复文物',
    年代: '商代',
    材质: '青铜',
    保管人: '苏棠',
    备注: '',
  })
  assert.equal(result.ok, false)
  assert.match(result.message, /已存在/)
})

test('导出清单带业务关联列并防止公式注入', () => {
  fresh()
  mutate('object', '文物编号', 'OBJE-0001', { 备注: '=SUM(1,2)' })
  const { filename, content } = exportEntries('object')
  assert.equal(filename, 'object.csv')
  assert.match(content, /业务关联/)
  assert.match(content, /"'=SUM\(1,2\)"/)
})

test('列表筛选与业务关联说明可用', () => {
  fresh()
  const page = listEntries('damage', { 文物编号: 'OBJE-0001' })
  assert.equal(page.total, 2)
  const damageId = idOf('damage', '病害编号', 'DAMA-0001')
  assert.match(traceEntry('damage', damageId), /文物 OBJE-0001/)
  const snapshot = moduleSnapshot('object')
  assert.equal(snapshot.count, 4)
  assert.equal(snapshot.byStatus['修复中'], 1)
})
