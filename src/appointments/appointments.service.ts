import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { AppointmentModality, Role } from "@prisma/client";
import { DateTime } from "luxon";
import { PrismaService } from "../prisma/prisma.service";
import { CreateAppointmentDto } from "./dto/create-appointment.dto";
import { CancelAppointmentDto } from "./dto/cancel-appointment.dto";
import { RescheduleAppointmentDto } from "./dto/reschedule-appointment.dto";
import { resolveCancellationReason } from "./cancellation-reasons";
import { WherebyService } from "./whereby.service";
import { NotificationsService } from "../notifications/notifications.service";

@Injectable()
export class AppointmentsService {
  constructor(
    private prisma: PrismaService,
    private notificationsService: NotificationsService,
    private wherebyService: WherebyService,
  ) {}

  async createForClient(clientUserId: string, dto: CreateAppointmentDto) {
    const provider = await this.prisma.providerProfile.findUnique({
      where: { id: dto.providerId },
      select: { id: true, timeZone: true },
    });
    if (!provider) throw new NotFoundException("Provider not found");

    const providerTz = provider.timeZone;
    const clientTz = dto.tz ?? providerTz;

    if (dto.tz && !DateTime.local().setZone(dto.tz).isValid) {
      throw new BadRequestException("tz must be a valid IANA timezone");
    }

    const service = await this.prisma.service.findFirst({
      where: { id: dto.serviceId, providerId: dto.providerId, isActive: true },
      select: {
        id: true,
        name: true,
        durationMinutes: true,
        bufferMinutes: true,
        allowVirtual: true,
      },
    });
    if (!service) throw new NotFoundException("Service not found");

    const modality: AppointmentModality =
      dto.modality ?? AppointmentModality.PRESENTIAL;

    if (modality === AppointmentModality.VIRTUAL && !service.allowVirtual) {
      throw new BadRequestException(
        "Este servicio solo se brinda en modalidad presencial",
      );
    }

    const slotMinutes = service.durationMinutes + (service.bufferMinutes ?? 0);
    if (slotMinutes <= 0) {
      throw new BadRequestException("Invalid service duration/buffer");
    }

    const startClient = DateTime.fromISO(dto.startAtLocal, { zone: clientTz });
    if (!startClient.isValid) {
      throw new BadRequestException(
        "startAtLocal must be a valid ISO datetime for the given tz",
      );
    }

    const endClient = startClient.plus({ minutes: slotMinutes });
    const startUtc = startClient.toUTC().toJSDate();
    const endUtc = endClient.toUTC().toJSDate();

    if (startUtc <= new Date()) {
      throw new BadRequestException(
        "No se pueden reservar turnos en fechas u horarios pasados",
      );
    }

    await this.assertFitsProviderRules(
      dto.providerId,
      providerTz,
      startClient,
      slotMinutes,
    );

    const result = await this.prisma.$transaction(async (tx) => {
      const exception = await tx.availabilityException.findFirst({
        where: {
          providerId: dto.providerId,
          startAt: { lt: endUtc },
          endAt: { gt: startUtc },
        },
        select: { id: true },
      });
      if (exception) {
        throw new ConflictException("Time is blocked by an availability exception");
      }

      const clash = await tx.appointment.findFirst({
        where: {
          providerId: dto.providerId,
          startAt: { lt: endUtc },
          endAt: { gt: startUtc },
          status: { notIn: ["CANCELLED", "NO_SHOW"] },
        },
        select: { id: true },
      });
      if (clash) throw new ConflictException("Time slot already booked");

      const appt = await tx.appointment.create({
        data: {
          providerId: dto.providerId,
          clientId: clientUserId,
          serviceId: dto.serviceId,
          startAt: startUtc,
          endAt: endUtc,
          status: "CONFIRMED",
          modality,
        },
        select: {
          id: true,
          providerId: true,
          clientId: true,
          serviceId: true,
          startAt: true,
          endAt: true,
          status: true,
          modality: true,
        },
      });

      return {
        ...appt,
        clientTimeZone: clientTz,
        start: DateTime.fromJSDate(appt.startAt, { zone: "utc" })
          .setZone(clientTz)
          .toISO(),
        end: DateTime.fromJSDate(appt.endAt, { zone: "utc" })
          .setZone(clientTz)
          .toISO(),
      };
    });

    // Si es Teleconsulta, creamos la sala Whereby fuera de la transacción de DB
    let meetingRoomUrl: string | null = null;
    if (modality === AppointmentModality.VIRTUAL) {
      const room = await this.wherebyService.createMeetingRoom(endUtc);
      if (room) {
        await this.prisma.appointment.update({
          where: { id: result.id },
          data: {
            meetingId: room.meetingId,
            meetingRoomUrl: room.roomUrl,
            meetingHostUrl: room.hostRoomUrl,
          },
        });
        meetingRoomUrl = room.roomUrl;
      }
    }

    const clientUser = await this.prisma.user.findUnique({
      where: { id: clientUserId },
      include: { clientProfile: true },
    });
    const providerProfile = await this.prisma.providerProfile.findUnique({
      where: { id: dto.providerId },
    });

    if (clientUser && providerProfile) {
      const clientName = clientUser.clientProfile?.firstName || clientUser.email;

      this.notificationsService
        .sendAppointmentCreated(
          clientUser.email,
          {
            clientName,
            providerName: providerProfile.displayName,
            serviceName:
              modality === AppointmentModality.VIRTUAL
                ? `${service.name} (Teleconsulta)`
                : service.name,
            date: DateTime.fromJSDate(result.startAt, { zone: "utc" })
              .setZone(clientTz)
              .toFormat("dd/MM/yyyy"),
            time: DateTime.fromJSDate(result.startAt, { zone: "utc" })
              .setZone(clientTz)
              .toFormat("HH:mm"),
          },
          result.id,
        )
        .catch((err) => console.error("Error enviando notificacion async", err));
    }

    return {
      ...result,
      meetingRoomUrl,
    };
  }

