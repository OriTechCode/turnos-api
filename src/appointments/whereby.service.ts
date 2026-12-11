import { Injectable, Logger } from "@nestjs/common";
import { DateTime } from "luxon";

export interface WherebyRoomResult {
  meetingId: string;
  roomUrl: string;
  hostRoomUrl: string;
}

@Injectable()
export class WherebyService {
  private readonly logger = new Logger(WherebyService.name);
  private readonly apiUrl = "https://api.whereby.dev/v1/meetings";

  private get apiKey(): string {
    return (process.env.WHEREBY_API_KEY || "").trim();
  }

  isConfigured(): boolean {
    return this.apiKey.length > 0;
  }

  async createMeetingRoom(endDateUtc: Date): Promise<WherebyRoomResult | null> {
    if (!this.isConfigured()) {
      this.logger.warn(
        "WHEREBY_API_KEY no configurada. El turno virtual se guardará sin sala en vivo hasta configurar la clave.",
      );
      return null;
    }

    // Damos un margen de 24 horas posteriores al fin del turno para evitar vencimiento prematuro
    const endDateIso = DateTime.fromJSDate(endDateUtc, { zone: "utc" })
      .plus({ hours: 24 })
      .toISO();

    try {
      const response = await fetch(this.apiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          isLocked: false,
          roomNamePattern: "uuid",
          roomMode: "normal",
          endDate: endDateIso,
          fields: ["hostRoomUrl"],
        }),
      });

      if (!response.ok) {
        const text = await response.text();
        this.logger.error(
          `Error creando sala Whereby (${response.status}): ${text}`,
        );
        return null;
      }

      const data = await response.json();
      this.logger.log(`Sala Whereby creada: ${data.meetingId}`);

      return {
        meetingId: data.meetingId,
        roomUrl: data.roomUrl,
        hostRoomUrl: data.hostRoomUrl || data.roomUrl,
      };
    } catch (error: any) {
      this.logger.error(
        `Excepción conectando con Whereby API: ${error?.message || error}`,
      );
      return null;
    }
  }

  async deleteMeetingRoom(meetingId?: string | null): Promise<void> {
    if (!meetingId || !this.isConfigured()) return;

    try {
      const response = await fetch(`${this.apiUrl}/${meetingId}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
        },
      });

      if (!response.ok && response.status !== 404) {
        this.logger.warn(
          `No se pudo eliminar sala Whereby ${meetingId} (${response.status})`,
        );
      } else {
        this.logger.log(`Sala Whereby eliminada: ${meetingId}`);
      }
    } catch (error: any) {
      this.logger.warn(
        `Error eliminando sala Whereby ${meetingId}: ${error?.message || error}`,
      );
    }
  }
}
