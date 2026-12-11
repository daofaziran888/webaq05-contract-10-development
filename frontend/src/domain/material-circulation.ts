export const formats = ['正文', '强调', '重点', '删除线'] as const
export const scopes = ['对方可阅', '仅供经办'] as const
const storageKey = 'contract-review-desk:circulation:v1'
const maxIntakeSize = 256 * 1024

export type Format = (typeof formats)[number]
export type Scope = (typeof scopes)[number]
export type Section = {
  id: string
  text: string
  format: Format
  scope: Scope
  /** 只有列出的收件单位账号可以看到这一段；省略表示所有收件单位可阅。 */
  audience?: string[]
  /** 只有列出的收件单位账号可以回传这一段的修订；省略表示所有可阅单位。 */
  verifyBy?: string[]
  /** 明确允许摘段发给其他收件单位；未标记的段落即使双方许可也不得跨单位摘发。 */
  excerptable?: boolean
}
export type Packet = {
  documentId: string
  revision: string
  counterparty: string
  sections: Section[]
}
export type Review = { packet: Packet; state: '待审阅' | '已签发' | '已退回'; reason: string }
export type Copy = {
  reference: string
  documentId: string
  revision: string
  counterparty: string
  sections: Section[]
  issuedAt: string
  /** 收件单位账号。核准交接时写入，同名领取点靠它区分。 */
  unitCode?: string
  /** 摘段所指的原交付件编号。 */
  excerptOf?: string
}
export type Receipt = { reference: string; copyDigest: string; acknowledgedAt: string }
export type Delivery = {
  copy: Copy
  acknowledgedAt: string | null
  archivedAt: string | null
  receipt?: Receipt
  unitCode?: string
  attributedAt?: string
  attributionNote?: string
}
export type ReturnedEdit = { reference: string; copyDigest: string; sectionId: string; replacement: string }
export type ReplyRecord = { edit: ReturnedEdit; nextReference: string | null }
export type Dispatch = {
  id: string
  recipient: string
  references: string[]
  createdAt: string
  /** 整包唯一的收件单位账号；旧批没有这个字段，必须在复核时补核准。 */
  unitCode?: string
  state?: '已确认' | '待复核' | '已复核' | '已拆分' | '已更正'
  splitFrom?: string
  correctedFrom?: string
  reviewedAt?: string
  correctedAt?: string
  lockedAt?: string
}

export type Unit = {
  code: string
  name: string
  kind: string
  registeredAddress: string
  currentAddress: string
  formats: Format[]
  evidence: { number: string; address: string; providedAt: string } | null
}
export type Attribution = {
  reference: string
  unitCode: string
  batchId: string | null
  approvedAt: string
  note: string
}
export type Authorization = {
  unitCode: string
  reference: string
  /** '*' 或具体段落编号。 */
  sectionIds: string[]
  grantedAt: string
}

export type Docket = {
  reviews: Review[]
  deliveries: Delivery[]
  replies: ReplyRecord[]
  dispatches: Dispatch[]
  units: Unit[]
  attributions: Attribution[]
  authorizations: Authorization[]
}

export const samplePacket: Packet = {
  documentId: 'HT-041', revision: 'R1', counterparty: '北岭设备合作方',
  sections: [
    { id: 'delivery', text: '验收件周五 16 时交接', format: '重点', scope: '对方可阅' },
    { id: 'legal-note', text: '经办律师另行确认备用验收人', format: '强调', scope: '仅供经办' },
  ],
}

