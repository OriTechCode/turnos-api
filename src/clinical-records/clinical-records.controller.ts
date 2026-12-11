import { Body, Controller, Get, Param, Put, Req, UseGuards } from "@nestjs/common";
import { Role } from "@prisma/client";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { ClinicalRecordsService } from "./clinical-records.service";
import { UpsertClinicalRecordDto } from "./dto/upsert-clinical-record.dto";

@Controller("clinical-records")
@UseGuards(JwtAuthGuard, RolesGuard)
export class ClinicalRecordsController {
  constructor(private readonly clinicalRecordsService: ClinicalRecordsService) {}

  @Roles(Role.CLIENT, Role.PROVIDER, Role.ADMIN)
  @Get("appointment/:appointmentId")
  getByAppointment(@Req() req: any, @Param("appointmentId") appointmentId: string) {
    return this.clinicalRecordsService.getByAppointment(
      req.user.sub,
      req.user.role,
      appointmentId,
    );
  }

  @Roles(Role.PROVIDER)
  @Put("appointment/:appointmentId")
  upsertForAppointment(
    @Req() req: any,
    @Param("appointmentId") appointmentId: string,
    @Body() dto: UpsertClinicalRecordDto,
  ) {
    return this.clinicalRecordsService.upsertForAppointment(
      req.user.sub,
      appointmentId,
      dto,
    );
  }

  @Roles(Role.CLIENT, Role.PROVIDER, Role.ADMIN)
  @Get("patient/:patientId")
  getPatientHistory(@Req() req: any, @Param("patientId") patientId: string) {
    return this.clinicalRecordsService.getPatientHistory(
      req.user.sub,
      req.user.role,
      patientId,
    );
  }
}
