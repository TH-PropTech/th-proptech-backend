import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { ObjectId } from 'mongodb'
import { createHash } from 'node:crypto'
import { Contract } from '../schemas/contract.schema'
import { Payment } from '../../payments/schemas/payment.schema'
import {
  ContractTerminationRequest,
  CONTRACT_TERMINATION_OPEN_STATUSES,
  type TerminationMode,
  type TerminationRequestStatus,
} from '../schemas/contract-termination-request.schema'
import {
  getTerminationGroundsForRole,
  isGroundAllowedForRole,
  type TerminationPartyRole,
  type TerminationGroundCode,
} from '../legal/termination-grounds'
import {
  calculateNoticeDaysApplied,
  startOfDayVietnam,
  validateTerminationEffectiveDate,
} from '../utils/termination-dates'
import { renderTerminationNoticePdf } from '../utils/termination-notice-pdf.renderer'
import {
  notifyTerminationEffective,
  waiveRentAfter,
} from '../utils/termination-effective'
import { LedgerOutboxService } from '../../fabric/services/ledger-outbox.service'
import { NotificationsService } from '../../notifications/services/notifications.service'
import { ContractsService } from './contracts.service'
import { isTerminableContract } from '../utils/terminable-contract'
import {
  contractActivationDependency,
  isContractSentToLedger,
} from '../utils/contract-ledger-dependency'

export interface CreateTerminationRequestInput {
  mode: TerminationMode
  groundCode: TerminationGroundCode
  reason: string
  effectiveDate: Date | string
  attachments?: string[]
  idempotencyKey: string
  /** Người gửi ký xác nhận; phải là true */
  confirmSignature?: boolean | null | undefined
}

export interface AcceptTerminationInput {
  signatureHash: string
}

export interface RejectTerminationInput {
  note?: string
}

export interface ObjectionTerminationInput {
  note: string
}

@Injectable()
export class ContractTerminationService {
  private readonly logger = new Logger(ContractTerminationService.name)

  constructor(
    @InjectRepository(Contract)
    private readonly contractRepository: Repository<Contract>,
    @InjectRepository(ContractTerminationRequest)
    private readonly requestRepository: Repository<ContractTerminationRequest>,
    private readonly contractsService: ContractsService,
    @Optional() private readonly ledgerOutboxService?: LedgerOutboxService,
    @Optional() private readonly notificationsService?: NotificationsService,
    @Optional()
    @InjectRepository(Payment)
    private readonly paymentRepository?: Repository<Payment>
  ) {}

  /**
   * Lấy danh mục căn cứ pháp lý theo vai của người gọi (Design D2)
   */
  async getGrounds(
    contractId: string,
    actorId: string,
    isStaff: boolean
  ): Promise<Array<{ code: string; citation: string; description: string }>> {
    void isStaff
    const contract = await this.findContractOrFail(contractId)
    const role = this.resolvePartyRole(contract, actorId)
    if (!role) {
      if (isStaff) {
        return getTerminationGroundsForRole('landlord')
      }
      throw new ForbiddenException('CONTRACT_TERMINATION_ACCESS_DENIED')
    }
    return getTerminationGroundsForRole(role)
  }

  /**
   * Lấy danh sách các yêu cầu chấm dứt của hợp đồng (mới nhất trước)
   */
  async getRequests(
    contractId: string,
    actorId: string,
    isStaff: boolean
  ): Promise<ContractTerminationRequest[]> {
    void isStaff
    const contract = await this.findContractOrFail(contractId)
    this.assertParticipantOrStaff(contract, actorId, isStaff)

    return this.requestRepository.find({
      where: { contractId },
      order: { createdAt: 'DESC' },
    })
  }

