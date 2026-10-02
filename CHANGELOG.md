# Changelog

## 0.1.0 - 2026-10-02

First release.

- `FileProcessingModule.forRoot()` / `forRootAsync()` with named upload profiles.
- `@FileUpload()` and `@UploadFields()` parameter decorators, `FileProcessingService` for programmatic use.
- Streaming multipart parsing with busboy: size limits enforced while streaming, type detection from file contents, SHA-256, UTF-8 file names.
- `LocalStorage` and `S3Storage` (S3, MinIO, Cloudflare R2), presigned download URLs.
- Image profiles: auto-orient, metadata stripping, variants in webp/avif/jpeg/png, LQIP placeholder, pixel limit.
- CSV/XLSX import with Standard Schema validation, Thai header mapping, UTF-8 / Windows-874 detection, error report as CSV.
- In-process job runner with progress over Server-Sent Events.
- `beforeStore` / `afterStore` hooks, with a ClamAV example.
