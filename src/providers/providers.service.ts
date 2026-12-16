import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { UpsertProviderProfileDto } from "./dto/upsert-provider-profile.dto";
import { CreateAvailabilityRuleDto } from "./dto/availability/create-availability-rule.dto";
import { CreateAvailabilityExceptionDto } from "./dto/availability/create-exception.dto";
import { localToUtcIso } from "./time";
import { DateTime, IANAZone } from "luxon";
import { overlaps, providerDayBoundsUtc, toClientIso, Interval } from "./slots.util";
import { AppointmentStatus } from "@prisma/client";
import { UpdateAppointmentStatusDto } from "./dto/appointments/update-appointment-status.dto";
import { NotificationsService } from "../notifications/notifications.service";
import { resolveCancellationReason } from "../appointments/cancellation-reasons";
import { WherebyService } from "../appointments/whereby.service";

@Injectable()
export class ProvidersService {
  constructor(
    private prisma: PrismaService,
    private notificationsService: NotificationsService,
    private wherebyService: WherebyService,
  ) {}

  async getMyProfile(userId: string) {
    const profile = await this.prisma.providerProfile.findUnique({
      where: { userId },
      include: { specialty: true },
    });

    if (!profile) throw new NotFoundException("Provider profile not found");
    return profile;
  }

  async listAll(specialtyId?: string) {
    const where: any = {};
    if (specialtyId) where.specialtyId = specialtyId;

    return this.prisma.providerProfile.findMany({
      where,
      orderBy: { displayName: "asc" },
      include: {
        specialty: true,
        services: { where: { isActive: true } }
      }
    });
  }

  async listServices(providerId: string) {
    return this.prisma.service.findMany({
      where: { providerId, isActive: true },
      orderBy: { name: "asc" },
    });
  }

  async upsertMyProfile(userId: string, dto: UpsertProviderProfileDto) {
    // Validación: exigir que el usuario exista y sea PROVIDER
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException("User not found");
    if (user.role !== "PROVIDER") {
      throw new BadRequestException("Only PROVIDER can have a profile");
    }

    if (dto.timeZone !== undefined && dto.timeZone.trim()) {
      if (!IANAZone.isValidZone(dto.timeZone.trim())) {
        throw new BadRequestException(
          "La zona horaria IANA seleccionada no es válida",
        );
      }
    }

    const existing = await this.prisma.providerProfile.findUnique({
      where: { userId },
      select: { id: true, licenseNumber: true },
    });

    // Inmutabilidad + unicidad de Matrícula Profesional
    const incomingLicense =
      dto.licenseNumber !== undefined ? dto.licenseNumber.trim() : undefined;
    let finalLicense: string | null | undefined = undefined;

    if (existing?.licenseNumber) {
      if (
        incomingLicense !== undefined &&
        incomingLicense !== existing.licenseNumber
      ) {
        throw new BadRequestException(
          "La matrícula profesional ya fue registrada y no puede modificarse. Ante un error contactá a administración.",
        );
      }
      finalLicense = existing.licenseNumber;
    } else if (incomingLicense !== undefined) {
      if (incomingLicense.length > 0 && incomingLicense.length < 3) {
        throw new BadRequestException(
          "La matrícula profesional debe tener al menos 3 caracteres",
        );
      }
      if (incomingLicense.length > 0) {
        const duplicate = await this.prisma.providerProfile.findFirst({
          where: {
            licenseNumber: { equals: incomingLicense, mode: "insensitive" },
            NOT: { userId },
          },
          select: { id: true },
        });
        if (duplicate) {
          throw new ConflictException(
            "Esa matrícula profesional ya se encuentra registrada por otro profesional",
          );
        }
        finalLicense = incomingLicense;
      } else {
        finalLicense = null;
      }
    }

    const resolvedSpecialtyId = dto.specialtyId || undefined;
    const cleanTz = dto.timeZone?.trim() || undefined;

    return this.prisma.providerProfile.upsert({
      where: { userId },
      create: {
        userId,
        displayName: dto.displayName.trim(),
        specialtyId: resolvedSpecialtyId,
        timeZone: cleanTz,
        licenseNumber: finalLicense ?? undefined,
        signatureUrl: dto.signatureUrl ?? undefined,
        bio: dto.bio?.trim() || undefined,
      },
      update: {
        displayName: dto.displayName.trim(),
        ...(dto.specialtyId !== undefined
          ? { specialtyId: dto.specialtyId || null }
          : {}),
        timeZone: cleanTz,
        ...(finalLicense !== undefined ? { licenseNumber: finalLicense } : {}),
        ...(dto.signatureUrl !== undefined
          ? { signatureUrl: dto.signatureUrl || null }
          : {}),
        ...(dto.bio !== undefined ? { bio: dto.bio.trim() || null } : {}),
      },
      include: { specialty: true },
    });
  }

