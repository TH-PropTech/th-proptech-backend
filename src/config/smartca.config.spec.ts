import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import smartCaConfig, { loadTrustedCaPems } from './smartca.config'

describe('smartCA configuration', () => {
  it('does not expose a network polling interval', () => {
    const config = smartCaConfig()

    expect(config).not.toHaveProperty('pollingIntervalMs')
  })
})

describe('loadTrustedCaPems', () => {
  const pem = (body: string): string =>
    `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----`

  it('reads every certificate from SMARTCA_TRUSTED_CA_PEM_PATH', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'smartca-ca-')), 'ca.pem')
    writeFileSync(file, `${pem('ROOT')}\nnoise\n${pem('SUB')}\n`)

    expect(loadTrustedCaPems({ SMARTCA_TRUSTED_CA_PEM_PATH: file })).toEqual([
      pem('ROOT'),
      pem('SUB'),
    ])
  })

  it('returns no CA (fail closed) when the path is unset or unreadable', () => {
    expect(loadTrustedCaPems({})).toEqual([])
    expect(
      loadTrustedCaPems({ SMARTCA_TRUSTED_CA_PEM_PATH: join(tmpdir(), 'nope') })
    ).toEqual([])
  })
})
