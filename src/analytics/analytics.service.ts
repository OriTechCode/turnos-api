import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { AppointmentStatus, Role } from "@prisma/client";
import { DateTime } from "luxon";
import * as ExcelJS from "exceljs";

const STATUS_LABELS: Record<AppointmentStatus, string> = {
  PENDING: "Pendiente",
  CONFIRMED: "Confirmado",
  COMPLETED: "Completado",
  CANCELLED: "Cancelado",
  NO_SHOW: "Ausente (No-Show)",
};

export interface ExportAppointmentsParams {
  format: "csv" | "xlsx";
  from?: string;
  to?: string;
  status?: string;
  providerId?: string;
  tz?: string;
}

@Injectable()
export class AnalyticsService {
  constructor(private prisma: PrismaService) {}

  private buildDateRange(from?: string, to?: string, tz = "America/Argentina/Mendoza") {
    if (!from && !to) return undefined;
    const range: { gte?: Date; lte?: Date } = {};
    if (from) {
      const dtFrom = DateTime.fromISO(from, { zone: tz }).startOf("day");
      if (dtFrom.isValid) range.gte = dtFrom.toUTC().toJSDate();
    }
    if (to) {
      const dtTo = DateTime.fromISO(to, { zone: tz }).endOf("day");
      if (dtTo.isValid) range.lte = dtTo.toUTC().toJSDate();
    }
    return Object.keys(range).length > 0 ? range : undefined;
  }

  async getProviderSummary(providerId: string, from?: string, to?: string) {
    const where: any = { providerId };
    const startAtRange = this.buildDateRange(from, to);
    if (startAtRange) where.startAt = startAtRange;

    const appointments = await this.prisma.appointment.findMany({ where });

    const total = appointments.length;
    const confirmed = appointments.filter((a) => a.status === AppointmentStatus.CONFIRMED).length;
    const cancelled = appointments.filter((a) => a.status === AppointmentStatus.CANCELLED).length;
    const completed = appointments.filter((a) => a.status === AppointmentStatus.COMPLETED).length;
    const noShow = appointments.filter((a) => a.status === AppointmentStatus.NO_SHOW).length;

    return {
      total,
      totalAppointments: total,
      confirmed,
      cancelled,
      completed,
      noShow,
      byStatus: {
        CONFIRMED: confirmed,
        COMPLETED: completed,
        CANCELLED: cancelled,
        NO_SHOW: noShow,
      },
      cancellationRate: total ? (cancelled / total) * 100 : 0,
      noShowRate: total ? (noShow / total) * 100 : 0,
    };
  }

  async getAdminSummary(from?: string, to?: string) {
    const where: any = {};
    const startAtRange = this.buildDateRange(from, to);
    if (startAtRange) where.startAt = startAtRange;

    const [appointments, totalProviders, totalClients] = await Promise.all([
      this.prisma.appointment.findMany({
        where,
        include: {
          service: { select: { price: true } },
        },
      }),
      this.prisma.providerProfile.count(),
      this.prisma.user.count({ where: { role: Role.CLIENT } }),
    ]);

    const total = appointments.length;
    const confirmed = appointments.filter((a) => a.status === AppointmentStatus.CONFIRMED).length;
    const cancelled = appointments.filter((a) => a.status === AppointmentStatus.CANCELLED).length;
    const completed = appointments.filter((a) => a.status === AppointmentStatus.COMPLETED).length;
    const noShow = appointments.filter((a) => a.status === AppointmentStatus.NO_SHOW).length;

    const totalRevenue = appointments
      .filter((a) => a.status === AppointmentStatus.COMPLETED || a.status === AppointmentStatus.CONFIRMED)
      .reduce((acc, a) => acc + (a.service?.price ?? 0), 0);

    const reasonMap = new Map<string, number>();
    for (const a of appointments) {
      if (a.cancellationReason) {
        reasonMap.set(a.cancellationReason, (reasonMap.get(a.cancellationReason) ?? 0) + 1);
      }
    }
    const cancellationReasons = Array.from(reasonMap.entries())
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count);