function text(value: unknown, label: string, maximum: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > maximum) {
    throw new Error(`${label}需要填写，且最多 ${maximum} 个字符`)
  }
  return value.trim()
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label}无效`)
  return value as Record<string, unknown>
}

function editionId(value: unknown, label: string): string {
  const id = text(value, label, 48)
  if (!/^[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)*$/.test(id)) throw new Error(`${label}只能使用字母、数字、点、连字符和下划线`)
  return id
}

function codes(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || !value.length || value.length > 20) throw new Error(`${label}需要列出 1 至 20 个收件单位账号`)
  const result = value.map(item => editionId(item, label))
  if (new Set(result).size !== result.length) throw new Error(`${label}有重复账号`)
  return result
}

function parseDocument(input: string, label: string, maxSize = maxIntakeSize): Record<string, unknown> {
  if (new TextEncoder().encode(input).length > maxSize) throw new Error(`${label}超过 ${maxSize / 1024} KiB`)
  let value: unknown
  try {
    value = JSON.parse(input)
  } catch {
    throw new Error(`${label}需要使用 JSON 格式`)
  }
  return record(value, label)
}

export function readPacket(input: string): Packet {
  return parsePacket(parseDocument(input, '收件材料'))
}

function parseSection(value: unknown, index: number): Section {
  const item = record(value, `第 ${index + 1} 段`)
  const id = editionId(item.id, '段落编号')
  const format = formats.find(candidate => candidate === item.format)
  const scope = scopes.find(candidate => candidate === item.scope)
  if (!format || !scope) throw new Error(`段落 ${id} 的格式或阅览范围无效`)
  const section: Section = { id, format, scope, text: text(item.text, '段落正文', 2000) }
  if (item.audience !== undefined) section.audience = codes(item.audience, `段落 ${id} 的收件范围`)
  if (item.verifyBy !== undefined) section.verifyBy = codes(item.verifyBy, `段落 ${id} 的可回传单位`)
  if (item.excerptable !== undefined) {
    if (typeof item.excerptable !== 'boolean') throw new Error(`段落 ${id} 的摘段标记无效`)
    section.excerptable = item.excerptable
  }
  return section
}

function parsePacket(raw: Record<string, unknown>): Packet {
  if (!Array.isArray(raw.sections) || !raw.sections.length || raw.sections.length > 100) {
    throw new Error('材料需要包含 1 至 100 段内容')
  }
  const known = new Set<string>()
  const sections = raw.sections.map((value: unknown, index: number): Section => {
    const section = parseSection(value, index)
    if (known.has(section.id)) throw new Error(`段落编号重复：${section.id}`)
    known.add(section.id)
    return section
  })
  return {
    documentId: editionId(raw.documentId, '合同编号'),
    revision: editionId(raw.revision, '材料版本'),
    counterparty: text(raw.counterparty, '交付对象', 120),
    sections,
  }
}

export function packetKey(packet: Packet): string {
  return `${packet.documentId}/${packet.revision}`
}

export function counterpartySections(packet: Packet): Section[] {
  return packet.sections.filter(section => section.scope === '对方可阅')
}

export function loadDocket(storage: Storage): Docket {
  const saved = storage.getItem(storageKey)
  if (!saved) return emptyDocket()
  const docket = JSON.parse(saved) as Partial<Docket>
  return {
    reviews: docket.reviews ?? [],
    deliveries: docket.deliveries ?? [],
    replies: docket.replies ?? [],
    dispatches: docket.dispatches ?? [],
    units: docket.units ?? [],
    attributions: docket.attributions ?? [],
    authorizations: docket.authorizations ?? [],
  }
}

function emptyDocket(): Docket {
  return { reviews: [], deliveries: [], replies: [], dispatches: [], units: [], attributions: [], authorizations: [] }
}

export function updateDocket(storage: Storage, change: (current: Docket) => void): Docket {
  const current = loadDocket(storage)
  change(current)
  storage.setItem(storageKey, JSON.stringify(current))
  return current
}

export function register(docket: Docket, packet: Packet) {
  if (docket.reviews.some(review => packetKey(review.packet) === packetKey(packet))) {
    throw new Error('同一合同和版本已经登记，请打开原审阅记录')
  }
  docket.reviews.push({ packet, state: '待审阅', reason: '' })
}

export function issue(docket: Docket, key: string, date: string) {
  const review = pendingReview(docket, key)
  const { documentId, revision, counterparty } = review.packet
  const sections = counterpartySections(review.packet)
  if (!sections.length) throw new Error('材料没有可交付正文，无法签发')
  const copy = { reference: key, documentId, revision, counterparty, sections, issuedAt: date }
  docket.deliveries.push({ copy, acknowledgedAt: null, archivedAt: null })
  review.state = '已签发'
}

export function returnForChange(docket: Docket, key: string, reason: string) {
  const review = pendingReview(docket, key)
  review.reason = text(reason, '退回原因', 1000)
  review.state = '已退回'
}

function pendingReview(docket: Docket, key: string): Review {
  const review = docket.reviews.find(item => packetKey(item.packet) === key)
  if (!review || review.state !== '待审阅') throw new Error('这份材料已办结，请重新打开记录核对')
  return review
}

export function acknowledge(docket: Docket, reference: string, date: string) {
  const delivery = findDelivery(docket, reference)
  if (!delivery.acknowledgedAt) delivery.acknowledgedAt = date
}

export function archiveCopy(docket: Docket, reference: string, date: string) {
  const delivery = findDelivery(docket, reference)
  if (!delivery.acknowledgedAt) throw new Error('请先登记收件回执')
  if (!delivery.archivedAt) delivery.archivedAt = date
}

function findDelivery(docket: Docket, reference: string): Delivery {
  const delivery = docket.deliveries.find(item => item.copy.reference === reference)
  if (!delivery) throw new Error('请先选中要办理的签发件')
  return delivery
}

function timestamp(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
    throw new Error('签发或收件时间无效')
  }
  const date = new Date(value)
  if (!Number.isFinite(date.valueOf()) || date.toISOString() !== value) throw new Error('签发或收件时间无效')
  return value
}

export function readCopy(input: string): Copy {
  const raw = parseDocument(input, '交付件')
  const { documentId, revision, counterparty, sections } = parsePacket(raw)
  const reference = `${documentId}/${revision}`
  if (raw.reference !== reference || sections.some(section => section.scope !== '对方可阅')) {
    throw new Error('该文件无法作为交付件查阅')
  }
  const copy: Copy = { reference, documentId, revision, counterparty, sections, issuedAt: timestamp(raw.issuedAt) }
  if (raw.unitCode !== undefined) copy.unitCode = editionId(raw.unitCode, '收件单位账号')
  if (raw.excerptOf !== undefined) copy.excerptOf = text(raw.excerptOf, '摘段来源', 120)
  return copy
}

export async function makeReceipt(copy: Copy): Promise<Receipt> {
  return { reference: copy.reference, copyDigest: await copyDigest(copy), acknowledgedAt: new Date().toISOString() }
}

export async function verifyReceipt(input: string, copy: Copy): Promise<Receipt> {
  const raw = parseDocument(input, '收件回执')
  const digest = await copyDigest(copy)
  if (raw.reference !== copy.reference || raw.copyDigest !== digest) throw new Error('该回执与选中的签发件不匹配')
  const acknowledgedAt = timestamp(raw.acknowledgedAt)
  if (acknowledgedAt < copy.issuedAt) throw new Error('收件时间早于签发时间')
  return { reference: copy.reference, copyDigest: digest, acknowledgedAt }
}

async function copyDigest(copy: Copy): Promise<string> {
  const stable = readCopy(JSON.stringify(copy))
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(stable)))
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function recordReceipt(docket: Docket, receipt: Receipt) {
  const delivery = findDelivery(docket, receipt.reference)
  if (delivery.archivedAt) throw new Error('该签发件已经归档')
  if (delivery.receipt) {
    if (delivery.receipt.acknowledgedAt !== receipt.acknowledgedAt) throw new Error('该签发件已有收件回执')
    return
  }
  delivery.receipt = receipt
  delivery.acknowledgedAt = receipt.acknowledgedAt
}

function replyFields(copy: Copy, sectionId: unknown, replacement: unknown) {
  const id = editionId(sectionId, '回传段落')
  const section = copy.sections.find(item => item.id === id)
  if (!section) throw new Error('签发件里没有这个段落')
  if (section.verifyBy && !(copy.unitCode && section.verifyBy.includes(copy.unitCode))) {
    throw new Error('该段落不在本收件单位的回传范围')
  }
  return { sectionId: id, replacement: text(replacement, '拟改正文', 2000) }
}

export async function makeReturnedEdit(copy: Copy, sectionId: string, replacement: string): Promise<ReturnedEdit> {
  const fields = replyFields(copy, sectionId, replacement)
  return { reference: copy.reference, copyDigest: await copyDigest(copy), ...fields }
}

export async function verifyReturnedEdit(input: string, copy: Copy): Promise<ReturnedEdit> {
  const raw = parseDocument(input, '修订回传')
  const digest = await copyDigest(copy)
  if (raw.reference !== copy.reference || raw.copyDigest !== digest) throw new Error('修订回传与选中的签发件不匹配')
  return { reference: copy.reference, copyDigest: digest, ...replyFields(copy, raw.sectionId, raw.replacement) }
}

export function saveReturnedEdit(docket: Docket, edit: ReturnedEdit) {
  findDelivery(docket, edit.reference)
  const same = docket.replies.some(({ edit: known }) =>
    known.reference === edit.reference && known.sectionId === edit.sectionId && known.replacement === edit.replacement,
  )
  if (!same) docket.replies.push({ edit, nextReference: null })
}

export function createRevisedPacket(docket: Docket, edit: ReturnedEdit, version: string): string {
  const candidate = docket.replies.find(item => item.edit.reference === edit.reference &&
    item.edit.sectionId === edit.sectionId && item.edit.replacement === edit.replacement)
  if (!candidate) throw new Error('请先登记修订回传')
  if (candidate.nextReference) return candidate.nextReference
  const original = docket.reviews.find(item => packetKey(item.packet) === edit.reference)
  if (!original || original.state !== '已签发') throw new Error('签发原件无法找到')
  const packet: Packet = {
    ...original.packet,
    revision: editionId(version, '后续材料版本'),
    sections: original.packet.sections.map(section => section.id === edit.sectionId && section.scope === '对方可阅'
      ? { ...section, text: edit.replacement }
      : section),
  }
  register(docket, packet)
  const key = packetKey(packet)
  candidate.nextReference = key
  return key
}

// ─── 收件单位与单位证明 ───────────────────────────────────

export function registerUnit(docket: Docket, input: {
  code: string
  name: string
  kind?: string
  registeredAddress: string
  currentAddress?: string
  formats?: Format[]
  evidence?: { number: string; address: string; providedAt: string }
}): Unit {
  const code = editionId(input.code, '收件单位账号')
  if (docket.units.some(unit => unit.code === code)) throw new Error('收件单位账号已经存在')
  const name = text(input.name, '收件单位名称', 120)
  const registeredAddress = text(input.registeredAddress, '登记地址', 200)
  const currentAddress = input.currentAddress === undefined
    ? registeredAddress
    : text(input.currentAddress, '现登记地址', 200)
  const allowed = input.formats?.length ? input.formats : [...formats]
  if (new Set(allowed).size !== allowed.length || allowed.some(format => !formats.includes(format))) {
    throw new Error('允许的格式无效')
  }
  const unit: Unit = {
    code,
    name,
    kind: input.kind?.trim() || '收件点',
    registeredAddress,
    currentAddress,
    formats: allowed,
    evidence: null,
  }
  if (input.evidence) {
    unit.evidence = unitEvidence(input.evidence, currentAddress)
  }
  docket.units.push(unit)
  return unit
}

function unitEvidence(
  input: { number: string; address: string; providedAt: string },
  currentAddress: string,
): Unit['evidence'] {
  const number = text(input.number, '单位证明编号', 120)
  const address = text(input.address, '单位证明地址', 200)
  if (address !== currentAddress) throw new Error('单位证明地址与现登记地址不一致，请补交现地址的证明')
  return { number, address, providedAt: timestamp(input.providedAt) }
}

export function unitVerified(unit: Unit | undefined): boolean {
  return !!unit?.evidence && unit.evidence.address === unit.currentAddress
}

function findUnit(docket: Docket, code: string): Unit {
  const unit = docket.units.find(item => item.code === code)
  if (!unit) throw new Error(`没有登记收件单位账号 ${code}`)
  return unit
}

function requireVerifiedUnit(docket: Docket, code: string): Unit {
  const unit = findUnit(docket, code)
  if (!unitVerified(unit)) throw new Error(`收件单位 ${unit.name} 尚未补齐现地址的单位证明`)
  return unit
}

export function changeUnitAddress(docket: Docket, code: string, address: string) {
  const unit = findUnit(docket, code)
  unit.currentAddress = text(address, '现登记地址', 200)
}

export function provideUnitEvidence(docket: Docket, code: string, evidence: { number: string; address: string; providedAt: string }) {
  const unit = findUnit(docket, code)
  unit.evidence = unitEvidence(evidence, unit.currentAddress)
}

// ─── 收件归属核准 ─────────────────────────────────────────

export function sectionsForUnit(sections: Section[], unit: Unit): Section[] {
  return sections.filter(section =>
    section.scope === '对方可阅' && (!section.audience || section.audience.includes(unit.code)))
}

/** 把交付件逐段按收件单位过滤，并写入单位账号，作为交接和回执的唯一依据。 */
export function stampCopy(copy: Copy, unit: Unit): Copy {
  const sections = sectionsForUnit(copy.sections, unit)
  if (!sections.length) throw new Error('该签发件没有交给这个收件单位的正文')
  const disallowed = sections.find(section => !unit.formats.includes(section.format))
  if (disallowed) {
    throw new Error(`段落 ${disallowed.id} 的格式（${disallowed.format}）不在收件单位允许的格式内`)
  }
  return { ...copy, unitCode: unit.code, sections: sections.map(section => ({ ...section })) }
}

export function attributeDelivery(docket: Docket, reference: string, unitCode: string, date: string, note = ''): Delivery {
  const delivery = findDelivery(docket, reference)
  const unit = requireVerifiedUnit(docket, unitCode)
  if (delivery.copy.counterparty !== unit.name) {
    throw new Error('签发件的交付对象名称与收件单位不一致，请核对原签发件')
  }
  if (delivery.unitCode) {
    if (delivery.unitCode !== unit.code) throw new Error('该签发件已经核准给其他收件单位')
    return delivery
  }
  return attribute(docket, delivery, unit, date, note, null)
}

function attribute(
  docket: Docket,
  delivery: Delivery,
  unit: Unit,
  date: string,
  note: string,
  batchId: string | null,
): Delivery {
  delivery.copy = stampCopy(delivery.copy, unit)
  delivery.unitCode = unit.code
  delivery.attributedAt = date
  delivery.attributionNote = note
  docket.attributions.push({ reference: delivery.copy.reference, unitCode: unit.code, batchId, approvedAt: date, note })
  return delivery
}

// ─── 交接批次 ─────────────────────────────────────────────

export type DispatchFile = { batch: string; recipient: string; unitCode: string; copies: Copy[] }

export function registerDispatch(
  docket: Docket,
  id: string,
  references: string[],
  date: string,
  assignments: Record<string, string> = {},
) {
  id = editionId(id, '交接批号')
  if (!references.length || references.length > 20) throw new Error('请选择 1 至 20 份签发件')
  if (docket.dispatches.some(item => item.id === id)) throw new Error('交接批号已经存在，请打开原批次')
  const unique = [...new Set(references)]
  // 先全部校验再落盘：任何一件核准失败都不留下半批状态。
  const unitCodes = new Set<string>()
  for (const reference of unique) {
    const delivery = findDelivery(docket, reference)
    const assignedTo = delivery.unitCode ?? assignments[reference]
    if (!assignedTo) throw new Error('请为每份签发件核准实际收件单位；不同收件单位的材料必须分开交接')
    if (delivery.unitCode && assignments[reference] && delivery.unitCode !== assignments[reference]) {
      throw new Error('选中的签发件已经核准给其他收件单位，请分开交接')
    }
    const unit = requireVerifiedUnit(docket, assignedTo)
    if (delivery.copy.counterparty !== unit.name) {
      throw new Error('签发件的交付对象名称与收件单位不一致，请核对原签发件')
    }
    stampCopy(delivery.copy, unit)
    unitCodes.add(assignedTo)
  }
  if (unitCodes.size !== 1) throw new Error('请为每份签发件核准实际收件单位；不同收件单位的材料必须分开交接')
  const unitCode = [...unitCodes][0] as string
  const unit = requireVerifiedUnit(docket, unitCode)
  const deliveries = unique.map(reference => findDelivery(docket, reference))
  for (const delivery of deliveries) {
    if (!delivery.unitCode) attribute(docket, delivery, unit, date, `交接批 ${id} 核准`, id)
  }
  const copies = deliveries.map(delivery => delivery.copy)
  const encoded = JSON.stringify({ batch: id, recipient: unit.name, unitCode, copies }, null, 2)
  readDispatchFile(encoded)
  docket.dispatches.push({
    id,
    recipient: unit.name,
    unitCode,
    references: copies.map(copy => copy.reference),
    createdAt: date,
    state: '已确认',
  })
}

/** 旧批次（没有 unitCode）不能再次下载成混装包。 */
export function buildDispatchFile(docket: Docket, id: string): DispatchFile {
  const dispatch = docket.dispatches.find(item => item.id === id)
  if (!dispatch) throw new Error('交接批次不存在')
  if (!dispatch.unitCode) {
    throw new Error('该交接批尚未按实际收件单位核准，不能再次出包；请先办理收件归属复核')
  }
  if (dispatch.lockedAt) {
    throw new Error('该交接批已经进入收件归属复核，不能再次下载原混装包；请使用复核后拆分的新包')
  }
  const copies = dispatch.references.map(reference => {
    const delivery = findDelivery(docket, reference)
    if (!delivery.unitCode || delivery.unitCode !== dispatch.unitCode) {
      throw new Error('交接批内的签发件与批次收件单位不一致，请重新办理收件归属复核')
    }
    return delivery.copy
  })
  return { batch: dispatch.id, recipient: dispatch.recipient, unitCode: dispatch.unitCode, copies }
}

export function downloadDispatch(docket: Docket, id: string) {
  const file = buildDispatchFile(docket, id)
  downloadJson(file, `${id}-dispatch.json`)
}

export function readDispatchFile(input: string): DispatchFile {
  const raw = parseDocument(input, '合同交接包', 2 * 1024 * 1024)
  const batch = editionId(raw.batch, '交接批号')
  const recipient = text(raw.recipient, '交付对象', 120)
  if (raw.unitCode === undefined) {
    throw new Error('该交接包没有标注收件单位，不能直接查阅；请由经办人从原批复核后重新出包')
  }
  const unitCode = editionId(raw.unitCode, '收件单位账号')
  if (!Array.isArray(raw.copies) || !raw.copies.length || raw.copies.length > 20) throw new Error('交接包需要包含 1 至 20 份签发件')
  const copies = raw.copies.map(value => readCopy(JSON.stringify(value)))
  if (new Set(copies.map(copy => copy.reference)).size !== copies.length || copies.some(copy => copy.counterparty !== recipient)) {
    throw new Error('交接包内的签发件重复或交付对象不一致')
  }
  if (copies.some(copy => copy.unitCode !== unitCode)) {
    throw new Error('交接包内的签发件收件单位不一致，不能查阅')
  }
  return { batch, recipient, unitCode, copies }
}

/** 读者侧：同名领取点不能互相打开对方的包，必须核对收件单位账号。 */
export function assertCopyForUnit(copy: Copy, unitCode: string): Copy {
  const code = editionId(unitCode, '收件单位账号')
  if (!copy.unitCode) throw new Error('该交付件尚未核准收件单位，请由经办人从原批复核后重新出包')
  if (copy.unitCode !== code) {
    throw new Error(`该交付件属于另一收件单位（显示名称同为「${copy.counterparty}」），不能查阅`)
  }
  return copy
}

export function editableSections(copy: Copy, unitCode: string): Section[] {
  const code = editionId(unitCode, '收件单位账号')
  if (copy.unitCode !== code) return []
  return copy.sections.filter(section => !section.verifyBy || section.verifyBy.includes(code))
}

// ─── 收件单位许可与摘段 ───────────────────────────────────

export function grantAuthorization(
  docket: Docket,
  unitCode: string,
  reference: string,
  sectionIds: string[] | '*',
  date: string,
): Authorization {
  const unit = findUnit(docket, unitCode)
  const delivery = findDelivery(docket, reference)
  const ids = sectionIds === '*'
    ? ['*']
    : [...new Set(sectionIds.map(id => editionId(id, '许可段落')))]
  if (!ids.length) throw new Error('请至少许可一个段落')
  if (ids[0] !== '*') {
    const missing = ids.find(id => !delivery.copy.sections.some(section => section.id === id))
    if (missing) throw new Error(`签发件 ${reference} 里没有段落 ${missing}`)
  }
  const authorization: Authorization = { unitCode: unit.code, reference, sectionIds: ids, grantedAt: date }
  docket.authorizations.push(authorization)
  return authorization
}

export function authorizationCovers(docket: Docket, unitCode: string, reference: string, sectionIds: string[]): boolean {
  return docket.authorizations.some(authorization =>
    authorization.unitCode === unitCode &&
    authorization.reference === reference &&
    (authorization.sectionIds.includes('*') || sectionIds.every(id => authorization.sectionIds.includes(id))))
}

/**
 * 从一份已核准收件单位的交付件里摘出指定段落，作为新交付件发给另一个收件单位。
 * 必须同时取得原收件单位（内容来源）和收件单位（接收方）的许可。
 */
export function issueExcerpt(
  docket: Docket,
  sourceReference: string,
  unitCode: string,
  sectionIds: string[],
  suffix: string,
  date: string,
): string {
  const source = findDelivery(docket, sourceReference)
  if (!source.unitCode) throw new Error('请先核准原交付件的收件单位，再办理摘段')
  const recipient = requireVerifiedUnit(docket, unitCode)
  const codesToCheck = [...new Set(sectionIds.map(id => editionId(id, '摘段段落')))]
  if (!codesToCheck.length) throw new Error('请至少选择一个摘段段落')
  const sections = codesToCheck.map(id => {
    const section = source.copy.sections.find(item => item.id === id)
    if (!section) throw new Error(`原交付件里没有段落 ${id}`)
    if (section.scope !== '对方可阅') throw new Error(`段落 ${id} 不是可交付正文`)
    if (!section.excerptable) throw new Error(`段落 ${id} 没有标注为可摘段，不能转给其他收件单位`)
    if (section.audience && !section.audience.includes(recipient.code)) {
      throw new Error(`段落 ${id} 不在收件单位可阅范围`)
    }
    if (!recipient.formats.includes(section.format)) {
      throw new Error(`段落 ${id} 的格式不在收件单位允许的格式内`)
    }
    return { ...section }
  })
  const sourceUnit = findUnit(docket, source.unitCode)
  if (!authorizationCovers(docket, sourceUnit.code, sourceReference, codesToCheck)) {
    throw new Error('原收件单位尚未许可摘出这些段落')
  }
  if (!authorizationCovers(docket, recipient.code, sourceReference, codesToCheck)) {
    throw new Error('接收单位尚未许可接收这些段落')
  }
  const revision = `${source.copy.revision}-${editionId(suffix, '摘段编号')}`
  const reference = `${source.copy.documentId}/${revision}`
  if (docket.deliveries.some(delivery => delivery.copy.reference === reference)) throw new Error('摘段编号已经存在')
  const copy: Copy = {
    reference,
    documentId: source.copy.documentId,
    revision,
    counterparty: recipient.name,
    sections,
    issuedAt: date,
    unitCode: recipient.code,
    excerptOf: sourceReference,
  }
  readCopy(JSON.stringify(copy))
  docket.deliveries.push({
    copy,
    acknowledgedAt: null,
    archivedAt: null,
    unitCode: recipient.code,
    attributedAt: date,
    attributionNote: `摘段自 ${sourceReference}`,
  })
  docket.attributions.push({
    reference,
    unitCode: recipient.code,
    batchId: null,
    approvedAt: date,
    note: `摘段自 ${sourceReference}`,
  })
  return reference
}

// ─── 旧批收件归属复核 ─────────────────────────────────────

export type LegacyAssignment = { reference: string; unitCode: string }

/** 从原批逐件核回真正收件的单位账号，并锁定原批，防止重复出混装包。 */
export function reviewDispatchAttribution(
  docket: Docket,
  id: string,
  assignments: LegacyAssignment[],
  date: string,
  note = '',
): Dispatch {
  const dispatch = docket.dispatches.find(item => item.id === id)
  if (!dispatch) throw new Error('交接批次不存在')
  if (dispatch.unitCode) throw new Error('该交接批已按收件单位核准，无需重复复核')
  if (dispatch.reviewedAt) throw new Error('该原批已经办理过收件归属复核，不能重复出包')
  const expected = new Set(dispatch.references)
  const seen = new Set<string>()
  for (const assignment of assignments) {
    if (!expected.has(assignment.reference)) throw new Error(`原批里没有签发件 ${assignment.reference}`)
    if (seen.has(assignment.reference)) throw new Error('同一签发件只能核准一个收件单位')
    seen.add(assignment.reference)
  }
  if (seen.size !== expected.size) throw new Error('请为原批内每份签发件核准收件单位')
  // 先核完所有证明和名称，再统一落盘，避免复核到一半留下半批归属。
  const prepared = assignments.map(assignment => {
    const delivery = findDelivery(docket, assignment.reference)
    const unit = requireVerifiedUnit(docket, assignment.unitCode)
    if (delivery.copy.counterparty !== unit.name) {
      throw new Error('签发件的交付对象名称与收件单位不一致，请核对原签发件')
    }
    if (delivery.unitCode && delivery.unitCode !== unit.code) {
      throw new Error('该签发件已经核准给其他收件单位')
    }
    stampCopy(delivery.copy, unit)
    return { delivery, unit }
  })
  for (const { delivery, unit } of prepared) {
    if (!delivery.unitCode) attribute(docket, delivery, unit, date, note || `原批 ${id} 收件归属复核`, id)
  }
  dispatch.reviewedAt = date
  dispatch.state = '已复核'
  dispatch.lockedAt = dispatch.lockedAt ?? date
  return dispatch
}

/** 原批实际发生过的签收历史：从原批单独核回，用于更正后的对账。 */
export function recoverLegacyHistory(docket: Docket, id: string) {
  const dispatch = docket.dispatches.find(item => item.id === id)
  if (!dispatch) throw new Error('交接批次不存在')
  return dispatch.references.map(reference => {
    const delivery = findDelivery(docket, reference)
    return {
      reference,
      unitCode: delivery.unitCode ?? null,
      acknowledgedAt: delivery.acknowledgedAt,
      archivedAt: delivery.archivedAt,
      receipt: delivery.receipt ?? null,
    }
  })
}

/** 复核后按单位各自重新出包；新包可以用各自真实的回执登记。 */
export function createCorrectedPacks(
  docket: Docket,
  id: string,
  packIds: Record<string, string>,
  date: string,
): Dispatch[] {
  const dispatch = docket.dispatches.find(item => item.id === id)
  if (!dispatch) throw new Error('交接批次不存在')
  if (!dispatch.reviewedAt) throw new Error('请先完成原批的收件归属复核')
  const grouped = new Map<string, string[]>()
  for (const reference of dispatch.references) {
    const delivery = findDelivery(docket, reference)
    if (!delivery.unitCode) throw new Error('原批里还有签发件没有核准收件单位')
    const list = grouped.get(delivery.unitCode) ?? []
    list.push(reference)
    grouped.set(delivery.unitCode, list)
  }
  const created: Dispatch[] = []
  // 先把所有新批号、证明和包内容校验完，再一次性落盘。
  const planned = [...grouped].map(([unitCode, references]) => {
    const packId = packIds[unitCode]
    if (!packId) throw new Error(`请为收件单位 ${unitCode} 填写新交接批号`)
    const unit = requireVerifiedUnit(docket, unitCode)
    const idValue = editionId(packId, '更正交接批号')
    if (docket.dispatches.some(item => item.id === idValue)) throw new Error(`交接批号 ${idValue} 已经存在`)
    const copies = references.map(reference => findDelivery(docket, reference).copy)
    readDispatchFile(JSON.stringify({ batch: idValue, recipient: unit.name, unitCode, copies }))
    return { unit, idValue, references, copies }
  })
  if (new Set(planned.map(item => item.idValue)).size !== planned.length) throw new Error('更正交接批号有重复')
  for (const { unit, idValue, references } of planned) {
    const next: Dispatch = {
      id: idValue,
      recipient: unit.name,
      unitCode: unit.code,
      references,
      createdAt: date,
      state: '已更正',
      correctedFrom: id,
    }
    docket.dispatches.push(next)
    created.push(next)
  }
  dispatch.correctedAt = date
  dispatch.lockedAt = dispatch.lockedAt ?? date
  return created
}

/** 从原批先拆出一家的实际交接件；未补齐凭据的另一家继续留在原批待复核。 */
export function splitDispatch(
  docket: Docket,
  originalId: string,
  unitCode: string,
  references: string[],
  newId: string,
  date: string,
): Dispatch {
  const original = docket.dispatches.find(item => item.id === originalId)
  if (!original) throw new Error('原交接批次不存在')
  const selected = [...new Set(references)]
  if (!selected.length || selected.length > 20) throw new Error('请选择 1 至 20 份签发件')
  if (selected.some(reference => !original.references.includes(reference))) {
    throw new Error('只能从原交接批里拆出本批的签发件')
  }
  const unit = requireVerifiedUnit(docket, unitCode)
  const idValue = editionId(newId, '拆出交接批号')
  if (docket.dispatches.some(item => item.id === idValue)) throw new Error(`交接批号 ${idValue} 已经存在`)
  const deliveries = selected.map(reference => {
    const delivery = findDelivery(docket, reference)
    if (delivery.copy.counterparty !== unit.name) throw new Error('签发件的交付对象名称与收件单位不一致')
    if (delivery.unitCode && delivery.unitCode !== unit.code) throw new Error('该签发件已经核准给其他收件单位')
    stampCopy(delivery.copy, unit)
    return delivery
  })
  for (const delivery of deliveries) {
    if (!delivery.unitCode) attribute(docket, delivery, unit, date, `从原批 ${originalId} 拆出`, idValue)
  }
  const copies = deliveries.map(delivery => delivery.copy)
  readDispatchFile(JSON.stringify({ batch: idValue, recipient: unit.name, unitCode, copies }))
  const next: Dispatch = {
    id: idValue,
    recipient: unit.name,
    unitCode,
    references: selected,
    createdAt: date,
    state: '已拆分',
    splitFrom: originalId,
  }
  docket.dispatches.push(next)
  original.lockedAt = original.lockedAt ?? date
  if (!original.unitCode) original.state = '待复核'
  return next
}

export function downloadJson(value: Copy | Receipt | ReturnedEdit | DispatchFile, filename: string) {
  const body = JSON.stringify(value, null, 2)
  const url = URL.createObjectURL(new Blob([body], { type: 'application/json' }))
  const anchor = document.createElement('a')
  anchor.download = filename
  anchor.href = url
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadCopy(copy: Copy) {
  downloadJson(copy, `${copy.documentId}-${copy.revision}.json`)
}
