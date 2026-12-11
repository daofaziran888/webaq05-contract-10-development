<template>
  <section class="page circulation">
    <div class="page-head"><h2>合同材料流转</h2></div>
    <section class="desk-panel" aria-labelledby="intake-title">
      <h3 id="intake-title">收件登记</h3>
      <div class="desk-actions">
        <button class="btn" type="button" @click="input = JSON.stringify(samplePacket, null, 2)">填入示例材料</button>
        <label>从文件选择 <input type="file" accept="application/json,.json" @change="chooseFile" /></label>
      </div>
      <label class="desk-field">材料 JSON
        <textarea v-model="input" rows="5" spellcheck="false" />
      </label>
      <button class="btn primary" type="button" @click="receive">登记材料</button>
    </section>

    <p v-if="message" class="desk-feedback" role="status">{{ message }}</p>
    <section class="desk-panel" aria-labelledby="review-title">
      <h3 id="review-title">审阅记录</h3>
      <label v-if="docket.reviews.length" class="desk-field">合同与版本
        <select v-model="reviewKey" @change="reason = ''">
          <option value="">请选择材料</option>
          <option v-for="review in docket.reviews" :key="packetKey(review.packet)" :value="packetKey(review.packet)">
            {{ packetKey(review.packet) }} · {{ review.state }}
          </option>
        </select>
      </label>
      <p v-else>还没有登记的材料。</p>
      <template v-if="current">
        <p>交付对象 {{ current.packet.counterparty }}</p>
        <div class="desk-columns">
          <section aria-label="经办原件">
            <h4>经办原件</h4>
            <ContractSections :sections="current.packet.sections" show-scope />
          </section>
          <section aria-label="交付预览">
            <h4>交付预览</h4>
            <ContractSections v-if="visibleSections.length" :sections="visibleSections" />
            <p v-else>没有可交付正文。</p>
          </section>
        </div>
        <template v-if="current.state === '待审阅'">
          <button class="btn primary" type="button" @click="issueCurrent">签发给交付对象</button>
          <label class="desk-field">退回原因 <input v-model="reason" maxlength="1000" /></label>
          <button class="btn" type="button" @click="returnCurrent">退回材料</button>
        </template>
        <p v-else-if="current.reason">退回原因 {{ current.reason }}</p>
      </template>
    </section>

    <section class="desk-panel" aria-labelledby="unit-title">
      <h3 id="unit-title">收件单位登记与单位证明</h3>
      <p class="desk-hint">
        同名领取点必须用单位账号区分。登记地址与现地址一致时可直接核准；
        地址变更的收件岗位要在本班补交现地址的单位证明后才能核准。
      </p>
      <div class="desk-columns">
        <form @submit.prevent="addUnit">
          <h4>登记收件单位</h4>
          <label class="desk-field">单位账号 <input v-model="unitDraft.code" required maxlength="48" placeholder="如 PROC-BL" /></label>
          <label class="desk-field">单位名称 <input v-model="unitDraft.name" required maxlength="120" /></label>
          <label class="desk-field">点位类型 <input v-model="unitDraft.kind" maxlength="40" placeholder="采购点 / 验收点" /></label>
          <label class="desk-field">登记地址 <input v-model="unitDraft.registeredAddress" required maxlength="200" /></label>
          <label class="desk-field">现登记地址 <input v-model="unitDraft.currentAddress" maxlength="200" placeholder="留空表示与登记地址相同" /></label>
          <fieldset>
            <legend>允许的正文格式</legend>
            <label v-for="format in formats" :key="format">
              <input v-model="unitDraft.formats" type="checkbox" :value="format" /> {{ format }}
            </label>
          </fieldset>
          <button class="btn primary" type="submit">登记单位</button>
        </form>
        <form @submit.prevent="addEvidence">
          <h4>补交单位证明</h4>
          <label class="desk-field">单位
            <select v-model="evidenceDraft.code" required>
              <option value="">请选择单位</option>
              <option v-for="unit in docket.units" :key="unit.code" :value="unit.code">{{ unit.code }} · {{ unit.name }}</option>
            </select>
          </label>
          <label class="desk-field">证明编号 <input v-model="evidenceDraft.number" required maxlength="120" /></label>
          <label class="desk-field">证明载明地址 <input v-model="evidenceDraft.address" required maxlength="200" /></label>
          <button class="btn" type="submit">登记单位证明</button>
          <p class="desk-hint">证明地址必须与单位现登记地址一致，否则不能核准收件归属。</p>
        </form>
      </div>
      <ul class="reply-list">
        <li v-for="unit in docket.units" :key="unit.code">
          <strong>{{ unit.code }}</strong> · {{ unit.name }} · {{ unit.kind }} · 现址 {{ unit.currentAddress }}
          <span>{{ unit.evidence ? `证明 ${unit.evidence.number}` : '未补证明' }}</span>
          <span v-if="!unitVerified(unit)">（未核准）</span>
          <span v-else>（可核准）</span>
          <span>允许格式：{{ unit.formats.join('、') }}</span>
        </li>
      </ul>
    </section>

    <section class="desk-panel" aria-labelledby="delivery-title">
      <h3 id="delivery-title">签发和归档</h3>
      <RouterLink to="/delivery-reader">打开交付件查验页</RouterLink>
      <label v-if="docket.deliveries.length" class="desk-field">签发编号
        <select v-model="deliveryKey">
          <option value="">请选择签发件</option>
          <option v-for="item in docket.deliveries" :key="item.copy.reference" :value="item.copy.reference">
            {{ item.copy.reference }} · {{ item.copy.counterparty }}<template v-if="item.unitCode"> · {{ item.unitCode }}</template>
          </option>
        </select>
      </label>
      <p v-else>还没有签发件。</p>
      <article v-if="delivery" aria-label="交付件">
        <p>{{ delivery.copy.reference }} · {{ delivery.copy.counterparty }}<template v-if="delivery.unitCode"> · 收件单位 {{ delivery.unitCode }}</template></p>
        <ContractSections :sections="delivery.copy.sections" />
        <p v-if="delivery.acknowledgedAt">已登记收件回执<span v-if="delivery.receipt">（文件已核对）</span></p>
        <p v-if="delivery.archivedAt">已归档</p>
        <div class="desk-actions">
          <button class="btn" type="button" @click="downloadCopy(delivery.copy)">下载交付件</button>
          <button class="btn" type="button" :disabled="!!delivery.acknowledgedAt" @click="markReceived">手工登记收件回执</button>
          <label>核对收件回执文件 <input type="file" accept="application/json,.json" :disabled="!!delivery.archivedAt" @change="checkReceiptFile" /></label>
          <button class="btn" type="button" :disabled="!delivery.acknowledgedAt || !!delivery.archivedAt" @click="markArchived">归档交付件</button>
        </div>
        <div class="desk-actions">
          <label class="desk-field">核准给收件单位
            <select v-model="attributionUnit">
              <option value="">请选择收件单位</option>
              <option v-for="unit in docket.units" :key="unit.code" :value="unit.code">{{ unit.code }} · {{ unit.name }}</option>
            </select>
          </label>
          <button class="btn" type="button" :disabled="!!delivery.unitCode" @click="approveAttribution">核准收件归属</button>
        </div>
      </article>
    </section>

    <section class="desk-panel" aria-labelledby="dispatch-title">
      <h3 id="dispatch-title">交接批次</h3>
      <form v-if="docket.deliveries.length" @submit.prevent="createDispatch">
        <label class="desk-field">交接批号 <input v-model="dispatchId" required maxlength="48" /></label>
        <fieldset>
          <legend>选入签发件并核准本次收件单位</legend>
          <div v-for="item in docket.deliveries" :key="item.copy.reference" class="dispatch-row">
            <label><input v-model="dispatchReferences" type="checkbox" :value="item.copy.reference" /> {{ item.copy.reference }} · {{ item.copy.counterparty }}</label>
            <select v-model="dispatchUnits[item.copy.reference]" :disabled="!!item.unitCode">
              <option value="">{{ item.unitCode ? `已核准 ${item.unitCode}` : '选择收件单位' }}</option>
              <option v-for="unit in docket.units" :key="unit.code" :value="unit.code">{{ unit.code }} · {{ unit.name }}</option>
            </select>
          </div>
        </fieldset>
        <button class="btn" type="submit">登记交接批次</button>
      </form>
      <p v-else>签发后可将多份材料整理为一个交接包。</p>
      <ul class="reply-list">
        <li v-for="item in docket.dispatches" :key="item.id">
          {{ item.id }} · {{ item.recipient }}<template v-if="item.unitCode"> · {{ item.unitCode }}</template>
          · {{ item.references.length }} 份
          <span v-if="item.state"> · {{ item.state }}</span>
          <template v-if="item.splitFrom"> · 拆自 {{ item.splitFrom }}</template>
          <template v-if="item.correctedFrom"> · 更正自 {{ item.correctedFrom }}</template>
          <button class="btn" type="button" @click="exportDispatch(item.id)">下载交接包</button>
        </li>
      </ul>
    </section>

    <section class="desk-panel" aria-labelledby="legacy-title">
      <h3 id="legacy-title">原批收件归属复核</h3>
      <p class="desk-hint">
        旧批没有按实际收件单位核准，不能再次出包。先逐件从原批核回真正收件的单位账号；
        凭据未齐的领取点留待补证，另一家可先从原批拆出实际交接件。
      </p>
      <label v-if="legacyDispatches.length" class="desk-field">原交接批
        <select v-model="legacyId">
          <option value="">请选择原批</option>
          <option v-for="item in legacyDispatches" :key="item.id" :value="item.id">{{ item.id }} · {{ item.references.length }} 份</option>
        </select>
      </label>
      <p v-else>没有待复核的旧批。</p>
      <template v-if="legacy">
        <div v-for="reference in legacy.references" :key="reference" class="dispatch-row">
          <span>{{ reference }}</span>
          <select v-model="reviewAssignments[reference]">
            <option value="">选择真正收件的单位</option>
            <option v-for="unit in docket.units" :key="unit.code" :value="unit.code">{{ unit.code }} · {{ unit.name }}</option>
          </select>
        </div>
        <button class="btn primary" type="button" @click="reviewLegacy">逐件核准原批收件归属</button>
        <button class="btn" type="button" @click="recoverHistory">核回原批签收历史</button>
        <ul v-if="history.length" class="reply-list">
          <li v-for="item in history" :key="item.reference">
            {{ item.reference }} · {{ item.unitCode ?? '未核准' }} · {{ item.acknowledgedAt ?? '无签收记录' }}
            <button class="btn small" type="button" @click="clearLegacyHistory(item.reference)">清除旧签收以便新包回执登记</button>
          </li>
        </ul>

        <h4>从原批拆出一家的实际交接件</h4>
        <label class="desk-field">拆给收件单位
          <select v-model="splitUnit">
            <option value="">请选择收件单位</option>
            <option v-for="unit in docket.units" :key="unit.code" :value="unit.code">{{ unit.code }} · {{ unit.name }}</option>
          </select>
        </label>
        <label class="desk-field">新交接批号 <input v-model="splitId" maxlength="48" /></label>
        <div v-for="reference in legacy.references" :key="`split-${reference}`" class="dispatch-row">
          <label><input v-model="splitReferences" type="checkbox" :value="reference" /> {{ reference }}</label>
        </div>
        <button class="btn" type="button" @click="splitOriginal">从原批拆出</button>

        <h4>按收件单位各自出更正包</h4>
        <div v-for="code in legacyUnitCodes" :key="`pack-${code}`" class="dispatch-row">
          <span>{{ code }}</span>
          <input v-model="correctedPacks[code]" maxlength="48" placeholder="新交接批号" />
        </div>
        <button class="btn" type="button" :disabled="!legacy.reviewedAt" @click="makeCorrectedPacks">生成更正包</button>
      </template>
    </section>

    <section class="desk-panel" aria-labelledby="authorization-title">
      <h3 id="authorization-title">收件单位许可与日期摘段</h3>
      <form @submit.prevent="addAuthorization">
        <label class="desk-field">许可单位
          <select v-model="authorizationDraft.unitCode" required>
            <option value="">请选择收件单位</option>
            <option v-for="unit in docket.units" :key="unit.code" :value="unit.code">{{ unit.code }} · {{ unit.name }}</option>
          </select>
        </label>
        <label class="desk-field">针对签发件
          <select v-model="authorizationDraft.reference" required>
            <option value="">请选择签发件</option>
            <option v-for="item in docket.deliveries" :key="item.copy.reference" :value="item.copy.reference">{{ item.copy.reference }}</option>
          </select>
        </label>
        <label class="desk-field">许可段落（填写段落编号，多个用逗号分隔，* 表示全部） <input v-model="authorizationDraft.sectionIds" required placeholder="plan-date" /></label>
        <button class="btn" type="submit">登记单位许可</button>
      </form>
      <form @submit.prevent="makeExcerpt">
        <h4>从真实正文摘出获准日期</h4>
        <label class="desk-field">摘段来源
          <select v-model="excerptDraft.sourceReference" required>
            <option value="">请选择已核准的签发件</option>
            <option v-for="item in attributedDeliveries" :key="item.copy.reference" :value="item.copy.reference">{{ item.copy.reference }} · {{ item.unitCode }}</option>
          </select>
        </label>
        <label class="desk-field">摘段发给
          <select v-model="excerptDraft.unitCode" required>
            <option value="">请选择收件单位</option>
            <option v-for="unit in docket.units" :key="unit.code" :value="unit.code">{{ unit.code }} · {{ unit.name }}</option>
          </select>
        </label>
        <label class="desk-field">摘段段落 <input v-model="excerptDraft.sectionIds" required placeholder="plan-date" /></label>
        <label class="desk-field">摘段编号 <input v-model="excerptDraft.suffix" required maxlength="48" placeholder="date" /></label>
        <button class="btn primary" type="submit">签发摘段</button>
      </form>
    </section>

    <section v-if="delivery" class="desk-panel" aria-labelledby="reply-title">
      <h3 id="reply-title">办理修订回传</h3>
      <label>选择修订回传文件 <input type="file" accept="application/json,.json" @change="readReplyFile" /></label>
      <p v-if="!replies.length">此签发件没有登记回传。</p>
      <ul v-else class="reply-list">
        <li v-for="reply in replies" :key="JSON.stringify(reply.edit)">
          <p>{{ reply.edit.sectionId }} · {{ reply.edit.replacement }}</p>
          <button v-if="reply.nextReference" class="btn" type="button" @click="reviewKey = reply.nextReference || ''">打开后续材料</button>
          <form v-else @submit.prevent="revise(reply.edit, $event)">
            <label>后续版本 <input name="version" required maxlength="48" /></label>
            <button class="btn" type="submit">创建后续材料</button>
          </form>
        </li>
      </ul>
    </section>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { useRoute } from 'vue-router'
