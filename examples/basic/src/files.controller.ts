import { Controller, Get, Param, Post, Res, StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import {
  FileProcessingService,
  FileUpload,
  UploadFields,
  type StoredFile,
} from 'nestjs-file-processing';

@Controller()
export class FilesController {
  constructor(private readonly files: FileProcessingService) {}

  @Post('avatars')
  uploadAvatar(@FileUpload('avatar') [avatar]: StoredFile[]) {
    return avatar;
  }

  @Post('documents')
  uploadDocuments(
    @FileUpload('document') documents: StoredFile[],
    @UploadFields('document') fields: Record<string, string>,
  ) {
    return { note: fields.note ?? null, count: documents.length, documents };
  }

  @Get('files/*key')
  async download(@Param('key') key: string | string[], @Res({ passthrough: true }) res: Response) {
    const path = Array.isArray(key) ? key.join('/') : key;
    const signed = await this.files.url(path);
    if (signed) return res.redirect(302, signed);

    const file = await this.files.open(path);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    return new StreamableFile(file.body, { type: file.contentType, length: file.size });
  }
}
