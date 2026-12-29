# INF1003 · Bài 5

## Mở bài trên máy chủ

1. Chạy migration `086_inf1003_lab5.sql` qua trình migration hiện tại. Khởi động backend và build frontend cùng phiên bản. Giữ thư mục `backend/src/modules/learning/lab5` trong bản phát hành. API ghép các module theo thứ tự trong `launcher()` và trả đúng một tệp CRLF qua endpoint có kiểm tra quyền môn.
2. Đặt `PUBLIC_APP_URL` thành origin HTTPS công khai của web. Nếu dùng AI chung, đặt `INF1003_AI_ENCRYPTION_KEY` bằng 32 byte ngẫu nhiên mã hóa base64, ví dụ đầu ra của `openssl rand -base64 32`. Lưu khóa trong kho bí mật của máy chủ và dùng chung giữa các replica. Thay khóa này yêu cầu nhập lại key DeepSeek.
3. Mở `/admin-tool.html#lab-ai` bằng tài khoản quản trị. Lưu key DeepSeek, kiểm tra kết nối rồi bật AI BDU. Kiểm tra kết nối gửi một yêu cầu thật tới DeepSeek. Hạn mức mặc định là 10 lượt mỗi MSSV và 200 lượt toàn hệ thống mỗi ngày theo giờ Việt Nam. Lượt lỗi cũng được tính. Tắt AI, thay key hoặc thu hồi sẽ kết thúc các phiên AI hiện tại.
4. Tại `/learning/INF1003/guides/bai-5`, đăng nhập bằng sinh viên có môn INF1003 để tải file. Hai chế độ cá nhân và cục bộ vẫn dùng được khi AI chung tắt. Bài 2 tiếp tục dùng kho script và cơ chế cấp key độc lập.

## Bản vá Windows

Khi mở, tệp có số phiên bản gửi số bản hiện tại đến `POST /api/learning/courses/INF1003/guides/bai-5/updates` trước khi chọn tài khoản AWS. Tệp được cấp qua endpoint tải có kiểm tra quyền môn. Mã dùng chung cho bản cài chỉ cho phép lấy bản vá khi Bài 5 đang mở, không cấp quyền AI, quyền quản trị hay phiên đăng nhập. Mã này được dẫn xuất từ `INF1003_AI_ENCRYPTION_KEY` trên máy chủ. Khi đổi khóa, cần cấp lại tệp để tiếp tục nhận bản vá.

Trình cập nhật xác minh chữ ký RSA-3072/SHA-256 của cả số phiên bản và mã PowerShell, chỉ áp dụng phiên bản cao hơn. Gói đã kiểm tra nằm tại `%LOCALAPPDATA%\BDU\INF1003\lab5\release-v1.json`. Bản trước có đuôi `.previous`. Nếu máy chủ không phản hồi, dùng bản hợp lệ mới nhất trên máy. Bản cài gốc và thư mục trạng thái từng lab được giữ riêng. Bản cũ chưa có trình cập nhật cần thay một lần.

### Phát hành bản vá

1. Sửa các module trong `appSource()` hoặc prompt. Giữ nguyên giao diện `Invoke-LabMain` để bản cài cũ gọi được. Phần khởi động `start.cmd` và `update.ps1` nằm ngoài gói vá.
2. Trên đúng tài khoản Windows giữ khóa CNG `BDU-INF1003-Update-v1`, chạy `powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/sign-inf1003-update.ps1 -Version N` với N là số nguyên lớn hơn phiên bản hiện tại trong `release.json`. Khóa riêng nằm trong kho khóa của tài khoản Windows, không đưa lên Git hoặc VPS. Mất khóa hoặc thay khóa công khai yêu cầu cấp lại tệp.
3. Chạy kiểm thử, commit `release.json` cùng thay đổi và triển khai backend. Backend kiểm chữ ký trước khi cấp file hoặc bản vá. Mở lại file cũ để xác minh phiên bản trên thanh tiêu đề. Nếu phải hoàn tác ứng dụng, ký lại mã ổn định với số phiên bản lớn hơn.

## Chuẩn bị ứng dụng