    return {
      total,
      totalAppointments: total,
      totalProviders,
      totalClients,
      totalRevenue,
      confirmed,
      cancelled,
      completed,
      noShow,
      byStatus: {
        CONFIRMED: confirmed,
        COMPLETED: completed,
        CANCELLED: cancelled,
        NO_SHOW: noShow,
      },
      cancellationReasons,
      cancellationRate: total ? (cancelled / total) * 100 : 0,
      noShowRate: total ? (noShow / total) * 100 : 0,
    };
  }

  async exportAppointments(params: ExportAppointmentsParams): Promise<{
    buffer: Buffer;
    contentType: string;
    filename: string;
  }> {
    const tz =
      params.tz && DateTime.local().setZone(params.tz).isValid
        ? params.tz
        : "America/Argentina/Mendoza";

    const where: any = {};
    if (params.providerId) where.providerId = params.providerId;
    if (params.status && params.status !== "ALL") {
      const statuses = params.status
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (statuses.length > 0) {
        where.status = { in: statuses };
      }
    }
    if (params.from || params.to) {
      where.startAt = {};
      if (params.from) {
        const dtFrom = DateTime.fromISO(params.from, { zone: tz }).startOf("day");
        if (dtFrom.isValid) where.startAt.gte = dtFrom.toUTC().toJSDate();
      }
      if (params.to) {
        const dtTo = DateTime.fromISO(params.to, { zone: tz }).endOf("day");
        if (dtTo.isValid) where.startAt.lte = dtTo.toUTC().toJSDate();
      }
    }

    const appointments = await this.prisma.appointment.findMany({
      where,
      orderBy: { startAt: "desc" },
      include: {
        provider: {
          include: { specialty: true },
        },
        client: {
          select: {
            email: true,
            clientProfile: true,
          },
        },
        service: true,
        clinicalRecord: {
          select: { diagnosis: true },
        },
      },
    });

    const columns = [
      { key: "fecha", header: "Fecha", width: 14 },
      { key: "hora", header: "Hora", width: 10 },
      { key: "estado", header: "Estado", width: 18 },
      { key: "modalidad", header: "Modalidad", width: 16 },
      { key: "profesional", header: "Profesional", width: 24 },
      { key: "especialidad", header: "Especialidad", width: 20 },
      { key: "servicio", header: "Servicio", width: 26 },
      { key: "precio", header: "Precio ($)", width: 14 },
      { key: "paciente", header: "Paciente", width: 24 },
      { key: "dni", header: "DNI", width: 14 },
      { key: "email", header: "Email Paciente", width: 26 },
      { key: "telefono", header: "Teléfono", width: 18 },
      { key: "diagnostico", header: "Diagnóstico", width: 32 },
      { key: "motivoCancelacion", header: "Motivo Cancelación / Ausencia", width: 32 },
    ];

    const rows = appointments.map((a) => {
      const localStart = DateTime.fromJSDate(a.startAt, { zone: "utc" }).setZone(tz);
      const clientProfile = a.client?.clientProfile;
      const clientName = clientProfile
        ? `${clientProfile.firstName} ${clientProfile.lastName}`.trim()
        : a.client?.email || "-";

      return {
        fecha: localStart.toFormat("dd/MM/yyyy"),
        hora: localStart.toFormat("HH:mm"),
        estado: STATUS_LABELS[a.status] || a.status,
        modalidad: a.modality === "VIRTUAL" ? "Teleconsulta" : "Presencial",
        profesional: a.provider?.displayName || "-",
        especialidad: a.provider?.specialty?.name || "-",
        servicio: a.service?.name || "-",
        precio: a.service?.price ?? 0,
        paciente: clientName,
        dni: clientProfile?.document || "-",
        email: a.client?.email || "-",
        telefono: clientProfile?.phone || "-",
        diagnostico: a.clinicalRecord?.diagnosis || "-",
        motivoCancelacion: a.cancellationReason || "-",
      };
    });

    const stamp = DateTime.now().setZone(tz).toFormat("yyyy-MM-dd_HH-mm");

    if (params.format === "csv") {
      const escapeCsv = (val: unknown) => {
        let s = String(val ?? "");
        // Neutralizar CSV Formula Injection (=, +, -, @, tab, CR)
        if (/^[=+\-@\t\r]/.test(s)) {
          s = `'${s}`;
        }
        if (/[",\r\n]/.test(s)) {
          return `"${s.replace(/"/g, '""')}"`;
        }
        return s;
      };

      const headerLine = columns.map((c) => escapeCsv(c.header)).join(",");
      const dataLines = rows.map((row) =>
        columns.map((c) => escapeCsv((row as any)[c.key])).join(","),
      );
      const csvContent = "\uFEFF" + [headerLine, ...dataLines].join("\r\n");

      return {
        buffer: Buffer.from(csvContent, "utf-8"),
        contentType: "text/csv; charset=utf-8",
        filename: `turnos_turnosalud_${stamp}.csv`,
      };
    }

    const workbook = new ExcelJS.Workbook();
    workbook.creator = "TurnoSalud";
    workbook.created = new Date();
    const sheet = workbook.addWorksheet("Turnos");

    sheet.columns = columns.map((c) => ({
      header: c.header,
      key: c.key,
      width: c.width,
    }));

    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
    headerRow.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF4F46E5" },
    };
    headerRow.alignment = { vertical: "middle", horizontal: "center" };
    headerRow.height = 24;

    for (const row of rows) {
      sheet.addRow(row);
    }

    sheet.getColumn("precio").numFmt = "$#,##0";
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: columns.length },
    };

    const arrayBuffer = await workbook.xlsx.writeBuffer();
    return {
      buffer: Buffer.from(arrayBuffer),
      contentType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      filename: `turnos_turnosalud_${stamp}.xlsx`,
    };
  }
}