    async listMyServices(userId: string) {
    const profile = await this.prisma.providerProfile.findUnique({ where: { userId } });
    if (!profile) throw new NotFoundException("Provider profile not found");

    return this.prisma.service.findMany({
        where: { providerId: profile.id },
        orderBy: { name: "asc" },
    });
    }

    async createMyService(
      userId: string,
      dto: {
        name: string;
        description?: string;
        durationMinutes: number;
        bufferMinutes?: number;
        price?: number;
        allowVirtual?: boolean;
        isActive?: boolean;
      },
    ) {
    const profile = await this.prisma.providerProfile.findUnique({ where: { userId } });
    if (!profile) throw new NotFoundException("Provider profile not found");

    return this.prisma.service.create({
        data: {
        providerId: profile.id,
        name: dto.name,
        description: dto.description,
        durationMinutes: dto.durationMinutes,
        bufferMinutes: dto.bufferMinutes ?? 0,
        price: dto.price,
        allowVirtual: dto.allowVirtual ?? true,
        isActive: dto.isActive ?? true,
        },
    });
    }

    async updateMyService(userId: string, serviceId: string, dto: any) {
    const profile = await this.prisma.providerProfile.findUnique({ where: { userId } });
    if (!profile) throw new NotFoundException("Provider profile not found");

    // asegura que el service pertenezca al provider
    const existing = await this.prisma.service.findFirst({
        where: { id: serviceId, providerId: profile.id },
    });
    if (!existing) throw new NotFoundException("Service not found");

    return this.prisma.service.update({
        where: { id: serviceId },
        data: dto,
    });
    }
    
    async addAvailabilityRule(userId: string, dto: CreateAvailabilityRuleDto) {
      const profile = await this.prisma.providerProfile.findUnique({ where: { userId } });
      if (!profile) throw new NotFoundException("Provider profile not found");

      if (dto.startMinute >= dto.endMinute) {
        throw new BadRequestException("La hora de inicio debe ser menor que la de fin");
      }

      // Evitar franjas horarias superpuestas en el mismo día (previene slots duplicados)
      const overlapping = await this.prisma.availabilityRule.findFirst({
        where: {
          providerId: profile.id,
          dayOfWeek: dto.dayOfWeek,
          startMinute: { lt: dto.endMinute },
          endMinute: { gt: dto.startMinute },
        },
        select: { id: true },
      });
      if (overlapping) {
        throw new ConflictException(
          "Esta franja se superpone con un horario ya configurado para ese día",
        );
      }

      return this.prisma.availabilityRule.create({
        data: {
          providerId: profile.id,
          dayOfWeek: dto.dayOfWeek,
          startMinute: dto.startMinute,
          endMinute: dto.endMinute,
        },
      });
    }

    async listAvailabilityRules(userId: string) {
      const profile = await this.prisma.providerProfile.findUnique({ where: { userId } });
      if (!profile) throw new NotFoundException("Provider profile not found");

      return this.prisma.availabilityRule.findMany({
        where: { providerId: profile.id },
        orderBy: [{ dayOfWeek: "asc" }, { startMinute: "asc" }],
      });
    }

    async deleteAvailabilityRule(userId: string, ruleId: string) {
      const profile = await this.prisma.providerProfile.findUnique({ where: { userId } });
      if (!profile) throw new NotFoundException("Provider profile not found");

      const rule = await this.prisma.availabilityRule.findFirst({
        where: { id: ruleId, providerId: profile.id },
      });
      if (!rule) throw new NotFoundException("Rule not found");

      await this.prisma.availabilityRule.delete({ where: { id: ruleId } });
      return { ok: true };
    }