import { listRows } from '@/data/local-store'
import ContractSections from '@/components/ContractSections.vue'
import {
  acknowledge, archiveCopy, attributeDelivery, buildDispatchFile, counterpartySections, createCorrectedPacks,
  createRevisedPacket, downloadCopy, downloadJson, formats, grantAuthorization, issueExcerpt, issue, loadDocket,
  packetKey, provideUnitEvidence, readPacket, recordReceipt, recoverLegacyHistory, register, registerDispatch, registerUnit,
  reviewDispatchAttribution, returnForChange, samplePacket, saveReturnedEdit, splitDispatch, unitVerified, updateDocket,
  verifyReceipt, verifyReturnedEdit,
} from '@/domain/material-circulation'
import type { Docket, LegacyAssignment, ReturnedEdit, Unit } from '@/domain/material-circulation'

const docket = ref<Docket>({
  reviews: [], deliveries: [], replies: [], dispatches: [], units: [], attributions: [], authorizations: [],
})
const route = useRoute()
const input = ref('')
const message = ref('')
const reason = ref('')
const reviewKey = ref('')
const deliveryKey = ref('')
const attributionUnit = ref('')
const dispatchId = ref('')
const dispatchReferences = ref<string[]>([])
const dispatchUnits = reactive<Record<string, string>>({})
const legacyId = ref('')
const reviewAssignments = reactive<Record<string, string>>({})
const splitUnit = ref('')
const splitId = ref('')
const splitReferences = ref<string[]>([])
const correctedPacks = reactive<Record<string, string>>({})
const history = ref<ReturnType<typeof recoverLegacyHistory>>([])
const unitDraft = reactive({
  code: '', name: '', kind: '', registeredAddress: '', currentAddress: '', formats: [...formats],
})
const evidenceDraft = reactive({ code: '', number: '', address: '' })
const authorizationDraft = reactive({ unitCode: '', reference: '', sectionIds: '' })
const excerptDraft = reactive({ sourceReference: '', unitCode: '', sectionIds: '', suffix: '' })

