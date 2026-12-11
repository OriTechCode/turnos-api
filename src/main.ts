import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { ValidationPipe } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { WinstonModule, utilities as nestWinstonModuleUtilities } from "nest-winston";
import * as winston from "winston";
import { json, urlencoded } from "express";
async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    logger: WinstonModule.createLogger({
      transports: [
        new winston.transports.Console({
          format: winston.format.combine(
            winston.format.timestamp(),
            nestWinstonModuleUtilities.format.nestLike("TurnoSalud", { colors: true, prettyPrint: true }),
          ),
        }),
      ],
    }),
  });

  app.use(json({ limit: "2mb" }));
  app.use(urlencoded({ extended: true, limit: "2mb" }));

  // CORS para frontend (local + producción vía CORS_ORIGIN separado por comas)
  const extraOrigins = (process.env.CORS_ORIGIN || "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  app.enableCors({
    origin: [
      "http://localhost:3001", // Next.js local
      "http://localhost:5173", // Vite local
      ...extraOrigins,
    ],
    credentials: true,
  });

  // Validación global con transform activado
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true, // Automáticamente transforma payloads según los tipos DTO
    }),
  );

  // Swagger setup
  const config = new DocumentBuilder()
    .setTitle("TurnoSalud API")
    .setDescription("API para la gestión de turnos")
    .setVersion("1.0")
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup("api", app, document);

  await app.listen(process.env.PORT ?? 3000);
}

bootstrap();
