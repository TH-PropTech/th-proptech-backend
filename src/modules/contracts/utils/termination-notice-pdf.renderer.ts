import * as path from 'node:path'
import PDFDocument from 'pdfkit'
import type { Contract } from '../schemas/contract.schema'
import type { ContractTerminationRequest } from '../schemas/contract-termination-request.schema'
import { getTerminationGround } from '../legal/termination-grounds'
import {
  drawLabelRows,
  drawSummaryBox,
  type BlockTheme,
} from './contract-pdf.blocks'

export const TERMINATION_NOTICE_PDF_RENDERER_VERSION =
  'th-proptech-termination-pdf-v1'

const MARGIN = 57
const BODY_SIZE = 11
const FONT_REGULAR = 'Body'
const FONT_BOLD = 'Body-Bold'
const FONT_ITALIC = 'Body-Italic'
const MISSING = 'Chưa cập nhật'

function formatDateTime(value?: Date | string | null): string {
  if (!value) return MISSING
  const date = typeof value === 'string' ? new Date(value) : value
  if (Number.isNaN(date.getTime())) return MISSING
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function formatDate(value?: Date | string | null): string {
  if (!value) return MISSING
  const date = typeof value === 'string' ? new Date(value) : value
  if (Number.isNaN(date.getTime())) return MISSING
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date)
}

