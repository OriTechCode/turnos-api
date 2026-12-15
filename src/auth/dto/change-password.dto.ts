import { IsString, MaxLength, MinLength } from "class-validator";

export class ChangePasswordDto {
  @IsString()
  @MinLength(6, { message: "La contraseña actual debe tener al menos 6 caracteres" })
  @MaxLength(100)
  currentPassword: string;

  @IsString()
  @MinLength(6, { message: "La nueva contraseña debe tener al menos 6 caracteres" })
  @MaxLength(100)
  newPassword: string;
}
