import { describe, it, expect } from 'vitest';
import {
  buildCron,
  parseCron,
  emptyForm,
  fromAutomation,
  toPayload,
  validateForm,
  describeTrigger,
} from '@/features/automations/automationForm';
import { Automation, Device, DeviceChannel, DeviceType, TriggerType } from '@/types';

const ac = { id: 'ac1', name: 'Ar', type: DeviceType.AC, channel: DeviceChannel.IR } as Device;
const light = { id: 'l1', name: 'Luz', type: DeviceType.LIGHT, channel: DeviceChannel.RELAY } as Device;
const mq2 = { id: 's1', name: 'Gás', type: DeviceType.SENSOR, channel: DeviceChannel.GAS_MQ2 } as Device;
const devices = [ac, light, mq2];

const automation = (over: Partial<Automation>): Automation =>
  ({ id: 'a1', name: 'X', enabled: true, triggerType: TriggerType.MANUAL, action: '{}', createdAt: '', updatedAt: '', ...over }) as Automation;

describe('cron', () => {
  it('monta e lê horário + dias', () => {
    expect(buildCron('07:30', [5, 1, 2, 3, 4])).toBe('30 7 * * 1,2,3,4,5');
    expect(buildCron('22:00', [0, 1, 2, 3, 4, 5, 6])).toBe('0 22 * * *');
    expect(parseCron('0 7 * * 1-5')).toEqual({ time: '07:00', days: [1, 2, 3, 4, 5] });
    expect(parseCron('0 23 * * *')).toEqual({ time: '23:00', days: [0, 1, 2, 3, 4, 5, 6] });
    expect(parseCron('0 8 * * 7')).toEqual({ time: '08:00', days: [0] });
  });

  it('não interpreta cron avançado', () => {
    expect(parseCron('*/5 * * * *')).toBeNull();
    expect(parseCron('0 7 1 * *')).toBeNull();
    expect(fromAutomation(automation({ triggerType: TriggerType.SCHEDULE, cron: '*/5 * * * *' })).rawCron).toBe(
      '*/5 * * * *',
    );
  });
});

describe('toPayload', () => {
  it('agendamento ligando o ar com temperatura', () => {
    const form = { ...emptyForm(), name: ' Ligar ar ', time: '07:00', days: [1, 2, 3, 4, 5], deviceId: 'ac1', command: 'on' as const, temperature: 22 };
    expect(validateForm(form, devices)).toBeNull();
    expect(toPayload(form, devices)).toEqual({
      name: 'Ligar ar',
      description: undefined,
      triggerType: 'SCHEDULE',
      enabled: true,
      cron: '0 7 * * 1,2,3,4,5',
      action: JSON.stringify({ deviceId: 'ac1', command: 'on', temperature: 22 }),
    });
  });

  it('temperatura só vai para AC ligando', () => {
    const form = { ...emptyForm(), name: 'n', deviceId: 'l1', command: 'on' as const, temperature: 22 };
    expect(JSON.parse(toPayload(form, devices).action as string)).toEqual({ deviceId: 'l1', command: 'on' });
  });

  it('condição de ocupação e de sensor', () => {
    const occ = { ...emptyForm(), name: 'n', triggerType: TriggerType.CONDITION, roomId: 'r1', occupied: false, forMinutes: 10, deviceId: 'l1', command: 'off' as const };
    expect(JSON.parse(toPayload(occ, devices).condition as string)).toEqual({
      type: 'occupancy', roomId: 'r1', occupied: false, forSeconds: 600,
    });

    const sensor = { ...occ, conditionKind: 'sensor' as const, sensorDeviceId: 's1', sensorOp: 'gte' as const, sensorValue: '1800' };
    expect(JSON.parse(toPayload(sensor, devices).condition as string)).toEqual({
      type: 'sensor', deviceId: 's1', kind: 'GAS_MQ2', op: 'gte', value: 1800,
    });
  });

  it('mantém ação antiga por tópico se nenhum dispositivo for escolhido', () => {
    const legacy = '{"type":"mqtt","topic":"devices/lights/all/command","payload":{"state":"OFF"}}';
    const form = fromAutomation(automation({ name: 'Antiga', triggerType: TriggerType.SCHEDULE, cron: '0 23 * * *', action: legacy }));
    expect(form.legacyAction).toBe(legacy);
    expect(validateForm(form, devices)).toBeNull();
    expect(toPayload(form, devices).action).toBe(legacy);
  });
});

describe('validateForm', () => {
  it('aponta o que falta', () => {
    expect(validateForm(emptyForm(), devices)).toMatch(/nome/);
    expect(validateForm({ ...emptyForm(), name: 'n', days: [] }, devices)).toMatch(/dia/);
    expect(validateForm({ ...emptyForm(), name: 'n' }, devices)).toMatch(/dispositivo/);
    expect(
      validateForm({ ...emptyForm(), name: 'n', triggerType: TriggerType.CONDITION, deviceId: 'l1' }, devices),
    ).toMatch(/sala/);
  });
});

describe('fromAutomation + describeTrigger', () => {
  it('recarrega uma automação salva', () => {
    const a = automation({
      triggerType: TriggerType.SCHEDULE,
      cron: '0 22 * * *',
      action: JSON.stringify({ deviceId: 'ac1', command: 'on', temperature: 23 }),
    });
    const form = fromAutomation(a);
    expect(form).toMatchObject({ time: '22:00', days: [0, 1, 2, 3, 4, 5, 6], deviceId: 'ac1', command: 'on', temperature: 23 });
    expect(describeTrigger(a)).toBe('Agendado: 22:00, todos os dias');
    expect(describeTrigger(automation({ triggerType: TriggerType.SCHEDULE, cron: '0 7 * * 1-5' }))).toBe('Agendado: 07:00, seg a sex');
    expect(
      describeTrigger(automation({ triggerType: TriggerType.CONDITION, condition: '{"type":"occupancy","roomId":"r","occupied":false,"forSeconds":600}' })),
    ).toBe('Condição: sala vazia há 10 min');
  });
});