const current = computed(() => docket.value.reviews.find(review => packetKey(review.packet) === reviewKey.value))
const visibleSections = computed(() => current.value ? counterpartySections(current.value.packet) : [])
const delivery = computed(() => docket.value.deliveries.find(item => item.copy.reference === deliveryKey.value))
const attributedDeliveries = computed(() => docket.value.deliveries.filter(item => !!item.unitCode))
const legacyDispatches = computed(() => docket.value.dispatches.filter(item => !item.unitCode))
const legacy = computed(() => legacyDispatches.value.find(item => item.id === legacyId.value))
const legacyUnitCodes = computed(() => {
  if (!legacy.value || !legacy.value.reviewedAt) return []
  const codes = legacy.value.references
    .map(reference => docket.value.deliveries.find(item => item.copy.reference === reference)?.unitCode)
    .filter((code): code is string => !!code)
  return [...new Set(codes)]
})
const replies = computed(() => docket.value.replies.filter(item => item.edit.reference === deliveryKey.value))

function refresh() {
  try {
    docket.value = loadDocket(localStorage)
  } catch {
    message.value = '本地材料记录无法读取，请保留原记录以备核查。'
  }
}

function prepareSource() {
  const contract = route.query.contract
  if (typeof contract !== 'string' || !contract) return
  const rows = listRows('clause').filter(row => row['文档编号'] === contract && row.status === '已核准')
  if (!rows.length) {
    message.value = '这份合同没有已核准条款。'
    return
  }
  input.value = JSON.stringify({
    documentId: contract,
    revision: '',
    counterparty: '',
    sections: rows.map(row => ({
      id: `clause-${row.id}`,
      text: String(row['条款正文'] ?? ''),
      format: '正文',
      scope: '仅供经办',
    })),
  }, null, 2)
  message.value = '已载入核准条款。请确认版本、交付对象及每段的阅览范围。'
}

