import { IsEnum, IsOptional, IsString, IsUUID } from "class-validator";
import { AppointmentModality } from "@prisma/client";

export class CreateAppointmentDto {
  @IsUUID()
  providerId: string;

  @IsUUID()
  serviceId: string;

  // ISO local del cliente (sin Z). Ej: "2026-02-10T06:00:00"
  @IsString()
  startAtLocal: string;

  // IANA TZ del cliente. Ej: "America/Argentina/Mendoza"
  @IsOptional()
  @IsString()
  tz?: string;

  @IsOptional()
  @IsEnum(AppointmentModality)
  modality?: AppointmentModality;
}
