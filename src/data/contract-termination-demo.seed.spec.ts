/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return , @typescript-eslint/require-await */
import { describe, expect, it, vi } from 'vitest'
import {
  CONTRACT_TERMINATION_DEMO_SCENARIOS,
  seedContractTerminationDemoScenarios,
} from './contract-termination-demo.seed'

describe('Contract Termination Demo Seeds (6 Scenarios)', () => {
  it('defines exactly 6 demo scenarios matching proposal requirements', () => {
    expect(CONTRACT_TERMINATION_DEMO_SCENARIOS).toHaveLength(6)

    const [s1, s2, s3, s4, s5, s6] = CONTRACT_TERMINATION_DEMO_SCENARIOS as [
      any,
      any,
      any,
      any,
      any,
      any,
    ]

    // Kịch bản 1: Thỏa thuận
    expect(s1.scenarioNumber).toBe(1)
    expect(s1.terminationRequest?.mode).toBe('agreement')
    expect(s1.terminationRequest?.groundCode).toBe('MUTUAL')
    expect(s1.terminationRequest?.status).toBe('accepted')

    // Kịch bản 2: Khách đơn phương có căn cứ 172.3.a
    expect(s2.scenarioNumber).toBe(2)
    expect(s2.terminationRequest?.mode).toBe('unilateral')
    expect(s2.terminationRequest?.initiatorRole).toBe('tenant')
    expect(s2.terminationRequest?.groundCode).toBe('LNO_172_3_A')
    expect(s2.terminationRequest?.status).toBe('delivered')

    // Kịch bản 3: Khách đơn phương không nêu căn cứ
    expect(s3.scenarioNumber).toBe(3)
    expect(s3.terminationRequest?.groundCode).toBe('NO_STATED_GROUND')
    expect(s3.terminationRequest?.status).toBe('delivered')

    // Kịch bản 4: Chủ nhà đơn phương nợ tiền 3 tháng
    expect(s4.scenarioNumber).toBe(4)
    expect(s4.terminationRequest?.initiatorRole).toBe('landlord')
    expect(s4.terminationRequest?.groundCode).toBe('LNO_172_2_B')
    expect(s4.terminationRequest?.status).toBe('delivered')

    // Kịch bản 5: Phản đối
    expect(s5.scenarioNumber).toBe(5)
    expect(s5.terminationRequest?.response?.kind).toBe('objection')
    expect(s5.terminationRequest?.response?.note).toBeDefined()

    // Kịch bản 6: Khách quan staff
    expect(s6.scenarioNumber).toBe(6)
    expect(s6.contract.status).toBe('terminated')
    expect(s6.contract.terminationReasonCode).toBe('LNO_171_2_C')
  })

  it('seeds data idempotently', async () => {
    const savedContracts: any[] = []
    const savedRequests: any[] = []

    const mockRepos = {
      contractRepo: {
        findOne: vi.fn().mockImplementation(async ({ where }) => {
          return savedContracts.find(
            c => c._id.toHexString() === where._id.toHexString()
          )
        }),
        save: vi.fn().mockImplementation(async item => {
          savedContracts.push(item)
          return item
        }),
      },
      requestRepo: {
        findOne: vi.fn().mockImplementation(async ({ where }) => {
          return savedRequests.find(
            r => r._id.toHexString() === where._id.toHexString()
          )
        }),
        save: vi.fn().mockImplementation(async item => {
          savedRequests.push(item)
          return item
        }),
      },
    }

    const firstRun = await seedContractTerminationDemoScenarios(mockRepos)
    expect(firstRun).toBe(6)
    expect(savedContracts).toHaveLength(6)
    expect(savedRequests).toHaveLength(5) // kịch bản 6 không có termination request của party

    const secondRun = await seedContractTerminationDemoScenarios(mockRepos)
    expect(secondRun).toBe(0)
    expect(savedContracts).toHaveLength(6)
  })
})