onMounted(() => {
  refresh()
  prepareSource()
  window.addEventListener('storage', refresh)
})
onUnmounted(() => window.removeEventListener('storage', refresh))

async function chooseFile(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (!file) return
  try {
    if (file.size > 256 * 1024) throw new Error('材料超过 256 KiB')
    input.value = await file.text()
    message.value = '文件已载入，确认内容后登记。'
  } catch (error) {
    message.value = error instanceof Error ? error.message : '文件无法读取'
  } finally {
    target.value = ''
  }
}

function change(action: (current: Docket) => void, feedback: string): boolean {
  try {
    docket.value = updateDocket(localStorage, action)
    message.value = feedback
    return true
  } catch (error) {
    message.value = error instanceof Error ? error.message : '材料无法办理'
    return false
  }
}

function receive() {
  let key = ''
  if (change(data => {
    const packet = readPacket(input.value)
    register(data, packet)
    key = packetKey(packet)
  }, '材料已登记。')) {
    reviewKey.value = key
    reason.value = ''
    input.value = ''
  }
}

function issueCurrent() {
  if (change(data => issue(data, reviewKey.value, new Date().toISOString()), '交付件已签发。')) {
    deliveryKey.value = reviewKey.value
  }
}

function returnCurrent() {
  if (change(data => returnForChange(data, reviewKey.value, reason.value), '材料已退回。')) reason.value = ''
}

