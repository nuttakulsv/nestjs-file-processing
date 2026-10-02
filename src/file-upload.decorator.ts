import {
  createParamDecorator,
  Injectable,
  type ExecutionContext,
  type PipeTransform,
} from '@nestjs/common';
import type { IncomingMessage } from 'node:http';
import { FileProcessingService } from './file-processing.service.js';
import type { StoredFile } from './options.js';

interface UploadRequest {
  profile: string;
  req: IncomingMessage;
}

@Injectable()
export class FileUploadPipe implements PipeTransform<UploadRequest, Promise<StoredFile[]>> {
  constructor(private readonly files: FileProcessingService) {}

  async transform({ req, profile }: UploadRequest): Promise<StoredFile[]> {
    return (await this.files.parseUpload(req, profile)).files;
  }
}

@Injectable()
export class UploadFieldsPipe implements PipeTransform<
  UploadRequest,
  Promise<Record<string, string>>
> {
  constructor(private readonly files: FileProcessingService) {}

  async transform({ req, profile }: UploadRequest): Promise<Record<string, string>> {
    return (await this.files.parseUpload(req, profile)).fields;
  }
}

const UploadRequestParam = createParamDecorator(
  (profile: string, ctx: ExecutionContext): UploadRequest => ({
    profile,
    req: ctx.switchToHttp().getRequest<IncomingMessage>(),
  }),
);

/** Parses the multipart body with the named profile and injects the stored files. */
export const FileUpload = (profile: string): ParameterDecorator =>
  UploadRequestParam(profile, FileUploadPipe);

/**
 * Text fields of the same multipart body. Nest resolves parameters concurrently, so
 * `@Body()` would run before the body is parsed; use this next to `@FileUpload()` instead.
 */
export const UploadFields = (profile: string): ParameterDecorator =>
  UploadRequestParam(profile, UploadFieldsPipe);
