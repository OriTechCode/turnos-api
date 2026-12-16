import {
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";

export class CreateServiceDto {
  @IsString()
  @MinLength(2, { message: "El nombre debe tener al menos 2 caracteres" })
  @MaxLength(100, { message: "El nombre no puede superar los 100 caracteres" })
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  description?: string;

  @IsInt()
  @Min(5, { message: "La duración mínima es de 5 minutos" })
  @Max(480, { message: "La duración máxima es de 480 minutos (8 horas)" })
  durationMinutes: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(120, { message: "El descanso máximo es de 120 minutos" })
  bufferMinutes?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(10000000)
  price?: number;

  @IsOptional()
  @IsBoolean()
  allowVirtual?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
