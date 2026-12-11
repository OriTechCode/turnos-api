import "dotenv/config";
import { PrismaClient, Role } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import * as bcrypt from "bcrypt";

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL!,
});
const prisma = new PrismaClient({ adapter });

const DEFAULT_SPECIALTIES = [
  { name: "Clínica Médica", slug: "clinica-medica", icon: "Stethoscope" },
  { name: "Cardiología", slug: "cardiologia", icon: "Heart" },
  { name: "Pediatría", slug: "pediatria", icon: "Baby" },
  { name: "Dermatología", slug: "dermatologia", icon: "Activity" },
  { name: "Ginecología", slug: "ginecologia", icon: "HeartPulse" },
  { name: "Traumatología", slug: "traumatologia", icon: "Bone" },
  { name: "Psicología", slug: "psicologia", icon: "Brain" },
  { name: "Nutrición", slug: "nutricion", icon: "Apple" },
  { name: "Oftalmología", slug: "oftalmologia", icon: "Eye" },
  { name: "Kinesiología", slug: "kinesiologia", icon: "Dumbbell" },
];

async function main() {
  console.log("🚀 Iniciando seed de producción (idempotente — sin borrar datos)...");

  // 1. Especialidades base (upsert por slug: nunca duplica ni borra)
  for (const spec of DEFAULT_SPECIALTIES) {
    await prisma.specialty.upsert({
      where: { slug: spec.slug },
      update: { name: spec.name, icon: spec.icon, isActive: true },
      create: { ...spec, isActive: true },
    });
  }
  console.log(`✅ ${DEFAULT_SPECIALTIES.length} especialidades base verificadas.`);

  // 2. Cuenta ADMIN inicial (solo la crea si no existe)
  const adminEmail = (process.env.ADMIN_EMAIL || "admin@turnosalud.com").trim();
  const adminPassword = process.env.ADMIN_PASSWORD || "TurnoSalud2026!";

  const existingAdmin = await prisma.user.findUnique({
    where: { email: adminEmail },
  });

  if (!existingAdmin) {
    const passwordHash = await bcrypt.hash(adminPassword, 10);
    await prisma.user.create({
      data: {
        email: adminEmail,
        password: passwordHash,
        role: Role.ADMIN,
      },
    });
    console.log(`✅ Usuario ADMIN inicial creado: ${adminEmail}`);
  } else {
    console.log(`ℹ️ Usuario ADMIN ya existía (${adminEmail}), no se modificó.`);
  }

  console.log("🎉 Seed de producción finalizado.");
}

main()
  .catch((e) => {
    console.error("Error ejecutando seed de producción:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