    async addAvailabilityException(userId: string, dto: CreateAvailabilityExceptionDto) {
      const profile = await this.prisma.providerProfile.findUnique({ where: { userId } });
      if (!profile) throw new NotFoundException("Provider profile not found");

      const startUtc = new Date(localToUtcIso(dto.startAtLocal, profile.timeZone));
      const endUtc = new Date(localToUtcIso(dto.endAtLocal, profile.timeZone));

      if (startUtc >= endUtc) {
        throw new BadRequestException("La fecha/hora de inicio debe ser anterior a la de fin");
      }

      if (endUtc <= new Date()) {
        throw new BadRequestException("No se pueden crear bloqueos en fechas ya pasadas");
      }

      // Impedir bloquear encima de turnos ya confirmados sin cancelarlos/reagendarlos antes
      const bookedConflict = await this.prisma.appointment.findFirst({
        where: {
          providerId: profile.id,
          startAt: { lt: endUtc },
          endAt: { gt: startUtc },
          status: { in: ["PENDING", "CONFIRMED"] },
        },
        select: { id: true },
      });
      if (bookedConflict) {
        throw new ConflictException(
          "Tenés turnos confirmados en ese rango. Reagendalos o cancelalos antes de bloquear la fecha.",
        );
      }

      return this.prisma.availabilityException.create({
        data: {
          providerId: profile.id,
          startAt: startUtc,
          endAt: endUtc,
          reason: dto.reason?.trim() || null,
        },
      });
    }

    async listAvailabilityExceptions(userId: string) {
      const profile = await this.prisma.providerProfile.findUnique({ where: { userId } });
      if (!profile) throw new NotFoundException("Provider profile not found");

      return this.prisma.availabilityException.findMany({
        where: { providerId: profile.id },
        orderBy: { startAt: "asc" },
      });
    }

    async deleteAvailabilityException(userId: string, exceptionId: string) {
      const profile = await this.prisma.providerProfile.findUnique({ where: { userId } });
      if (!profile) throw new NotFoundException("Provider profile not found");

      const existing = await this.prisma.availabilityException.findFirst({
        where: { id: exceptionId, providerId: profile.id },
      });
      if (!existing) throw new NotFoundException("Bloqueo no encontrado");

      await this.prisma.availabilityException.delete({ where: { id: exceptionId } });
      return { ok: true };
    }

