import type { Contract } from '../schemas/contract.schema'
import { ContractDocumentProjector } from './contract-document.projector'
import { renderContractPdf } from '../utils/contract-pdf.renderer'
import type { ContractTemplate } from '../schemas/contract-template.schema'

/** Dữ liệu giả để admin xem mẫu hợp đồng đang dùng ra PDF trông thế nào; không ghi vào DB. */
function buildSampleContract(
  template: Pick<ContractTemplate, 'templateKey' | 'version'>
): Contract {
  return {
    contractCode: `MAU-${template.templateKey}-v${template.version}`,
    landlordName: 'Nguyễn Văn Chủ',
    landlordPhone: '0901 234 567',
    landlordCccd: '079 000 000 001',
    landlordBirthDate: '01/01/1980',
    landlordIdIssued: 'Cục Cảnh sát QLHC về TTXH, 01/01/2021',
    landlordAddress: '12 Nguyễn Huệ, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh',
    tenantName: 'Trần Thị Khách',
    tenantPhone: '0912 345 678',
    tenantCccd: '079 000 000 002',
    tenantBirthDate: '02/02/1995',
    tenantIdIssued: 'Cục Cảnh sát QLHC về TTXH, 02/02/2022',
    tenantAddress: '45 Lê Lợi, Phường Phú Hội, Thành phố Huế',
    propertyTitle: 'Căn hộ Sunrise 12A',
    propertyAddress: '213 Lê Lợi, Phường Phú Hội, Thành phố Huế',
    propertyArea: 68,
    propertyFurniture: 'Theo biên bản bàn giao',
    propertyOwnershipCertificate: 'GCN số CS 000000',
    propertyValue: 12500000,
    monthlyRent: 12500000,
    deposit: 25000000,
    paymentDay: 5,
    latePenaltyRate: 10,
    terminationNoticeDays: 30,
    durationMonths: 12,
    startDate: new Date('2026-11-18'),
    endDate: new Date('2027-11-18'),
    contentRevision: 1,
    contentLockedHash: null,
    contentLockedAt: null,
  } as unknown as Contract
}

export async function renderTemplateSamplePdf(
  template: ContractTemplate
): Promise<Buffer> {
  const contract = buildSampleContract(template)
  const document = ContractDocumentProjector.projectDocument(contract, template)
  return renderContractPdf(contract, document)
}
