import { IsEnum, IsOptional, IsString, MaxLength } from "class-validator";
import { AppointmentStatus } from "@prisma/client";

export class UpdateAppointmentStatusDto {
  @IsEnum(AppointmentStatus)
  status: AppointmentStatus;

  @IsOptional()
  @IsString()
  reasonCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  cancellationReason?: string;
}
