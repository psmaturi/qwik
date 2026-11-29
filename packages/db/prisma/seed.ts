/**
 * Seeds a demo tenant built from the CLINIC template:
 *   owner:  owner@demo.qwik.test / Demo@1234
 *   staff:  staff@demo.qwik.test / Demo@1234
 * Idempotent: removes the previous demo org first.
 */
import bcrypt from "bcryptjs";
import { BUSINESS_TEMPLATES, formatDisplayCode, generatePublicSlug } from "@qwik/shared";
import { Prisma, PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const DEMO_PASSWORD = "Demo@1234";
const DEMO_SHORT_CODE = "BR-DEMO";

async function main() {
  const existing = await prisma.branch.findUnique({ where: { shortCode: DEMO_SHORT_CODE } });
  if (existing) await prisma.organization.delete({ where: { id: existing.orgId } });

  const tpl = BUSINESS_TEMPLATES.CLINIC;
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);

  const org = await prisma.organization.create({ data: { name: "City Clinic", type: "CLINIC" } });
  const branch = await prisma.branch.create({
    data: {
      orgId: org.id,
      name: "City Clinic — MG Road",
      address: "12 MG Road, Bengaluru",
      shortCode: DEMO_SHORT_CODE,
      openHours: { mon: [["09:00", "18:00"]], tue: [["09:00", "18:00"]], wed: [["09:00", "18:00"]], thu: [["09:00", "18:00"]], fri: [["09:00", "18:00"]], sat: [["09:00", "13:00"]] },
    },
  });

  await prisma.user.createMany({
    data: [
      { orgId: org.id, name: "Dr. Anita Rao", email: "owner@demo.qwik.test", passwordHash, role: "OWNER" },
      { orgId: org.id, branchId: branch.id, name: "Ravi (Front desk)", email: "staff@demo.qwik.test", passwordHash, role: "STAFF" },
    ],
  });

  const servicesByPrefix = new Map<string, string>();
  for (const [i, s] of tpl.services.entries()) {
    const svc = await prisma.service.create({
      data: {
        orgId: org.id,
        branchId: branch.id,
        name: s.name,
        prefix: s.prefix,
        avgServiceSec: s.avgServiceSec,
        strategy: s.strategy,
        fieldsSchema: s.fields,
        sortOrder: i,
      },
    });
    servicesByPrefix.set(s.prefix, svc.id);
  }

  for (const [i, c] of tpl.counters.entries()) {
    await prisma.counter.create({
      data: {
        orgId: org.id,
        branchId: branch.id,
        name: c.name,
        capacity: c.capacity,
        status: "OPEN",
        sortOrder: i,
        services: { create: c.serves.map((p) => ({ serviceId: servicesByPrefix.get(p)! })) },
      },
    });
  }

  // A few waiting tokens so dashboards have something to show.
  const opdId = servicesByPrefix.get("A")!;
  // "Today" in the branch's time zone (token numbers restart at local midnight).
  const localDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const today = new Date(`${localDay}T00:00:00.000Z`);
  const names = ["Priya S", "Arjun K", "Meena R", "Rahul D", "Fatima Z"];
  for (const [i, name] of names.entries()) {
    const number = i + 1;
    const customer = await prisma.customer.upsert({
      where: { phone: `+9190000000${i + 10}` },
      update: { name },
      create: { phone: `+9190000000${i + 10}`, name },
    });
    const token = await prisma.token.create({
      data: {
        orgId: org.id,
        branchId: branch.id,
        serviceId: opdId,
        customerId: customer.id,
        serviceDate: today,
        number,
        displayCode: formatDisplayCode("A", number),
        channel: i % 2 === 0 ? "WHATSAPP" : "WEB",
        priority: i === 3 ? 1 : 0,
        fields: { name },
        publicSlug: generatePublicSlug(),
        joinedAt: new Date(Date.now() - (names.length - i) * 4 * 60_000),
      },
    });
    await prisma.tokenEvent.create({
      data: { tokenId: token.id, toStatus: "WAITING", actorType: "CUSTOMER", actorId: customer.id },
    });
  }
  await prisma.dailyCounter.create({ data: { serviceId: opdId, date: today, lastNumber: names.length } });

  const history = await seedHistory(org.id, branch.id, servicesByPrefix);

  console.log(`Seeded "${org.name}" (branch ${branch.shortCode}) with ${history} past visits.`);
  console.log(`  owner@demo.qwik.test / ${DEMO_PASSWORD}`);
  console.log(`  staff@demo.qwik.test / ${DEMO_PASSWORD}`);
}

