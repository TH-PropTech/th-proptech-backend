import { createHash } from 'node:crypto'
import type {
  BlockTheme,
  PdfDoc,
} from '../../contracts/utils/contract-pdf.blocks'

type MeterPhotoSet = { electricity: string[]; water: string[] }

export type MeterPhotoKind = 'electricity' | 'water'

/** One meter photo prepared for the PDF: the stored URL, its bytes and SHA-256. */
export type LoadedMeterPhoto = {
  readonly kind: MeterPhotoKind
  readonly index: number
  readonly url: string
  /** Null when the object could not be read from storage. */
  readonly sha256: string | null
  /** Image bytes pdfkit can draw (JPEG/PNG); null for other formats or read failures. */
  readonly drawable: Buffer | null
}

type PhotoReader = {
  keyFromPublicUrl(url: string): string | null
  getObject(key: string): Promise<Buffer>
}

const KIND_LABEL: Record<MeterPhotoKind, string> = {
  electricity: 'Điện',
  water: 'Nước',
}

const isJpeg = (b: Buffer): boolean =>
  b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
const isPng = (b: Buffer): boolean =>
  b.length > 8 &&
  b
    .subarray(0, 8)
    .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))

/**
 * Reads every meter photo of a handover from our own storage so the PDF can
 * embed it. A photo that cannot be read or drawn is kept with a null field, so
 * the PDF still lists it instead of silently dropping evidence.
 */
export async function loadMeterPhotos(
  storage: PhotoReader | undefined,
  photos: MeterPhotoSet | null | undefined
): Promise<LoadedMeterPhoto[]> {
  if (!photos) return []
  const entries = (['electricity', 'water'] as const).flatMap(kind =>
    (photos[kind] ?? []).map((url, index) => ({ kind, index, url }))
  )
  return Promise.all(
    entries.map(async entry => {
      const key = storage?.keyFromPublicUrl(entry.url) ?? null
      if (!storage || !key) return { ...entry, sha256: null, drawable: null }
      try {
        const bytes = await storage.getObject(key)
        return {
          ...entry,
          sha256: createHash('sha256').update(bytes).digest('hex'),
          drawable: isJpeg(bytes) || isPng(bytes) ? bytes : null,
        }
      } catch {
        return { ...entry, sha256: null, drawable: null }
      }
    })
  )
}

const COLUMNS = 3
const GAP = 12
const IMAGE_HEIGHT = 120
const CAPTION_HEIGHT = 30

/**
 * Draws the "Ảnh công tơ" section: thumbnails in a 3-column grid, each with its
 * label and SHA-256 so the printed record can be matched to the stored file.
 */
export function drawMeterPhotos(
  pdf: PdfDoc,
  theme: BlockTheme,
  photos: readonly LoadedMeterPhoto[]
): void {
  if (!photos.length) return
  const cellWidth = (theme.width - GAP * (COLUMNS - 1)) / COLUMNS
  const rowHeight = IMAGE_HEIGHT + CAPTION_HEIGHT
  const pageBottom = (): number => pdf.page.height - theme.bottom

  if (pdf.y + 20 + rowHeight > pageBottom()) pdf.addPage()
  pdf
    .font(theme.bold)
    .fontSize(theme.bodySize)
    .fillColor('#000000')
    .text('Ảnh công tơ khi bàn giao', theme.left, pdf.y, { width: theme.width })
  pdf.moveDown(0.3)

  let rowTop = pdf.y
  photos.forEach((photo, i) => {
    const column = i % COLUMNS
    if (column === 0 && i > 0) rowTop += rowHeight + GAP / 2
    if (column === 0 && rowTop + rowHeight > pageBottom()) {
      pdf.addPage()
      rowTop = pdf.y
    }
    const x = theme.left + column * (cellWidth + GAP)

    pdf
      .lineWidth(0.5)
      .strokeColor(theme.line)
      .rect(x, rowTop, cellWidth, IMAGE_HEIGHT)
      .stroke()
    if (photo.drawable) {
      pdf.image(photo.drawable, x + 2, rowTop + 2, {
        fit: [cellWidth - 4, IMAGE_HEIGHT - 4],
        align: 'center',
        valign: 'center',
      })
    } else {
      pdf
        .font(theme.italic)
        .fontSize(theme.bodySize - 2)
        .fillColor('#777777')
        .text(
          photo.sha256
            ? 'Định dạng ảnh không hiển thị được trong PDF, xem bản gốc theo đường dẫn lưu trên hệ thống.'
            : 'Không tải được ảnh từ kho lưu trữ khi tạo PDF.',
          x + 6,
          rowTop + IMAGE_HEIGHT / 2 - 14,
          { width: cellWidth - 12, align: 'center' }
        )
    }

    pdf
      .font(theme.bold)
      .fontSize(theme.bodySize - 2)
      .fillColor('#000000')
      .text(
        `${KIND_LABEL[photo.kind]} ${photo.index + 1}`,
        x,
        rowTop + IMAGE_HEIGHT + 3,
        {
          width: cellWidth,
        }
      )
    pdf
      .font(theme.regular)
      .fontSize(theme.bodySize - 4)
      .fillColor('#555555')
      .text(
        photo.sha256 ? `SHA-256: ${photo.sha256}` : 'SHA-256: không xác định',
        x,
        rowTop + IMAGE_HEIGHT + 15,
        { width: cellWidth }
      )
  })

  pdf.fillColor('#000000').strokeColor('#000000')
  pdf.x = theme.left
  pdf.y = rowTop + rowHeight + GAP
}
