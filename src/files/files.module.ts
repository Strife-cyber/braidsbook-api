import { Module } from '@nestjs/common';
import { FileController } from './file.controller.js';
import { FileService } from './file.service.js';
import { ObjectStorage } from './object-storage.js';

@Module({
  controllers: [FileController],
  providers: [FileService, ObjectStorage],
  exports: [FileService],
})
export class FilesModule {}