- Dùng thư mục hoặc ZIP tin cậy với hai thư mục frontend và backend, mỗi thư mục là một Docker build context độc lập. Không đưa thông tin đăng nhập vào source. Công cụ bỏ qua file ẩn, .env, PEM, node_modules và môi trường Python ảo.
- Ưu tiên Dockerfile của từng tầng. Có thể sinh Dockerfile cho HTML tĩnh, npm build ra dist hoặc build, npm start, server.js, index.js, FastAPI hoặc Flask có requirements.txt và biến app trong main.py hoặc app.py. Compose dùng làm dữ liệu phân tích, các dịch vụ phụ trong Compose không được triển khai tự động.
- Frontend cần chuyển tiếp /api/ đến BACKEND_URL. Backend lắng nghe trên 0.0.0.0, đọc DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD và tự tạo schema trong MySQL trống. Cung cấp đường dẫn GET kiểm tra API và đọc DB qua frontend. Nếu dùng ảnh, ứng dụng cần sử dụng IAM role, S3_BUCKET, S3_PREFIX, AWS_REGION và hỗ trợ một đường dẫn GET đọc ảnh. Thư mục sample-images có thể chứa ảnh JPG, PNG, GIF hoặc WebP.
- Chọn bucket cùng Region và thuộc tài khoản AWS hiện tại. Chủ tài khoản phải có quyền liệt kê phiên bản, đọc, ghi và xóa dữ liệu lab. Bucket có Object Lock, chính sách từ chối hoặc khóa KMS riêng có thể cần cấu hình quyền bổ sung. Công cụ không sửa chính sách bucket.
- Mọi mô hình dùng CodeBuild và ECR riêng của lab để không cần Docker trên Windows. Hai bản EC2 chạy Docker trực tiếp trên máy ảo. Hai bản ECS chạy task Fargate. Bản thứ 5 (`EC2 + ECS · Có ALB`) dựng song song cả hai phương án EC2 (2 ALB + ASG) và ECS Fargate (2 ALB + Auto Scaling) độc lập trong cùng VPC, dùng chung NAT, RDS MySQL, S3 và ECR. Mạng dùng một NAT Gateway chung. Không dùng cho dữ liệu thật vì web công khai qua HTTP.

## Khu vực, tên và thứ tự tạo tài nguyên

Menu hiển thị tên AWS kèm mã Region, mặc định là Asia Pacific (Singapore). Lab mới dùng tên ở Bài 3 cho các tài nguyên tương ứng. Khi phát hiện tên đã dùng hoặc thiếu quyền kiểm tra tên, chương trình thêm mã lượt lab vào các tên cần duy nhất. ECR, ECS và tên stack luôn có mã lab. Mỗi AZ có bảng định tuyến private riêng, dùng chung một NAT. ALB nội bộ nằm trong hai subnet BE.

Sau khi có mạng, chương trình tạo stack `database` (RDS) và `edge` (NAT, Target Group, ALB nếu có) song song. CodeBuild đẩy image lên ECR. Khi `edge` sẵn sàng, EC2 có thể khởi động, cài Docker và thử tải image trong lúc RDS còn tạo. Chỉ máy BE được đọc endpoint trong output của stack `database` đúng lượt và lấy mật khẩu từ Secrets Manager. ASG có thời gian chờ kiểm tra sức khỏe ban đầu để tránh thay máy trong lúc khởi tạo. ECS nhận endpoint qua biến môi trường nên vẫn cần RDS trước khi tạo service. Chỉ kiểm tra website sau khi RDS và ứng dụng đã sẵn sàng.

Lượt cũ đã có RDS trong stack `base` giữ nguyên cấu trúc khi tiếp tục. Lượt mới xóa `ecs` (nếu có) và `compute` trước `edge` và `database`, sau đó mới xóa mạng và secret của `base`.

## Tiếp tục và dọn dẹp

Trạng thái nằm trong `%LOCALAPPDATA%\BDU\INF1003\lab5\<runId>`. Giữ thư mục đến khi dọn xong. Mở lại file, chọn đúng tài khoản và Region. Mục 6 tiếp tục hoặc mở lại lab. Với ECS không ALB, dùng mục mở web để tra lại IP mới nhất sau khi AWS thay task.

Mục 7 yêu cầu nhập DELETE. Kiểm tra đúng mã lab vì RDS bị xóa không có snapshot cuối. Bucket có sẵn được giữ lại. Chỉ dữ liệu dưới `bdu-lab/<runId>/images/` bị xóa trong bucket này. Khi AWS từ chối thao tác, khắc phục quyền rồi chọn dọn lại. Nếu mất trạng thái máy, đối chiếu các stack `bdu-lab5-<runId>-*` với tag Project và Deployment trong CloudFormation trước khi xử lý thủ công.

## Kiểm thử

- Với PostgreSQL thử nghiệm đã migrate và biến môi trường kiểm thử của repo, chạy `node scripts/run-explicit-suite.mjs tests/inf1003-lab5.test.js tests/inf1003-deploy.test.js tests/test-course-guides.js tests/test-admin-tool-flow.js` trên POSIX.
- Trên Windows, `node --test tests/inf1003-lab5.test.js` kiểm tra file tải và chạy fixture PowerShell không gọi AWS. Phần DB được bỏ qua nếu chưa có môi trường test riêng.
- Chạy `npm run test --workspace=@bdu/frontend -- guides.test.jsx`. Đo thời gian, phí thực tế và xác minh dọn sạch tài nguyên cần một lượt triển khai thật có tính phí.
