import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { personSchema } from '../common/shared.contracts.js';
import {
  addServiceFields,
  isOneHairstyle,
  myServiceSchema,
  oneHairstyle,
  serviceTerms,
} from './my-service.contracts.js';

export const proposeServiceSchema = z
  .object({
    ...addServiceFields,
    note: z.string().trim().max(500).default(''),
    // Pictures of a new hairstyle, already uploaded.
    fileIds: z.array(z.uuid()).max(5).default([]),
  })
  .refine(isOneHairstyle, oneHairstyle)
  .refine((body) => body.fileIds.length === 0 || Boolean(body.hairstyle), {
    path: ['fileIds'],
    message: 'only a new hairstyle takes pictures',
  });

export const serviceProposalSchema = z
  .object({
    id: z.uuid(),
    hairdresser: personSchema,
    hairstyle: myServiceSchema
      .pick({ name: true, description: true, type: true, isOfficial: true, images: true })
      .extend({ id: z.uuid() })
      .meta({ id: 'ProposedHairstyleDto' }),
    ...serviceTerms,
    note: z.string(),
    // Null for a new service. Otherwise what applies today: the hairdresser's own price and
    // duration, or those of the salon when they do not do it yet.
    current: z
      .object({ serviceId: z.uuid(), ...serviceTerms })
      .meta({ id: 'CurrentServiceDto' })
      .nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'ServiceProposalDto' });

export class ProposeServiceDto extends createZodDto(proposeServiceSchema) {}
// Left out: as proposed.
export class ApproveProposalDto extends createZodDto(z.object(serviceTerms).partial()) {}
export class RejectProposalDto extends createZodDto(
  z.object({ reason: z.string().trim().min(1).max(500) }),
) {}
export class ServiceProposalDto extends createZodDto(serviceProposalSchema) {}
export class ServiceProposalPageDto extends createZodDto(pageSchema(serviceProposalSchema)) {}
export class ListProposalsDto extends createZodDto(paginationQuerySchema) {}
export class ProposalParamsDto extends createZodDto(
  z.object({ salonId: z.uuid(), proposalId: z.uuid() }),
) {}
