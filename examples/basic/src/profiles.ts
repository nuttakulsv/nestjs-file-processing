import type { UploadProfile } from 'nestjs-file-processing';

export const profiles = {
  avatar: {
    maxFileSize: '5MB',
    accept: ['image/jpeg', 'image/png', 'image/webp'],
    image: {
      variants: {
        thumb: { width: 128, height: 128, fit: 'cover', format: 'webp' },
        medium: { width: 640, format: 'webp', quality: 80 },
      },
    },
  },
  document: {
    field: 'files',
    maxFiles: 5,
    maxFileSize: '20MB',
    accept: ['application/pdf', 'image/jpeg', 'image/png'],
  },
  import: {
    maxFileSize: '50MB',
    accept: ['text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  },
} satisfies Record<string, UploadProfile>;
