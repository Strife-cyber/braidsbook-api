import { createZodDto } from 'nestjs-zod';
import { paginationQuerySchema } from '../common/pagination/pagination.js';

export class FavoritesQueryDto extends createZodDto(paginationQuerySchema) {}
