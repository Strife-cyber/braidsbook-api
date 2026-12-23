import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { PUBLIC_EXTENSION } from '../auth/auth.decorators.js';
import { ProblemDto } from '../common/errors/problem.contracts.js';

const METHODS = ['get', 'put', 'post', 'patch', 'delete'] as const;

export function operationsOf(document: OpenAPIObject) {
  return Object.values(document.paths).flatMap((path) =>
    METHODS.flatMap((method) => path[method] ?? []),
  );
}

export function buildOpenApi(app: NestFastifyApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    // 3.1 can say "this named type or null"; 3.0 cannot.
    .setOpenAPIVersion('3.1.0')
    .setTitle('Braidsbook API')
    .setVersion('0.1.0')
    .addBearerAuth()
    .build();
  const document = cleanupOpenApiDoc(
    SwaggerModule.createDocument(app, config, {
      extraModels: [ProblemDto],
      operationIdFactory: (controller, method) =>
        `${controller.replace(/Controller$/, '')}_${method}`,
    }),
  );
  for (const operation of operationsOf(document)) {
    const extensions = operation as unknown as Record<string, unknown>;
    operation.security = extensions[PUBLIC_EXTENSION] === true ? [] : [{ bearer: [] }];
    delete extensions[PUBLIC_EXTENSION];
    operation.responses.default = {
      description: 'Any error',
      content: {
        'application/problem+json': { schema: { $ref: '#/components/schemas/ProblemDto' } },
      },
    };
  }
  return document;
}
