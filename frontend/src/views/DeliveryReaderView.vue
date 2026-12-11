<template>
  <section class="page">
    <div class="page-head"><h2>交付件查验</h2></div>
    <p class="reader-hint">
      同名领取点不能互相打开对方的交付件。请先填写本单位账号，再选择交付件或交接包。
    </p>
    <label class="reader-field">收件单位账号
      <input v-model="unitCode" maxlength="48" placeholder="如 PROC-BL / RECV-BL" />
    </label>
    <label>选择合同交付件 <input type="file" accept="application/json,.json" @change="openCopy" /></label>
    <label class="reader-field">选择合同交接包 <input type="file" accept="application/json,.json" @change="openDispatch" /></label>
    <p v-if="message" role="status">{{ message }}</p>

    <section v-if="bundle.length" aria-label="交接包内的签发件">
      <h3>交接批次 {{ batch }} · 收件单位 {{ bundleUnit }}</h3>
      <ul class="reader-list">
        <li v-for="item in bundle" :key="item.reference">
          <label>
            <input v-model="reference" type="radio" :value="item.reference" @change="selectDispatchCopy" />
            {{ item.reference }} · {{ item.sections.length }} 段
          </label>
          <button class="btn small" type="button" :disabled="busy" @click="signOne(item)">逐件签收</button>
          <span v-if="signed[item.reference]">已生成本件回执</span>
        </li>
      </ul>
    </section>

    <article v-if="copy" aria-label="收到的交付件">
      <h3>{{ copy.reference }}</h3>
      <p>交付对象 {{ copy.counterparty }} · 收件单位 {{ copy.unitCode }}</p>
      <ContractSections :sections="copy.sections" />
      <button class="btn primary" type="button" :disabled="busy" @click="confirm">下载本件收件回执</button>
      <form v-if="editable.length" class="reply-form" @submit.prevent="returnEdit">
        <h4>回传修订</h4>
        <label>拟修改段落
          <select v-model="sectionId" required>
            <option value="">请选择段落</option>
            <option v-for="section in editable" :key="section.id" :value="section.id">{{ section.id }}</option>
          </select>
        </label>
        <label>拟改正文 <textarea v-model="replacement" rows="3" required maxlength="2000" /></label>
        <button class="btn" type="submit" :disabled="busy">下载修订回传</button>
      </form>
      <p v-else>本件没有可回传的段落。</p>
    </article>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import ContractSections from '@/components/ContractSections.vue'
import {
  assertCopyForUnit, downloadJson, editableSections, makeReceipt, makeReturnedEdit, readCopy, readDispatchFile,
} from '@/domain/material-circulation'
import type { Copy } from '@/domain/material-circulation'

const copy = ref<Copy | null>(null)
const message = ref('')
const bundle = ref<Copy[]>([])
const bundleUnit = ref('')
const batch = ref('')
const unitCode = ref('')
const reference = ref('')
const busy = ref(false)
const sectionId = ref('')
const replacement = ref('')
const signed = ref<Record<string, boolean>>({})
let selection = 0

const editable = computed(() => copy.value ? editableSections(copy.value, unitCode.value) : [])

function resetCopy() {
  copy.value = null
  sectionId.value = ''
  replacement.value = ''
}

function resetBundle() {
  bundle.value = []
  bundleUnit.value = ''
  batch.value = ''
  reference.value = ''
  signed.value = {}
}

function selectDispatchCopy() {
  selection++
  resetCopy()
  const selected = bundle.value.find(item => item.reference === reference.value) ?? null
  copy.value = selected
}

async function openDispatch(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (!file) return
  const request = ++selection
  resetCopy()
  resetBundle()
  target.value = ''
  try {
    if (!unitCode.value.trim()) throw new Error('请先填写本单位的收件账号，再打开交接包')
    if (file.size > 2 * 1024 * 1024) throw new Error('交接包超过 2 MiB')
    const received = readDispatchFile(await file.text())
    if (received.unitCode !== unitCode.value.trim()) {
      throw new Error(`该交接包属于收件单位 ${received.unitCode}（显示名称同为「${received.recipient}」），不能由本单位打开`)
    }
    const checked = received.copies.map(item => assertCopyForUnit(item, unitCode.value))
    if (request === selection) {
      bundle.value = checked
      bundleUnit.value = received.unitCode
      batch.value = received.batch
      message.value = `交接批次 ${received.batch}：${checked.length} 份签发件。`
    }
  } catch (error) {
    if (request === selection) message.value = error instanceof Error ? error.message : '交接包无法打开'
  }
}

async function openCopy(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (!file) return
  const request = ++selection
  resetCopy()
  resetBundle()
  target.value = ''
  try {
    if (!unitCode.value.trim()) throw new Error('请先填写本单位的收件账号，再打开交付件')
    if (file.size > 256 * 1024) throw new Error('交付件文件超过 256 KiB')
    const received = assertCopyForUnit(readCopy(await file.text()), unitCode.value)
    if (request === selection) copy.value = received
  } catch (error) {
    if (request === selection) message.value = error instanceof Error ? error.message : '交付件无法读取'
  }
}

async function signOne(item: Copy) {
  if (busy.value) return
  const request = selection
  busy.value = true
  try {
    const checked = assertCopyForUnit(item, unitCode.value)
    const receipt = await makeReceipt(checked)
    if (request === selection) {
      downloadJson(receipt, `${checked.documentId}-${checked.revision}-receipt.json`)
      signed.value = { ...signed.value, [checked.reference]: true }
      message.value = `${checked.reference} 的收件回执已生成。`
    }
  } catch (error) {
    if (request === selection) message.value = error instanceof Error ? error.message : '收件回执无法生成'
  } finally {
    busy.value = false
  }
}

async function confirm() {
  const selected = copy.value
  if (!selected || busy.value) return
  const request = selection
  busy.value = true
  try {
    const checked = assertCopyForUnit(selected, unitCode.value)
    const receipt = await makeReceipt(checked)
    if (request === selection) {
      downloadJson(receipt, `${checked.documentId}-${checked.revision}-receipt.json`)
      message.value = '收件回执已生成。'
    }
  } catch (error) {
    if (request === selection) message.value = error instanceof Error ? error.message : '收件回执无法生成'
  } finally {
    busy.value = false
  }
}

async function returnEdit() {
  const selected = copy.value
  if (!selected || busy.value) return
  const request = selection
  busy.value = true
  try {
    const checked = assertCopyForUnit(selected, unitCode.value)
    const edit = await makeReturnedEdit(checked, sectionId.value, replacement.value)
    if (request === selection) {
      downloadJson(edit, `${checked.documentId}-${checked.revision}-edit.json`)
      message.value = '修订回传已生成。'
    }
  } catch (error) {
    if (request === selection) message.value = error instanceof Error ? error.message : '修订回传无法生成'
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.reader-hint { color: #4b5563; }
.reader-field { display: block; margin-block: .65rem; }
.reader-list { padding-inline-start: 1.2rem; }
.reader-list li { display: flex; align-items: center; flex-wrap: wrap; gap: .6rem; margin-block: .35rem; }
.reply-form { margin-block: 1rem; }
.reply-form label { display: grid; gap: .35rem; max-width: 40rem; margin-block: .65rem; }
.reply-form textarea, .reply-form select { font: inherit; padding: .4rem; }
</style>