export function renderTerminationNoticePdf(
  contract: Pick<
    Contract,
    | 'contractCode'
    | 'propertyTitle'
    | 'propertyAddress'
    | 'landlordName'
    | 'tenantName'
  >,
  request: Pick<
    ContractTerminationRequest,
    | 'mode'
    | 'initiatorRole'
    | 'groundCode'
    | 'reason'
    | 'effectiveDate'
    | 'deliveredAt'
    | 'noticeDaysApplied'
    | 'status'
    | 'response'
    | 'idempotencyKey'
    | 'createdAt'
  >
): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const fontDir = path.join(__dirname, '..', 'fonts')
    const isAgreement = request.mode === 'agreement'
    const title = isAgreement
      ? 'BIÊN BẢN THỎA THUẬN CHẤM DỨT HỢP ĐỒNG THUÊ NHÀ Ở'
      : 'THÔNG BÁO ĐƠN PHƯƠNG CHẤM DỨT HỢP ĐỒNG THUÊ NHÀ Ở'

    const pdf = new PDFDocument({
      size: 'A4',
      margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
      bufferPages: true,
      info: {
        Title: `${title} - ${contract.contractCode}`,
        Author: 'TH-PropTech',
        Subject: `Hợp đồng ${contract.contractCode}`,
      },
    })

    const chunks: Buffer[] = []
    pdf.on('data', (chunk: Buffer) => chunks.push(chunk))
    pdf.on('end', () => resolve(Buffer.concat(chunks)))
    pdf.on('error', (err: Error) => reject(err))

    try {
      pdf.registerFont(FONT_REGULAR, path.join(fontDir, 'Tinos-Regular.ttf'))
      pdf.registerFont(FONT_BOLD, path.join(fontDir, 'Tinos-Bold.ttf'))
      pdf.registerFont(FONT_ITALIC, path.join(fontDir, 'Tinos-Italic.ttf'))
    } catch (fontError) {
      reject(
        fontError instanceof Error ? fontError : new Error(String(fontError))
      )
      return
    }

    const pageWidth = pdf.page.width
    const contentWidth = pageWidth - MARGIN * 2
    const theme: BlockTheme = {
      left: MARGIN,
      width: contentWidth,
      bottom: pdf.page.height - MARGIN,
      regular: FONT_REGULAR,
      bold: FONT_BOLD,
      italic: FONT_ITALIC,
      bodySize: BODY_SIZE,
      accent: '#1e3a8a',
      soft: '#f1f5f9',
      line: '#cbd5e1',
    }

    // Header quốc hiệu
    pdf
      .font(FONT_BOLD)
      .fontSize(11)
      .text('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', { align: 'center' })
    pdf
      .font(FONT_BOLD)
      .fontSize(10)
      .text('Độc lập - Tự do - Hạnh phúc', { align: 'center' })
    pdf.moveDown(0.3)
    pdf
      .font(FONT_REGULAR)
      .fontSize(9)
      .fillColor('#64748b')
      .text('---o0o---', { align: 'center' })
      .fillColor('#0f172a')
    pdf.moveDown(1)

    // Tiêu đề
    pdf
      .font(FONT_BOLD)
      .fontSize(14)
      .fillColor(theme.accent)
      .text(title, { align: 'center' })
      .fillColor('#0f172a')
    pdf.moveDown(0.4)

    pdf
      .font(FONT_ITALIC)
      .fontSize(10)
      .fillColor('#475569')
      .text(`(Ban hành theo hệ thống quản lý hợp đồng TH-PropTech)`, {
        align: 'center',
      })
      .fillColor('#0f172a')
    pdf.moveDown(1)

    // Khối tóm tắt
    const groundInfo = getTerminationGround(request.groundCode)
    const initiatorLabel =
      request.initiatorRole === 'tenant' ? 'Khách thuê' : 'Chủ nhà'
    const counterpartyLabel =
      request.initiatorRole === 'tenant' ? 'Chủ nhà' : 'Khách thuê'

    drawSummaryBox(pdf, theme, 'TÓM TẮT THÔNG TIN', [
      {
        label: 'Hợp đồng gốc',
        value: contract.contractCode || MISSING,
      },
      {
        label: 'Căn hộ thuê',
        value: `${contract.propertyTitle || MISSING} — ${contract.propertyAddress || MISSING}`,
      },
      {
        label: 'Bên yêu cầu',
        value: `${initiatorLabel} (${request.initiatorRole === 'tenant' ? contract.tenantName : contract.landlordName || MISSING})`,
      },
      {
        label: 'Bên nhận',
        value: `${counterpartyLabel} (${request.initiatorRole === 'tenant' ? contract.landlordName : contract.tenantName || MISSING})`,
      },
      {
        label: 'Ngày hiệu lực',
        value: formatDate(request.effectiveDate),
      },
    ])

    pdf.moveDown(1)

    // Chi tiết căn cứ và lý do
    pdf.font(FONT_BOLD).fontSize(12).text('1. Căn cứ và lý do chấm dứt')
    pdf.moveDown(0.4)

    drawLabelRows(pdf, theme, [
      {
        label: 'Hình thức',
        value: isAgreement ? 'Thỏa thuận hai bên' : 'Đơn phương có báo trước',
      },
      {
        label: 'Căn cứ pháp lý',
        value: groundInfo
          ? `${groundInfo.citation} — ${groundInfo.description}`
          : request.groundCode,
      },
      {
        label: 'Thời hạn báo trước',
        value: request.noticeDaysApplied
          ? `${request.noticeDaysApplied} ngày`
          : isAgreement
            ? 'Theo thỏa thuận của hai bên'
            : 'Theo quy định pháp luật',
      },
      {
        label: 'Thời điểm gửi',
        value: formatDateTime(request.deliveredAt ?? request.createdAt),
      },
      {
        label: 'Lý do chi tiết',
        value: request.reason || 'Không có ghi chú thêm',
      },
    ])

    pdf.moveDown(1)

    // Phản hồi của bên nhận (nếu có)
    if (request.response) {
      pdf.font(FONT_BOLD).fontSize(12).text('2. Phản hồi của bên nhận')
      pdf.moveDown(0.4)

      const responseKindLabel =
        request.response.kind === 'accepted'
          ? 'Đồng ý thỏa thuận'
          : request.response.kind === 'rejected'
            ? 'Từ chối thỏa thuận'
            : request.response.kind === 'acknowledged'
              ? 'Đã nhận thông báo'
              : 'Phản đối thông báo đơn phương'

      drawLabelRows(pdf, theme, [
        { label: 'Trạng thái phản hồi', value: responseKindLabel },
        {
          label: 'Thời điểm phản hồi',
          value: formatDateTime(request.response.at),
        },
        ...(request.response.note
          ? [{ label: 'Nội dung phản hồi', value: request.response.note }]
          : []),
      ])

      pdf.moveDown(1)
    }

    // Điều khoản cam kết & giá trị pháp lý
    const sectionIndex = request.response ? 3 : 2
    pdf
      .font(FONT_BOLD)
      .fontSize(12)
      .text(`${sectionIndex}. Cam kết và giá trị pháp lý`)
    pdf.moveDown(0.4)

    const legalNotes = [
      '1. Thông báo/Biên bản này được lập dưới dạng thông điệp dữ liệu điện tử trên nền tảng TH-PropTech và có giá trị pháp lý theo quy định của Luật Giao dịch điện tử 2023 và Bộ luật Dân sự 2015.',
      '2. Thời điểm hệ thống gửi thông báo tới tài khoản của bên nhận được ghi nhận là thời điểm nhận thông báo chính thức theo thỏa thuận trong hợp đồng thuê.',
      '3. Toàn vẹn nội dung của văn bản này được bảo đảm bằng mã băm SHA-256 và được lưu vết chống sửa đổi trên sổ cái blockchain.',
      '4. Các bên có trách nhiệm phối hợp thực hiện việc kiểm tra bàn giao lại nhà ở thuê và thanh toán quyết toán các khoản chi phí, tiền đặt cọc theo đúng quy định tại hợp đồng.',
    ]

    for (const note of legalNotes) {
      pdf
        .font(FONT_REGULAR)
        .fontSize(10)
        .text(note, { align: 'justify', lineGap: 2 })
      pdf.moveDown(0.3)
    }

    pdf.moveDown(1.5)

    // Ô ký xác nhận
    const signBoxWidth = (contentWidth - 20) / 2
    const signY = pdf.y

    pdf.font(FONT_BOLD).fontSize(11).text('BÊN KHỞI TẠO', MARGIN, signY, {
      width: signBoxWidth,
      align: 'center',
    })
    pdf
      .font(FONT_ITALIC)
      .fontSize(9)
      .fillColor('#64748b')
      .text('(Đã xác nhận điện tử)', MARGIN, signY + 14, {
        width: signBoxWidth,
        align: 'center',
      })
      .fillColor('#0f172a')

    pdf
      .font(FONT_BOLD)
      .fontSize(11)
      .text('BÊN NHẬN', MARGIN + signBoxWidth + 20, signY, {
        width: signBoxWidth,
        align: 'center',
      })
    pdf
      .font(FONT_ITALIC)
      .fontSize(9)
      .fillColor('#64748b')
      .text(
        request.response
          ? '(Đã xác nhận điện tử)'
          : '(Gửi qua tài khoản hệ thống)',
        MARGIN + signBoxWidth + 20,
        signY + 14,
        {
          width: signBoxWidth,
          align: 'center',
        }
      )
      .fillColor('#0f172a')

    pdf.end()
  })
}
