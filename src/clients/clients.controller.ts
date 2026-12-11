import { Body, Controller, Get, Post, Req, UseGuards } from "@nestjs/common";
import { ClientsService } from "./clients.service";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { Role } from "@prisma/client";
import { UpsertClientProfileDto } from "./dto/upsert-client-profile.dto";

@Controller("clients")
export class ClientsController {
  constructor(private clients: ClientsService) {}

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.CLIENT)
  @Get("me/profile")
  getMe(@Req() req: any) {
    return this.clients.getMyProfile(req.user.sub);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.CLIENT)
  @Post("me/profile")
  upsertMe(@Req() req: any, @Body() dto: UpsertClientProfileDto) {
    return this.clients.upsertMyProfile(req.user.sub, dto);
  }
}
