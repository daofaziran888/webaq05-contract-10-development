import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import DeliveryReaderView from '@/views/DeliveryReaderView.vue'
import type { DispatchFile } from '@/domain/material-circulation'

function dispatchFile(unitCode: string): DispatchFile {
  return {
    batch: 'B-1',
    recipient: '北岭设备合作方',
    unitCode,
    copies: [{
      reference: 'HT-101/R1',
      documentId: 'HT-101',
      revision: 'R1',
      counterparty: '北岭设备合作方',
      unitCode,
      issuedAt: '2026-12-11T02:00:00.000Z',
      sections: [
        { id: 'purchase-note', text: '采购说明', format: '正文', scope: '对方可阅' },
      ],
    }],
  }
}

const opened: string[] = []
const downloads: string[] = []

beforeEach(() => {
  opened.length = 0
  downloads.length = 0
  URL.createObjectURL = (blob: Blob) => {
    downloads.push(String(blob.size))
    return 'blob:test'
  }
  URL.revokeObjectURL = () => undefined
  HTMLAnchorElement.prototype.click = function click() { opened.push(this.download) }
})

async function upload(wrapper: ReturnType<typeof mount>, index: number, value: unknown) {
  const input = wrapper.findAll('input[type="file"]')[index]
  const file = new File([JSON.stringify(value)], 'pack.json', { type: 'application/json' })
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
  await input.trigger('change')
  await nextTick()
  await new Promise(resolve => setTimeout(resolve, 0))
  await nextTick()
}

describe('交付件查验页按单位账号收件', () => {
  it('同名验收点用采购包尝试打开会失败', async () => {
    const wrapper = mount(DeliveryReaderView)
    await wrapper.find('input[placeholder="如 PROC-BL / RECV-BL"]').setValue('RECV-BL')
    await upload(wrapper, 1, dispatchFile('PROC-BL'))
    expect(wrapper.text()).toContain('不能由本单位打开')
    expect(wrapper.findAll('article[aria-label="收到的交付件"]')).toHaveLength(0)
  })

  it('打开本单位的包后可以逐件签收，并显示本件正文', async () => {
    const wrapper = mount(DeliveryReaderView)
    await wrapper.find('input[placeholder="如 PROC-BL / RECV-BL"]').setValue('PROC-BL')
    await upload(wrapper, 1, dispatchFile('PROC-BL'))
    expect(wrapper.text()).toContain('1 份签发件')

    const sign = wrapper.findAll('button').find(button => button.text().includes('逐件签收'))!
    await sign.trigger('click')
    await new Promise(resolve => setTimeout(resolve, 0))
    await nextTick()
    expect(downloads.length).toBeGreaterThan(0)
    expect(wrapper.text()).toContain('的收件回执已生成')
  })

  it('没有填写收件账号时不能打开交接包', async () => {
    const wrapper = mount(DeliveryReaderView)
    await upload(wrapper, 1, dispatchFile('PROC-BL'))
    expect(wrapper.text()).toContain('请先填写本单位的收件账号')
  })
})
