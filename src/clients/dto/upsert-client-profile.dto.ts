import { IsOptional, IsString, IsDateString, MaxLength } from "class-validator";

export class UpsertClientProfileDto {
  @IsString()
  @MaxLength(100)
  firstName: string;

  @IsString()
  @MaxLength(100)
  lastName: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  phone?: string;

  @IsOptional()
  @IsDateString()
  birthDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  document?: string;
  
  @IsOptional()
  @IsString()
  avatarUrl?: string;
}
