import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const salonId = z.uuid();
const hairdresserId = z.uuid();
const date = z.iso.date();

export class SalonHoursParamsDto extends createZodDto(z.object({ salonId })) {}
export class SalonDayParamsDto extends createZodDto(z.object({ salonId, date })) {}
export class MemberParamsDto extends createZodDto(z.object({ salonId, hairdresserId })) {}
export class MemberDayParamsDto extends createZodDto(z.object({ salonId, hairdresserId, date })) {}
