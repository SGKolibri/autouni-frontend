import { Automation, Device, DeviceChannel, DeviceType, SensorKind, TriggerType } from '@/types';

/**
 * Estado do formulário de automação e a conversão de/para o que o backend
 * espera (cron, condition e action em JSON). Ver
 * autouni-backend/src/modules/automations/automation-rules.ts.
 */

export type DeviceCommand = 'on' | 'off' | 'toggle';
export type ConditionKind = 'occupancy' | 'sensor';
export type SensorOp = 'gt' | 'gte' | 'lt' | 'lte';

export interface AutomationFormState {
  name: string;
  description: string;
  triggerType: TriggerType;
  // SCHEDULE
  time: string; // "HH:MM", horário do campus
  days: number[]; // 0 = domingo … 6 = sábado
  /** Cron que o formulário não consegue representar (ex.: "*\/5 * * * *"); mantido como está. */
  rawCron: string | null;
  // CONDITION
  conditionKind: ConditionKind;
  roomId: string;
  occupied: boolean;
  forMinutes: number;
  sensorDeviceId: string;
  sensorOp: SensorOp;
  sensorValue: string;
  // Ação
  deviceId: string;
  command: DeviceCommand;
  /** Só para ar-condicionado com command "on". */
  temperature: number | null;
  /** Ação existente que não aponta para um device (formato antigo por tópico). */
  legacyAction: string | null;
  enabled: boolean;
}

export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
export const WEEKDAYS = [1, 2, 3, 4, 5];

export const emptyForm = (): AutomationFormState => ({
  name: '',
  description: '',
  triggerType: TriggerType.SCHEDULE,
  time: '07:00',
  days: [...WEEKDAYS],
  rawCron: null,
  conditionKind: 'occupancy',
  roomId: '',
  occupied: false,
  forMinutes: 10,
  sensorDeviceId: '',
  sensorOp: 'gte',
  sensorValue: '',
  deviceId: '',
  command: 'on',
  temperature: null,
  legacyAction: null,
  enabled: true,
});

// ── Cron ─────────────────────────────────────────────────────────────────

/** "HH:MM" + dias → "M H * * d,d" (todos os dias vira "*"). */
export function buildCron(time: string, days: number[]): string {
  const [h, m] = time.split(':').map((v) => parseInt(v, 10));
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  const dow = sorted.length === 7 ? '*' : sorted.join(',');
  return `${m} ${h} * * ${dow}`;
}

function parseDow(field: string): number[] | null {
  if (field === '*') return [...ALL_DAYS];
  const days = new Set<number>();
  for (const part of field.split(',')) {
    const range = part.match(/^(\d)-(\d)$/);
    if (range) {
      const [a, b] = [Number(range[1]), Number(range[2])];
      if (a > b) return null;
      for (let d = a; d <= b; d++) days.add(d % 7);
    } else if (/^\d$/.test(part)) {
      days.add(Number(part) % 7); // 7 também é domingo
    } else {
      return null;
    }
  }
  return [...days].sort((a, b) => a - b);
}

/** Só entende "M H * * dow"; qualquer outra coisa devolve null. */
export function parseCron(cron: string): { time: string; days: number[] } | null {
  const fields = cron.trim().split(/\s+/);
  if (fields.length !== 5) return null;
  const [m, h, dom, mon, dow] = fields;
  if (!/^\d{1,2}$/.test(m) || !/^\d{1,2}$/.test(h) || dom !== '*' || mon !== '*') return null;
  const minute = Number(m);
  const hour = Number(h);
  if (minute > 59 || hour > 23) return null;
  const days = parseDow(dow);
  if (!days || days.length === 0) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return { time: `${pad(hour)}:${pad(minute)}`, days };
}

// ── Dispositivos ─────────────────────────────────────────────────────────

const SENSOR_KIND_BY_CHANNEL: Partial<Record<DeviceChannel, SensorKind>> = {
  [DeviceChannel.GAS_MQ2]: 'GAS_MQ2',
  [DeviceChannel.GAS_MQ135]: 'GAS_MQ135',
  [DeviceChannel.PIR]: 'MOTION',
};

const COMMANDABLE: (DeviceChannel | null | undefined)[] = [
  DeviceChannel.RELAY,
  DeviceChannel.DIMMER,
  DeviceChannel.IR,
  null,
  undefined,
];

/** Devices que recebem comando (os mesmos canais que o backend aceita). */
export const isCommandable = (d: Device) =>
  COMMANDABLE.includes(d.channel) && d.type !== DeviceType.SENSOR;

export const sensorKindOf = (d: Device): SensorKind | undefined =>
  d.channel ? SENSOR_KIND_BY_CHANNEL[d.channel] : undefined;

// ── Conversões ───────────────────────────────────────────────────────────

function parseJson(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === 'object') return raw as Record<string, unknown>;
  if (typeof raw !== 'string') return null;
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

