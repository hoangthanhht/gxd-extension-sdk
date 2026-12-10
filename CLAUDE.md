# CLAUDE.md — gxd-extension-sdk (thư viện dùng chung cho extension GXD One)

Rule chung ở `C:\Users\HT\.claude\CLAUDE.md`.

## Tổng quan

Repo **public** `hoangthanhht/gxd-extension-sdk` (chuyển public 10/12/2026 để dev/CI của repo extension `npm install` được mà không cần quyền; nội dung chỉ là khoá công khai + code kiểm chữ ký, vốn đã nằm trong mọi VSIX). **Không bao giờ commit bí mật vào đây.** Hiện có 1 gói ở gốc repo: **`@gxd/license-client`** — extension có phí tự kiểm token license Ed25519 của CRM (chính sách "chỉ chạy trong GXD One"). Chi tiết cách dùng: `README.md`.
Extension cài bằng git dependency ghim tag: `"@gxd/license-client": "git+https://github.com/hoangthanhht/gxd-extension-sdk.git#v1.0.0"`; npm chạy `prepare` để build `dist/`. Không dùng GitHub Packages (token `gh` trên máy không có scope `write:packages`).
Bản cũ (chưa commit) ở `E:\GXD_Studio\gxd-sdk\license-client` — từ 09/12/2026 repo này là nguồn chuẩn.

## Build

```powershell
npm install
npm test          # build dist + 11 test
npm run typecheck
```

## Phát hành

Tăng `version`, ghi `CHANGELOG.md`, commit, `git tag v<version>`, `git push --follow-tags`. Báo các repo extension đổi tag.

## Encoding

`.ts`/`.json`/`.mjs` UTF-8 không BOM, LF (`.gitattributes`).

## Bẫy đã biết

- Đổi khoá công khai CRM: sửa ở CẢ `src/gxdLicenseClient.ts` lẫn `E:\GXD_Studio\src\vs\platform\gxdLicense\node\gxdLicenseToken.ts`; thêm khoá mới, không xoá khoá cũ sớm.

## Ghi chú tích luỹ

(Thêm ghi chú mới ở đây, kèm ngày.)
