import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { memberStatusSchema, personSchema } from '../common/shared.contracts.js';
import { myServiceSchema, serviceTerms } from './my-service.contracts.js';

export const managedServiceSchema = myServiceSchema
  .extend({
    // Everyone who does it, also those clients cannot book right now.
    hairdressers: z.array(
      personSchema
        .extend({
          status: memberStatusSchema,
          price: serviceTerms.price,
          durationMinutes: z.number().int(),
        })
        .meta({ id: 'ManagedServiceHairdresserDto' }),
    ),
  })
  .meta({ id: 'ManagedServiceDto' });

const ids = z.array(z.uuid()).max(200);

export class ManagedServiceDto extends createZodDto(managedServiceSchema) {}
export class ManagedServiceListDto extends createZodDto(z.array(managedServiceSchema)) {}
export class ServiceStaffDto extends createZodDto(z.object({ hairdresserIds: ids })) {}
export class StaffServicesDto extends createZodDto(z.object({ serviceIds: ids })) {}
export class ServiceTermsDto extends createZodDto(z.object(serviceTerms)) {}
export class SalonServiceParamsDto extends createZodDto(
  z.object({ salonId: z.uuid(), serviceId: z.uuid() }),
) {}
export class SalonStaffParamsDto extends createZodDto(
  z.object({ salonId: z.uuid(), hairdresserId: z.uuid() }),
) {}
export class SalonServiceStaffParamsDto extends createZodDto(
  z.object({ salonId: z.uuid(), serviceId: z.uuid(), hairdresserId: z.uuid() }),
) {}
