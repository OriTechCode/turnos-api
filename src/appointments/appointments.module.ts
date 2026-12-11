import { Module } from "@nestjs/common";
import { AppointmentsService } from "./appointments.service";
import { AppointmentsController } from "./appointments.controller";
import { WherebyService } from "./whereby.service";
import { NotificationsModule } from "../notifications/notifications.module";

@Module({
  imports: [NotificationsModule],
  providers: [AppointmentsService, WherebyService],
  controllers: [AppointmentsController],
  exports: [WherebyService],
})
export class AppointmentsModule {}
