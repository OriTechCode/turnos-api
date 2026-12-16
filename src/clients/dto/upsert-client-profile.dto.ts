import {
  IsOptional,
  IsString,
  IsDateString,
  MaxLength,
  MinLength,
  Matches,
} from "class-validator";

export class UpsertClientProfileDto {
  @IsString()
  @MinLength(2, { message: "El nombre debe tener al menos 2 caracteres" })
  @MaxLength(80, { message: "El nombre no puede superar los 80 caracteres" })
  firstName: string;

  @IsString()
  @MinLength(2, { message: "El apellido debe tener al menos 2 caracteres" })
  @MaxLength(80, { message: "El apellido no puede superar los 80 caracteres" })
  lastName: string;

  @IsOptional()
  @IsString()
  @MaxLength(20, { message: "El teléfono no puede superar los 20 caracteres" })
  @Matches(/^$|^[+\d\s\-()]{7,20}$/, {
    message: "Ingresá un teléfono válido (7 a 20 caracteres numéricos)",
  })
  phone?: string;

  @IsOptional()
  @IsDateString({}, { message: "Ingresá una fecha de nacimiento válida" })
  birthDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(12, { message: "El DNI no puede superar los 9 dígitos" })
  document?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  avatarUrl?: string;
}
