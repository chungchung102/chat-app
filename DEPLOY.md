# Deploy miễn phí: Cloudflare (giao diện) + Render (backend) + MongoDB Atlas

1. **Atlas**: tạo cluster Free, tạo database user (mật khẩu mạnh), Network Access thêm `0.0.0.0/0`. Lấy chuỗi kết nối và thêm tên database `/chat` trước dấu `?`.
2. **GitHub**: đẩy thư mục này lên một repo **private** (`Dockerfile` nằm ở gốc repo).
3. **Brevo** (gửi mã quên mật khẩu, vì Render Free chặn SMTP): xác minh địa chỉ gửi, tạo API key.
4. **Render**: New → Web Service → chọn repo → Language: Docker → Instance: Free. Thêm biến môi trường:

| Biến | Giá trị |
|---|---|
| `MONGODB_URI` | chuỗi kết nối Atlas |
| `JWT_SECRET` | chuỗi ngẫu nhiên, ít nhất 32 ký tự |
| `MAIL_USERNAME` | địa chỉ gửi đã xác minh ở Brevo |
| `BREVO_API_KEY` | key Brevo |
| `GEMINI_API_KEY` | key Gemini mới |
| `PUSH_SUBJECT` | `mailto:email_cua_ban` |

`PORT` do Render tự đặt.

5. **Cloudflare**: ghi địa chỉ Render vào `BACKEND_URL` trong `frontend/wrangler.jsonc`, đẩy lên GitHub. Vào Workers & Pages → Create → import repo, đặt tên `chat-app`, Root directory `frontend`, Build command `npm run build`, Deploy command `npx wrangler deploy`.
6. **Render**: thêm biến `APP_ORIGIN` = địa chỉ Cloudflare (`https://chat-app.<tai-khoan>.workers.dev`, không có `/` cuối). Thiếu biến này thì không chat được.
7. **Google Auth Platform**: thêm địa chỉ Cloudflare đó vào Authorized JavaScript origins.

Người dùng truy cập bằng địa chỉ Cloudflare.

Giới hạn gói Free: ngủ sau 15 phút không có truy cập, mở lại mất khoảng 1 phút; CPU yếu. Không load test trên đó.
