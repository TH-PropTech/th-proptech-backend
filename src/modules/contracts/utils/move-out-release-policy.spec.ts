import { releasesOnMoveOutRecorded } from './move-out-release-policy'

const ref = {
  key: 'VN_INDIVIDUAL_RESIDENTIAL_LEASE',
  version: 7,
  contentHash: 'hash',
}

describe('releasesOnMoveOutRecorded', () => {
  it('keeps the old rule when the contract has no template reference', () => {
    expect(releasesOnMoveOutRecorded({})).toBe(false)
    expect(releasesOnMoveOutRecorded({ contractTemplateRef: null })).toBe(false)
  })

  it('keeps the old rule for a template without the flag, whatever its version', () => {
    expect(
      releasesOnMoveOutRecorded({
        contractTemplateRef: { ...ref, version: 99 },
      })
    ).toBe(false)
  })

  it('keeps the old rule when the flag is false', () => {
    expect(
      releasesOnMoveOutRecorded({
        contractTemplateRef: { ...ref, moveOutReleaseOnRecord: false },
      })
    ).toBe(false)
  })

  it('applies the new rule when the template carried the flag', () => {
    expect(
      releasesOnMoveOutRecorded({
        contractTemplateRef: { ...ref, moveOutReleaseOnRecord: true },
      })
    ).toBe(true)
  })
})
