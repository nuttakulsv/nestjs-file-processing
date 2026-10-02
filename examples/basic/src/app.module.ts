import { S3Client } from '@aws-sdk/client-s3';
import { Module } from '@nestjs/common';
import { FileProcessingModule, LocalStorage, type FileStorage } from 'nestjs-file-processing';
import { S3Storage } from 'nestjs-file-processing/s3';
import { clamavHook } from './clamav.js';
import { FilesController } from './files.controller.js';
import { ImportsController } from './imports.controller.js';
import { profiles } from './profiles.js';

function createStorage(env: NodeJS.ProcessEnv): FileStorage {
  if (env.S3_BUCKET) {
    return new S3Storage({
      bucket: env.S3_BUCKET,
      client: new S3Client({
        region: env.S3_REGION ?? 'us-east-1',
        endpoint: env.S3_ENDPOINT,
        // MinIO and most self-hosted S3 servers need path-style URLs.
        forcePathStyle: Boolean(env.S3_ENDPOINT),
      }),
    });
  }
  return new LocalStorage({ root: env.UPLOAD_DIR ?? 'uploads' });
}

@Module({
  imports: [
    FileProcessingModule.forRootAsync({
      useFactory: () => ({
        storage: createStorage(process.env),
        profiles,
        jobs: { concurrency: 2 },
        hooks: process.env.CLAMAV_HOST
          ? clamavHook({
              host: process.env.CLAMAV_HOST,
              port: Number(process.env.CLAMAV_PORT ?? 3310),
            })
          : undefined,
      }),
    }),
  ],
  controllers: [FilesController, ImportsController],
})
export class AppModule {}
