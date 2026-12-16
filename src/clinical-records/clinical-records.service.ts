import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { AppointmentStatus, Role } from "@prisma/client";
import { DateTime } from "luxon";
import { PrismaService } from "../prisma/prisma.service";
import { UpsertClinicalRecordDto } from "./dto/upsert-clinical-record.dto";

const EDIT_WINDOW_HOURS = 72;

@Injectable()
export class ClinicalRecordsService {
  constructor(private readonly prisma: PrismaService) {}

  private computeEditWindow(completedAt?: Date | null) {
    if (!completedAt) {
      return { canEdit: true, editWindowEndsAt: null };
    }
    const endsAt = DateTime.fromJSDate(completedAt).plus({ hours: EDIT_WINDOW_HOURS });
    const canEdit = DateTime.now() < endsAt;
    return {
      canEdit,
      editWindowEndsAt: endsAt.toISO(),
    };
  }

  async getByAppointment(userId: string, role: Role, appointmentId: string) {
    const appt = await this.prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: {
        provider: {
          include: { specialty: true },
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

    if (!appt) throw new NotFoundException("Turno no encontrado");

    if (role === Role.CLIENT && appt.clientId !== userId) {
      throw new ForbiddenException("No tienes permiso para acceder a esta ficha");
    }

    if (role === Role.PROVIDER && appt.provider.userId !== userId) {
      throw new ForbiddenException("No tienes permiso para acceder a esta ficha");
    }

    const { canEdit, editWindowEndsAt } = this.computeEditWindow(
      appt.clinicalRecord?.completedAt,
    );

    const isFinalBlocked =
      appt.status === AppointmentStatus.CANCELLED || appt.status === AppointmentStatus.NO_SHOW;

    const clinicalRecord = appt.clinicalRecord
      ? role === Role.CLIENT
        ? { ...appt.clinicalRecord, privateNotes: null }
        : appt.clinicalRecord
      : null;

    const hasLicense = Boolean(appt.provider.licenseNumber?.trim());
    const hasSignature = Boolean(appt.provider.signatureUrl?.trim());

    return {
      appointment: {
        id: appt.id,
        startAt: appt.startAt,
        endAt: appt.endAt,
        status: appt.status,
        modality: appt.modality,
        meetingRoomUrl: appt.meetingRoomUrl,
        meetingHostUrl: role === Role.CLIENT ? null : appt.meetingHostUrl,
        notes: appt.notes,
        cancellationReason: appt.cancellationReason,
        provider: appt.provider,
        client: appt.client,
        service: appt.service,
      },
      clinicalRecord,
      canEdit: role === Role.PROVIDER && !isFinalBlocked && canEdit,
      editWindowEndsAt,
      providerReadiness: {
        hasLicense,
        hasSignature,
        isReady: hasLicense && hasSignature,
      },
    };
  }

  async upsertForAppointment(
    providerUserId: string,
    appointmentId: string,
    dto: UpsertClinicalRecordDto,
  ) {
    const profile = await this.prisma.providerProfile.findUnique({
      where: { userId: providerUserId },
      select: { id: true, licenseNumber: true, signatureUrl: true },
    });
    if (!profile) throw new NotFoundException("Provider profile not found");

    const appt = await this.prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: { clinicalRecord: true },
    });
    if (!appt) throw new NotFoundException("Turno no encontrado");
    if (appt.providerId !== profile.id) {
      throw new ForbiddenException("Este turno no pertenece a tu agenda");
    }

    if (
      appt.status === AppointmentStatus.CANCELLED ||
      appt.status === AppointmentStatus.NO_SHOW
    ) {
      throw new BadRequestException(
        `No se puede editar la ficha de un turno en estado ${appt.status}`,
      );
    }

    const existing = appt.clinicalRecord;
    const { canEdit } = this.computeEditWindow(existing?.completedAt);
    if (!canEdit) {
      throw new ForbiddenException(
        `La ventana de edición de ${EDIT_WINDOW_HOURS} horas posteriores a la atención ya expiró`,
      );
    }

    const now = new Date();
    const shouldFinalize = Boolean(dto.finalize);

    // Reglas médico-legales obligatorias al finalizar una consulta
    if (shouldFinalize) {
      const effectiveDiagnosis = (
        dto.diagnosis !== undefined ? dto.diagnosis : existing?.diagnosis || ""
      ).trim();
      if (effectiveDiagnosis.length < 2) {
        throw new BadRequestException(
          "El Diagnóstico Principal es obligatorio para finalizar la atención",
        );
      }
      if (!profile.licenseNumber?.trim()) {
        throw new BadRequestException(
          "Debés registrar tu Matrícula Profesional en 'Mi Perfil' antes de finalizar una atención",
        );
      }
      if (!profile.signatureUrl?.trim()) {
        throw new BadRequestException(
          "Debés cargar tu Firma Digital en 'Mi Perfil' antes de finalizar una atención",
        );
      }
    }

    const completedAt = existing?.completedAt
      ? existing.completedAt
      : shouldFinalize
        ? now
        : null;

    const editedAt = existing?.completedAt ? now : existing?.editedAt ?? null;

    const dataPayload = {
      reason: dto.reason ?? undefined,
      anamnesis: dto.anamnesis ?? undefined,
      physicalExam: dto.physicalExam ?? undefined,
      diagnosis: dto.diagnosis ?? undefined,
      treatment: dto.treatment ?? undefined,
      indications: dto.indications ?? undefined,
      privateNotes: dto.privateNotes ?? undefined,
      vitalSigns: dto.vitalSigns ?? undefined,
      prescriptions: dto.prescriptions ?? undefined,
      completedAt,
      editedAt,
    };

    const result = await this.prisma.$transaction(async (tx) => {
      const record = await tx.clinicalRecord.upsert({
        where: { appointmentId },
        create: {
          appointmentId,
          ...dataPayload,
        },
        update: dataPayload,
      });

      if (shouldFinalize && appt.status !== AppointmentStatus.COMPLETED) {
        await tx.appointment.update({
          where: { id: appointmentId },
          data: { status: AppointmentStatus.COMPLETED },
        });
      }

      return record;
    });

    const editWindow = this.computeEditWindow(result.completedAt);

    return {
      clinicalRecord: result,
      status: shouldFinalize ? AppointmentStatus.COMPLETED : appt.status,
      ...editWindow,
    };
  }