  /**
   * Tạo yêu cầu thỏa thuận hoặc thông báo đơn phương chấm dứt hợp đồng
   */
  async create(
    contractId: string,
    input: CreateTerminationRequestInput,
    actorId: string,
    isStaff: boolean
  ): Promise<ContractTerminationRequest> {
    void isStaff
    const contract = await this.findContractOrFail(contractId)

    // Quyền (403) kiểm trước trạng thái (409); staff không tạo thay bên tham gia
    const initiatorRole = this.resolvePartyRole(contract, actorId)
    if (!initiatorRole) {
      throw new ForbiddenException('CONTRACT_TERMINATION_ACCESS_DENIED')
    }
    if (!isTerminableContract(contract)) {
      throw new ConflictException('CONTRACT_TERMINATION_REQUIRES_ACTIVE')
    }

    const counterpartyId =
      initiatorRole === 'tenant' ? contract.landlordId : contract.tenantId
    const normalizedKey = input.idempotencyKey?.trim() ?? ''
    if (!normalizedKey) {
      throw new BadRequestException('IDEMPOTENCY_KEY_REQUIRED')
    }
    if (input.confirmSignature !== true) {
      throw new BadRequestException('TERMINATION_SIGNATURE_REQUIRED')
    }

    // Kiểm tra yêu cầu đang mở (OPEN)
    const existingRequests = await this.requestRepository.find({
      where: { contractId },
    })
    const openRequest = existingRequests.find(r =>
      CONTRACT_TERMINATION_OPEN_STATUSES.has(r.status)
    )
    if (openRequest) {
      if (openRequest.idempotencyKey === normalizedKey) {
        return openRequest
      }
      throw new ConflictException('CONTRACT_TERMINATION_ALREADY_OPEN')
    }

    // Kiểm tra căn cứ theo vai
    if (input.mode === 'agreement') {
      if (input.groundCode !== 'MUTUAL') {
        throw new BadRequestException('TERMINATION_GROUND_NOT_ALLOWED_FOR_ROLE')
      }
    } else if (input.mode === 'unilateral') {
      if (
        !isGroundAllowedForRole(input.groundCode, initiatorRole, 'unilateral')
      ) {
        throw new BadRequestException('TERMINATION_GROUND_NOT_ALLOWED_FOR_ROLE')
      }
    } else {
      throw new BadRequestException('TERMINATION_MODE_INVALID')
    }

    // Kiểm tra ngày hiệu lực
    const now = new Date()
    const dateValidation = validateTerminationEffectiveDate({
      mode: input.mode,
      effectiveDate: input.effectiveDate,
      deliveredAt: now,
      contractNoticeDays: contract.terminationNoticeDays,
      contractEndDate: contract.endDate,
    })

    if (!dateValidation.valid) {
      throw new BadRequestException({
        code: dateValidation.errorCode,
        message: dateValidation.message,
        earliestEffectiveDate: dateValidation.earliestEffectiveDate,
      })
    }

    const effectiveDate = startOfDayVietnam(input.effectiveDate)
    const noticeDaysApplied =
      input.mode === 'unilateral'
        ? calculateNoticeDaysApplied(contract.terminationNoticeDays)
        : null
    const status: TerminationRequestStatus =
      input.mode === 'agreement' ? 'pending-counterparty' : 'delivered'
    const deliveredAt = now

    // D4: Render PDF thông báo / biên bản đề nghị
    const tempRequest: Pick<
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
    > = {
      mode: input.mode,
      initiatorRole,
      groundCode: input.groundCode,
      reason: input.reason?.trim() ?? '',
      effectiveDate,
      deliveredAt,
      noticeDaysApplied,
      status,
      response: null,
      idempotencyKey: normalizedKey,
      createdAt: now,
    }

    const pdfBuffer = await renderTerminationNoticePdf(contract, tempRequest)
    const documentHash = createHash('sha256').update(pdfBuffer).digest('hex')

    const request = this.requestRepository.create({
      contractId,
      mode: input.mode,
      initiatorRole,
      initiatorId: actorId,
      counterpartyId,
      groundCode: input.groundCode,
      reason: input.reason?.trim() ?? '',
      attachments: input.attachments ?? [],
      effectiveDate,
      noticeDaysApplied,
      status,
      deliveredAt,
      response: null,
      idempotencyKey: normalizedKey,
      documentHash,
      initiatorSignature: {
        signerId: actorId,
        role: initiatorRole,
        signedAt: now,
        documentHash,
      },
      agreementDocumentHash: null,
      evidence: null,
    })

    const savedRequest = await this.requestRepository.save(request)

    // Cập nhật hợp đồng để workspace hiển thị nhanh không cần join (D1)
    // Đề nghị thỏa thuận chưa được đồng ý thì ngày chấm dứt chưa chốt: chỉ ghi khi bên kia
    // đồng ý (xem accept). Thông báo đơn phương có hiệu lực vào ngày đã chọn nên ghi ngay.
    contract.terminationRequestId = savedRequest._id.toHexString()
    contract.terminationEffectiveAt =
      input.mode === 'unilateral' ? effectiveDate : null
    await this.contractRepository.save(contract)

    // D4: Enqueue ledger outbox
    await this.enqueueLedgerEvent(
      contract,
      savedRequest,
      input.mode === 'agreement'
        ? 'contract.termination-proposal'
        : 'contract.termination-notice',
      documentHash
    )

    // Gửi thông báo cho bên còn lại
    await this.notifyCounterparty(
      contract,
      counterpartyId,
      input.mode === 'agreement'
        ? 'Đề nghị thỏa thuận chấm dứt hợp đồng'
        : 'Thông báo đơn phương chấm dứt hợp đồng',
      input.mode === 'agreement'
        ? `Bên kia đề nghị thỏa thuận chấm dứt hợp đồng vào ngày ${effectiveDate.toLocaleDateString('vi-VN')}. Vui lòng phản hồi.`
        : `Bên kia đã gửi thông báo đơn phương chấm dứt hợp đồng, có hiệu lực từ ngày ${effectiveDate.toLocaleDateString('vi-VN')}.`
    )

    return savedRequest
  }

