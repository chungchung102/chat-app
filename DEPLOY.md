# Deploy miễn phí: Cloudflare (giao diện) + Render (backend) + MongoDB Atlas

1. **Atlas**: tạo cluster Free, tạo database user (mật khẩu mạnh), Network Access thêm `0.0.0.0/0`. Lấy chuỗi kết nối và thêm tên database `/chat` trước dấu `?`.
2. **GitHub**: đẩy thư mục này lên một repo **private** (`Dockerfile` nằm ở gốc repo).
3. **Gửi thư quên mật khẩu** (Render Free chặn SMTP): đăng nhập Gmail dùng để gửi, mở https://script.google.com → New project, dán nội dung `mail-script.gs`. Vào Project Settings → Script properties, thêm `MAIL_SECRET` là một chuỗi ngẫu nhiên dài. Deploy → New deployment → Web app, **Execute as: Me**, **Who has access: Anyone**, cấp quyền gửi thư, rồi sao chép URL kết thúc bằng `/exec`. Sửa script thì phải tạo phiên bản mới trong Manage deployments.
4. **Render**: New → Web Service → chọn repo → Language: Docker → Instance: Free. Thêm biến môi trường:

| Biến | Giá trị |
|---|---|
| `MONGODB_URI` | chuỗi kết nối Atlas |
| `JWT_SECRET` | chuỗi ngẫu nhiên, ít nhất 32 ký tự |
| `MAIL_SCRIPT_URL` | URL `/exec` của script |
| `MAIL_SCRIPT_SECRET` | đúng chuỗi `MAIL_SECRET` |
| `GEMINI_API_KEY` | key Gemini mới |
| `PUSH_SUBJECT` | `mailto:email_cua_ban` |

`PORT` do Render tự đặt.

5. **Cloudflare**: ghi địa chỉ Render vào `BACKEND_URL` trong `frontend/wrangler.jsonc`, đẩy lên GitHub. Vào Workers & Pages → Create → import repo, đặt tên `chat-app`, Root directory `frontend`, Build command `npm run build`, Deploy command `npx wrangler deploy`.
6. **Render**: thêm biến `APP_ORIGIN` = địa chỉ Cloudflare (`https://chat-app.<tai-khoan>.workers.dev`, không có `/` cuối). Thiếu biến này thì không chat được.
7. **Google Auth Platform**: thêm địa chỉ Cloudflare đó vào Authorized JavaScript origins.

Người dùng truy cập bằng địa chỉ Cloudflare.

Giới hạn gói Free: ngủ sau 15 phút không có truy cập, mở lại mất khoảng 1 phút; CPU yếu. Không load test trên đó.