async function checkReceiptFile(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  const copy = delivery.value?.copy
  if (!copy || !file) return
  try {
    if (file.size > 8192) throw new Error('收件回执文件超过 8 KiB')
    const receipt = await verifyReceipt(await file.text(), copy)
    if (deliveryKey.value !== copy.reference) throw new Error('选中的签发件已改变，请重新选择回执文件')
    change(data => recordReceipt(data, receipt), '收件回执文件已核对。')
  } catch (error) {
    message.value = error instanceof Error ? error.message : '收件回执无法核对'
  } finally {
    target.value = ''
  }
}

async function readReplyFile(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  const copy = delivery.value?.copy
  if (!copy || !file) return
  try {
    if (file.size > 16 * 1024) throw new Error('修订回传文件超过 16 KiB')
    const edit = await verifyReturnedEdit(await file.text(), copy)
    if (deliveryKey.value !== copy.reference) throw new Error('签发件已切换，请重新选择回传文件')
    change(data => saveReturnedEdit(data, edit), '修订回传已登记。')
  } catch (error) {
    message.value = error instanceof Error ? error.message : '修订回传无法办理'
  } finally {
    target.value = ''
  }
}

function revise(edit: ReturnedEdit, event: Event) {
  const form = event.target as HTMLFormElement
  const version = String(new FormData(form).get('version') ?? '')
  let next = ''
  if (change(data => { next = createRevisedPacket(data, edit, version) }, '后续材料已登记，等待审阅。')) {
    reviewKey.value = next
    reason.value = ''
  }
}

