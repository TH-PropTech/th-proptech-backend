import { createHash } from 'node:crypto'
import { loadMeterPhotos } from './meter-photos-pdf.util'

// 1x1 PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)
const WEBP = Buffer.from('RIFF\x00\x00\x00\x00WEBPVP8 ', 'binary')
const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex')

const BASE = 'https://cdn.example.com/'
const objects: Record<string, Buffer> = { 'e1.png': PNG, 'w1.webp': WEBP }
const storage = {
  keyFromPublicUrl: (url: string): string | null =>
    url.startsWith(BASE) ? url.slice(BASE.length) : null,
  getObject: (key: string): Promise<Buffer> => {
    const body = objects[key]
    return body ? Promise.resolve(body) : Promise.reject(new Error('NoSuchKey'))
  },
}

describe('loadMeterPhotos', () => {
  it('returns nothing when the handover has no photos', async () => {
    expect(await loadMeterPhotos(storage, null)).toEqual([])
  })

  it('hashes every photo and only marks JPEG/PNG as drawable', async () => {
    const photos = await loadMeterPhotos(storage, {
      electricity: [`${BASE}e1.png`],
      water: [
        `${BASE}w1.webp`,
        `${BASE}missing.jpg`,
        'https://evil.example/x.jpg',
      ],
    })
    expect(photos.map(p => [p.kind, p.index, p.sha256, !!p.drawable])).toEqual([
      ['electricity', 0, sha(PNG), true],
      ['water', 0, sha(WEBP), false],
      ['water', 1, null, false],
      ['water', 2, null, false],
    ])
  })

  it('keeps photos listed without bytes when storage is not configured', async () => {
    const photos = await loadMeterPhotos(undefined, {
      electricity: [`${BASE}e1.png`],
      water: [],
    })
    expect(photos).toEqual([
      {
        kind: 'electricity',
        index: 0,
        url: `${BASE}e1.png`,
        sha256: null,
        drawable: null,
      },
    ])
  })
})
