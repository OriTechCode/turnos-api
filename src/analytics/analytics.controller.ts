import {
  Controller,
  Get,
  Query,
  Req,
  Res,
  UseGuards,
  ForbiddenException,
} from "@nestjs/common";
import type { Response } from "express";
import { AnalyticsService } from "./analytics.service";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { Role } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";

@Controller("analytics")
@UseGuards(JwtAuthGuard, RolesGuard)
export class AnalyticsController {
  constructor(
    private readonly analyticsService: AnalyticsService,
    private readonly prisma: PrismaService,
  ) {}

  @Roles(Role.PROVIDER)
  @Get("provider/me/summary")
  async getProviderSummary(
    @Req() req: any,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    const profile = await this.prisma.providerProfile.findUnique({
      where: { userId: req.user.sub },
    });

    if (!profile) throw new ForbiddenException("No provider profile found");

    return this.analyticsService.getProviderSummary(profile.id, from, to);
  }

  @Roles(Role.ADMIN)
  @Get("admin/summary")
  getAdminSummary(@Query("from") from?: string, @Query("to") to?: string) {
    return this.analyticsService.getAdminSummary(from, to);
  }

  @Roles(Role.ADMIN, Role.PROVIDER)
  @Get("export")
  async exportAppointments(
    @Req() req: any,
    @Res() res: Response,
    @Query("format") format: "csv" | "xlsx" = "xlsx",
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("status") status?: string,
    @Query("providerId") providerId?: string,
    @Query("tz") tz?: string,
  ) {
    let scopedProviderId = providerId;
    if (req.user.role === Role.PROVIDER) {
      const profile = await this.prisma.providerProfile.findUnique({
        where: { userId: req.user.sub },
        select: { id: true },
      });
      if (!profile) throw new ForbiddenException("No provider profile found");
      scopedProviderId = profile.id;
    }

    const safeFormat = format === "csv" ? "csv" : "xlsx";
    const result = await this.analyticsService.exportAppointments({
      format: safeFormat,
      from,
      to,
      status,
      providerId: scopedProviderId,
      tz,
    });

    res.setHeader("Content-Type", result.contentType);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${result.filename}"`,
    );
    res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
    res.send(result.buffer);
  }
}