function addUnit() {
  if (change(data => {
    registerUnit(data, {
      code: unitDraft.code,
      name: unitDraft.name,
      kind: unitDraft.kind,
      registeredAddress: unitDraft.registeredAddress,
      currentAddress: unitDraft.currentAddress.trim() || undefined,
      formats: unitDraft.formats,
    })
  }, '收件单位已登记。')) {
    unitDraft.code = ''
    unitDraft.name = ''
    unitDraft.kind = ''
    unitDraft.registeredAddress = ''
    unitDraft.currentAddress = ''
  }
}

function addEvidence() {
  if (change(data => provideUnitEvidence(data, evidenceDraft.code, {
    number: evidenceDraft.number,
    address: evidenceDraft.address,
    providedAt: new Date().toISOString(),
  }), '单位证明已登记。')) {
    evidenceDraft.number = ''
    evidenceDraft.address = ''
  }
}

function approveAttribution() {
  if (!delivery.value) return
  const reference = delivery.value.copy.reference
  if (change(data => attributeDelivery(data, reference, attributionUnit.value, new Date().toISOString(), '经办核准'), '收件归属已核准。')) {
    attributionUnit.value = ''
  }
}

function createDispatch() {
  if (change(data => registerDispatch(
    data,
    dispatchId.value,
    dispatchReferences.value,
    new Date().toISOString(),
    { ...dispatchUnits },
  ), '交接批次已登记。')) {
    dispatchId.value = ''
    dispatchReferences.value = []
    for (const key of Object.keys(dispatchUnits)) delete dispatchUnits[key]
  }
}

function exportDispatch(id: string) {
  try {
    downloadJson(buildDispatchFile(loadDocket(localStorage), id), `${id}-dispatch.json`)
  } catch (error) {
    message.value = error instanceof Error ? error.message : '交接包无法下载'
  }
}

function reviewLegacy() {
  if (!legacy.value) return
  const assignments: LegacyAssignment[] = legacy.value.references
    .filter(reference => !!reviewAssignments[reference])
    .map(reference => ({ reference, unitCode: reviewAssignments[reference] }))
  if (change(data => {
    reviewDispatchAttribution(data, legacyId.value, assignments, new Date().toISOString())
  }, '原批收件归属已逐件核准，原混装包已锁定。')) {
    for (const key of Object.keys(reviewAssignments)) delete reviewAssignments[key]
    history.value = []
  }
}