  async listMine(clientUserId: string, tz?: string) {
    const clientTz = tz ?? "America/Argentina/Mendoza";

    if (tz && !DateTime.local().setZone(tz).isValid) {
      throw new BadRequestException("tz must be a valid IANA timezone");
    }

    const items = await this.prisma.appointment.findMany({
      where: { clientId: clientUserId },
      orderBy: { startAt: "desc" },
      include: {
        provider: {
          select: {
            id: true,
            displayName: true,
            timeZone: true,
            specialty: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
        service: {
          select: {
            id: true,
            name: true,
            durationMinutes: true,
            price: true,
            allowVirtual: true,
          },
        },
        clinicalRecord: {
          select: {
            id: true,
            diagnosis: true,
            completedAt: true,
          },
        },
      },
    });

    return items.map((a) => ({
      ...a,
      meetingHostUrl: null, // Nunca exponer URL de moderador al paciente
      start: DateTime.fromJSDate(a.startAt, { zone: "utc" })
        .setZone(clientTz)
        .toISO(),
      end: DateTime.fromJSDate(a.endAt, { zone: "utc" })
        .setZone(clientTz)
        .toISO(),
      timeZone: clientTz,
    }));
  }

  async getByIdForUser(
    userId: string,
    role: Role,
    appointmentId: string,
    tz?: string,
  ) {
    const outTz = tz ?? "America/Argentina/Mendoza";
    if (tz && !DateTime.local().setZone(tz).isValid) {
      throw new BadRequestException("tz must be a valid IANA timezone");
    }

    const appt = await this.prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: {
        provider: {
          include: {
            specialty: true,
          },
        },
        client: {
          select: {
            id: true,
            email: true,
            clientProfile: true,
          },
        },
        service: true,
        clinicalRecord: true,
      },
    });

    if (!appt) throw new NotFoundException("Appointment not found");

    if (role === Role.CLIENT && appt.clientId !== userId) {
      throw new ForbiddenException("No tienes permiso para ver este turno");
    }

    if (role === Role.PROVIDER && appt.provider.userId !== userId) {
      throw new ForbiddenException("No tienes permiso para ver este turno");
    }

    const clinicalRecord = appt.clinicalRecord
      ? role === Role.CLIENT
        ? { ...appt.clinicalRecord, privateNotes: null }
        : appt.clinicalRecord
      : null;

    return {
      ...appt,
      meetingHostUrl: role === Role.CLIENT ? null : appt.meetingHostUrl,
      clinicalRecord,
      start: DateTime.fromJSDate(appt.startAt, { zone: "utc" })
        .setZone(outTz)
        .toISO(),
      end: DateTime.fromJSDate(appt.endAt, { zone: "utc" })
        .setZone(outTz)
        .toISO(),
      timeZone: outTz,
    };
  }

