import { DEPOSIT_REFUND_DUE_TEXT } from '../../rental/utils/deposit-refund.constants'
import {
  LATE_PAYMENT_AGREED_INTEREST_BASIS,
  TERMINATION_NOTICE_BASIS,
  WRONGFUL_TERMINATION_DEPOSIT_BASIS,
} from '../../legal/utils/legal-citations'

/**
 * 12 điều của hợp đồng thuê căn hộ (mẫu v2). Nội dung dùng biến {{...}} do
 * ContractDocumentProjector điền; số tiền đã kèm "bằng chữ". Bên A là Bên cho thuê,
 * Bên B là Bên thuê. Chỉ trích dẫn các điều luật đã đối chiếu; phần còn lại dẫn theo
 * văn bản ("theo quy định của pháp luật") để không ghi sai số điều.
 */
export type LeaseArticleDefinition = readonly [
  heading: string,
  content: string,
  variableRefs: readonly string[],
]

export const LEASE_ARTICLE_DEFINITIONS: readonly LeaseArticleDefinition[] = [
  [
    'Đối tượng hợp đồng và thông tin nhà ở cho thuê',
    [
      '1. Bên A đồng ý cho Bên B thuê và Bên B đồng ý thuê căn hộ chung cư có thông tin dưới đây (sau đây gọi là "nhà ở thuê") để sử dụng vào mục đích để ở:',
      '  a) Tên căn hộ: {{property}};',
      '  b) Địa chỉ: {{propertyAddress}};',
      '  c) Diện tích: {{propertyArea}};',
      '  d) Trang thiết bị, nội thất và tài sản kèm theo: {{propertyFurniture}}, được liệt kê chi tiết và xác nhận tình trạng tại Phụ lục 1 (Biên bản bàn giao hiện trạng) và Phụ lục 2 (Danh mục thiết bị, nội thất).',
      '2. Bên A cam kết là chủ sở hữu hoặc là người có quyền cho thuê hợp pháp đối với nhà ở thuê; nhà ở thuê không có tranh chấp, không bị kê biên để thi hành án và không thuộc diện đã bị cơ quan có thẩm quyền thu hồi hoặc phá dỡ tại thời điểm ký hợp đồng.',
      '3. Bên A cam kết nhà ở thuê bảo đảm chất lượng, an toàn để ở; hệ thống điện, cấp thoát nước và phòng cháy chữa cháy vận hành bình thường tại thời điểm bàn giao.',
      '4. Bên A có nghĩa vụ cung cấp trung thực các thông tin về tình trạng pháp lý và hiện trạng của nhà ở thuê. Mọi thiệt hại do cung cấp thông tin không chính xác do Bên A chịu trách nhiệm.',
    ].join('\n'),
    ['property', 'propertyAddress', 'propertyArea', 'propertyFurniture'],
  ],
  [
    'Thời hạn thuê, thời điểm bàn giao và gia hạn',
    [
      '1. Thời hạn thuê là {{durationMonths}} tháng, tính từ ngày {{startDate}} đến hết ngày {{endDate}}.',
      '2. Bên A bàn giao nhà ở thuê cho Bên B vào ngày {{startDate}}, sau khi Bên B đã thực hiện đầy đủ nghĩa vụ đặt cọc theo Điều 5. Việc bàn giao được lập thành Biên bản bàn giao (Phụ lục 1), được hai Bên xác nhận điện tử theo khoản 5 Điều 12, ghi rõ chỉ số công tơ điện, nước và tình trạng thiết bị.',
      '3. Nếu một Bên muốn gia hạn hợp đồng, Bên đó phải thông báo bằng văn bản cho Bên kia trước ngày hết hạn ít nhất {{terminationNoticeDays}} ngày. Việc gia hạn chỉ có hiệu lực khi hai Bên ký hợp đồng mới trên nền tảng TH-PropTech; hợp đồng này không được gia hạn bằng phụ lục. Trong cùng điều kiện, Bên B được ưu tiên thuê tiếp.',
      '4. Nếu hết hạn mà Bên B vẫn tiếp tục sử dụng nhà ở thuê và Bên A không phản đối trong thời hạn hợp lý thì hai Bên phải làm thủ tục gia hạn; trong thời gian chưa hoàn tất, các điều khoản của hợp đồng này tiếp tục được áp dụng.',
    ].join('\n'),
    ['durationMonths', 'startDate', 'endDate', 'terminationNoticeDays'],
  ],
  [
    'Giá thuê và các chi phí liên quan',
    [
      '1. Giá thuê nhà ở là {{monthlyRent}} một tháng.',
      '2. Giá thuê nói trên chưa bao gồm: chi phí quản lý vận hành nhà chung cư; chi phí điện, nước sinh hoạt; dịch vụ truyền hình, internet, viễn thông; phí trông giữ xe và các dịch vụ khác do Bên B sử dụng. Các chi phí này do Bên B trực tiếp thanh toán cho ban quản lý tòa nhà hoặc đơn vị cung cấp dịch vụ theo mức tiêu thụ thực tế và đơn giá hiện hành. Trường hợp hai Bên thỏa thuận đơn giá điện, nước và phí dịch vụ tại Phụ lục đơn giá, các khoản này được tính một lần khi trả nhà theo chỉ số công tơ ghi trong Biên bản nhận nhà và Biên bản trả nhà, và được khấu trừ trong bảng khấu trừ tiền đặt cọc theo Điều 9.',
      '3. Thuế và nghĩa vụ tài chính phát sinh từ việc cho thuê (nếu có) do Bên A kê khai, nộp theo quy định của pháp luật.',
      '4. Giá thuê được giữ ổn định trong suốt thời hạn thuê. Mọi điều chỉnh giá thuê chỉ có hiệu lực khi hai Bên thỏa thuận bằng văn bản trước khi áp dụng; sau khi nội dung hợp đồng đã khóa, việc điều chỉnh thực hiện theo khoản 4 Điều 12.',
    ].join('\n'),
    ['monthlyRent'],
  ],
  [
    'Phương thức và thời hạn thanh toán',
    [
      '1. Bên B thanh toán tiền thuê hằng tháng, chậm nhất vào ngày {{paymentDay}} của mỗi tháng, bằng đồng Việt Nam (VNĐ) qua chuyển khoản ngân hàng hoặc thanh toán trực tuyến trên nền tảng TH-PropTech.',
      '2. Mỗi khoản thanh toán thành công trên nền tảng được lưu vết và cấp biên nhận điện tử; biên nhận này là chứng từ thanh toán hợp lệ giữa hai Bên.',
      '3. Trường hợp Bên B thanh toán bằng phương thức khác, hai Bên lập biên nhận có chữ ký xác nhận của người nhận tiền.',
      '4. Bên A có nghĩa vụ xuất chứng từ hoặc xác nhận đã nhận tiền khi Bên B yêu cầu.',
    ].join('\n'),
    ['paymentDay'],
  ],
  [
    'Đặt cọc bảo đảm thực hiện hợp đồng',
    [
      '1. Để bảo đảm thực hiện hợp đồng này, Bên B đặt cọc cho Bên A số tiền {{deposit}}, theo quy định về đặt cọc tại Điều 328 Bộ luật Dân sự 2015 và theo Thỏa thuận đặt cọc tại Phụ lục 4.',
      '2. Tiền đặt cọc không được dùng để trừ vào tiền thuê hằng tháng, trừ khi hai Bên có thỏa thuận khác bằng văn bản.',
      `3. Tiền đặt cọc do Bên A giữ và được hoàn trả cho Bên B qua Ví Mộc: tiền chuyển từ ví của Bên A sang Ví Mộc của Bên B qua cổng thanh toán, Bên B có trách nhiệm liên kết Ví Mộc kịp thời để nhận tiền; nền tảng không giữ lại tiền đặt cọc theo khoản 10 Điều 12. Khi hợp đồng được thực hiện đúng, Bên A hoàn trả tiền đặt cọc cho Bên B trong thời hạn ${DEPOSIT_REFUND_DUE_TEXT} kể từ ngày bảng khấu trừ tiền cọc được Bên B chấp nhận hoặc được xem là đã chấp nhận theo khoản 4 Điều 9, sau khi khấu trừ các khoản Bên B còn nợ (tiền thuê, chi phí dịch vụ) và chi phí khắc phục hư hỏng do lỗi của Bên B (nếu có) có chứng từ hợp lệ. Số ngày trong hợp đồng này tính theo ngày dương lịch.`,
      '4. Nếu Bên B từ chối giao kết hoặc đơn phương chấm dứt hợp đồng trái quy định thì mất khoản tiền đặt cọc; nếu Bên A từ chối giao kết hoặc đơn phương chấm dứt hợp đồng trái quy định thì phải hoàn trả khoản tiền đặt cọc và bồi thường cho Bên B một khoản tiền tương đương khoản đặt cọc theo ' +
        WRONGFUL_TERMINATION_DEPOSIT_BASIS +
        ', trừ khi hai Bên có thỏa thuận khác.',
    ].join('\n'),
    ['deposit'],
  ],
  [
    'Quyền và nghĩa vụ của Bên cho thuê (Bên A)',
    [
      '1. Quyền của Bên A:',
      '  a) Nhận đủ tiền thuê đúng hạn và đúng phương thức đã thỏa thuận;',
      '  b) Yêu cầu Bên B sử dụng nhà ở thuê đúng mục đích, đúng công năng và bảo quản tài sản như đã bàn giao;',
      '  c) Yêu cầu Bên B sửa chữa hoặc bồi thường thiệt hại đối với hư hỏng do lỗi của Bên B hoặc người sử dụng cùng Bên B gây ra;',
      '  d) Kiểm tra tình trạng nhà ở thuê định kỳ hoặc khi cần thiết, với điều kiện báo trước cho Bên B ít nhất 24 giờ (trừ trường hợp khẩn cấp để ngăn chặn thiệt hại), không làm ảnh hưởng đến sinh hoạt bình thường của Bên B;',
      '  đ) Đơn phương chấm dứt hợp đồng khi Bên B vi phạm nghiêm trọng nghĩa vụ theo Điều 11;',
      '  e) Nhận lại nhà ở thuê khi hết hạn hoặc khi hợp đồng chấm dứt.',
      '2. Nghĩa vụ của Bên A:',
      '  a) Bàn giao nhà ở thuê đúng thời hạn, đúng hiện trạng và hướng dẫn Bên B sử dụng các thiết bị, hệ thống kỹ thuật;',
      '  b) Bảo đảm quyền sử dụng ổn định, trọn vẹn của Bên B đối với nhà ở thuê trong suốt thời hạn thuê;',
      '  c) Bảo trì, sửa chữa các hư hỏng thuộc kết cấu và hệ thống kỹ thuật chung không do lỗi của Bên B gây ra, trong thời hạn hợp lý kể từ khi nhận được thông báo của Bên B;',
      '  d) Không được tự ý vào nhà ở thuê, thay đổi khóa hoặc cắt, ngừng cung cấp điện, nước, dịch vụ khi chưa có căn cứ theo hợp đồng;',
      '  đ) Hỗ trợ Bên B thực hiện thủ tục đăng ký tạm trú theo quy định của Luật Cư trú 2020;',
      '  e) Thực hiện nghĩa vụ thuế và các nghĩa vụ tài chính khác phát sinh từ việc cho thuê theo quy định của pháp luật;',
      '  g) Bồi thường thiệt hại thực tế do lỗi của mình gây ra cho Bên B.',
    ].join('\n'),
    [],
  ],
  [
    'Quyền và nghĩa vụ của Bên thuê (Bên B)',
    [
      '1. Quyền của Bên B:',
      '  a) Nhận bàn giao nhà ở thuê đúng thời hạn, hiện trạng và danh mục tài sản đã thỏa thuận;',
      '  b) Được sử dụng nhà ở thuê ổn định, được sử dụng các tiện ích chung của tòa nhà theo nội quy (Phụ lục 3);',
      '  c) Yêu cầu Bên A sửa chữa kịp thời các hư hỏng thuộc trách nhiệm của Bên A; nếu Bên A không thực hiện sau khi đã được thông báo hợp lý, Bên B được tự sửa chữa và yêu cầu Bên A hoàn trả chi phí hợp lý có chứng từ;',
      '  d) Được tiếp tục thuê theo các điều kiện của hợp đồng này nếu nhà ở thuê thay đổi chủ sở hữu;',
      '  đ) Đơn phương chấm dứt hợp đồng khi Bên A vi phạm nghiêm trọng nghĩa vụ theo Điều 11;',
      '  e) Yêu cầu Bên A bồi thường thiệt hại thực tế do lỗi của Bên A gây ra.',
      '2. Nghĩa vụ của Bên B:',
      '  a) Thanh toán đủ tiền thuê, tiền đặt cọc và các chi phí dịch vụ đúng hạn theo Điều 3, Điều 4 và Điều 5;',
      '  b) Sử dụng nhà ở thuê đúng mục đích để ở, đúng công năng thiết kế; bảo quản nhà ở và tài sản kèm theo như tài sản của chính mình;',
      '  c) Không tự ý sửa chữa, cải tạo, thay đổi kết cấu hoặc cho thuê lại một phần hay toàn bộ nhà ở thuê nếu chưa có văn bản đồng ý của Bên A;',
      '  d) Tuân thủ nội quy tòa nhà, quy định về an ninh trật tự và phòng cháy chữa cháy; đăng ký tạm trú theo quy định của Luật Cư trú 2020;',
      '  đ) Sửa chữa hoặc bồi thường đối với hư hỏng do lỗi của mình hoặc của người cùng sử dụng gây ra;',
      '  e) Trả lại nhà ở thuê đúng thời hạn, đúng hiện trạng khi hết hạn hoặc chấm dứt hợp đồng, trừ hao mòn tự nhiên hợp lý.',
    ].join('\n'),
    [],
  ],
  [
    'Sử dụng, bảo trì và sửa chữa nhà ở thuê',
    [
      '1. Nhà ở thuê chỉ được sử dụng để ở. Bên B không được sử dụng vào mục đích kinh doanh, sản xuất, lưu trú ngắn ngày cho khách du lịch hoặc hoạt động trái pháp luật; không tàng trữ vũ khí, chất cháy nổ, chất độc hại, chất ma túy hoặc hàng cấm.',
      '2. Số người sử dụng nhà ở thuê do hai Bên thỏa thuận, bảo đảm phù hợp diện tích và quy định của tòa nhà. Bên B đăng ký danh sách người cùng ở với Bên A và ban quản lý tòa nhà.',
      '3. Việc bảo trì, sửa chữa được phân chia như sau:',
      '  a) Bên A chịu trách nhiệm và chi phí đối với hư hỏng kết cấu, hệ thống kỹ thuật và thiết bị hao mòn tự nhiên không do lỗi của Bên B;',
      '  b) Bên B chịu trách nhiệm và chi phí đối với các sửa chữa nhỏ trong sinh hoạt hằng ngày và hư hỏng do lỗi của Bên B hoặc người cùng sử dụng.',
      '4. Khi phát hiện hư hỏng cần sửa chữa, mỗi Bên phải thông báo kịp thời cho Bên kia; Bên nào chậm thông báo làm thiệt hại tăng thêm thì chịu trách nhiệm về phần thiệt hại tăng thêm đó.',
      '5. Mọi cải tạo, lắp đặt thêm thiết bị cố định phải có văn bản đồng ý trước của Bên A; khi hết hạn, Bên B hoàn trả hiện trạng ban đầu nếu hai Bên không có thỏa thuận khác.',
    ].join('\n'),
    [],
  ],
  [
    'Bàn giao và hoàn trả nhà ở thuê',
    [
      '1. Khi bàn giao, hai Bên cùng kiểm tra và ghi nhận tình trạng nhà ở, chỉ số công tơ điện, nước và danh mục tài sản vào Biên bản bàn giao (Phụ lục 1, Phụ lục 2). Bên A lập và xác nhận biên bản trên hệ thống sau khi tiền đặt cọc đã được ghi nhận. Bên B có 03 (ba) ngày kể từ khi mỗi bản biên bản được ghi để xác nhận hoặc báo sai lệch; khi Bên B báo sai lệch, Bên A sửa biên bản và Bên B xác nhận lại bản mới. Quá thời hạn này mà Bên B không xác nhận và không báo sai lệch thì biên bản được xem là đã hoàn tất.',
      '2. Khi hợp đồng hết hạn hoặc chấm dứt, Bên B bàn giao lại nhà ở thuê và tài sản kèm theo trong tình trạng như khi nhận bàn giao, trừ hao mòn tự nhiên, đồng thời thanh toán đầy đủ các khoản còn nợ.',
      '3. Khi Bên B trả nhà, Bên A lập biên bản trả nhà ghi chỉ số công tơ điện, nước, số chìa khóa và tình trạng tài sản, đối chiếu với biên bản nhận nhà. Bên B có {{moveOutResponseDays}} ngày kể từ ngày nhận được biên bản để xác nhận hoặc phản đối. Quá thời hạn này mà Bên B không phản hồi thì được xem là Bên B đồng ý với biên bản.',
      '4. Sau khi biên bản trả nhà hoàn tất, Bên A lập bảng khấu trừ tiền cọc, nêu rõ lý do, số tiền và chứng từ của từng khoản; tổng các khoản khấu trừ không vượt quá tiền đặt cọc. Bên B có {{moveOutResponseDays}} ngày kể từ ngày nhận được bảng khấu trừ để chấp nhận hoặc phản đối từng khoản. Quá thời hạn này mà Bên B không phản hồi thì được xem là Bên B chấp nhận bảng khấu trừ.',
      '5. Bên A hoàn trả tiền đặt cọc cho Bên B qua Ví Mộc trong thời hạn nêu tại khoản 3 Điều 5. Khi cổng thanh toán xác nhận giao dịch thành công, hệ thống tự ghi nhận khoản hoàn cùng mã giao dịch và Bên B xác nhận đã nhận tiền trên hệ thống. Nền tảng chỉ ghi nhận kết quả do cổng thanh toán báo, không giữ, không chuyển và không bảo đảm khoản tiền được hoàn trả. Nếu Bên B không xác nhận đã nhận tiền trong {{moveOutResponseDays}} ngày kể từ khi khoản hoàn được ghi nhận thì bảng khấu trừ tự đóng. Nếu Bên A hoàn chậm quá thời hạn thì phải trả lãi chậm hoàn 10%/năm trên số tiền còn phải hoàn theo Điều 357 và khoản 2 Điều 468 Bộ luật Dân sự 2015; hai Bên tự thanh toán khoản lãi này.',
      '6. Khi hai Bên không thống nhất, mỗi Bên có quyền yêu cầu ghi nhận tranh chấp trên hệ thống: (i) với biên bản trả nhà, khi biên bản đã được ghi nhưng chưa hoàn tất; Bên B còn có thể báo sai lệch để Bên A sửa biên bản và Bên B xác nhận lại; (ii) với bảng khấu trừ, khi bảng đang chờ Bên B phản hồi hoặc đã được chấp nhận. Hệ thống chỉ lưu lý do, thời điểm và chứng cứ, không phân xử và không giữ tiền. Hai Bên giải quyết theo Điều 12.',
      '  a) Biên bản trả nhà đang tranh chấp chưa được xem là hoàn tất; hai Bên tự thỏa thuận hoặc giải quyết theo Điều 12 về nội dung biên bản;',
      '  b) Khi bảng khấu trừ có tranh chấp, Bên A vẫn phải hoàn trả cho Bên B phần tiền đặt cọc không có tranh chấp, bằng tiền đặt cọc trừ tổng các khoản khấu trừ Bên A đã nêu trong bảng, trong thời hạn nêu tại khoản 3 Điều 5 tính từ ngày phát sinh tranh chấp; khoản hoàn này được ghi nhận và xác nhận theo khoản 5;',
      '  c) Phần tiền đang tranh chấp do hai Bên tự thỏa thuận hoặc giải quyết theo Điều 12 và tự thanh toán cho nhau theo kết quả đó; hệ thống không giữ, không chuyển, không quyết định phần tiền này. Việc tranh chấp không làm mất hiệu lực của các khoản khác trong bảng khấu trừ mà hai Bên không tranh chấp.',
      '7. Nếu Bên B không bàn giao lại nhà ở thuê đúng hạn, Bên B phải trả tiền thuê cho thời gian chậm trả theo mức giá thuê quy định tại Điều 3, và chịu trách nhiệm đối với các thiệt hại phát sinh (nếu có).',
      '8. Hai Bên kết thúc hợp đồng theo thứ tự: (i) hoàn tất biên bản trả nhà theo khoản 3; (ii) lập bảng khấu trừ và hoàn trả tiền đặt cọc theo các khoản 4 và 5; (iii) Bên A xác nhận kết thúc hợp đồng trên hệ thống khi biên bản trả nhà đã hoàn tất và bảng khấu trừ đã đóng. Khi đó hợp đồng chuyển sang trạng thái hoàn tất và căn hộ được mở lại cho thuê. Việc kết thúc theo khoản này là kết thúc bình thường, không phải chấm dứt trước hạn; chấm dứt trước hạn theo Điều 11 chỉ áp dụng khi hai Bên chưa thống nhất hoặc một Bên đơn phương chấm dứt. Tranh chấp (nếu có) theo khoản 6 không làm thay đổi thứ tự trên.',
      '9. Kể từ khi lập biên bản trả nhà, Bên B không gửi thêm yêu cầu thêm người ở; khi hợp đồng đã hoàn tất hoặc chấm dứt thì hệ thống không nhận yêu cầu này. Danh sách người ở tại Phụ lục (nếu có) chỉ có giá trị đến thời điểm lập biên bản trả nhà.',
    ].join('\n'),
    ['moveOutResponseDays'],
  ],
  [
    'Vi phạm hợp đồng, lãi chậm trả và bồi thường thiệt hại',
    [
      '1. Bên nào vi phạm nghĩa vụ theo hợp đồng thì phải chịu trách nhiệm theo Điều 351 Bộ luật Dân sự 2015, bao gồm việc khắc phục vi phạm và bồi thường thiệt hại thực tế.',
      '2. Trường hợp Bên B chậm thanh toán tiền thuê hoặc các khoản đến hạn, Bên B phải trả lãi đối với số tiền chậm trả tương ứng với thời gian chậm trả theo mức {{latePenaltyRate}}%/năm, nhưng không vượt mức lãi suất tối đa mà pháp luật cho phép (20%/năm). Tiền lãi = số tiền chậm trả × {{latePenaltyRate}}% × số ngày chậm trả / 365; mức 0%/năm nghĩa là hai Bên thỏa thuận không tính lãi chậm trả. Căn cứ ' +
        LATE_PAYMENT_AGREED_INTEREST_BASIS +
        '. Khi Bên B thanh toán kỳ tiền thuê sau hạn, hệ thống tự tính tiền lãi theo công thức trên và lập hóa đơn lãi chậm trả có hạn thanh toán 07 (bảy) ngày kể từ ngày Bên B trả khoản gốc; Bên B thanh toán khoản này cho Bên A theo phương thức tại Điều 4. Hệ thống không tự trừ tiền và không tính thêm khoản phạt nào ngoài công thức đã thỏa thuận.',
      '3. Bên bị vi phạm có nghĩa vụ thông báo bằng văn bản về hành vi vi phạm và cho Bên vi phạm một thời hạn hợp lý (tối thiểu 07 ngày) để khắc phục, trừ trường hợp vi phạm không thể khắc phục.',
      '4. Bên bị thiệt hại phải áp dụng các biện pháp cần thiết, hợp lý để hạn chế thiệt hại; phần thiệt hại do không áp dụng biện pháp hạn chế thì không được bồi thường.',
      '5. Việc bồi thường thiệt hại phải có căn cứ, chứng từ hợp lệ và chỉ tính cho thiệt hại thực tế, trực tiếp phát sinh từ hành vi vi phạm.',
    ].join('\n'),
    ['latePenaltyRate'],
  ],
  [
    'Chấm dứt hợp đồng và sự kiện bất khả kháng',
    [
      '1. Hợp đồng chấm dứt trong các trường hợp sau:',
      '  a) Hết thời hạn thuê theo Điều 2 mà hai Bên không gia hạn;',
      '  b) Hai Bên thỏa thuận chấm dứt bằng văn bản;',
      '  c) Một Bên đơn phương chấm dứt hợp đồng theo khoản 2 và khoản 3 Điều này;',
      '  d) Nhà ở thuê bị phá dỡ hoặc bị thu hồi theo quyết định của cơ quan nhà nước có thẩm quyền, hoặc không còn đáp ứng điều kiện an toàn để ở do nguyên nhân khách quan;',
      '  đ) Các trường hợp khác theo quy định của pháp luật.',
      '2. Bên A có quyền đơn phương chấm dứt hợp đồng khi Bên B thuộc một trong các trường hợp sau theo khoản 2 Điều 172 Luật Nhà ở 2023: (i) không trả đủ tiền thuê nhà ở theo thỏa thuận trong hợp đồng từ 03 tháng trở lên mà không có lý do chính đáng; (ii) sử dụng nhà ở không đúng mục đích đã thỏa thuận; (iii) tự ý đục phá, cơi nới, cải tạo, phá dỡ nhà ở đang thuê; (iv) chuyển đổi, cho mượn, cho thuê lại nhà ở đang thuê mà không có sự đồng ý của Bên A; hoặc (v) làm mất trật tự, vệ sinh môi trường, vi phạm nội quy quản lý sử dụng nhà chung cư đã bị lập biên bản đến lần thứ ba mà không khắc phục.',
      '3. Bên B có quyền đơn phương chấm dứt hợp đồng khi Bên A thuộc một trong các trường hợp sau theo khoản 3 Điều 172 Luật Nhà ở 2023: (i) không sửa chữa nhà ở khi có hư hỏng nặng; (ii) tăng giá thuê nhà ở bất hợp lý hoặc tăng giá thuê mà không thông báo trước theo thỏa thuận trong hợp đồng; hoặc (iii) khi quyền sử dụng nhà ở bị hạn chế do lợi ích của người thứ ba.',
      '4. Bên đơn phương chấm dứt hợp đồng phải thông báo bằng văn bản cho Bên kia trước ít nhất {{terminationNoticeDays}} ngày theo ' +
        TERMINATION_NOTICE_BASIS +
        ', trừ trường hợp hai Bên có thỏa thuận khác. Việc đơn phương chấm dứt không có căn cứ hoặc vi phạm thời hạn báo trước phải chịu chế tài mất hoặc phạt cọc theo khoản 4 Điều 5 và bồi thường thiệt hại theo Điều 428 Bộ luật Dân sự 2015.',
      '5. Các thông báo hoặc đề nghị chấm dứt hợp đồng được gửi qua nền tảng TH-PropTech có giá trị pháp lý tương đương thông báo bằng văn bản. Thời điểm Bên nhận được xem là đã nhận thông báo là thời điểm hệ thống ghi nhận gửi thành công tới tài khoản của Bên nhận trên nền tảng.',
      '6. Sự kiện bất khả kháng là sự kiện xảy ra một cách khách quan không thể lường trước được và không thể khắc phục được mặc dù đã áp dụng mọi biện pháp cần thiết và khả năng cho phép (Điều 156 Bộ luật Dân sự 2015), như thiên tai, dịch bệnh, chiến tranh, quyết định của cơ quan nhà nước. Bên gặp sự kiện bất khả kháng không phải chịu trách nhiệm đối với phần nghĩa vụ không thực hiện được, với điều kiện phải thông báo cho Bên kia trong vòng 03 (ba) ngày làm việc kể từ khi xảy ra và cung cấp tài liệu chứng minh. Nếu sự kiện kéo dài quá 30 (ba mươi) ngày, mỗi Bên có quyền chấm dứt hợp đồng mà không bị coi là vi phạm.',
      '7. Khi hợp đồng chấm dứt, hai Bên thực hiện việc bàn giao, thanh toán và thanh lý theo Điều 5 và Điều 9.',
      '8. Việc chấm dứt trước hạn trên nền tảng áp dụng cho hợp đồng đang có hiệu lực và cho hợp đồng mà hai Bên đã ký đủ nhưng tiền đặt cọc chưa được ghi nhận (hợp đồng đã giao kết theo khoản 9 Điều 12); mỗi thời điểm chỉ có một đề nghị hoặc thông báo chấm dứt đang mở. Gồm các loại sau:',
      '  a) Thỏa thuận chấm dứt: một Bên ký xác nhận điện tử và gửi đề nghị; Bên kia chấp nhận bằng chữ ký điện tử hoặc từ chối; Bên đề nghị được rút lại khi Bên kia chưa trả lời; đề nghị bị từ chối hoặc bị rút lại thì hợp đồng tiếp tục thực hiện. Ngày hiệu lực không được trước ngày gửi và không được sau ngày hết hạn hợp đồng;',
      '  b) Đơn phương chấm dứt: Bên gửi chọn căn cứ theo khoản 2 hoặc khoản 3 Điều này, hoặc chọn không nêu căn cứ và chịu chế tài theo khoản 4; ký xác nhận điện tử và báo trước theo khoản 4 (tối thiểu 30 ngày, hoặc số ngày dài hơn nêu tại hợp đồng). Ngày hiệu lực không được sau ngày hết hạn hợp đồng; nếu hợp đồng hết hạn trước khi đủ thời hạn báo trước thì không cần đơn phương chấm dứt, hợp đồng kết thúc khi hết hạn. Bên nhận phản hồi một lần: ghi nhận đã nhận hoặc phản đối kèm lý do; phản đối được lưu làm chứng cứ, không làm dừng hiệu lực và hai Bên giải quyết theo Điều 12. Hệ thống không đánh giá căn cứ là đúng hay sai và không tự áp dụng chế tài mất hoặc phạt cọc; việc áp dụng do hai Bên thỏa thuận qua bảng khấu trừ tiền đặt cọc theo Điều 9 hoặc giải quyết theo Điều 12;',
      '  c) Hiệu lực: đến ngày hiệu lực, hệ thống tự chuyển hợp đồng sang đã chấm dứt, các kỳ tiền thuê đến hạn sau ngày hiệu lực được miễn; hai Bên tiếp tục trả nhà và quyết toán tiền đặt cọc theo Điều 9; nếu chấm dứt khi tiền đặt cọc chưa được ghi nhận thì không có khoản cọc để quyết toán, thỏa thuận đặt cọc chưa thanh toán được đóng và căn hộ được mở lại cho thuê;',
      '  d) Nhân viên quản trị nền tảng có thể ghi nhận chấm dứt kèm mã và lý do trong các trường hợp pháp luật quy định hoặc theo quyết định của cơ quan có thẩm quyền; hai Bên được thông báo và các đề nghị, thông báo chấm dứt đang mở hết hiệu lực.',
      '9. Hợp đồng hết hạn hoặc đã trả nhà và hoàn cọc xong được kết thúc bình thường theo khoản 8 Điều 9, không thuộc các loại chấm dứt trước hạn nêu trên.',
    ].join('\n'),
    ['terminationNoticeDays'],
  ],
  [
    'Giải quyết tranh chấp, hiệu lực và điều khoản chung',
    [
      '1. Mọi tranh chấp phát sinh từ hợp đồng này, trước hết được hai Bên giải quyết bằng thương lượng, hòa giải trên tinh thần thiện chí và hợp tác. Thời hạn thương lượng là 30 (ba mươi) ngày kể từ ngày một Bên có thông báo bằng văn bản về tranh chấp.',
      '2. Nếu thương lượng không thành, mỗi Bên có quyền khởi kiện tại Tòa án nhân dân có thẩm quyền theo quy định của pháp luật tố tụng dân sự.',
      '3. Hợp đồng có hiệu lực kể từ thời điểm cả hai Bên hoàn tất việc ký bằng chữ ký số hoặc chữ ký điện tử hợp lệ được ghi nhận trên nền tảng TH-PropTech. Hợp đồng được lập dưới dạng thông điệp dữ liệu và có giá trị pháp lý như văn bản giấy theo Luật Giao dịch điện tử 2023 (số 20/2023/QH15) và Bộ luật Dân sự 2015.',
      '4. Nội dung hợp đồng được khóa bằng mã xác thực nội dung và dấu vết ký, giao dịch được lưu để đối soát. Sau khi khóa, nội dung hợp đồng không sửa đổi được; nếu hai Bên muốn thay đổi điều khoản thì trước khi cả hai Bên ký, hủy hợp đồng này theo khoản 9 và lập hợp đồng mới; sau khi cả hai Bên đã ký, thỏa thuận chấm dứt theo Điều 11 và lập hợp đồng mới.',
      '**5. XÁC NHẬN ĐIỆN TỬ CÁC VĂN BẢN PHÁT SINH SAU KHI KÝ: Bằng việc ký số Hợp đồng này, hai Bên thỏa thuận rằng các văn bản phát sinh trong quá trình thực hiện hợp đồng (biên bản nhận nhà, biên bản trả nhà, báo sai lệch, bảng khấu trừ tiền đặt cọc, yêu cầu thêm người ở, đề nghị và thông báo chấm dứt hợp đồng, xác nhận thanh toán) được xác lập bằng thao tác xác nhận điện tử của Bên có tài khoản đã định danh trên nền tảng TH-PropTech, KHÔNG cần ký số lại. Mỗi xác nhận được lưu kèm thời điểm, mã băm nội dung và được ghi nhận trên sổ cái blockchain; xác nhận đó có giá trị ràng buộc như văn bản có chữ ký của Bên đó theo Luật Giao dịch điện tử 2023 (số 20/2023/QH15) và thỏa thuận tại khoản này.**',
      '6. Các Phụ lục (Phụ lục 1: Biên bản bàn giao; Phụ lục 2: Danh mục thiết bị, nội thất; Phụ lục 3: Nội quy tòa nhà; Phụ lục 4: Thỏa thuận đặt cọc) là bộ phận không tách rời của hợp đồng. Trường hợp có mâu thuẫn, nội dung hợp đồng này được ưu tiên áp dụng.',
      '7. Việc một Điều khoản bị vô hiệu không làm ảnh hưởng đến hiệu lực của các điều khoản còn lại.',
      '8. Mỗi Bên cam kết đã đọc kỹ, hiểu rõ quyền và nghĩa vụ của mình, ký kết hoàn toàn tự nguyện, có đầy đủ năng lực hành vi dân sự và cùng thực hiện nghiêm chỉnh các nội dung đã thỏa thuận.',
      '9. Trình tự ký và hủy: Bên A khóa nội dung hợp đồng; hai Bên ký điện tử trên nền tảng; trước khi khóa, mọi thay đổi chỉ thực hiện qua yêu cầu chỉnh sửa có sự đồng ý của hai Bên; sau khi khóa, áp dụng khoản 4. Hợp đồng được giao kết và có hiệu lực ràng buộc kể từ khi cả hai Bên hoàn tất ký (khoản 3; Điều 400 và Điều 401 Bộ luật Dân sự 2015); căn hộ chuyển sang đã cho thuê khi tiền đặt cọc được ghi nhận. Trước khi cả hai Bên hoàn tất ký, hợp đồng chưa được giao kết nên mỗi Bên có quyền hủy hợp đồng trên hệ thống kèm lý do và Bên kia được thông báo; khi đó căn hộ được mở lại cho thuê và vì chưa có khoản cọc nên không Bên nào chịu chế tài cọc theo khoản 4 Điều 5. Từ khi cả hai Bên đã ký, hợp đồng không hủy được mà chỉ chấm dứt theo Điều 11. Nếu sau khi ký đủ mà tiền đặt cọc chưa được ghi nhận trong thời hạn thanh toán cọc hiển thị trên hệ thống thì thỏa thuận đặt cọc hết hạn, hợp đồng không được kích hoạt và được ghi nhận là đã hủy; trường hợp này không áp dụng chế tài mất hoặc phạt cọc vì chưa có khoản cọc, các thiệt hại khác (nếu có) do hai Bên giải quyết theo khoản 1 và khoản 2 Điều này. Nền tảng chỉ ghi nhận chữ ký, thanh toán và các bước nêu trong hợp đồng này, không phân xử tranh chấp giữa hai Bên.',
      '**10. VAI TRÒ CỦA NỀN TẢNG TH-PROPTECH: TH-PropTech chỉ là bên cung cấp dịch vụ trung gian kỹ thuật cho hai Bên (định danh tài khoản, ký số, kết nối cổng thanh toán, lưu trữ văn bản và chứng cứ, ghi nhận trên sổ cái blockchain). TH-PropTech không phải là một Bên của hợp đồng này, không đại diện, không bảo lãnh và không chịu trách nhiệm thay cho nghĩa vụ của Bên A hoặc Bên B. Tiền thuê, tiền đặt cọc và các khoản thanh toán khác qua cổng thanh toán được chuyển vào tài khoản nhận tiền của Bên nhận (Ví Mộc hoặc tài khoản của Bên đó tại cổng MoMo, ZaloPay) ngay khi cổng thanh toán xác nhận thành công; TH-PropTech không giữ lại, không sử dụng và không khấu trừ các khoản tiền này. Phí dịch vụ nền tảng (nếu có) được thông báo trước và thu bằng hóa đơn riêng, không trừ vào khoản tiền giữa hai Bên. TH-PropTech không hòa giải, không phân xử, không xét xử và không quyết định kết quả tranh chấp; tranh chấp do hai Bên giải quyết theo khoản 1 và khoản 2 Điều này. Việc nhân viên quản trị ghi nhận chấm dứt theo điểm d khoản 8 Điều 11 chỉ là thực hiện căn cứ pháp luật hoặc quyết định của cơ quan có thẩm quyền. Khi một Bên hoặc cơ quan có thẩm quyền yêu cầu theo quy định của pháp luật, TH-PropTech cung cấp dữ liệu và chứng cứ đã lưu để phục vụ việc giải quyết tranh chấp.**',
      '11. Phân biệt hủy và chấm dứt hợp đồng: (a) Hủy hợp đồng áp dụng khi hai Bên chưa ký đủ (chưa Bên nào ký hoặc mới một Bên ký); hợp đồng chưa giao kết theo Điều 400 Bộ luật Dân sự 2015 nên không Bên nào chịu chế tài cọc (khoản 2 Điều 328 Bộ luật Dân sự 2015, khoản 4 Điều 5). (b) Chấm dứt hợp đồng áp dụng từ khi hai Bên đã ký đủ, dù tiền đặt cọc đã hay chưa được ghi nhận; thực hiện theo Điều 11 (thỏa thuận chấm dứt theo Điều 422 hoặc đơn phương chấm dứt theo Điều 428 Bộ luật Dân sự 2015 và Điều 172 Luật Nhà ở 2023). Bên đơn phương chấm dứt không có căn cứ luật định có thể phải bồi thường thiệt hại cho Bên còn lại; khi đã có tiền đặt cọc thì xử lý cọc theo Điều 5 và Điều 11. Trước khi thao tác, nền tảng hiển thị cảnh báo phân biệt hai trường hợp này.',
    ].join('\n'),
    [],
  ],
]