    async getSlotsForDate(params: {
      providerId: string;        // ProviderProfile.id
      date: string;              // YYYY-MM-DD
      serviceId: string;
      clientTz?: string;
    }) {
      const { providerId, date, serviceId } = params;

      // 1) Provider profile (trae timezone)
      const provider = await this.prisma.providerProfile.findUnique({
        where: { id: providerId },
        select: { id: true, timeZone: true },
      });
      if (!provider) throw new NotFoundException("Provider not found");

      const providerTz = provider.timeZone;
      const clientTz = params.clientTz ?? providerTz;

      // 2) Service (duration + buffer)
      const service = await this.prisma.service.findFirst({
        where: { id: serviceId, providerId: providerId, isActive: true },
        select: { id: true, durationMinutes: true, bufferMinutes: true },
      });
      if (!service) throw new NotFoundException("Service not found");

      const slotStep = service.durationMinutes + (service.bufferMinutes ?? 0);
      if (slotStep <= 0) throw new BadRequestException("Invalid service duration/buffer");

      // 3) Day bounds in UTC (para filtrar exceptions/appointments)
      const { dayStartUtc, dayEndUtc, dayStartLocal } = providerDayBoundsUtc(date, providerTz);

      // 4) Availability rules del día (según tz provider)
      // Luxon: weekday 1..7 (Mon..Sun). Nosotros guardamos dayOfWeek 0..6 (Sun..Sat)
      const luxonWeekday = dayStartLocal.weekday; // 1..7
      const dayOfWeek = luxonWeekday % 7;         // 0..6

      const rules = await this.prisma.availabilityRule.findMany({
        where: { providerId: providerId, dayOfWeek },
        orderBy: { startMinute: "asc" },
        select: { startMinute: true, endMinute: true },
      });

      if (rules.length === 0) {
        return {
          providerId,
          providerTimeZone: providerTz,
          clientTimeZone: clientTz,
          date,
          slots: [],
        };
      }

      // 5) Exceptions (UTC)
      const exceptions = await this.prisma.availabilityException.findMany({
        where: {
          providerId: providerId,
          startAt: { lt: dayEndUtc },
          endAt: { gt: dayStartUtc },
        },
        orderBy: { startAt: "asc" },
        select: { startAt: true, endAt: true, reason: true },
      });

      const blocked: Interval[] = exceptions.map((e) => ({
        startUtc: e.startAt,
        endUtc: e.endAt,
      }));

      // 6) Appointments existentes (UTC)
      const appts = await this.prisma.appointment.findMany({
        where: {
          providerId: providerId,
          startAt: { lt: dayEndUtc },
          endAt: { gt: dayStartUtc },
          // Liberar horarios cancelados y ausentes (NO_SHOW)
          status: { notIn: ["CANCELLED", "NO_SHOW"] },
        },
        orderBy: { startAt: "asc" },
        select: { startAt: true, endAt: true, status: true },
      });

      for (const a of appts) {
        blocked.push({ startUtc: a.startAt, endUtc: a.endAt });
      }

      // 7) Generar slots en tz provider, convertir a UTC y filtrar pasados y solapamientos
      const nowUtc = new Date();
      const slots: Array<{
        startUtc: string;
        endUtc: string;
        start: string;
        end: string;
        timeZone: string;
      }> = [];

      for (const r of rules) {
        // arma un DateTime (provider tz) en el día, sumando minutos
        let cursor = dayStartLocal.plus({ minutes: r.startMinute });
        const ruleEnd = dayStartLocal.plus({ minutes: r.endMinute });

        while (cursor.plus({ minutes: slotStep }) <= ruleEnd) {
          const startLocal = cursor;
          const endLocal = cursor.plus({ minutes: slotStep });

          const startUtc = startLocal.toUTC().toJSDate();
          const endUtc = endLocal.toUTC().toJSDate();

          if (startUtc > nowUtc) {
            const candidate: Interval = { startUtc, endUtc };
            const isBlocked = blocked.some((b) => overlaps(candidate, b));
            if (!isBlocked) {
              slots.push({
                startUtc: startUtc.toISOString(),
                endUtc: endUtc.toISOString(),
                start: toClientIso(startUtc, clientTz),
                end: toClientIso(endUtc, clientTz),
                timeZone: clientTz,
              });
            }
          }

          cursor = cursor.plus({ minutes: slotStep });
        }
      }

      return {
        providerId,
        providerTimeZone: providerTz,
        clientTimeZone: clientTz,
        date, // interpretada como fecha del provider
        serviceId: service.id,
        slotMinutes: slotStep,
        slots,
      };
    }

