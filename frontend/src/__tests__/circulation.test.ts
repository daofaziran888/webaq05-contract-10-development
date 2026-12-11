import { describe, it, expect, beforeEach } from 'vitest'
import {
  assertCopyForUnit,
  attributeDelivery,
  buildDispatchFile,
  changeUnitAddress,
  createCorrectedPacks,
  editableSections,
  grantAuthorization,
  issue,
  issueExcerpt,
  loadDocket,
  makeReceipt,
  provideUnitEvidence,
  readCopy,
  readDispatchFile,
  readPacket,
  recoverLegacyHistory,
  recordReceipt,
  register,
  registerDispatch,
  registerUnit,
  reviewDispatchAttribution,
  splitDispatch,
  updateDocket,
  verifyReceipt,
} from '@/domain/material-circulation'
import type { Docket, Packet } from '@/domain/material-circulation'

const storageKey = 'contract-review-desk:circulation:v1'
const T1 = '2026-12-11T02:00:00.000Z'
const T2 = '2026-12-11T03:00:00.000Z'

function makeStorage(): Storage {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
    removeItem: (key: string) => { data.delete(key) },
    clear: () => data.clear(),
    key: (index: number) => [...data.keys()][index] ?? null,
    get length() { return data.size },
  } as Storage
}

function packet(documentId: string, revision: string): Packet {
  return {
    documentId,
    revision,
    counterparty: '北岭设备合作方',
    sections: [
      { id: 'purchase-note', text: '采购说明：按装箱单逐件点数', format: '正文', scope: '对方可阅', audience: ['PROC-BL'] },
      { id: 'accept-plan', text: '验收计划：2026-12-18 复验', format: '重点', scope: '对方可阅', audience: ['RECV-BL'] },
      { id: 'plan-date', text: '验收日期 2026-12-18', format: '正文', scope: '对方可阅', excerptable: true },
      { id: 'accept-address', text: '验收点新址：北岭西路 9 号', format: '正文', scope: '对方可阅', audience: ['RECV-BL'] },
      { id: 'internal', text: '经办备注：备用验收人待定', format: '强调', scope: '仅供经办' },
    ],
  }
}

function seedDocket(count = 2): Docket {
  const docket: Docket = {
    reviews: [], deliveries: [], replies: [], dispatches: [], units: [], attributions: [], authorizations: [],
  }
  for (let index = 1; index <= count; index += 1) {
    const item = packet(`HT-10${index}`, 'R1')
    register(docket, item)
    issue(docket, `${item.documentId}/R1`, T1)
  }
  return docket
}

function procAndRecv(): Docket {
  const docket = seedDocket(2)
  registerUnit(docket, {
    code: 'PROC-BL', name: '北岭设备合作方', kind: '采购点',
    registeredAddress: '北岭东路 1 号', formats: ['正文', '强调', '重点', '删除线'],
    evidence: { number: 'E-PROC', address: '北岭东路 1 号', providedAt: T1 },
  })
  registerUnit(docket, {
    code: 'RECV-BL', name: '北岭设备合作方', kind: '验收点',
    registeredAddress: '北岭东路 1 号', currentAddress: '北岭西路 9 号',
    formats: ['正文', '重点'],
  })
  return docket
}

beforeEach(() => localStorage.clear())

describe('收件单位登记与单位证明', () => {
  it('同名领取点可以分别用账号登记，地址变更的点未补证明不能核准', () => {
    const docket = procAndRecv()
    expect(docket.units.map(unit => unit.code)).toEqual(['PROC-BL', 'RECV-BL'])
    docket.units[0].evidence = { number: 'E-PROC', address: '北岭东路 1 号', providedAt: T1 }
    expect(() => attributeDelivery(docket, 'HT-101/R1', 'RECV-BL', T1)).toThrow('尚未补齐')
  })

  it('单位证明地址必须与现登记地址一致', () => {
    const docket = procAndRecv()
    expect(() => provideUnitEvidence(docket, 'RECV-BL', {
      number: 'E-OLD', address: '北岭东路 1 号', providedAt: T1,
    })).toThrow('不一致')
    provideUnitEvidence(docket, 'RECV-BL', { number: 'E-NEW', address: '北岭西路 9 号', providedAt: T1 })
    expect(() => attributeDelivery(docket, 'HT-102/R1', 'RECV-BL', T1)).not.toThrow()
  })

  it('改了现地址后旧证明自动失效', () => {
    const docket = procAndRecv()
    registerUnit(docket, {
      code: 'PROC-2', name: '北岭设备合作方', registeredAddress: '北岭东路 1 号',
      evidence: { number: 'E-1', address: '北岭东路 1 号', providedAt: T1 },
    })
    changeUnitAddress(docket, 'PROC-2', '北岭南路 3 号')
    expect(() => attributeDelivery(docket, 'HT-101/R1', 'PROC-2', T1)).toThrow('尚未补齐')
  })
})

