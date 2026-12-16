import {
  IsArray,
  IsBoolean,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from "class-validator";

export class UpsertClinicalRecordDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  anamnesis?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  physicalExam?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  diagnosis?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  treatment?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  indications?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  privateNotes?: string;

  @IsOptional()
  @IsObject()
  vitalSigns?: Record<string, any>;

  @IsOptional()
  @IsArray()
  prescriptions?: Array<Record<string, any>>;

  @IsOptional()
  @IsBoolean()
  finalize?: boolean;
}
