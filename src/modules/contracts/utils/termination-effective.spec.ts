import type { Repository } from 'typeorm'
import type { Payment } from '../../payments/schemas/payment.schema'
import { waiveRentAfter } from './termination-effective'

// Hồi quy: tiền chậm trả nhà đi qua bảng khấu trừ cọc, nên các kỳ đã lên lịch sau ngày hiệu lực vẫn được miễn.
describe('waiveRentAfter', () => {
  it('waives only unpaid periods due after the effective date', async () => {
    const payments = [
      { dueDate: new Date('2030-03-05T00:00:00Z'), status: 'unpaid' },
      { dueDate: new Date('2030-03-01T00:00:00Z'), status: 'unpaid' },
      { dueDate: new Date('2030-02-05T00:00:00Z'), status: 'unpaid' },
    ]
    const repo = {
      find: jest.fn().mockResolvedValue(payments),
      save: jest.fn((payment: unknown) => Promise.resolve(payment)),
    }

    await waiveRentAfter(
      repo as unknown as Repository<Payment>,
      'contract-1',
      new Date('2030-03-01T00:00:00Z')
    )

    expect(repo.find).toHaveBeenCalledWith({
      where: { contractId: 'contract-1', status: 'unpaid' },
    })
    expect(payments.map(payment => payment.status)).toEqual([
      'waived',
      'unpaid',
      'unpaid',
    ])
  })
})