describe('按实际收件单位核准与出包', () => {
  it('同名收件单位不能装进同一个交接包', () => {
    const docket = procAndRecv()
    provideUnitEvidence(docket, 'RECV-BL', { number: 'E-NEW', address: '北岭西路 9 号', providedAt: T1 })
    expect(() => registerDispatch(docket, 'B-MIX', ['HT-101/R1', 'HT-102/R1'], T1, {
      'HT-101/R1': 'PROC-BL', 'HT-102/R1': 'RECV-BL',
    })).toThrow('分开交接')
    expect(docket.dispatches).toHaveLength(0)
  })

  it('核准后交接包带有收件单位账号，读者按账号核对', () => {
    const docket = procAndRecv()
    registerDispatch(docket, 'B-PROC2', ['HT-101/R1'], T1, { 'HT-101/R1': 'PROC-BL' })
    expect(() => registerDispatch(docket, 'B-PROC3', ['HT-101/R1'], T1, { 'HT-101/R1': 'RECV-BL' }))
      .toThrow('其他收件单位')
    registerDispatch(docket, 'B-PROC4', ['HT-101/R1'], T1)
    const file = buildDispatchFile(docket, 'B-PROC2')
    expect(file.unitCode).toBe('PROC-BL')
    expect(() => assertCopyForUnit(file.copies[0], 'RECV-BL')).toThrow('另一收件单位')
  })

  it('收件单位不允许的格式不会随包发出', () => {
    const docket = procAndRecv()
    docket.units[1].formats = ['正文']
    provideUnitEvidence(docket, 'RECV-BL', { number: 'E-NEW', address: '北岭西路 9 号', providedAt: T1 })
    expect(() => attributeDelivery(docket, 'HT-102/R1', 'RECV-BL', T1)).toThrow('格式')
  })

  it('逐件过滤只交给本单位且对方可阅的正文', async () => {
    const docket = procAndRecv()
    docket.units[1].formats = ['正文', '重点']
    provideUnitEvidence(docket, 'RECV-BL', { number: 'E-NEW', address: '北岭西路 9 号', providedAt: T1 })
    attributeDelivery(docket, 'HT-102/R1', 'RECV-BL', T1)
    const copy = docket.deliveries.find(item => item.copy.reference === 'HT-102/R1')!.copy
    const ids = copy.sections.map(section => section.id)
    expect(ids).toContain('accept-address')
    expect(ids).not.toContain('internal')
    expect(ids).not.toContain('purchase-note')

    const proc = procAndRecv()
    proc.units[0].evidence = { number: 'E-PROC', address: '北岭东路 1 号', providedAt: T1 }
    attributeDelivery(proc, 'HT-101/R1', 'PROC-BL', T1)
    const procCopy = proc.deliveries.find(item => item.copy.reference === 'HT-101/R1')!.copy
    expect(procCopy.sections.map(section => section.id)).not.toContain('accept-address')
    expect(procCopy.sections.length).toBeGreaterThan(0)
  })

  it('回执和回传绑定到本单位，同名另一方无法生成', async () => {
    const docket = procAndRecv()
    docket.units[1].formats = ['正文', '重点']
    provideUnitEvidence(docket, 'RECV-BL', { number: 'E-NEW', address: '北岭西路 9 号', providedAt: T1 })
    attributeDelivery(docket, 'HT-102/R1', 'RECV-BL', T1)
    const copy = docket.deliveries.find(item => item.copy.reference === 'HT-102/R1')!.copy
    const receipt = await makeReceipt(copy)
    recordReceipt(docket, receipt)
    expect((await verifyReceipt(JSON.stringify(receipt), copy)).reference).toBe(copy.reference)
    expect(() => assertCopyForUnit(readCopy(JSON.stringify(copy)), 'PROC-BL')).toThrow()
    expect(editableSections(copy, 'PROC-BL')).toHaveLength(0)
    expect(editableSections(copy, 'RECV-BL').length).toBeGreaterThan(0)
  })
})

