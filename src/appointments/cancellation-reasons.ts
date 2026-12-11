export const CANCELLATION_REASON_LABELS: Record<string, string> = {
  PAT_PERSONAL: "Motivos personales del paciente",
  PAT_SCHEDULE: "Conflicto de horarios del paciente",
  PAT_NO_SHOW: "Paciente no se presenta a la consulta",
  PROV_BLOCK: "Bloqueo de agenda administrativo",
  PROV_UNAVAILABLE: "Profesional no disponible por imprevisto",
  BOOKING_ERROR: "Error en el agendamiento",
  CONNECTION_ISSUE: "Problemas técnicos o de conexión",
  WEATHER: "Condiciones climáticas adversas",
  OTHER: "Otro motivo",
};

export function resolveCancellationReason(
  reasonCode?: string,
  customReason?: string,
  fallback = "Cancelado por el usuario",
): string {
  const trimmed = customReason?.trim();
  if (reasonCode && reasonCode !== "OTHER" && CANCELLATION_REASON_LABELS[reasonCode]) {
    const label = CANCELLATION_REASON_LABELS[reasonCode];
    return trimmed ? `${label} — ${trimmed}` : label;
  }
  if (trimmed) return trimmed;
  if (reasonCode && CANCELLATION_REASON_LABELS[reasonCode]) {
    return CANCELLATION_REASON_LABELS[reasonCode];
  }
  return fallback;
}