  /**
   * Đồng ý thỏa thuận chấm dứt hợp đồng (ký xác nhận)
   */
  async accept(
    contractId: string,
    requestId: string,
    input: AcceptTerminationInput,
    actorId: string
  ): Promise<ContractTerminationRequest> {
    const contract = await this.findContractOrFail(contractId)
    const request = await this.findRequestOrFail(contractId, requestId)

    // Quyền (403) trước; staff không ký thay bên tham gia
    this.assertCounterparty(request, actorId)
    if (request.mode !== 'agreement') {
      throw new BadRequestException('REQUEST_MODE_NOT_AGREEMENT')
    }
    if (request.status !== 'pending-counterparty') {
      throw new ConflictException('TERMINATION_REQUEST_NOT_PENDING')
    }
    if (!isTerminableContract(contract)) {
      throw new ConflictException('CONTRACT_TERMINATION_REQUIRES_ACTIVE')
    }
    if (
      startOfDayVietnam(request.effectiveDate).getTime() <
      startOfDayVietnam(new Date()).getTime()
    ) {
      throw new BadRequestException('TERMINATION_EFFECTIVE_DATE_INVALID')
    }

    if (!input.signatureHash || input.signatureHash !== request.documentHash) {
      throw new BadRequestException('TERMINATION_SIGNATURE_DIGEST_MISMATCH')
    }

    request.status = 'accepted'
    request.response = {
      kind: 'accepted',
      at: new Date(),
      signatureHash: input.signatureHash,
    }

    // Biên bản có thông tin đồng ý: hash riêng, không ghi đè documentHash của đề nghị
    const agreementPdf = await renderTerminationNoticePdf(contract, request)
    request.agreementDocumentHash = createHash('sha256')
      .update(agreementPdf)
      .digest('hex')

    const saved = await this.requestRepository.save(request)

    // Ngày hiệu lực đã chốt: từ đây hợp đồng mới thể hiện ngày chấm dứt
    contract.terminationEffectiveAt = saved.effectiveDate
    await this.contractRepository.save(contract)

    await this.enqueueLedgerEvent(
      contract,
      saved,
      'contract.termination-agreed',
      saved.agreementDocumentHash ?? saved.documentHash
    )

    // Thông báo cho cả hai bên
    const effectiveText = request.effectiveDate.toLocaleDateString('vi-VN')
    await this.notifyCounterparty(
      contract,
      request.initiatorId,
      'Thỏa thuận chấm dứt hợp đồng đã được đồng ý',
      `Bên kia đã ký xác nhận đồng ý thỏa thuận chấm dứt hợp đồng ngày ${effectiveText}.`
    )
    await this.notifyCounterparty(
      contract,
      request.counterpartyId,
      'Bạn đã đồng ý chấm dứt hợp đồng',
      `Bạn đã ký xác nhận đồng ý thỏa thuận chấm dứt hợp đồng, có hiệu lực ngày ${effectiveText}.`
    )

    // Hai bên đã đồng ý và ngày hiệu lực là hôm nay: chấm dứt ngay, không chờ job 1h sáng.
    // Ngày ở tương lai vẫn do job hằng ngày xử lý.
    if (
      startOfDayVietnam(saved.effectiveDate).getTime() <=
      startOfDayVietnam(new Date()).getTime()
    ) {
      return this.applyEffectiveNow(contract, saved)
    }

    return saved
  }

