import { IsOptional, IsString, MaxLength } from "class-validator";

export class RescheduleAppointmentDto {
  @IsString()
  startAtLocal: string;

  @IsOptional()
  @IsString()
  tz?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;
}
