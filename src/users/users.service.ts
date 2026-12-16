import { Injectable, BadRequestException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { Role } from "@prisma/client";
import { IANAZone } from "luxon";
import * as bcrypt from "bcrypt";

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  findByEmail(email: string) {
    return this.prisma.user.findUnique({ where: { email } });
  }

  findById(id: string) {
    return this.prisma.user.findUnique({ where: { id } });
  }

  updatePassword(id: string, passwordHash: string) {
    return this.prisma.user.update({
      where: { id },
      data: { password: passwordHash },
      select: { id: true, email: true, role: true },
    });
  }

  createUser(params: { email: string; password: string; role: Role }) {
    return this.prisma.user.create({ data: params });
  }

  async createProvider(params: {
    email: string;
    password: string;
    displayName?: string;
    specialtyId?: string;
    timeZone?: string;
  }) {
    const existing = await this.findByEmail(params.email);
    if (existing) throw new BadRequestException("El correo ya está registrado");

    const resolvedTz = params.timeZone?.trim() || "America/Argentina/Mendoza";
    if (!IANAZone.isValidZone(resolvedTz)) {
      throw new BadRequestException("La zona horaria IANA ingresada no es válida");
    }

    const hash = await bcrypt.hash(params.password, 10);

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: params.email,
          password: hash,
          role: Role.PROVIDER,
        },
        select: { id: true, email: true, role: true, createdAt: true },
      });

      const displayName =
        params.displayName?.trim() || params.email.split("@")[0];

      const providerProfile = await tx.providerProfile.create({
        data: {
          userId: user.id,
          displayName,
          specialtyId: params.specialtyId || undefined,
          timeZone: resolvedTz,
        },
        include: {
          specialty: true,
        },
      });

      return { ...user, providerProfile };
    });
  }
}
