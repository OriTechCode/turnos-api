import { IsEmail, IsString, MaxLength } from "class-validator";

export class LoginDto {
  @IsEmail({}, { message: "Ingresá un correo electrónico válido" })
  @MaxLength(150)
  email: string;

  @IsString()
  @MaxLength(100)
  password: string;
}
