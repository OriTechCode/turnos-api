import { Injectable, Logger } from '@nestjs/common';
import { MailerService } from '@nestjs-modules/mailer';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationType, Role } from '@prisma/client';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly mailerService: MailerService,
    private readonly prisma: PrismaService,
  ) {}

  async sendAppointmentCreated(recipientEmail: string, appointmentDetails: any, appointmentId?: string) {
    const label = appointmentDetails?.serviceName && appointmentDetails?.providerName
      ? `Turno Confirmado — ${appointmentDetails.serviceName} con ${appointmentDetails.providerName}`
      : 'Turno Confirmado';
    await this.sendEmail({
      to: recipientEmail,
      subject: label,
      template: 'appointment-created',
      context: appointmentDetails,
      type: NotificationType.APPOINTMENT_CREATED,
      appointmentId,
    });
  }

  async sendAppointmentCancelled(recipientEmail: string, appointmentDetails: any, appointmentId?: string) {
    const label = appointmentDetails?.serviceName
      ? `Turno Cancelado — ${appointmentDetails.serviceName}`
      : 'Turno Cancelado';
    await this.sendEmail({
      to: recipientEmail,
      subject: label,
      template: 'appointment-cancelled',
      context: appointmentDetails,
      type: NotificationType.APPOINTMENT_CANCELLED,
      appointmentId,
    });
  }

  async sendAppointmentRescheduled(recipientEmail: string, appointmentDetails: any, appointmentId?: string) {
    const label = appointmentDetails?.serviceName && appointmentDetails?.newDate
      ? `Turno Reagendado — ${appointmentDetails.serviceName} (${appointmentDetails.newDate} ${appointmentDetails.newTime})`
      : 'Turno Reagendado';
    await this.sendEmail({
      to: recipientEmail,
      subject: label,
      template: 'appointment-rescheduled',
      context: appointmentDetails,
      type: NotificationType.APPOINTMENT_RESCHEDULED,
      appointmentId,
    });
  }

  async sendAppointmentReminder(recipientEmail: string, appointmentDetails: any, appointmentId?: string) {
    await this.sendEmail({
      to: recipientEmail,
      subject: 'Recordatorio de Turno',
      template: 'appointment-reminder',
      context: appointmentDetails,
      type: NotificationType.APPOINTMENT_REMINDER,
      appointmentId,
    });
  }

  async listForUser(userId: string, role: Role, email: string) {
    if (role === Role.ADMIN) {
      return this.prisma.notificationLog.findMany({
        orderBy: { sentAt: 'desc' },
        take: 25,
      });
    }

    if (role === Role.PROVIDER) {
      const profile = await this.prisma.providerProfile.findUnique({
        where: { userId },
        select: { id: true },
      });
      if (!profile) return [];

      return this.prisma.notificationLog.findMany({
        where: {
          appointment: {
            providerId: profile.id,
          },
        },
        orderBy: { sentAt: 'desc' },
        take: 25,
      });
    }

    return this.prisma.notificationLog.findMany({
      where: {
        OR: [
          { recipientEmail: email },
          { appointment: { clientId: userId } },
        ],
      },
      orderBy: { sentAt: 'desc' },
      take: 25,
    });
  }

  private async sendEmail(params: {
    to: string;
    subject: string;
    template: string;
    context: any;
    type: NotificationType;
    appointmentId?: string;
  }) {
    let success = true;
    let errorMessage: string | null = null;

    // Si no hay credenciales SMTP configuradas, registramos la notificación in-app igualmente
    if (!process.env.SMTP_USER) {
      this.logger.warn(`SMTP_USER no configurado. Se registra notificación in-app para ${params.to} (${params.template})`);
    } else {
      try {
        await this.mailerService.sendMail({
          to: params.to,
          subject: params.subject,
          template: `./${params.template}`,
          context: params.context,
        });
        this.logger.log(`Email enviado: ${params.template} a ${params.to}`);
      } catch (error: any) {
        success = false;
        errorMessage = error.message;
        this.logger.error(`Error enviando email: ${params.template} a ${params.to}`, error.stack);
      }
    }

    // Registrar siempre en DB para historial y campana de notificaciones in-app
    await this.prisma.notificationLog.create({
      data: {
        recipientEmail: params.to,
        subject: params.subject,
        type: params.type,
        appointmentId: params.appointmentId,
        success,
        errorMessage,
      },
    });
  }
}