    async getAvailableDays(params: {
      providerId: string;
      serviceId: string;
      from?: string; // YYYY-MM-DD
      days?: number; // 1..90
    }) {
      const { providerId, serviceId } = params;
      const totalDays = Math.min(Math.max(params.days ?? 60, 1), 90);

      const provider = await this.prisma.providerProfile.findUnique({
        where: { id: providerId },
        select: { id: true, timeZone: true },
      });
      if (!provider) throw new NotFoundException("Provider not found");

      const providerTz = provider.timeZone;

      const service = await this.prisma.service.findFirst({
        where: { id: serviceId, providerId, isActive: true },
        select: { id: true, durationMinutes: true, bufferMinutes: true },
      });
      if (!service) throw new NotFoundException("Service not found");

      const slotStep = service.durationMinutes + (service.bufferMinutes ?? 0);
      if (slotStep <= 0) throw new BadRequestException("Invalid service duration/buffer");

      const nowProvider = DateTime.now().setZone(providerTz).startOf("day");
      let startDay = params.from
        ? DateTime.fromISO(params.from, { zone: providerTz }).startOf("day")
        : nowProvider;
      if (!startDay.isValid) {
        throw new BadRequestException("from must be a valid YYYY-MM-DD date");
      }
      if (startDay < nowProvider) {
        startDay = nowProvider;
      }

      const rangeStartUtc = startDay.toUTC().toJSDate();
      const rangeEndUtc = startDay.plus({ days: totalDays }).toUTC().toJSDate();

      const [rules, exceptions, appts] = await Promise.all([
        this.prisma.availabilityRule.findMany({
          where: { providerId },
          orderBy: [{ dayOfWeek: "asc" }, { startMinute: "asc" }],
          select: { dayOfWeek: true, startMinute: true, endMinute: true },
        }),
        this.prisma.availabilityException.findMany({
          where: {
            providerId,
            startAt: { lt: rangeEndUtc },
            endAt: { gt: rangeStartUtc },
          },
          select: { startAt: true, endAt: true },
        }),
        this.prisma.appointment.findMany({
          where: {
            providerId,
            startAt: { lt: rangeEndUtc },
            endAt: { gt: rangeStartUtc },
            status: { notIn: ["CANCELLED", "NO_SHOW"] },
          },
          select: { startAt: true, endAt: true },
        }),
      ]);

      const rulesByDay = new Map<number, Array<{ startMinute: number; endMinute: number }>>();
      for (const r of rules) {
        const list = rulesByDay.get(r.dayOfWeek) ?? [];
        list.push({ startMinute: r.startMinute, endMinute: r.endMinute });
        rulesByDay.set(r.dayOfWeek, list);
      }

      const workingDays = Array.from(rulesByDay.keys()).sort((a, b) => a - b);

      const blocked: Interval[] = [
        ...exceptions.map((e) => ({ startUtc: e.startAt, endUtc: e.endAt })),
        ...appts.map((a) => ({ startUtc: a.startAt, endUtc: a.endAt })),
      ];

      const nowUtc = new Date();
      const availableDays: Array<{ date: string; availableSlots: number }> = [];

      for (let i = 0; i < totalDays; i++) {
        const dayLocal = startDay.plus({ days: i });
        const dayOfWeek = dayLocal.weekday % 7; // 0=Dom..6=Sab
        const dayRules = rulesByDay.get(dayOfWeek);
        if (!dayRules || dayRules.length === 0) continue;

        let count = 0;
        for (const r of dayRules) {
          let cursor = dayLocal.plus({ minutes: r.startMinute });
          const ruleEnd = dayLocal.plus({ minutes: r.endMinute });

          while (cursor.plus({ minutes: slotStep }) <= ruleEnd) {
            const startUtc = cursor.toUTC().toJSDate();
            const endUtc = cursor.plus({ minutes: slotStep }).toUTC().toJSDate();

            if (startUtc > nowUtc) {
              const candidate: Interval = { startUtc, endUtc };
              if (!blocked.some((b) => overlaps(candidate, b))) {
                count++;
              }
            }
            cursor = cursor.plus({ minutes: slotStep });
          }
        }

        if (count > 0) {
          availableDays.push({
            date: dayLocal.toFormat("yyyy-MM-dd"),
            availableSlots: count,
          });
        }
      }

      return {
        providerId,
        providerTimeZone: providerTz,
        serviceId: service.id,
        workingDays,
        availableDays,
      };
    }

    async listMyAppointments(userId: string, date?: string, tz?: string) {
      const profile = await this.prisma.providerProfile.findUnique({
        where: { userId },
        select: { id: true, timeZone: true },
      });
      if (!profile) throw new NotFoundException("Provider profile not found");

      const outTz = tz ?? profile.timeZone;

      if (tz && !DateTime.local().setZone(tz).isValid) {
        throw new BadRequestException("tz must be a valid IANA timezone");
      }

      let where: any = { providerId: profile.id };

      // date es la fecha "del provider" (importante)
      if (date) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
          throw new BadRequestException("date must be YYYY-MM-DD");
        }

        const startLocal = DateTime.fromISO(date, { zone: profile.timeZone }).startOf("day");
        const endLocal = startLocal.plus({ days: 1 });

        if (!startLocal.isValid) throw new BadRequestException("Invalid date");

