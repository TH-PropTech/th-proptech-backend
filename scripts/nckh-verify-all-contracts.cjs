/**
 * Thực nghiệm bài báo (Mục IV-F): chạy `ContractsService.verifyIntegrity` cho MỌI hợp đồng
 * `active`/`completed` và ghi kết quả từng lớp ra JSON. CHỈ ĐỌC.
 *
 *   # trong thư mục backend/ (ConfigModule đọc .env của thư mục hiện tại)
 *   pnpm build
 *   node scripts/nckh-verify-all-contracts.cjs --label after [--out ../docs/nckh/data] [--limit 50]
 *
 * - `--label before|after`: tên tệp `verify-<YYYYMMDD>-<label>.json`. Đo "before" bằng cách
 *   checkout nhánh `main`, `pnpm build`, chạy script; "after" làm lại trên nhánh đã sửa. Script
 *   dùng code đã build trong `dist/` nên kết quả phản ánh đúng phiên bản đang checkout.
 * - `--out`: thư mục ghi kết quả (mặc định `../docs/nckh/data`, tức repo gốc khi backend là submodule).
 * - Đọc `.env` như backend (ConfigModule): DATABASE_URL, FABRIC_*, SMARTCA_TRUSTED_CA_PEM_PATH...
 *
 * AN TOÀN KHI CHẠY TRÊN DB DÙNG CHUNG (staging):
 * - Không gọi `app.init()`: module được dựng bằng `Test.createTestingModule(...).compile()`, nên
 *   KHÔNG chạy `onModuleInit`/`onApplicationBootstrap` → không khởi động LedgerOutboxWorker, job
 *   scheduler, seed template/policy, gateway realtime. Chỉ `FabricService.onModuleInit()` được gọi
 *   tay (khi FABRIC_ENABLED=true) để kết nối gateway và gọi `verifyContract` (evaluate, không submit).
 * - Ép `DATABASE_SYNCHRONIZE=false` để TypeORM không tạo/sửa chỉ mục.
 * - `verifyIntegrity` chỉ đọc MongoDB/GridFS/Fabric. Không sửa dữ liệu nào.
 * Vẫn nên chạy ngoài giờ QA vì có tải đọc GridFS (tải PDF artifact + PDF đã ký mỗi hợp đồng).
 */
const fs = require('fs')
const path = require('path')

// ConfigModule không ghi đè biến đã có → giá trị này thắng .env.
process.env.DATABASE_SYNCHRONIZE = 'false'
require('reflect-metadata')

const args = process.argv.slice(2)
const flag = name => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const LABEL = flag('--label') ?? 'after'
const OUT_DIR = path.resolve(
  process.cwd(),
  flag('--out') ?? path.join(__dirname, '..', '..', 'docs', 'nckh', 'data')
)
const LIMIT = flag('--limit') ? Number(flag('--limit')) : undefined
const DIST = path.resolve(__dirname, '..', 'dist')

function load(relative) {
  const file = path.join(DIST, relative)
  if (!fs.existsSync(`${file}.js`)) {
    throw new Error(`Thiếu ${file}.js — chạy \`pnpm build\` trước.`)
  }
  return require(file)
}

function summarize(contract, result) {
  const pades = Array.isArray(result.padesSignatures)
    ? result.padesSignatures
    : null
  return {
    contractId: contract._id.toHexString(),
    contractCode: contract.contractCode ?? null,
    status: contract.status,
    hashSchemaVersion: contract.hashSchemaVersion ?? null,
    hasContentLockedHash: Boolean(contract.contentLockedHash),
    verificationStatus: result.verificationStatus,
    isValid: result.isValid,
    layers: result.layers,
    signatureIntegrity: result.signatureIntegrity,
    padesSignatureCount: pades ? pades.length : null,
    padesValidCount: pades ? pades.filter(s => s.valid).length : null,
    padesSignatures: pades,
    amendmentChainIntegrity: result.amendmentChainIntegrity,
  }
}

function tally(rows) {
  const count = {}
  for (const row of rows) {
    count[row.verificationStatus] = (count[row.verificationStatus] ?? 0) + 1
  }
  return count
}

async function main() {
  const { Test } = require('@nestjs/testing')
  const { getRepositoryToken } = require('@nestjs/typeorm')
  const { AppModule } = load('app.module')
  const { Contract } = load('modules/contracts/schemas/contract.schema')
  const { ContractsService } = load(
    'modules/contracts/services/contracts.service'
  )
  const { FabricService } = load('modules/fabric/services/fabric.service')

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile()
  const fabric = moduleRef.get(FabricService, { strict: false })
  try {
    await fabric.onModuleInit()
    const contracts = await moduleRef
      .get(getRepositoryToken(Contract), { strict: false })
      .find({ where: { status: { $in: ['active', 'completed'] } } })
    const service = moduleRef.get(ContractsService, { strict: false })
    const rows = []
    for (const contract of contracts.slice(0, LIMIT)) {
      const id = contract._id.toHexString()
      try {
        rows.push(summarize(contract, await service.verifyIntegrity(id)))
      } catch (error) {
        rows.push({ contractId: id, error: String(error?.message ?? error) })
      }
      process.stdout.write('.')
    }
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '')
    const file = path.join(OUT_DIR, `verify-${stamp}-${LABEL}.json`)
    fs.mkdirSync(OUT_DIR, { recursive: true })
    const summary = { total: rows.length, byStatus: tally(rows) }
    fs.writeFileSync(
      file,
      JSON.stringify(
        { generatedAt: new Date().toISOString(), label: LABEL, summary, rows },
        null,
        2
      )
    )
    console.log(`\n${JSON.stringify(summary)}\n→ ${file}`)
  } finally {
    // close() gọi onModuleDestroy (dừng timer Fabric, đóng gateway + kết nối DB).
    await moduleRef.close()
  }
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