describe('旧批收件归属复核与拆发', () => {
  function legacyDocket(): Docket {
    const docket = procAndRecv()
    provideUnitEvidence(docket, 'RECV-BL', { number: 'E-NEW', address: '北岭西路 9 号', providedAt: T1 })
    // 模拟旧版混装批：没有 unitCode，两件都在同一批。
    docket.dispatches.push({ id: 'B-OLD', recipient: '北岭设备合作方', references: ['HT-101/R1', 'HT-102/R1'], createdAt: T1 })
    return docket
  }

  it('旧批不能再下载成混装包', () => {
    const docket = legacyDocket()
    expect(() => buildDispatchFile(docket, 'B-OLD')).toThrow('尚未按实际收件单位核准')
  })

  it('采购点先示证即可从原批拆出采购说明，验收计划留待补证', () => {
    const docket = procAndRecv()
    docket.units[0].evidence = { number: 'E-PROC', address: '北岭东路 1 号', providedAt: T1 }
    docket.dispatches.push({ id: 'B-OLD', recipient: '北岭设备合作方', references: ['HT-101/R1', 'HT-102/R1'], createdAt: T1 })
    const split = splitDispatch(docket, 'B-OLD', 'PROC-BL', ['HT-101/R1'], 'B-PROC-1', T1)
    expect(split.unitCode).toBe('PROC-BL')
    const file = buildDispatchFile(docket, 'B-PROC-1')
    expect(file.copies).toHaveLength(1)
    expect(file.copies[0].reference).toBe('HT-101/R1')
    expect(() => buildDispatchFile(docket, 'B-OLD')).toThrow()
    expect(docket.deliveries.find(item => item.copy.reference === 'HT-102/R1')!.unitCode).toBeUndefined()
    expect(docket.dispatches.find(item => item.id === 'B-OLD')!.state).toBe('待复核')
  })

  it('验收点未补证时不能从原批拆出', () => {
    const docket = procAndRecv()
    docket.dispatches.push({ id: 'B-OLD', recipient: '北岭设备合作方', references: ['HT-102/R1'], createdAt: T1 })
    expect(() => splitDispatch(docket, 'B-OLD', 'RECV-BL', ['HT-102/R1'], 'B-RECV-1', T1)).toThrow('尚未补齐')
  })

  it('补齐双方许可后可发仅含获准日期的摘段', () => {
    const docket = procAndRecv()
    provideUnitEvidence(docket, 'RECV-BL', { number: 'E-NEW', address: '北岭西路 9 号', providedAt: T1 })
    attributeDelivery(docket, 'HT-101/R1', 'PROC-BL', T1)
    attributeDelivery(docket, 'HT-102/R1', 'RECV-BL', T1)
    expect(() => issueExcerpt(docket, 'HT-102/R1', 'PROC-BL', ['plan-date'], 'date', T2)).toThrow('许可')
    grantAuthorization(docket, 'RECV-BL', 'HT-102/R1', ['plan-date'], T2)
    expect(() => issueExcerpt(docket, 'HT-102/R1', 'PROC-BL', ['plan-date'], 'date', T2)).toThrow('许可')
    grantAuthorization(docket, 'PROC-BL', 'HT-102/R1', ['plan-date'], T2)
    const reference = issueExcerpt(docket, 'HT-102/R1', 'PROC-BL', ['plan-date'], 'date', T2)
    const delivery = docket.deliveries.find(item => item.copy.reference === reference)!
    expect(delivery.copy.sections.map(section => section.id)).toEqual(['plan-date'])
    expect(delivery.copy.sections[0].text).toContain('2026-12-18')
    expect(delivery.copy.excerptOf).toBe('HT-102/R1')
    expect(delivery.copy.sections.some(section => section.id === 'accept-address')).toBe(false)
  })

  it('摘段不能用验收点独有的地址', () => {
    const docket = procAndRecv()
    provideUnitEvidence(docket, 'RECV-BL', { number: 'E-NEW', address: '北岭西路 9 号', providedAt: T1 })
    attributeDelivery(docket, 'HT-102/R1', 'RECV-BL', T1)
    grantAuthorization(docket, 'RECV-BL', 'HT-102/R1', '*', T2)
    grantAuthorization(docket, 'PROC-BL', 'HT-102/R1', '*', T2)
    expect(() => issueExcerpt(docket, 'HT-102/R1', 'PROC-BL', ['accept-address'], 'addr', T2)).toThrow('没有标注为可摘段')
  })

  it('没有标注可摘段的正文即使双方许可也不能跨单位摘发', () => {
    const docket = procAndRecv()
    provideUnitEvidence(docket, 'RECV-BL', { number: 'E-NEW', address: '北岭西路 9 号', providedAt: T1 })
    attributeDelivery(docket, 'HT-102/R1', 'RECV-BL', T1)
    grantAuthorization(docket, 'RECV-BL', 'HT-102/R1', '*', T2)
    grantAuthorization(docket, 'PROC-BL', 'HT-102/R1', '*', T2)
    expect(() => issueExcerpt(docket, 'HT-102/R1', 'PROC-BL', ['accept-plan'], 'plan', T2)).toThrow('没有标注为可摘段')
  })

  it('复核后按单位各自更正出包，旧批锁定不能重复打开出混装包', () => {
    const docket = legacyDocket()
    docket.units[0].evidence = { number: 'E-PROC', address: '北岭东路 1 号', providedAt: T1 }
    reviewDispatchAttribution(docket, 'B-OLD', [
      { reference: 'HT-101/R1', unitCode: 'PROC-BL' },
      { reference: 'HT-102/R1', unitCode: 'RECV-BL' },
    ], T2)
    expect(() => reviewDispatchAttribution(docket, 'B-OLD', [
      { reference: 'HT-101/R1', unitCode: 'PROC-BL' },
      { reference: 'HT-102/R1', unitCode: 'RECV-BL' },
    ], T2)).toThrow('已经办理')
    expect(() => buildDispatchFile(docket, 'B-OLD')).toThrow()
    const [proc, recv] = createCorrectedPacks(docket, 'B-OLD', { 'PROC-BL': 'B-PROC-2', 'RECV-BL': 'B-RECV-2' }, T2)
    expect(proc.references).toEqual(['HT-101/R1'])
    expect(recv.references).toEqual(['HT-102/R1'])
    expect(() => assertCopyForUnit(buildDispatchFile(docket, 'B-RECV-2').copies[0], 'PROC-BL')).toThrow()
  })

  it('旧签收历史可从原批单独核回并清除，再用新包真回执登记', async () => {
    const docket = legacyDocket()
    docket.units[0].evidence = { number: 'E-PROC', address: '北岭东路 1 号', providedAt: T1 }
    const old = docket.deliveries.find(item => item.copy.reference === 'HT-101/R1')!
    old.acknowledgedAt = T1
    old.receipt = { reference: 'HT-101/R1', copyDigest: 'legacy', acknowledgedAt: T1 }
    const history = recoverLegacyHistory(docket, 'B-OLD')
    expect(history.find(item => item.reference === 'HT-101/R1')!.receipt!.copyDigest).toBe('legacy')
    old.acknowledgedAt = null
    old.receipt = undefined
    reviewDispatchAttribution(docket, 'B-OLD', [
      { reference: 'HT-101/R1', unitCode: 'PROC-BL' },
      { reference: 'HT-102/R1', unitCode: 'RECV-BL' },
    ], T2)
    createCorrectedPacks(docket, 'B-OLD', { 'PROC-BL': 'B-PROC-3', 'RECV-BL': 'B-RECV-3' }, T2)
    const copy = buildDispatchFile(docket, 'B-PROC-3').copies[0]
    recordReceipt(docket, await makeReceipt(copy))
    expect(old.receipt).toBeDefined()
    expect(old.receipt!.copyDigest).not.toBe('legacy')
    expect(old.acknowledgedAt).toBeTruthy()
  })
})

describe('本地持久化与旧数据兼容', () => {
  it('没有 unitCode 的旧交付件不能作为交付件查验', () => {
    const docket = seedDocket(1)
    const legacy = { ...docket.deliveries[0].copy }
    expect(() => readDispatchFile(JSON.stringify({ batch: 'B-OLD', recipient: '北岭设备合作方', copies: [legacy] })))
      .toThrow('没有标注收件单位')
  })

  it('loadDocket 会补齐新增集合', () => {
    const storage = makeStorage()
    storage.setItem(storageKey, JSON.stringify({ reviews: [], deliveries: [], replies: [], dispatches: [] }))
    const docket = loadDocket(storage)
    expect(docket.units).toEqual([])
    expect(docket.attributions).toEqual([])
    expect(docket.authorizations).toEqual([])
  })

  it('updateDocket 落盘后可以重新读回核准结果', () => {
    const storage = makeStorage()
    updateDocket(storage, data => {
      const seeded = procAndRecv()
      Object.assign(data, seeded)
    })
    const reloaded = loadDocket(storage)
    expect(reloaded.units).toHaveLength(2)
    expect(reloaded.deliveries).toHaveLength(2)
  })
})
