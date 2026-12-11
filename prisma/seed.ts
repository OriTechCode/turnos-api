import "dotenv/config";
import { PrismaClient, Role, AppointmentStatus, AppointmentModality, NotificationType } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import * as bcrypt from "bcrypt";
import { DateTime } from "luxon";

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL!,
});
const prisma = new PrismaClient({ adapter });

async function main() {
  console.log("🌱 Iniciando seeder de base de datos...");

  // Limpiar base de datos
  await prisma.notificationLog.deleteMany({});
  await prisma.clinicalRecord.deleteMany({});
  await prisma.appointment.deleteMany({});
  await prisma.availabilityException.deleteMany({});
  await prisma.availabilityRule.deleteMany({});
  await prisma.service.deleteMany({});
  await prisma.providerProfile.deleteMany({});
  await prisma.clientProfile.deleteMany({});
  await prisma.specialty.deleteMany({});
  await prisma.user.deleteMany({});

  const passwordHash = await bcrypt.hash("Password123!", 10);

  // 1. Crear Especialidades
  console.log("Creando especialidades...");
  const cardiologia = await prisma.specialty.create({
    data: { name: "Cardiología", slug: "cardiologia", icon: "Heart" },
  });

  const pediatria = await prisma.specialty.create({
    data: { name: "Pediatría", slug: "pediatria", icon: "Baby" },
  });

  const clinica = await prisma.specialty.create({
    data: { name: "Clínica Médica", slug: "clinica-medica", icon: "Stethoscope" },
  });

  const dermatologia = await prisma.specialty.create({
    data: { name: "Dermatología", slug: "dermatologia", icon: "Activity" },
  });

  // 2. Crear Administrador
  console.log("Creando usuario ADMIN...");
  await prisma.user.create({
    data: {
      email: "admin@turnosalud.com",
      password: passwordHash,
      role: Role.ADMIN,
    },
  });

  // 3. Crear Médico 1 (Cardiólogo)
  console.log("Creando Dr. Carlos Gómez (Cardiología)...");
  const userDoctor1 = await prisma.user.create({
    data: {
      email: "dr.gomez@turnosalud.com",
      password: passwordHash,
      role: Role.PROVIDER,
    },
  });

  const doctor1Profile = await prisma.providerProfile.create({
    data: {
      userId: userDoctor1.id,
      displayName: "Dr. Carlos Gómez",
      specialtyId: cardiologia.id,
      timeZone: "America/Argentina/Mendoza",
      licenseNumber: "M.P. 14.520",
      bio: "Especialista en cardiología clínica y prevención cardiovascular.",
    },
  });

  const serviceCardio = await prisma.service.create({
    data: {
      providerId: doctor1Profile.id,
      name: "Consulta Cardiológica",
      description: "Evaluación cardiológica integral con anamnesis y auscultación.",
      durationMinutes: 30,
      bufferMinutes: 5,
      price: 15000,
      allowVirtual: true,
      isActive: true,
    },
  });

  const serviceElectro = await prisma.service.create({
    data: {
      providerId: doctor1Profile.id,
      name: "Electrocardiograma (ECG)",
      description: "Trazado electrocardiográfico y reporte inmediato.",
      durationMinutes: 20,
      bufferMinutes: 10,
      price: 10000,
      allowVirtual: false,
      isActive: true,
    },
  });

  // Reglas de atención: Lunes a Viernes de 09:00 a 17:00 (540 a 1020 mins)
  for (let day = 1; day <= 5; day++) {
    await prisma.availabilityRule.create({
      data: {
        providerId: doctor1Profile.id,
        dayOfWeek: day,
        startMinute: 540,
        endMinute: 1020,
      },
    });
  }

  // 4. Crear Médico 2 (Pediatra)
  console.log("Creando Dra. María Pérez (Pediatría)...");
  const userDoctor2 = await prisma.user.create({
    data: {
      email: "dra.perez@turnosalud.com",
      password: passwordHash,
      role: Role.PROVIDER,
    },
  });

  const doctor2Profile = await prisma.providerProfile.create({
    data: {
      userId: userDoctor2.id,
      displayName: "Dra. María Pérez",
      specialtyId: pediatria.id,
      timeZone: "America/Argentina/Buenos_Aires",
      licenseNumber: "M.P. 16.842",
      bio: "Atención pediátrica integral para niños y adolescentes.",
    },
  });

  const servicePediatria = await prisma.service.create({
    data: {
      providerId: doctor2Profile.id,
      name: "Control Pediátrico",
      description: "Control de crecimiento, desarrollo y vacunas.",
      durationMinutes: 30,
      bufferMinutes: 0,
      price: 14000,
      allowVirtual: true,
      isActive: true,
    },
  });

  for (let day = 1; day <= 5; day++) {
    await prisma.availabilityRule.create({
      data: {
        providerId: doctor2Profile.id,
        dayOfWeek: day,
        startMinute: 600, // 10:00
        endMinute: 960,  // 16:00
      },
    });
  }

  // 5. Crear Paciente / Cliente
  console.log("Creando Paciente de prueba...");
  const userClient = await prisma.user.create({
    data: {
      email: "paciente@gmail.com",
      password: passwordHash,
      role: Role.CLIENT,
    },
  });

  const clientProfile = await prisma.clientProfile.create({
    data: {
      userId: userClient.id,
      firstName: "Juan",
      lastName: "Pérez",
      phone: "+54 9 261 555-1234",
      document: "38921443",
    },
  });

  // 6. Crear Turnos de Ejemplo para probar el Dashboard, la Agenda y la Ficha Clínica
  console.log("Creando turnos de ejemplo...");
  const nowLocal = DateTime.now().setZone("America/Argentina/Mendoza");

  // Próximo día hábil para turno confirmado con Dr. Gómez (10:10 local → alineado a grilla 35m desde 09:00)
  let nextWorkday = nowLocal.plus({ days: 1 });
  while (nextWorkday.weekday > 5) nextWorkday = nextWorkday.plus({ days: 1 });
  const upcoming1Start = nextWorkday.set({ hour: 10, minute: 10, second: 0, millisecond: 0 }).toUTC();

  const apptUpcoming1 = await prisma.appointment.create({
    data: {
      providerId: doctor1Profile.id,
      clientId: userClient.id,
      serviceId: serviceCardio.id,
      startAt: upcoming1Start.toJSDate(),
      endAt: upcoming1Start.plus({ minutes: 35 }).toJSDate(),
      status: AppointmentStatus.CONFIRMED,
      modality: AppointmentModality.VIRTUAL,
      notes: "Control anual de presión arterial (Teleconsulta)",
    },
  });

  // Próximo turno con Dra. Pérez
  const upcoming2Start = nextWorkday.plus({ days: 1 }).set({ hour: 11, minute: 0, second: 0, millisecond: 0 }).toUTC();
  const apptUpcoming2 = await prisma.appointment.create({
    data: {
      providerId: doctor2Profile.id,
      clientId: userClient.id,
      serviceId: servicePediatria.id,
      startAt: upcoming2Start.toJSDate(),
      endAt: upcoming2Start.plus({ minutes: 30 }).toJSDate(),
      status: AppointmentStatus.CONFIRMED,
      modality: AppointmentModality.PRESENTIAL,
    },
  });

  // Turno pasado: Completado (con Ficha Clínica completa!)
  const yesterday = nowLocal.minus({ days: 1 }).set({ hour: 10, minute: 45, second: 0, millisecond: 0 }).toUTC();
  const apptCompleted = await prisma.appointment.create({
    data: {
      providerId: doctor1Profile.id,
      clientId: userClient.id,
      serviceId: serviceCardio.id,
      startAt: yesterday.toJSDate(),
      endAt: yesterday.plus({ minutes: 35 }).toJSDate(),
      status: AppointmentStatus.COMPLETED,
    },
  });

  await prisma.clinicalRecord.create({
    data: {
      appointmentId: apptCompleted.id,
      reason: "Control preventivo cardiológico y evaluación de fatiga leve",
      anamnesis:
        "Paciente de 34 años refiere episodios esporádicos de cansancio vespertino en las últimas dos semanas. Niega dolor precordial, disnea o palpitaciones. Antecedentes familiares: padre hipertenso.",
      physicalExam:
        "Ruidos cardíacos normofonéticos en los cuatro focos, sin soplos. Murmullo vesicular conservado bilateralmente. Pulsos periféricos simétricos.",
      diagnosis: "Evaluación cardiovascular normal — Prevención primaria",
      treatment: "Mantener actividad física aeróbica 150 min/semana. Solicitar laboratorio lipídico de control.",
      indications:
        "Reducir consumo de sodio, hidratarse adecuadamente y realizar laboratorio de rutina antes del próximo control en 30 días.",
      privateNotes: "Buen estado general. Seguimiento anual salvo alteraciones en perfil lipídico.",
      vitalSigns: {
        bloodPressure: "118/76 mmHg",
        heartRate: "68 lpm",
        temperature: "36.5 °C",
        oxygenSaturation: "99%",
        weight: "74 kg",
      },
      prescriptions: [
        {
          medication: "Omega 3 1000mg",
          dose: "1 cápsula",
          frequency: "Cada 24 hs",
          duration: "30 días",
        },
      ],
      completedAt: yesterday.plus({ minutes: 30 }).toJSDate(),
    },
  });

  // Turno pasado: Cancelado
  const twoDaysAgo = nowLocal.minus({ days: 2 }).set({ hour: 14, minute: 0, second: 0, millisecond: 0 }).toUTC();
  const apptCancelled = await prisma.appointment.create({
    data: {
      providerId: doctor1Profile.id,
      clientId: userClient.id,
      serviceId: serviceElectro.id,
      startAt: twoDaysAgo.toJSDate(),
      endAt: twoDaysAgo.plus({ minutes: 30 }).toJSDate(),
      status: AppointmentStatus.CANCELLED,
      cancellationReason: "Motivos personales del paciente",
    },
  });

  // 7. Logs iniciales de notificaciones (para la campana in-app)
  await prisma.notificationLog.createMany({
    data: [
      {
        appointmentId: apptUpcoming1.id,
        recipientEmail: userClient.email,
        type: NotificationType.APPOINTMENT_CREATED,
        subject: "Turno Confirmado — Consulta Cardiológica con Dr. Carlos Gómez",
        success: true,
      },
      {
        appointmentId: apptUpcoming2.id,
        recipientEmail: userClient.email,
        type: NotificationType.APPOINTMENT_CREATED,
        subject: "Turno Confirmado — Control Pediátrico con Dra. María Pérez",
        success: true,
      },
      {
        appointmentId: apptCancelled.id,
        recipientEmail: userClient.email,
        type: NotificationType.APPOINTMENT_CANCELLED,
        subject: "Turno Cancelado — Electrocardiograma (ECG)",
        success: true,
      },
    ],
  });

  console.log("✅ Base de datos poblada exitosamente!");
  console.log("-----------------------------------------");
  console.log("🔑 Credenciales disponibles (Password para todos: Password123!)");
  console.log("1. ADMIN:    admin@turnosalud.com");
  console.log("2. MÉDICO 1: dr.gomez@turnosalud.com");
  console.log("3. MÉDICO 2: dra.perez@turnosalud.com");
  console.log("4. PACIENTE: paciente@gmail.com");
  console.log("-----------------------------------------");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