function recoverHistory() {
  try {
    history.value = recoverLegacyHistory(loadDocket(localStorage), legacyId.value)
    message.value = '已从原批单独核回签收历史。'
  } catch (error) {
    message.value = error instanceof Error ? error.message : '签收历史无法核回'
  }
}

function clearLegacyHistory(reference: string) {
  if (change(data => {
    const target = data.deliveries.find(item => item.copy.reference === reference)
    if (!target) throw new Error('签发件不存在')
    target.acknowledgedAt = null
    target.archivedAt = null
    delete target.receipt
  }, '旧签收已清除，可用新包的真回执重新登记。')) {
    history.value = recoverLegacyHistory(loadDocket(localStorage), legacyId.value)
  }
}

function splitOriginal() {
  if (!legacy.value) return
  if (change(data => splitDispatch(
    data,
    legacyId.value,
    splitUnit.value,
    splitReferences.value,
    splitId.value,
    new Date().toISOString(),
  ), '已从原批拆出实际交接件。')) {
    splitReferences.value = []
    splitId.value = ''
  }
}

function makeCorrectedPacks() {
  if (!legacy.value) return
  if (change(data => {
    createCorrectedPacks(data, legacyId.value, { ...correctedPacks }, new Date().toISOString())
  }, '已按收件单位各自生成更正包。')) {
    for (const key of Object.keys(correctedPacks)) delete correctedPacks[key]
  }
}

function addAuthorization() {
  const sectionIds = authorizationDraft.sectionIds.trim() === '*'
    ? '*' as const
    : authorizationDraft.sectionIds.split(',').map(value => value.trim()).filter(Boolean)
  if (change(data => {
    grantAuthorization(data, authorizationDraft.unitCode, authorizationDraft.reference, sectionIds, new Date().toISOString())
  }, '单位许可已登记。')) {
    authorizationDraft.sectionIds = ''
  }
}

function makeExcerpt() {
  const sectionIds = excerptDraft.sectionIds.split(',').map(value => value.trim()).filter(Boolean)
  let reference = ''
  if (change(data => {
    reference = issueExcerpt(
      data,
      excerptDraft.sourceReference,
      excerptDraft.unitCode,
      sectionIds,
      excerptDraft.suffix,
      new Date().toISOString(),
    )
  }, '摘段已签发。')) {
    deliveryKey.value = reference
    excerptDraft.sectionIds = ''
    excerptDraft.suffix = ''
  }
}

function markReceived() {
  change(data => acknowledge(data, deliveryKey.value, new Date().toISOString()), '收件回执已登记。')
}

function markArchived() {
  change(data => archiveCopy(data, deliveryKey.value, new Date().toISOString()), '交付件已归档。')
}
</script>

<style scoped>
.circulation { max-width: 72rem; }
.desk-panel { margin-block: 1rem; padding: 1rem; border: 1px solid #d7dee8; border-radius: .5rem; background: white; }
.desk-panel h3 { margin: 0 0 .8rem; }
.desk-panel h4 { margin-block: .9rem .4rem; }
.desk-actions { display: flex; align-items: center; flex-wrap: wrap; gap: .6rem; }
.desk-field { display: grid; gap: .35rem; margin-block: .75rem; max-width: 44rem; }
.desk-field textarea, .desk-field input, .desk-field select { font: inherit; padding: .5rem; border: 1px solid #aab5c3; border-radius: .3rem; width: 100%; }
.desk-columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr)); gap: 1rem; margin-block: .75rem; }
.desk-columns section { padding: .7rem; background: #f6f8fa; border-radius: .3rem; }
.desk-columns h4 { margin: 0; }
.desk-feedback { padding: .7rem; background: #eef4fc; }
.desk-hint { color: #4b5563; font-size: .9rem; }
.reply-list { padding-inline-start: 1.5rem; }
.dispatch-row { display: flex; align-items: center; flex-wrap: wrap; gap: .6rem; margin-block: .35rem; }
.dispatch-row select, .dispatch-row input:not([type="checkbox"]) { font: inherit; padding: .35rem; border: 1px solid #aab5c3; border-radius: .3rem; }
</style>
