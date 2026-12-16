import { IsEmail, IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class CreateProviderDto {
  @IsEmail({}, { message: "Ingresá un correo electrónico válido" })
  @MaxLength(150)
  email: string;

  @IsString()
  @MinLength(6, { message: "La contraseña debe tener al menos 6 caracteres" })
  @MaxLength(100)
  password: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  displayName?: string;

  @IsOptional()
  @IsString()
  specialtyId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  timeZone?: string;
}
