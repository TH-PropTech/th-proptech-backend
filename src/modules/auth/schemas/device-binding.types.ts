import type { ObjectId } from 'typeorm'
import { DeviceStatus } from '../enums/device-status.enum'

/**
 * Chỉ còn kiểu dữ liệu, không còn entity TypeORM — Đã gom vào `User.smartOTP.devices[]` (xem DeviceBindingInfo trong
 * user.schema.ts và migration 007). Không còn đăng ký trong
 * TypeOrmModule.forFeature; giữ file làm kiểu trả về của DeviceBindingService
 * và để migration/rollback tham chiếu collection `device_bindings` cũ.
 */
export class DeviceBinding {
  _id!: ObjectId

  userId!: string

  deviceId!: string

  deviceName!: string

  publicKey!: string // Bảng mã public key (pem format) để kiểm tra chữ ký số từ thiết bị

  status!: DeviceStatus

  createdAt!: Date

  updatedAt!: Date
}
