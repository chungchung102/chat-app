# Chat 1-1: Spring Boot + React

Cần: JDK 17, Maven, Node.js 20+, Docker (hoặc MongoDB cài sẵn).

1. `docker compose up -d`
2. `cd backend && mvn spring-boot:run`  (cổng 8080)
3. `cd frontend && npm install && npm run dev`  (http://localhost:3000)

Thử: đăng ký 2 tài khoản ở 2 trình duyệt (một cái dùng cửa sổ ẩn danh) rồi nhắn cho nhau.

Khi đưa lên mạng: đặt biến JWT_SECRET (từ 32 ký tự) và dùng HTTPS.

Đăng nhập Google (tuỳ chọn): trong Google Auth Platform tạo client loại "Web application", thêm Authorized JavaScript origins `http://localhost` và `http://localhost:3000` (không cần redirect URI), rồi đặt biến `GOOGLE_CLIENT_ID` trước khi chạy backend.

Quên mật khẩu: bật xác minh 2 bước cho Gmail, tạo App Password, rồi đặt `MAIL_USERNAME` (địa chỉ Gmail) và `MAIL_PASSWORD` (App Password, viết liền) trước khi chạy backend. Không ghi mật khẩu này vào code.

Gọi video (1-1, giữa bạn bè): camera/micro chỉ chạy trên `localhost` hoặc HTTPS. Hiện chỉ dùng STUN; một số mạng cần thêm máy chủ TURN.

Thông báo đẩy: vào Hồ sơ, bấm "Bật thông báo". Chỉ chạy trên `localhost` hoặc HTTPS; khi đưa lên mạng đặt `PUSH_SUBJECT=mailto:email_cua_ban`.

Trợ lý AI: tạo API key tại Google AI Studio, đặt `GEMINI_API_KEY` trước khi chạy backend (đổi model bằng `GEMINI_MODEL`). Không ghi key vào code.