  /**
   * Áp dụng hiệu lực ngay (cùng các bước như job hằng ngày). Lỗi ở đây không làm mất việc
   * đồng ý đã ghi: yêu cầu vẫn `accepted` và job hằng ngày sẽ áp dụng lại.
   */
  private async applyEffectiveNow(
    contract: Contract,
    request: ContractTerminationRequest
  ): Promise<ContractTerminationRequest> {
    const requestId = request._id.toHexString()
    try {
      await this.contractsService.applyTermination(contract, {
        actorId: request.initiatorId,
        reasonCode: request.groundCode,
        reason: request.reason,
        idempotencyKey: `termination-job:${requestId}`,
        terminationRequestId: requestId,
        effectiveAt: request.effectiveDate,
      })
      if (this.paymentRepository) {
        await waiveRentAfter(
          this.paymentRepository,
          request.contractId,
          request.effectiveDate
        )
      }
      request.status = 'effective'
      const effective = await this.requestRepository.save(request)
      await notifyTerminationEffective(
        this.notificationsService,
        effective,
        contract
      )
      return effective
    } catch (err) {
      this.logger.warn(
        `Could not apply termination right after agreement [${requestId}], daily job will retry: ${String(err)}`
      )
      return request
    }
  }

  /**
   * Từ chối thỏa thuận chấm dứt hợp đồng
   */
  async reject(
    contractId: string,
    requestId: string,
    input: RejectTerminationInput,
    actorId: string
  ): Promise<ContractTerminationRequest> {
    const contract = await this.findContractOrFail(contractId)
    const request = await this.findRequestOrFail(contractId, requestId)

    this.assertCounterparty(request, actorId)
    if (request.mode !== 'agreement') {
      throw new BadRequestException('REQUEST_MODE_NOT_AGREEMENT')
    }
    if (request.status !== 'pending-counterparty') {
      throw new ConflictException('TERMINATION_REQUEST_NOT_PENDING')
    }

    request.status = 'rejected'
    request.response = {
      kind: 'rejected',
      note: input.note?.trim() || null,
      at: new Date(),
    }

    const saved = await this.requestRepository.save(request)

    // Khôi phục trạng thái contract nếu request này đang gắn
    if (contract.terminationRequestId === saved._id.toHexString()) {
      contract.terminationRequestId = null
      contract.terminationEffectiveAt = null
      await this.contractRepository.save(contract)
    }

    // Thông báo cho người đề nghị
    await this.notifyCounterparty(
      contract,
      request.initiatorId,
      'Đề nghị thỏa thuận chấm dứt bị từ chối',
      `Bên kia đã từ chối đề nghị thỏa thuận chấm dứt hợp đồng.${input.note ? ` Lý do: ${input.note}` : ''}`
    )

    return saved
  }

  /**
   * Người đề nghị tự hủy đề nghị thỏa thuận đang chờ
   */
  async cancel(
    contractId: string,
    requestId: string,
    actorId: string
  ): Promise<ContractTerminationRequest> {
    const contract = await this.findContractOrFail(contractId)
    const request = await this.findRequestOrFail(contractId, requestId)

    if (actorId !== request.initiatorId) {
      throw new ForbiddenException('CONTRACT_TERMINATION_ACCESS_DENIED')
    }
    // Thu hồi được khi bên kia chưa phản hồi: đề nghị thỏa thuận đang chờ, hoặc thông báo
    // đơn phương chưa "đã nhận"/"phản đối". Đã có phản hồi hoặc đã chốt thì không rút.
    const isAgreement = request.mode === 'agreement'
    const canWithdraw = isAgreement
      ? request.status === 'pending-counterparty'
      : request.status === 'delivered' && !request.response
    if (!canWithdraw) {
      throw new ConflictException('TERMINATION_REQUEST_NOT_PENDING')
    }

    request.status = 'cancelled'
    const saved = await this.requestRepository.save(request)

    if (contract.terminationRequestId === saved._id.toHexString()) {
      contract.terminationRequestId = null
      contract.terminationEffectiveAt = null
      await this.contractRepository.save(contract)
    }

    await this.notifyCounterparty(
      contract,
      request.counterpartyId,
      isAgreement
        ? 'Đề nghị thỏa thuận chấm dứt đã được rút lại'
        : 'Thông báo đơn phương chấm dứt đã được thu hồi',
      isAgreement
        ? 'Bên kia đã rút lại đề nghị thỏa thuận chấm dứt hợp đồng. Hợp đồng tiếp tục có hiệu lực.'
        : 'Bên kia đã thu hồi thông báo đơn phương chấm dứt hợp đồng. Hợp đồng tiếp tục có hiệu lực.'
    )

    return saved
  }

