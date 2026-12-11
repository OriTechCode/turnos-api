import { Module } from "@nestjs/common";
import { AppController } from "./app.controller";
import { AppService } from "./app.service";
import { PrismaModule } from "./prisma/prisma.module";
import { UsersModule } from './users/users.module';
import { AuthModule } from './auth/auth.module';
import { ProvidersModule } from './providers/providers.module';
import { AppointmentsModule } from './appointments/appointments.module';
import { ClientsModule } from './clients/clients.module';
import { SpecialtiesModule } from './specialties/specialties.module';
import { NotificationsModule } from './notifications/notifications.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { ClinicalRecordsModule } from './clinical-records/clinical-records.module';
import { ConfigModule } from '@nestjs/config';
import { validate } from './config/env.validation';


@Module({
  imports: [
    ConfigModule.forRoot({ validate, isGlobal: true }),
    PrismaModule, UsersModule, AuthModule, ProvidersModule, AppointmentsModule, ClientsModule, SpecialtiesModule, NotificationsModule, AnalyticsModule, ClinicalRecordsModule
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
