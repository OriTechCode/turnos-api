import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { CreateSpecialtyDto } from "./dto/create-specialty.dto";
import { UpdateSpecialtyDto } from "./dto/update-specialty.dto";

@Injectable()
export class SpecialtiesService {
  constructor(private prisma: PrismaService) {}

  findAll(includeInactive = false) {
    return this.prisma.specialty.findMany({
      where: includeInactive ? undefined : { isActive: true },
      orderBy: { name: "asc" },
    });
  }

  async findOne(id: string) {
    const specialty = await this.prisma.specialty.findUnique({ where: { id } });
    if (!specialty) throw new NotFoundException("Specialty not found");
    return specialty;
  }

  create(dto: CreateSpecialtyDto) {
    return this.prisma.specialty.create({
      data: dto,
    });
  }

  update(id: string, dto: UpdateSpecialtyDto) {
    return this.prisma.specialty.update({
      where: { id },
      data: dto,
    });
  }

  remove(id: string) {
    return this.prisma.specialty.delete({ where: { id } });
  }
}