        where = {
          ...where,
          startAt: { lt: endLocal.toUTC().toJSDate() },
          endAt: { gt: startLocal.toUTC().toJSDate() },
        };
      }

      const items = await this.prisma.appointment.findMany({
        where,
        orderBy: { startAt: "asc" },
        include: {
          client: {
            select: {
              id: true,
              email: true,
              clientProfile: {
                select: {
                  firstName: true,
                  lastName: true,
                  phone: true,
                  document: true,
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

      return {
        providerId: profile.id,
        providerTimeZone: profile.timeZone,
        outputTimeZone: outTz,
        date: date ?? null,
        appointments: items.map((a) => ({
          ...a,
          start: DateTime.fromJSDate(a.startAt, { zone: "utc" }).setZone(outTz).toISO(),
          end: DateTime.fromJSDate(a.endAt, { zone: "utc" }).setZone(outTz).toISO(),
          timeZone: outTz,
        })),
      };
    }

    async updateMyAppointmentStatus(userId: string, appointmentId: string, dto: UpdateAppointmentStatusDto) {
      const profile = await this.prisma.providerProfile.findUnique({
        where: { userId },
        select: {
          id: true,
          displayName: true,
          timeZone: true,
          licenseNumber: true,
          signatureUrl: true,
        },
      });
      if (!profile) throw new NotFoundException("Provider profile not found");

      // permitimos solo estos estados desde provider
      const allowed: AppointmentStatus[] = ["COMPLETED", "NO_SHOW", "CANCELLED"];
      if (!allowed.includes(dto.status)) {
        throw new BadRequestException(`Provider can set status only to: ${allowed.join(", ")}`);
      }

      if (dto.status === "COMPLETED") {
        if (!profile.licenseNumber?.trim()) {
          throw new BadRequestException(
            "Debés registrar tu Matrícula Profesional en 'Mi Perfil' antes de completar una consulta",
          );
        }
        if (!profile.signatureUrl?.trim()) {
          throw new BadRequestException(
            "Debés cargar tu Firma Digital en 'Mi Perfil' antes de completar una consulta",
          );
        }
      }

      const appt = await this.prisma.appointment.findUnique({
        where: { id: appointmentId },
        include: {
          client: { include: { clientProfile: true } },
          service: true,
        },
      });
      if (!appt) throw new NotFoundException("Appointment not found");

      if (appt.providerId !== profile.id) {
        throw new BadRequestException("Not your appointment");
      }

      if (appt.status !== "CONFIRMED") {
        throw new BadRequestException(
          `Only CONFIRMED appointments can be updated (current: ${appt.status})`,
        );
      }

      let cancellationReason: string | undefined = undefined;
      if (dto.status === "CANCELLED" || dto.status === "NO_SHOW") {
        cancellationReason = resolveCancellationReason(
          dto.reasonCode,
          dto.cancellationReason,
          dto.status === "NO_SHOW"
            ? "Paciente no se presenta a la consulta"
            : "Cancelado por el profesional",
        );
      }

      const updated = await this.prisma.appointment.update({
        where: { id: appointmentId },
        data: {
          status: dto.status,
          ...(cancellationReason ? { cancellationReason } : {}),
        },
        select: {
          id: true,
          providerId: true,
          clientId: true,
          serviceId: true,
          startAt: true,
          endAt: true,
          status: true,
          cancellationReason: true,
        },
      });

      // Si el médico cancela o marca ausente un turno virtual, cerramos la sala Whereby
      if (
        (dto.status === "CANCELLED" || dto.status === "NO_SHOW") &&
        appt.meetingId
      ) {
        this.wherebyService.deleteMeetingRoom(appt.meetingId).catch(() => {});
      }

      if (dto.status === "CANCELLED" && appt.client) {
        const clientName = appt.client.clientProfile?.firstName || appt.client.email;
        const localStart = DateTime.fromJSDate(appt.startAt, { zone: "utc" }).setZone(profile.timeZone);
        this.notificationsService
          .sendAppointmentCancelled(
            appt.client.email,
            {
              clientName,
              providerName: profile.displayName,
              serviceName: appt.service?.name || "Consulta",
              date: localStart.toFormat("dd/MM/yyyy"),
              time: localStart.toFormat("HH:mm"),
              reason: cancellationReason,
            },
            appt.id,
          )
          .catch((err) => console.error("Error enviando notificación de cancelación", err));
      }

      return updated;
    }

}
