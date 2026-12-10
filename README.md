# @gxd/license-client — kiểm license trong extension có phí của GXD

Extension có phí **tự kiểm license của chính nó**. Chính sách: **chỉ chạy trong GXD One**.

Thiếu bước này thì khách chép thư mục extension đã cài sang VS Code hoặc máy khác là chạy được, không cần key.

| Tình huống | Kết quả |
|---|---|
| Chạy trong GXD One, có license hợp lệ | Chạy bình thường |
| Chạy trong GXD One, chưa có license | Hiện trang "cần license" + nút **Nhập license**. Nhập đúng key là chạy ngay |
| Chép sang VS Code / editor khác | Hiện "… chỉ chạy trong phần mềm GXD One." |
| Chép sang máy khác (kể cả chép token) | Bị từ chối: token gắn với mã máy |
| Quá hạn dùng offline, không có mạng | Báo cần kết nối mạng để gia hạn |

## Cách hoạt động

1. Lấy token từ GXD One qua lệnh `gxd.license.getToken` (GXD One tự gia hạn trước khi trả). Không có lệnh này nghĩa là không chạy trong GXD One → từ chối.
2. Kiểm chữ ký Ed25519 bằng khoá công khai **nhúng trong extension**: `GXD_LICENSE_PUBLIC_KEYS`, cùng khoá với GXD One.
3. `payload.extensions` phải chứa id của extension.
4. `payload.machine` phải bằng mã máy do **extension tự tính**: sha256(`"gxd-one|"` + MachineGuid), giống hệt GXD One. Không lấy mã máy do host đưa.
5. `payload.exp` chưa qua.

Kết quả đúng được nhớ 10 phút.

## Gắn vào extension

1. Cài thư viện từ git (repo public, không cần đăng nhập), **ghim theo tag**. Repo mẫu `gxd-extension-template` đã khai sẵn dòng này:

   ```bash
   npm install --save git+https://github.com/hoangthanhht/gxd-extension-sdk.git#v1.0.0
   ```

   npm chạy `prepare` để build `dist/`. Thư viện không phụ thuộc gói ngoài lúc chạy, chỉ dùng `vscode`, `crypto`, `child_process`; esbuild của extension gói chung vào `dist/extension.js` (không cần đưa `node_modules` vào VSIX).
   Không chép tay file `.ts` vào extension nữa: khi đổi khoá công khai, chỉ cần đổi tag ở `package.json` rồi `npm install`.
2. Tạo cổng kiểm một lần trong `activate()`:

   ```ts
   import { createGxdLicenseGate } from '@gxd/license-client';

   export function activate(context: vscode.ExtensionContext) {
     const license = createGxdLicenseGate({
       extensionId: 'gxd.ten-extension', // đúng id publisher.name của sản phẩm trên CRM
       productName: 'GXD PDF',
     });
     const provider = new Provider(context, license);
     // ... đăng ký provider/lệnh như cũ
   }
   ```

3. Chặn ở **điểm vào chức năng**. Với custom editor (như GXD PDF), đặt ở đầu `resolveCustomEditor`:

   ```ts
   async resolveCustomEditor(document: PdfDocument, panel: vscode.WebviewPanel, token: vscode.CancellationToken) {
     const check = await this.license.check();
     if (!check.ok) {
       const sub = this.license.renderBlocked(panel.webview, check, async () => {
         sub.dispose();
         await this.resolveCustomEditor(document, panel, token); // có license rồi: mở lại bình thường
       });
       panel.onDidDispose(() => sub.dispose());
       return;
     }
     // ... phần cũ
   }
   ```

   Với lệnh thường thì gọi ở đầu lệnh:

   ```ts
   const check = await license.check();
   if (!check.ok) {
     const ok = check.reason !== 'notGxdOne' && (await license.activate());
     if (!ok) { return vscode.window.showWarningMessage(check.message!); }
   }
   ```

4. Build như cũ. Thư viện là TypeScript thường nên esbuild/tsc gói chung được.

## Kiểm tra trước khi phát hành

- [ ] Trong GXD One có license: chạy được.
- [ ] Xoá license (F1 → "Xoá license extension trên máy này"): bị chặn, nhập lại key thì chạy lại.
- [ ] Chép thư mục extension đã cài sang VS Code (`%USERPROFILE%\.vscode\extensions\`): hiện "chỉ chạy trong phần mềm GXD One".
- [ ] `GXD_LICENSE_PUBLIC_KEYS` trùng với GXD One (`src/vs/platform/gxdLicense/node/gxdLicenseToken.ts`).

## Giới hạn

Code JavaScript của extension đọc và sửa được: người cố tình có thể xoá đoạn kiểm license. Lớp này chặn việc chép và dùng chùa, không chặn bẻ khoá.

Phần có giá trị thật (dữ liệu, tính toán, AI) nên chạy trên máy chủ, mỗi request gửi kèm token để máy chủ kiểm.

## Phát triển thư viện

```bash
npm install
npm test            # build dist/ rồi chạy 11 test: chữ ký, máy, extension, hạn, mã máy, reg query
npm run typecheck
```

### Phát hành bản mới

1. Sửa code, `npm test` đạt.
2. Tăng `version` trong `package.json`, ghi vào `CHANGELOG.md`.
3. Commit, `git tag v<version>`, `git push --follow-tags`.
4. Báo các repo extension đổi tag trong `package.json` và phát hành lại extension.

### Đổi khoá công khai

Máy chủ CRM đổi khoá ký → **thêm** khoá mới vào `GXD_LICENSE_PUBLIC_KEYS` (giữ khoá cũ tới khi token cũ hết hạn), ở **cả hai nơi**:
- repo này: `src/gxdLicenseClient.ts`;
- GXD One: `E:\GXD_Studio\src\vs\platform\gxdLicense\node\gxdLicenseToken.ts` (build + phát hành lại GXD One).

Rồi phát hành bản mới của thư viện như trên.

## Lịch sử

Thư viện trước nằm trong repo GXD One ở `gxd-sdk/license-client/` (chưa commit). Từ 09/12/2026 nguồn chuẩn là repo này.
