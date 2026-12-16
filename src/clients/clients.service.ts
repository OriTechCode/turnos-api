import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { UpsertClientProfileDto } from "./dto/upsert-client-profile.dto";

@Injectable()
export class ClientsService {
  constructor(private prisma: PrismaService) {}

  async getMyProfile(userId: string) {
    const profile = await this.prisma.clientProfile.findUnique({
      where: { userId },
    });

    if (!profile) throw new NotFoundException("Client profile not found");
    return profile;
  }

  async upsertMyProfile(userId: string, dto: UpsertClientProfileDto) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException("User not found");
    if (user.role !== "CLIENT") {
      throw new BadRequestException("Only CLIENT can have a client profile");
    }

    const existing = await this.prisma.clientProfile.findUnique({
      where: { userId },
    });

    // Normalizar y validar DNI + aplicar inmutabilidad si ya fue cargado
    const incomingDoc =
      dto.document !== undefined
        ? dto.document.replace(/[\s.]/g, "").trim()
        : undefined;

    let finalDocument: string;

    if (existing?.document) {
      // Ya tiene DNI registrado: no se permite modificarlo ni borrarlo
      if (incomingDoc !== undefined && incomingDoc !== existing.document) {
        throw new BadRequestException(
          "El DNI ya fue registrado y no puede modificarse. Ante un error contactá a administración.",
        );
      }
      finalDocument = existing.document;
    } else {
      // Primer guardado de DNI: obligatorio y formato estricto (7 a 9 dígitos)
      if (!incomingDoc || !/^\d{7,9}$/.test(incomingDoc)) {
        throw new BadRequestException(
          "El DNI es obligatorio y debe contener entre 7 y 9 dígitos numéricos",
        );
      }
      if (/^(\d)\1{4,}$/.test(incomingDoc)) {
        throw new BadRequestException("Ingresá un número de DNI válido");
      }
      const duplicatedDoc = await this.prisma.clientProfile.findFirst({
        where: {
          document: incomingDoc,
          NOT: { userId },
        },
        select: { id: true },
      });
      if (duplicatedDoc) {
        throw new ConflictException(
          "Ese número de DNI ya está registrado en otra cuenta.",
        );
      }
      finalDocument = incomingDoc;
    }

    // Validar fecha de nacimiento (no futura ni mayor a 120 años)
    let birthDate: Date | null | undefined = undefined;
    if (dto.birthDate !== undefined) {
      if (!dto.birthDate) {
        birthDate = null;
      } else {
        const parsed = new Date(dto.birthDate);
        if (Number.isNaN(parsed.getTime())) {
          throw new BadRequestException("Fecha de nacimiento inválida");
        }
        const now = new Date();
        const oldest = new Date();
        oldest.setFullYear(now.getFullYear() - 120);
        if (parsed > now) {
          throw new BadRequestException(
            "La fecha de nacimiento no puede ser futura",
          );
        }
        if (parsed < oldest) {
          throw new BadRequestException(
            "Ingresá una fecha de nacimiento válida",
          );
        }
        birthDate = parsed;
      }
    }

    return this.prisma.clientProfile.upsert({
      where: { userId },
      create: {
        userId,
        firstName: dto.firstName.trim(),
        lastName: dto.lastName.trim(),
        phone: dto.phone?.trim() || null,
        birthDate: birthDate ?? null,
        document: finalDocument,
        avatarUrl: dto.avatarUrl,
      },
      update: {
        firstName: dto.firstName.trim(),
        lastName: dto.lastName.trim(),
        phone: dto.phone !== undefined ? dto.phone.trim() || null : undefined,
        birthDate,
        document: finalDocument,
        avatarUrl: dto.avatarUrl,
      },
    });
  }
}
