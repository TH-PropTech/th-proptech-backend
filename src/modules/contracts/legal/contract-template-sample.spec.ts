import { describe, expect, it } from 'vitest'
import { renderTemplateSamplePdf } from './contract-template-sample'
import { buildReviewedLeaseTemplateSeed } from './lease-template.seed'
import type { ContractTemplate } from '../schemas/contract-template.schema'

describe('renderTemplateSamplePdf', () => {
  it('renders the seeded lease template into a PDF with sample data', async () => {
    const seed = buildReviewedLeaseTemplateSeed('PRIVATE_CIVIL_APARTMENT_LEASE')
    const template = {
      ...seed,
      templateKey: 'VN_INDIVIDUAL_RESIDENTIAL_LEASE',
      version: 3,
    } as unknown as ContractTemplate

    const bytes = await renderTemplateSamplePdf(template)

    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
    expect(bytes.length).toBeGreaterThan(5000)
  })
})