  /**
   * Bên nhận ghi nhận "đã nhận" thông báo đơn phương
   */
  async acknowledge(
    contractId: string,
    requestId: string,
    actorId: string
  ): Promise<ContractTerminationRequest> {
    const contract = await this.findContractOrFail(contractId)
    const request = await this.findRequestOrFail(contractId, requestId)
    this.assertCanRespondToNotice(request, actorId)

    request.response = {
      kind: 'acknowledged',
      at: new Date(),
    }

    const saved = await this.requestRepository.save(request)

    await this.notifyCounterparty(
      contract,
      request.initiatorId,
      'Bên kia đã xác nhận nhận thông báo chấm dứt',
      'Bên kia đã xác nhận đã nhận thông báo đơn phương chấm dứt hợp đồng.'
    )

    return saved
  }

  /**
   * Bên nhận phản đối thông báo đơn phương kèm lý do
   */
  async object(
    contractId: string,
    requestId: string,
    input: ObjectionTerminationInput,
    actorId: string
  ): Promise<ContractTerminationRequest> {
    const contract = await this.findContractOrFail(contractId)
    const request = await this.findRequestOrFail(contractId, requestId)
    this.assertCanRespondToNotice(request, actorId)

    const note = input.note?.trim() ?? ''
    if (!note) {
      throw new BadRequestException('OBJECTION_NOTE_REQUIRED')
    }

    const at = new Date()
    request.response = {
      kind: 'objection',
      note,
      at,
    }

    const saved = await this.requestRepository.save(request)

    // Phản đối là chứng cứ: neo mã băm nội dung phản đối lên ledger
    const objectionHash = createHash('sha256')
      .update(
        JSON.stringify({
          requestId: saved._id.toHexString(),
          documentHash: saved.documentHash,
          note,
          at: at.toISOString(),
        })
      )
      .digest('hex')
    await this.enqueueLedgerEvent(
      contract,
      saved,
      'contract.termination-objection',
      objectionHash
    )

    await this.notifyCounterparty(
      contract,
      request.initiatorId,
      'Bên kia phản đối thông báo chấm dứt',
      `Bên kia đã phản đối thông báo đơn phương chấm dứt hợp đồng. Lý do: ${note}. Hệ thống chỉ lưu chứng cứ, không phân xử.`
    )

    return saved
  }

  /**
   * Bên nhận chỉ phản hồi thông báo đơn phương MỘT lần (xác nhận hoặc phản đối),
   * để phản hồi đã ghi là chứng cứ không bị ghi đè.
   */
  private assertCanRespondToNotice(
    request: ContractTerminationRequest,
    actorId: string
  ): void {
    this.assertCounterparty(request, actorId)
    if (request.mode !== 'unilateral') {
      throw new BadRequestException('REQUEST_MODE_NOT_UNILATERAL')
    }
    if (request.status !== 'delivered') {
      throw new ConflictException('TERMINATION_REQUEST_NOT_DELIVERED')
    }
    if (request.response) {
      throw new ConflictException('TERMINATION_NOTICE_ALREADY_RESPONDED')
    }
  }

  /**
   * Tải PDF của thông báo / biên bản thỏa thuận
   */
  async getPdf(
    contractId: string,
    requestId: string,
    actorId: string,
    isStaff: boolean
  ): Promise<{ buffer: Buffer; filename: string }> {
    const contract = await this.findContractOrFail(contractId)
    const request = await this.findRequestOrFail(contractId, requestId)
    this.assertParticipantOrStaff(contract, actorId, isStaff)

    const buffer = await renderTerminationNoticePdf(contract, request)
    const modeName = request.mode === 'agreement' ? 'thoa-thuan' : 'thong-bao'
    const filename = `${modeName}-cham-dut-${contract.contractCode || contractId}.pdf`

    return { buffer, filename }
  }