export function fromAutomation(a: Automation): AutomationFormState {
  const form: AutomationFormState = {
    ...emptyForm(),
    name: a.name,
    description: a.description ?? '',
    triggerType: a.triggerType,
    enabled: a.enabled,
  };

  if (a.triggerType === TriggerType.SCHEDULE && a.cron) {
    const parsed = parseCron(a.cron);
    if (parsed) Object.assign(form, parsed);
    else form.rawCron = a.cron;
  }

  const cond = parseJson(a.condition);
  if (cond?.type === 'occupancy') {
    form.conditionKind = 'occupancy';
    form.roomId = String(cond.roomId ?? '');
    form.occupied = cond.occupied === true;
    form.forMinutes = Math.round(Number(cond.forSeconds ?? 0) / 60);
  } else if (cond?.type === 'sensor') {
    form.conditionKind = 'sensor';
    form.sensorDeviceId = String(cond.deviceId ?? '');
    form.sensorOp = (cond.op as SensorOp) ?? 'gte';
    form.sensorValue = cond.value !== undefined ? String(cond.value) : '';
  }

  const action = parseJson(a.action);
  if (action && typeof action.deviceId === 'string') {
    form.deviceId = action.deviceId;
    const cmd = String(action.command ?? 'on').toLowerCase();
    form.command = (['on', 'off', 'toggle'].includes(cmd) ? cmd : 'on') as DeviceCommand;
    form.temperature = typeof action.temperature === 'number' ? action.temperature : null;
  } else if (a.action) {
    form.legacyAction = typeof a.action === 'string' ? a.action : JSON.stringify(a.action);
  }
  return form;
}

/** Mensagem do primeiro problema do formulário, ou null se dá para salvar. */
export function validateForm(form: AutomationFormState, devices: Device[]): string | null {
  if (!form.name.trim()) return 'Informe o nome da automação.';
  if (form.triggerType === TriggerType.SCHEDULE && !form.rawCron) {
    if (!/^\d{2}:\d{2}$/.test(form.time)) return 'Informe o horário.';
    if (form.days.length === 0) return 'Escolha pelo menos um dia da semana.';
  }
  if (form.triggerType === TriggerType.CONDITION) {
    if (form.conditionKind === 'occupancy') {
      if (!form.roomId) return 'Escolha a sala da condição.';
      if (!(form.forMinutes >= 0)) return 'O tempo da condição não pode ser negativo.';
    } else {
      const sensor = devices.find((d) => d.id === form.sensorDeviceId);
      if (!sensor || !sensorKindOf(sensor)) return 'Escolha o sensor da condição.';
      if (form.sensorValue.trim() === '' || Number.isNaN(Number(form.sensorValue))) {
        return 'Informe o valor numérico da condição.';
      }
    }
  }
  if (!form.deviceId && !form.legacyAction) return 'Escolha o dispositivo da ação.';
  return null;
}

/** Corpo do POST /automations ou PUT /automations/:id. */
export function toPayload(form: AutomationFormState, devices: Device[]) {
  const payload: Record<string, unknown> = {
    name: form.name.trim(),
    description: form.description.trim() || undefined,
    triggerType: form.triggerType,
    enabled: form.enabled,
  };

  if (form.triggerType === TriggerType.SCHEDULE) {
    payload.cron = form.rawCron ?? buildCron(form.time, form.days);
  }

  if (form.triggerType === TriggerType.CONDITION) {
    if (form.conditionKind === 'occupancy') {
      payload.condition = JSON.stringify({
        type: 'occupancy',
        roomId: form.roomId,
        occupied: form.occupied,
        forSeconds: Math.round(form.forMinutes * 60),
      });
    } else {
      const sensor = devices.find((d) => d.id === form.sensorDeviceId)!;
      payload.condition = JSON.stringify({
        type: 'sensor',
        deviceId: sensor.id,
        kind: sensorKindOf(sensor),
        op: form.sensorOp,
        value: Number(form.sensorValue),
      });
    }
  }

  if (form.deviceId) {
    const target = devices.find((d) => d.id === form.deviceId);
    const withTemperature =
      target?.type === DeviceType.AC && form.command === 'on' && form.temperature !== null;
    payload.action = JSON.stringify({
      deviceId: form.deviceId,
      command: form.command,
      ...(withTemperature ? { temperature: form.temperature } : {}),
    });
  } else if (form.legacyAction) {
    payload.action = form.legacyAction;
  }

  return payload;
}

// ── Rótulo do gatilho na lista ───────────────────────────────────────────

const DAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const OP_SYMBOL: Record<string, string> = { gt: '>', gte: '≥', lt: '<', lte: '≤' };

function describeDays(days: number[]): string {
  if (days.length === 7) return 'todos os dias';
  if (days.join(',') === WEEKDAYS.join(',')) return 'seg a sex';
  return days.map((d) => DAY_SHORT[d]).join(', ');
}

export function describeTrigger(a: Automation): string {
  if (a.triggerType === TriggerType.SCHEDULE && a.cron) {
    const parsed = parseCron(a.cron);
    return parsed
      ? `Agendado: ${parsed.time}, ${describeDays(parsed.days)}`
      : `Agendado: ${a.cron}`;
  }
  if (a.triggerType === TriggerType.CONDITION && a.condition) {
    const c = parseJson(a.condition);
    if (c?.type === 'occupancy') {
      const minutes = Math.round(Number(c.forSeconds ?? 0) / 60);
      return `Condição: sala ${c.occupied ? 'ocupada' : 'vazia'}${minutes ? ` há ${minutes} min` : ''}`;
    }
    if (c?.type === 'sensor') {
      return `Condição: ${c.kind} ${OP_SYMBOL[String(c.op)] ?? c.op} ${c.value}`;
    }
    return `Condição: ${a.condition}`;
  }
  return 'Manual';
}