/**
 * 14 days of realistic past visits so analytics has something to show:
 * morning + evening peaks, quieter Sundays, ~8% no-shows, ratings skewed positive,
 * and a stored wait estimate close to (but not exactly) the real wait.
 */
async function seedHistory(orgId: string, branchId: string, services: Map<string, string>) {
  let seed = 42;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)]!;
  const IST_OFFSET_MIN = 330;
  const firstNames = ["Aarav", "Diya", "Kabir", "Ananya", "Vihaan", "Isha", "Rohan", "Sneha", "Arjun", "Pooja", "Rahul", "Meera", "Karan", "Neha", "Sanjay", "Lakshmi"];
  const hourWeights = [0, 0, 0, 0, 0, 0, 0, 0, 0, 6, 10, 9, 6, 4, 3, 4, 5, 8, 7, 3, 0, 0, 0, 0];
  const weighted: number[] = hourWeights.flatMap((w, h) => Array(w).fill(h));

  const customers = await Promise.all(
    Array.from({ length: 60 }, (_, i) =>
      prisma.customer.upsert({
        where: { phone: `+9180000${String(10000 + i)}` },
        update: {},
        create: { phone: `+9180000${String(10000 + i)}`, name: `${pick(firstNames)} ${String.fromCharCode(65 + (i % 26))}` },
      }),
    ),
  );

  const tokens: Prisma.TokenCreateManyInput[] = [];
  const feedback: { tokenId: string; rating: number }[] = [];
  const counters = await prisma.counter.findMany({ where: { branchId } });

  for (let daysAgo = 14; daysAgo >= 1; daysAgo--) {
    const day = new Date(Date.now() - daysAgo * 86_400_000);
    const dateStr = new Date(day.getTime() + IST_OFFSET_MIN * 60_000).toISOString().slice(0, 10);
    const dow = new Date(`${dateStr}T00:00:00Z`).getUTCDay(); // 0 = Sunday
    if (dow === 0) continue; // closed on Sundays
    for (const [prefix, serviceId] of services) {
      const base = prefix === "A" ? 34 : 18;
      const count = Math.round(base * (dow === 6 ? 0.6 : 1) * (0.8 + rand() * 0.4));
      const avgService = prefix === "A" ? 420 : 210;
      const times = Array.from({ length: count }, () => {
        const h = pick(weighted);
        const m = Math.floor(rand() * 60);
        return new Date(`${dateStr}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+05:30`);
      }).sort((a, b) => a.getTime() - b.getTime());

      times.forEach((joinedAt, i) => {
        const id = `hist-${prefix}-${dateStr}-${i}`;
        const r = rand();
        const status = r < 0.07 ? "CANCELLED" : r < 0.15 ? "NO_SHOW" : "COMPLETED";
        const busy = hourWeights[joinedAt.getUTCHours() + 5] ?? 5;
        const waitSec = Math.round((300 + busy * 160) * (0.6 + rand() * 0.9));
        const serviceSec = Math.round(avgService * (0.5 + rand()));
        const calledAt = status === "CANCELLED" ? null : new Date(joinedAt.getTime() + waitSec * 1000);
        const servedAt = status === "COMPLETED" && calledAt ? new Date(calledAt.getTime() + 60_000) : null;
        const completedAt = servedAt ? new Date(servedAt.getTime() + serviceSec * 1000) : null;
        const customer = pick(customers);
        tokens.push({
          id,
          orgId,
          branchId,
          serviceId,
          customerId: customer.id,
          serviceDate: new Date(`${dateStr}T00:00:00.000Z`),
          number: i + 1,
          displayCode: `${prefix}${i + 1}`,
          status,
          channel: rand() < 0.62 ? "WHATSAPP" : rand() < 0.6 ? "WEB" : "STAFF",
          fields: { name: customer.name },
          counterId: calledAt ? pick(counters).id : null,
          publicSlug: generatePublicSlug(),
          estWaitSec: Math.round(waitSec * (0.75 + rand() * 0.5)),
          joinedAt,
          calledAt,
          servedAt,
          completedAt,
          cancelledAt: status === "CANCELLED" ? new Date(joinedAt.getTime() + 600_000) : null,
        });
        if (status === "COMPLETED" && rand() < 0.4) {
          const q = rand();
          feedback.push({ tokenId: id, rating: q < 0.55 ? 5 : q < 0.85 ? 4 : q < 0.95 ? 3 : q < 0.98 ? 2 : 1 });
        }
      });
    }
  }
  await prisma.token.createMany({ data: tokens });
  await prisma.feedback.createMany({ data: feedback });
  return tokens.length;
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
