/**
 * cancel-stale-test-contracts.js
 * Hủy các hợp đồng test bị treo ở bước chờ (ký / cọc) của MỘT chủ nhà, để hết badge cảnh báo ở tab Hồ sơ thuê.
 * Không xóa bản ghi: chuyển status -> 'cancelled' (giống luồng hủy của DepositAgreementsService),
 * lưu trạng thái cũ vào `scriptCleanup.previousStatus` và gỡ giữ chỗ căn hộ (rentalReservation) gắn với hợp đồng.
 *
 * Liệt kê (dry-run, không ghi):
 *   DATABASE_URL=<uri> node scripts/cancel-stale-test-contracts.js --landlord-email=<email>
 * Chọn theo tên căn (regex, không phân biệt hoa thường) hoặc theo id, rồi áp dụng:
 *   ... --landlord-email=<email> --title="test|mẫu|smartca" --apply
 *   ... --landlord-email=<email> --ids=<id1>,<id2> --apply
 *
 * Bỏ qua hợp đồng đã có khoản thanh toán 'paid' (có tiền thật, phải xử lý qua luồng hoàn cọc).
 * Hoàn tác một hợp đồng: db.contracts.updateOne({_id}, [{$set:{status:'$scriptCleanup.previousStatus'}},{$unset:['scriptCleanup','cancelledAt']}])
 * Khuyến nghị: mongodump trước khi --apply. Chạy lại an toàn (idempotent).
 */

'use strict'

const dns = require('dns')
const { MongoClient, ObjectId } = require('mongodb')

// Như src/main.ts: resolver mặc định của Node trên Windows hay từ chối truy vấn SRV (querySrv EREFUSED) của mongodb+srv://
const DNS_SERVERS = (process.env.NODE_DNS_SERVERS || '8.8.8.8,1.1.1.1')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean)
dns.setServers(DNS_SERVERS)
dns.promises.setServers(DNS_SERVERS)

const DATABASE_URL = process.env.DATABASE_URL
const APPLY = process.argv.includes('--apply')
const arg = name =>
  process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3)

const LANDLORD_EMAIL = arg('landlord-email')
const TITLE = arg('title')
const IDS = arg('ids')
  ?.split(',')
  .map(s => s.trim())
  .filter(Boolean)

// Cùng danh sách PRE_ACTIVE_CONTRACT_STATUSES trong deposit-agreements.service.ts
const PRE_ACTIVE = [
  'draft',
  'deposit-pending',
  'deposit-paid',
  'awaiting-signature',
  'fully-signed-pending-deposit',
]

function fail(msg) {
  console.error(msg)
  process.exit(1)
}

if (!DATABASE_URL) fail('Thiếu biến môi trường DATABASE_URL.')
if (!LANDLORD_EMAIL) fail('Thiếu --landlord-email=<email>.')
if (APPLY && !TITLE && !IDS?.length)
  fail('--apply cần --title=<regex> hoặc --ids=<id,...> để chọn hợp đồng.')
if (IDS?.some(id => !ObjectId.isValid(id))) fail('--ids có id không hợp lệ.')

function isSelected(c) {
  if (IDS?.length) return IDS.includes(c._id.toHexString())
  if (TITLE) return new RegExp(TITLE, 'i').test(c.propertyTitle ?? '')
  return false
}

async function main() {
  const client = new MongoClient(DATABASE_URL)
  await client.connect()
  try {
    const db = client.db()
    console.log(APPLY ? '== APPLY ==' : '== DRY-RUN (thêm --apply để ghi) ==')

    const landlord = await db
      .collection('users')
      .findOne(
        { email: LANDLORD_EMAIL.toLowerCase() },
        { projection: { _id: 1 } }
      )
    if (!landlord) fail(`Không tìm thấy user ${LANDLORD_EMAIL}`)
    const landlordId = landlord._id.toHexString()

    const contracts = await db
      .collection('contracts')
      .find({ landlordId, status: { $in: PRE_ACTIVE } })
      .project({
        contractCode: 1,
        propertyId: 1,
        propertyTitle: 1,
        status: 1,
        createdAt: 1,
      })
      .sort({ createdAt: 1 })
      .toArray()
    console.log(`Hợp đồng đang chờ của chủ nhà: ${contracts.length}`)

    let cancelled = 0
    for (const c of contracts) {
      const id = c._id.toHexString()
      const paid = await db
        .collection('payments')
        .countDocuments({ contractId: id, status: 'paid' })
      const selected = isSelected(c)
      const mark = !selected ? '   ' : paid ? 'SKIP' : APPLY ? ' X ' : ' * '
      console.log(
        `${mark} ${id}  ${c.status.padEnd(29)} ${c.contractCode}  "${c.propertyTitle}"` +
          (paid ? `  (đã có ${paid} khoản thanh toán)` : '')
      )
      if (!selected || paid || !APPLY) continue

      const res = await db.collection('contracts').updateOne(
        { _id: c._id, status: c.status },
        {
          $set: {
            status: 'cancelled',
            cancelledAt: new Date(),
            scriptCleanup: {
              script: 'cancel-stale-test-contracts',
              previousStatus: c.status,
              at: new Date(),
            },
          },
        }
      )
      if (res.modifiedCount !== 1) continue
      cancelled++
      if (!ObjectId.isValid(c.propertyId)) continue
      await db
        .collection('apartments')
        .updateOne(
          {
            _id: new ObjectId(c.propertyId),
            'rentalReservation.contractId': id,
          },
          { $set: { rentalReservation: null } }
        )
    }
    if (!TITLE && !IDS?.length)
      console.log('\nChọn hợp đồng bằng --title=<regex> hoặc --ids=<id,...>.')
    else if (APPLY) console.log(`\nĐã hủy ${cancelled} hợp đồng.`)
    else console.log('\n(*) = sẽ hủy khi thêm --apply.')
  } finally {
    await client.close()
  }
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
