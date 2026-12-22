import { Global, Module } from '@nestjs/common';
import { Clock, SystemClock } from './clock/clock.js';
import { FileUrls } from './files/file-urls.js';

@Global()
@Module({
  providers: [{ provide: Clock, useClass: SystemClock }, FileUrls],
  exports: [Clock, FileUrls],
})
export class CommonModule {}