  async getPatientHistory(userId: string, role: Role, patientId: string) {
    if (role === Role.CLIENT && userId !== patientId) {
      throw new ForbiddenException("Solo podés ver tu propio historial clínico");
    }

    let requestingProviderId: string | null = null;
    if (role === Role.PROVIDER) {
      const myProfile = await this.prisma.providerProfile.findUnique({
        where: { userId },
        select: { id: true },
      });
      if (!myProfile) {
        throw new ForbiddenException("Perfil profesional no encontrado");
      }
      requestingProviderId = myProfile.id;

      // Seguridad IDOR: solo puede consultar el historial si tuvo o tiene algún turno con ese paciente
      const hasRelation = await this.prisma.appointment.findFirst({
        where: { providerId: myProfile.id, clientId: patientId },
        select: { id: true },
      });
      if (!hasRelation) {
        throw new ForbiddenException(
          "No tenés relación asistencial registrada con este paciente",
        );
      }
    }

    const appointments = await this.prisma.appointment.findMany({
      where: {
        clientId: patientId,
        clinicalRecord: { isNot: null },
      },
      orderBy: { startAt: "desc" },
      include: {
        provider: {
          select: {
            id: true,
            displayName: true,
            specialty: { select: { id: true, name: true } },
          },
        },
        service: {
          select: {
            id: true,
            name: true,
            durationMinutes: true,
          },
        },
        clinicalRecord: true,
      },
    });

    return appointments.map((appt) => {
      // Las notas privadas solo son visibles para el médico autor de esa consulta
      const canSeePrivateNotes =
        role === Role.PROVIDER &&
        requestingProviderId !== null &&
        appt.providerId === requestingProviderId;

      return {
        appointmentId: appt.id,
        startAt: appt.startAt,
        endAt: appt.endAt,
        status: appt.status,
        provider: appt.provider,
        service: appt.service,
        clinicalRecord:
          appt.clinicalRecord && !canSeePrivateNotes
            ? { ...appt.clinicalRecord, privateNotes: null }
            : appt.clinicalRecord,
      };
    });
  }
}
