import { Module } from "@nestjs/common";
import { ProvidersService } from "./providers.service";
import { ProvidersController } from "./providers.controller";
import { NotificationsModule } from "../notifications/notifications.module";
import { AppointmentsModule } from "../appointments/appointments.module";

@Module({
  imports: [NotificationsModule, AppointmentsModule],
  providers: [ProvidersService],
  controllers: [ProvidersController],
})
export class ProvidersModule {}
