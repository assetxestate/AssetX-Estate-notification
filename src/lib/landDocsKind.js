// ประเภทดีลของแฟ้มเอกสารที่ดิน: ขายฝาก หรือ จำนอง (เจ้าของขอเพิ่มชุดจำนอง 28 ธ.ค. 2569)
// แฟ้มเก่าที่ไม่มีค่า kind = ขายฝาก · ทุกที่ที่ต้องรู้ประเภท (หน้าเว็บ เซิร์ฟเวอร์ ร่างในเครื่อง) ใช้ตัวนี้ตัวเดียว
// ไม่ import ตัวพิมพ์ (เซิร์ฟเวอร์ใช้ไฟล์นี้ด้วย)
import { caseLabel, emptyKhaifakCase, normalizeKhaifakCase, validateKhaifak } from './landDocs.js'
import { emptyMortgageCase, mortgageCaseLabel, normalizeMortgageCase, validateMortgage } from './landDocsMortgage.js'

export const DEAL_KINDS = Object.freeze({ khaifak: 'ขายฝาก', mortgage: 'จำนอง' })

export const caseKind = (raw) => (raw && typeof raw === 'object' && raw.kind === 'mortgage' ? 'mortgage' : 'khaifak')
export const isMortgageCase = (raw) => caseKind(raw) === 'mortgage'

export const emptyLandDocCase = (kind) => (kind === 'mortgage' ? emptyMortgageCase() : emptyKhaifakCase())
export const normalizeLandDocCase = (raw) => (isMortgageCase(raw) ? normalizeMortgageCase(raw) : normalizeKhaifakCase(raw))
export const validateLandDocCase = (c, options) => (isMortgageCase(c) ? validateMortgage(c, options) : validateKhaifak(c, options))
export const landDocCaseLabel = (c) => (isMortgageCase(c) ? mortgageCaseLabel(c) : caseLabel(c))
