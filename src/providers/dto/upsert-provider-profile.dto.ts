import {
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";

export class UpsertProviderProfileDto {
  @IsString()
  @MinLength(2, { message: "El nombre debe tener al menos 2 caracteres" })
  @MaxLength(100, { message: "El nombre no puede superar los 100 caracteres" })
  displayName: string;

  @IsOptional()
  @IsString()
  specialtyId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  specialty?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  timeZone?: string; // IANA timezone (validado con Luxon en el servicio)

  @IsOptional()
  @IsString()
  @MaxLength(40, { message: "La matrícula no puede superar los 40 caracteres" })
  licenseNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(600000, { message: "La imagen de firma supera el tamaño máximo permitido" })
  @Matches(/^$|^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, {
    message: "La firma debe ser una imagen válida (PNG, JPG o WEBP)",
  })
  signatureUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500, { message: "La biografía no puede superar los 500 caracteres" })
  bio?: string;
}
