import { IsArray, IsBoolean, IsObject, IsOptional, IsString } from "class-validator";

export class UpsertClinicalRecordDto {
  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @IsString()
  anamnesis?: string;

  @IsOptional()
  @IsString()
  physicalExam?: string;

  @IsOptional()
  @IsString()
  diagnosis?: string;

  @IsOptional()
  @IsString()
  treatment?: string;

  @IsOptional()
  @IsString()
  indications?: string;

  @IsOptional()
  @IsString()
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
