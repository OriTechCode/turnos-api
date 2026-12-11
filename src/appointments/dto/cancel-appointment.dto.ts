import { IsOptional, IsString, MaxLength } from "class-validator";

export class CancelAppointmentDto {
  @IsOptional()
  @IsString()
  reasonCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}