  private decorateWherebyUrl(rawUrl: string, displayName: string): string {
    try {
      const url = new URL(rawUrl);
      url.searchParams.set("displayName", displayName);
      url.searchParams.set("lang", "es");
      return url.toString();
    } catch {
      return rawUrl;
    }
  }

  async ensureMeetingRoom(userId: string, role: Role, appointmentId: string) {
    const appt = await this.prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: {
        provider: true,
        client: { include: { clientProfile: true } },
      },
    });
    if (!appt) throw new NotFoundException("Turno no encontrado");

    if (role === Role.CLIENT && appt.clientId !== userId) {
      throw new ForbiddenException("No tienes permiso para acceder a esta sala");
    }
    if (role === Role.PROVIDER && appt.provider.userId !== userId) {
      throw new ForbiddenException("No tienes permiso para acceder a esta sala");
    }

    if (appt.modality !== AppointmentModality.VIRTUAL) {
      throw new BadRequestException("Este turno es presencial y no requiere sala de video");
    }

    const participantName =
      role === Role.PROVIDER
        ? appt.provider.displayName
        : appt.client?.clientProfile
          ? `${appt.client.clientProfile.firstName} ${appt.client.clientProfile.lastName}`.trim()
          : appt.client?.email || "Paciente";

    if (appt.meetingRoomUrl) {
      const baseUrl =
        role === Role.PROVIDER
          ? appt.meetingHostUrl || appt.meetingRoomUrl
          : appt.meetingRoomUrl;
      return {
        configured: true,
        roomUrl: this.decorateWherebyUrl(baseUrl, participantName),
        meetingRoomUrl: appt.meetingRoomUrl,
        meetingHostUrl: role === Role.PROVIDER ? appt.meetingHostUrl : null,
      };
    }

    if (!this.wherebyService.isConfigured()) {
      return {
        configured: false,
        roomUrl: null,
        message:
          "Configurá WHEREBY_API_KEY en turnos-api/.env para generar salas de videollamada en vivo con Whereby Embedded.",
      };
    }

    const room = await this.wherebyService.createMeetingRoom(appt.endAt);
    if (!room) {
      return {
        configured: true,
        roomUrl: null,
        message:
          "No se pudo crear la sala en Whereby. Verificá que tu WHEREBY_API_KEY sea válida.",
      };
    }

    await this.prisma.appointment.update({
      where: { id: appt.id },
      data: {
        meetingId: room.meetingId,
        meetingRoomUrl: room.roomUrl,
        meetingHostUrl: room.hostRoomUrl,
      },
    });

    const baseUrl = role === Role.PROVIDER ? room.hostRoomUrl : room.roomUrl;
    return {
      configured: true,
      roomUrl: this.decorateWherebyUrl(baseUrl, participantName),
      meetingRoomUrl: room.roomUrl,
      meetingHostUrl: role === Role.PROVIDER ? room.hostRoomUrl : null,
    };
  }

  async cancel(
    clientUserId: string,
    appointmentId: string,
    dto?: CancelAppointmentDto,
  ) {
    const appt = await this.prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: {
        provider: true,
        service: true,
      },
    });
    if (!appt) throw new NotFoundException("Appointment not found");
    if (appt.clientId !== clientUserId) {
      throw new BadRequestException("Not your appointment");
    }

    if (appt.status === "CANCELLED") return { ok: true };
    if (appt.status !== "CONFIRMED" && appt.status !== "PENDING") {
      throw new BadRequestException(
        `No se puede cancelar un turno en estado ${appt.status}`,
      );
    }
    if (appt.startAt <= new Date()) {
      throw new BadRequestException(
        "No se puede cancelar un turno que ya comenzó o finalizó",
      );
    }

    const cancellationReason = resolveCancellationReason(
      dto?.reasonCode,
      dto?.reason,
      "Cancelado por el paciente",
    );

    await this.prisma.appointment.update({
      where: { id: appointmentId },
      data: {
        status: "CANCELLED",
        cancellationReason,
      },
    });

    if (appt.meetingId) {
      this.wherebyService.deleteMeetingRoom(appt.meetingId).catch(() => {});
    }

    const clientUser = await this.prisma.user.findUnique({
      where: { id: clientUserId },
      include: { clientProfile: true },
    });

    if (clientUser) {
      const tz = appt.provider?.timeZone || "America/Argentina/Mendoza";
      const clientName = clientUser.clientProfile?.firstName || clientUser.email;

      this.notificationsService
        .sendAppointmentCancelled(
          clientUser.email,
          {
            clientName,
            providerName: appt.provider?.displayName || "Profesional",
            serviceName: appt.service?.name || "Servicio",
            date: DateTime.fromJSDate(appt.startAt, { zone: "utc" })
              .setZone(tz)
              .toFormat("dd/MM/yyyy"),
            time: DateTime.fromJSDate(appt.startAt, { zone: "utc" })
              .setZone(tz)
              .toFormat("HH:mm"),
            reason: cancellationReason,
          },
          appt.id,
        )
        .catch((err) => console.error("Error enviando notificacion async", err));
    }

    return { ok: true, cancellationReason };
  }

  async reschedule(
    userId: string,
    role: Role,
    appointmentId: string,
    dto: RescheduleAppointmentDto,
  ) {
    const appt = await this.prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: {
        provider: true,
        service: true,
        client: { include: { clientProfile: true } },
      },
    });
    if (!appt) throw new NotFoundException("Appointment not found");

    if (role === Role.CLIENT && appt.clientId !== userId) {
      throw new ForbiddenException("No tienes permiso para reagendar este turno");
    }
    if (role === Role.PROVIDER && appt.provider.userId !== userId) {
      throw new ForbiddenException("No tienes permiso para reagendar este turno");
    }

    if (appt.status !== "CONFIRMED" && appt.status !== "PENDING") {
      throw new BadRequestException(
        `Solo se pueden reagendar turnos confirmados o pendientes (estado actual: ${appt.status})`,
      );
    }

    const providerTz = appt.provider.timeZone;
    const clientTz = dto.tz ?? providerTz;

    if (dto.tz && !DateTime.local().setZone(dto.tz).isValid) {
      throw new BadRequestException("tz must be a valid IANA timezone");
    }

    const slotMinutes =
      appt.service.durationMinutes + (appt.service.bufferMinutes ?? 0);
    if (slotMinutes <= 0) {
      throw new BadRequestException("Invalid service duration/buffer");
    }

    const startClient = DateTime.fromISO(dto.startAtLocal, { zone: clientTz });
    if (!startClient.isValid) {
      throw new BadRequestException(
        "startAtLocal must be a valid ISO datetime for the given tz",
      );
    }

    const endClient = startClient.plus({ minutes: slotMinutes });
    const startUtc = startClient.toUTC().toJSDate();
    const endUtc = endClient.toUTC().toJSDate();

    if (startUtc <= new Date()) {
      throw new BadRequestException(
        "No se puede reagendar a una fecha u horario pasado",
      );
    }

    await this.assertFitsProviderRules(
      appt.providerId,
      providerTz,
      startClient,
      slotMinutes,
    );

    const oldStartAt = appt.startAt;
    const oldMeetingId = appt.meetingId;

    const updated = await this.prisma.$transaction(async (tx) => {
      const exception = await tx.availabilityException.findFirst({
        where: {
          providerId: appt.providerId,
          startAt: { lt: endUtc },
          endAt: { gt: startUtc },
        },
        select: { id: true },
      });
      if (exception) {
        throw new ConflictException("El horario seleccionado está bloqueado");
      }

      const clash = await tx.appointment.findFirst({
        where: {
          id: { not: appt.id },
          providerId: appt.providerId,
          startAt: { lt: endUtc },
          endAt: { gt: startUtc },
          status: { notIn: ["CANCELLED", "NO_SHOW"] },
        },
        select: { id: true },
      });
      if (clash) {
        throw new ConflictException("El horario seleccionado ya fue reservado");
      }

      return tx.appointment.update({
        where: { id: appt.id },
        data: {
          startAt: startUtc,
          endAt: endUtc,
          status: "CONFIRMED",
          notes: dto.notes !== undefined ? dto.notes : appt.notes,
        },
      });
    });

    // Renovar sala Whereby si es Teleconsulta para que no expire antes de la nueva fecha
    if (
      appt.modality === AppointmentModality.VIRTUAL &&
      this.wherebyService.isConfigured()
    ) {
      const newRoom = await this.wherebyService.createMeetingRoom(endUtc);
      if (newRoom) {
        await this.prisma.appointment.update({
          where: { id: appt.id },
          data: {
            meetingId: newRoom.meetingId,
            meetingRoomUrl: newRoom.roomUrl,
            meetingHostUrl: newRoom.hostRoomUrl,
          },
        });
        if (oldMeetingId) {
          this.wherebyService.deleteMeetingRoom(oldMeetingId).catch(() => {});
        }
      }
    }

    const clientName = appt.client.clientProfile?.firstName || appt.client.email;
    const oldLocal = DateTime.fromJSDate(oldStartAt, { zone: "utc" }).setZone(
      clientTz,
    );
    const newLocal = DateTime.fromJSDate(updated.startAt, {
      zone: "utc",
    }).setZone(clientTz);

    this.notificationsService
      .sendAppointmentRescheduled(
        appt.client.email,
        {
          clientName,
          providerName: appt.provider.displayName,
          serviceName: appt.service.name,
          oldDate: oldLocal.toFormat("dd/MM/yyyy"),
          oldTime: oldLocal.toFormat("HH:mm"),
          newDate: newLocal.toFormat("dd/MM/yyyy"),
          newTime: newLocal.toFormat("HH:mm"),
          timeZone: clientTz,
        },
        updated.id,
      )
      .catch((err) =>
        console.error("Error enviando notificacion de reagendamiento", err),
      );

    return {
      ...updated,
      meetingHostUrl: role === Role.CLIENT ? null : updated.meetingHostUrl,
      start: newLocal.toISO(),
      end: DateTime.fromJSDate(updated.endAt, { zone: "utc" })
        .setZone(clientTz)
        .toISO(),
      timeZone: clientTz,
    };
  }

  private async assertFitsProviderRules(
    providerId: string,
    providerTz: string,
    startClient: DateTime,
    slotMinutes: number,
  ) {
    const startProvider = startClient.setZone(providerTz);
    const dayOfWeek = startProvider.weekday % 7;
    const minuteOfDay = startProvider.hour * 60 + startProvider.minute;

    const rules = await this.prisma.availabilityRule.findMany({
      where: { providerId, dayOfWeek },
      orderBy: { startMinute: "asc" },
      select: { startMinute: true, endMinute: true },
    });

    const fitsRule = rules.some((r) => {
      const within =
        minuteOfDay >= r.startMinute && minuteOfDay + slotMinutes <= r.endMinute;
      if (!within) return false;
      return (minuteOfDay - r.startMinute) % slotMinutes === 0;
    });

    if (!fitsRule) {
      throw new BadRequestException(
        "Requested time is outside provider availability rules",
      );
    }
  }
}
