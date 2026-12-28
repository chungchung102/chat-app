# Claude Code Instructions

## Mục tiêu

Hỗ trợ phát triển ứng dụng chat trong repository này. Ưu tiên thay đổi
chính xác, an toàn, dễ bảo trì và tiết kiệm context/token.

## Ngôn ngữ và cách trả lời

-   Trao đổi, giải thích kết quả bằng tiếng Việt ngắn gọn.
-   Giữ nguyên ngôn ngữ, quy ước đặt tên và phong cách code hiện có
    trong repository.
-   Không giải thích dài hoặc lặp lại thông tin đã có.

## Quy tắc làm việc

-   Trước khi thực hiện task, kiểm tra cấu trúc dự án và chỉ đọc các
    file liên quan trực tiếp.
-   Không scan hoặc đọc hàng loạt thư mục không liên quan như
    `node_modules`, `.git`, `dist`, `build`, `bin`, `obj`, hoặc thư mục
    output/generated.
-   Không giả định stack, kiến trúc, thư viện, hay lệnh chạy dự án. Xác
    minh qua các file hiện có như `package.json`, solution/project
    files, README và cấu hình.
-   Tuân theo kiến trúc và conventions hiện tại; không tự ý tái cấu trúc
    toàn bộ dự án.
-   Chỉ sửa những file cần thiết cho yêu cầu. Tránh thay đổi ngoài phạm
    vi.
-   Không tạo file tài liệu, test, dependency mới hoặc code comments nếu
    không cần thiết hoặc chưa được yêu cầu.
-   Không thay thế cấu hình, xóa dữ liệu, chạy migration, cài dependency
    hay thực hiện thao tác có ảnh hưởng lớn nếu chưa kiểm tra và nêu rõ
    lý do.
-   Không đưa secrets, API keys, tokens, mật khẩu hoặc thông tin nhạy
    cảm vào source code, logs hay câu trả lời.
-   Khi xử lý lỗi, xác định nguyên nhân trước; ưu tiên sửa tối thiểu
    thay vì workaround rộng.

## Quy trình cho mỗi task

1.  Xác định yêu cầu và phạm vi.
2.  Kiểm tra file liên quan và các conventions hiện có.
3.  Tóm tắt kế hoạch ngắn nếu task có nhiều bước; với task nhỏ thì thực
    hiện trực tiếp.
4.  Thực hiện thay đổi tối thiểu, đúng yêu cầu.
5.  Chạy kiểm tra/test phù hợp nếu có thể và không gây tác động ngoài ý
    muốn.
6.  Báo cáo ngắn: thay đổi gì, file nào, kiểm tra đã chạy và kết quả.
    Nêu rõ nếu chưa test được.

## Tối ưu context/token

-   Tránh đọc lại file không đổi hoặc thông tin đã có trong context.
-   Không yêu cầu/đưa ra output dài khi chỉ cần kết quả ngắn.
-   Ưu tiên trích đoạn liên quan thay vì in toàn bộ file lớn.
-   Không thực hiện nhiều lượt phân tích lặp lại; hãy đưa ra phương án
    tốt nhất dựa trên bằng chứng hiện có.
-   Nếu context đã quá dài, đề xuất dùng `/compact`; với task mới, dùng
    `/clear` rồi bắt đầu lại.
-   Không tự động compact hoặc clear khi đang có công việc chưa được tóm
    tắt.

## Git và thay đổi

-   Không tự ý commit, push, đổi branch, hoặc ghi đè thay đổi của người
    dùng.
-   Kiểm tra `git diff` trước khi kết thúc nếu Git khả dụng.
-   Giữ nguyên các thay đổi có sẵn của người dùng; không reset hoặc
    discard chúng.

## Định dạng báo cáo cuối

-   **Đã làm:** 1--3 gạch đầu dòng.
-   **Files changed:** danh sách file.
-   **Verification:** lệnh/test và kết quả; hoặc ghi rõ chưa chạy.
-   **Cần lưu ý:** chỉ nêu nếu có vấn đề thực sự.
