import { IsEmail, IsString, MaxLength, MinLength } from "class-validator";

export class RegisterDto {
  @IsEmail({}, { message: "Ingresá un correo electrónico válido" })
  @MaxLength(150)
  email: string;

  @IsString()
  @MinLength(6, { message: "La contraseña debe tener al menos 6 caracteres" })
  @MaxLength(100, { message: "La contraseña no puede superar los 100 caracteres" })
  password: string;
}
