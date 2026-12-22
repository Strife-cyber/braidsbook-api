import { Global, Module } from '@nestjs/common';
import { JobService } from './jobs.service.js';

@Global()
@Module({ providers: [JobService], exports: [JobService] })
export class JobsModule {}
