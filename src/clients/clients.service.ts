import { Injectable, NotFoundException, BadRequestException } from "@nestjs/common";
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
    if (user.role !== "CLIENT") throw new BadRequestException("Only CLIENT can have a client profile");

    const birthDate = dto.birthDate ? new Date(dto.birthDate) : undefined;

    return this.prisma.clientProfile.upsert({
      where: { userId },
      create: {
        userId,
        firstName: dto.firstName,
        lastName: dto.lastName,
        phone: dto.phone,
        birthDate: birthDate,
        document: dto.document,
        avatarUrl: dto.avatarUrl,
      },
      update: {
        firstName: dto.firstName,
        lastName: dto.lastName,
        phone: dto.phone,
        birthDate: birthDate,
        document: dto.document,
        avatarUrl: dto.avatarUrl,
      },
    });
  }
}
