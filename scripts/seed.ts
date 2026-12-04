/**
 * Seed script — bootstraps an "operator" user, a starter conversation,
 * a few devices, and 60 metric snapshots per kind so dashboards aren't
 * empty on first run.
 *
 * Run with: bun run scripts/seed.ts
 */
import { db } from '../src/lib/db';

const METRIC_KINDS = [
  { kind: 'cpu', unit: '%', base: 28, swing: 22 },
  { kind: 'memory', unit: '%', base: 46, swing: 14 },
  { kind: 'network', unit: 'Mb/s', base: 320, swing: 180 },
  { kind: 'latency', unit: 'ms', base: 18, swing: 14 },
  { kind: 'inference', unit: 'ms', base: 240, swing: 120 },
] as const;

const DEVICES = [
  { name: 'Edge Gateway 01', kind: 'gateway', location: 'Server Room', vendor: 'Cisco', firmware: '4.12.0' },
  { name: 'Workstation Alpha', kind: 'workstation', location: 'Office', vendor: 'Custom', firmware: '1.0.0' },
  { name: 'Ambient Sensor Suite', kind: 'sensor', location: 'Lab', vendor: 'Bosch', firmware: '2.3.1' },
  { name: 'Holofloor Display', kind: 'display', location: 'Briefing Room', vendor: 'LG', firmware: '8.4.0' },
  { name: 'Smart Light Strip', kind: 'iot', location: 'Office', vendor: 'Philips', firmware: '1.9.2' },
  { name: 'Air Quality Monitor', kind: 'iot', location: 'Lab', vendor: 'Aranet', firmware: '3.0.4' },
] as const;

async function main() {
  console.log('Seeding JARVIS DB…');

  // Operator
  const operator = await db.user.upsert({
    where: { email: 'operator@jarvis.local' },
    update: {},
    create: {
      email: 'operator@jarvis.local',
      name: 'Operator',
      role: 'operator',
    },
  });
  console.log(`  user: ${operator.email}`);

  // Starter conversation
  const convo = await db.conversation.create({
    data: {
      userId: operator.id,
      title: 'Welcome aboard',
      summary: 'Initial calibration session',
      pinned: true,
      messages: {
        create: [
          {
            role: 'system',
            content: 'Minnie online. Always here with you, PB.',
          },
          {
            role: 'assistant',
            content:
              'Hi PB, I am right here with you. Say "Hey Minnie" whenever you want me to open anything or help out.',
          },
        ],
      },
    },
  });
  console.log(`  conversation: ${convo.id}`);

  // Devices
  for (const d of DEVICES) {
    await db.device.create({
      data: {
        ...d,
        status: Math.random() > 0.85 ? 'standby' : 'online',
        metadata: JSON.stringify({ ip: `10.0.0.${Math.floor(Math.random() * 200) + 2}` }),
      },
    });
  }
  console.log(`  devices: ${DEVICES.length}`);

  // Metrics — 60 points per kind, oldest first
  const now = Date.now();
  for (const m of METRIC_KINDS) {
    for (let i = 60; i >= 0; i--) {
      const t = new Date(now - i * 60_000);
      const noise = (Math.sin(i / 4) + Math.cos(i / 7)) / 2;
      const value = Math.max(0, m.base + noise * m.swing + (Math.random() - 0.5) * m.swing * 0.3);
      await db.metricSnapshot.create({
        data: {
          kind: m.kind,
          unit: m.unit,
          value: Number(value.toFixed(2)),
          source: 'jarvis-edge',
          createdAt: t,
        },
      });
    }
  }
  console.log(`  metrics: ${METRIC_KINDS.length * 61} snapshots`);

  // Default preferences
  await db.setting.create({
    data: {
      userId: operator.id,
      key: 'preferences',
      value: JSON.stringify({
        theme: 'dark',
        reducedMotion: false,
        defaultModel: 'glm-4.6',
        persona: 'minnie',
        voice: {
          pushToTalk: true,
          autoSpeak: true,
          rate: 1,
          pitch: 1,
          volume: 1,
          preferredVoiceURI: null,
        },
      }),
    },
  });

  console.log('Done.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