  // ── Private helpers ──────────────────────────────────────────────────────────

  private async findContractOrFail(contractId: string): Promise<Contract> {
    if (!ObjectId.isValid(contractId)) {
      throw new NotFoundException('CONTRACT_NOT_FOUND')
    }
    const contract = await this.contractRepository.findOne({
      where: { _id: new ObjectId(contractId) },
    })
    if (!contract) {
      throw new NotFoundException('CONTRACT_NOT_FOUND')
    }
    return contract
  }

  private async findRequestOrFail(
    contractId: string,
    requestId: string
  ): Promise<ContractTerminationRequest> {
    if (!ObjectId.isValid(requestId)) {
      throw new NotFoundException('TERMINATION_REQUEST_NOT_FOUND')
    }
    const request = await this.requestRepository.findOne({
      where: { _id: new ObjectId(requestId), contractId },
    })
    if (!request) {
      throw new NotFoundException('TERMINATION_REQUEST_NOT_FOUND')
    }
    return request
  }

  private resolvePartyRole(
    contract: Contract,
    actorId: string
  ): TerminationPartyRole | null {
    if (actorId === contract.tenantId) return 'tenant'
    if (actorId === contract.landlordId) return 'landlord'
    return null
  }

  /** Chỉ bên nhận (counterparty) của yêu cầu mới được phản hồi; staff và người gửi bị chặn. */
  private assertCounterparty(
    request: ContractTerminationRequest,
    actorId: string
  ): void {
    if (actorId !== request.counterpartyId) {
      throw new ForbiddenException('CONTRACT_TERMINATION_ACCESS_DENIED')
    }
  }

  private assertParticipantOrStaff(
    contract: Contract,
    actorId: string,
    isStaff: boolean
  ): void {
    if (
      actorId !== contract.tenantId &&
      actorId !== contract.landlordId &&
      !isStaff
    ) {
      throw new ForbiddenException('CONTRACT_TERMINATION_ACCESS_DENIED')
    }
  }

  private async enqueueLedgerEvent(
    contract: Contract,
    request: ContractTerminationRequest,
    eventType: string,
    documentHash: string
  ): Promise<void> {
    if (!this.ledgerOutboxService || !isContractSentToLedger(contract)) return
    const requestId = request._id.toHexString()
    try {
      // Mỗi bước chấm dứt là một bản ghi riêng trên ledger (khóa theo yêu cầu + loại
      // bước). Aggregate là yêu cầu chấm dứt chứ không phải hợp đồng, để bước lỗi
      // không ghi đè trạng thái ledger của hợp đồng và hai yêu cầu cùng loại trên
      // một hợp đồng không bị gộp làm một.
      await this.ledgerOutboxService.enqueue({
        aggregateType: 'contract-termination',
        aggregateId: requestId,
        eventType,
        action: 'recordContractEvent',
        dependencyKeys: contractActivationDependency(contract),
        args: [
          contract._id.toHexString(),
          `${requestId}.${eventType}`,
          documentHash,
        ],
        metadata: {
          contractId: contract._id.toHexString(),
          requestId: request._id.toHexString(),
          mode: request.mode,
          groundCode: request.groundCode,
          effectiveDate: request.effectiveDate.toISOString(),
          details: { documentHash },
          minimumAbiVersion: 4,
          waitingCode: 'CHAINCODE_UPGRADE_REQUIRED',
        },
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      this.logger.warn(
        `Failed to enqueue ledger outbox for termination request [${request._id.toHexString()}]: ${msg}`
      )
    }
  }

  private async notifyCounterparty(
    contract: Contract,
    recipientId: string,
    title: string,
    body: string
  ): Promise<void> {
    if (!this.notificationsService) return
    try {
      await this.notificationsService.createNotification(
        recipientId,
        title,
        body,
        'CONTRACT_TERMINATION',
        {
          contractId: contract._id.toHexString(),
          contractCode: contract.contractCode,
        }
      )
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      this.logger.warn(`Failed to send notification: ${msg}`)
    }
  }
}
