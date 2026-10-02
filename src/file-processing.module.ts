import { Module } from '@nestjs/common';
import { FileProcessingService } from './file-processing.service.js';
import { FileJobs } from './jobs.js';
import { ConfigurableModuleClass } from './options.js';

@Module({
  providers: [FileProcessingService, FileJobs],
  exports: [FileProcessingService, FileJobs],
})
export class FileProcessingModule extends ConfigurableModuleClass {}
