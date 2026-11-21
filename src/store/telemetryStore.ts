import { create } from 'zustand';
import { AlarmLevel, SensorKind } from '@/types';

/** Última medição elétrica de um device (evento `energy:update`). */
export interface LiveEnergy {
  powerW: number | null;
  energyWh: number | null;
  voltage: number | null;
  current: number | null;
  frequency: number | null;
  powerFactor: number | null;
  timestamp: string;
}

/** Última leitura de sensor (gás ou movimento) de um device. */
export interface LiveSensor {
  kind: SensorKind;
  value: number;
  unit?: string | null;
  timestamp: string;
}

export interface LiveAlarm {
  id: string;
  kind: SensorKind;
  level: AlarmLevel;
  value: number;
  threshold: number;
}

export interface LiveOccupancy {
  occupied: boolean;
  timestamp: string;
}

interface TelemetryState {
  energy: Record<string, LiveEnergy>; // deviceId ->
  sensors: Record<string, LiveSensor>; // deviceId ->
  alarms: Record<string, LiveAlarm>; // deviceId -> alarme aberto
  occupancy: Record<string, LiveOccupancy>; // roomId ->

  setEnergy: (deviceId: string, reading: LiveEnergy) => void;
  setSensor: (deviceId: string, reading: LiveSensor) => void;
  setAlarm: (deviceId: string, alarm: LiveAlarm | null) => void;
  setOccupancy: (roomId: string, occupancy: LiveOccupancy) => void;
}

const newer = (a: { timestamp: string } | undefined, b: { timestamp: string }) =>
  !a || new Date(b.timestamp).getTime() >= new Date(a.timestamp).getTime();

export const useTelemetryStore = create<TelemetryState>((set) => ({
  energy: {},
  sensors: {},
  alarms: {},
  occupancy: {},

  // Leituras fora de ordem (snapshot HTTP chegando depois do WebSocket) não
  // sobrescrevem uma mais recente.
  setEnergy: (deviceId, reading) =>
    set((s) =>
      newer(s.energy[deviceId], reading) ? { energy: { ...s.energy, [deviceId]: reading } } : s,
    ),
  setSensor: (deviceId, reading) =>
    set((s) =>
      newer(s.sensors[deviceId], reading) ? { sensors: { ...s.sensors, [deviceId]: reading } } : s,
    ),
  setAlarm: (deviceId, alarm) =>
    set((s) => {
      const alarms = { ...s.alarms };
      if (alarm) alarms[deviceId] = alarm;
      else delete alarms[deviceId];
      return { alarms };
    }),
  setOccupancy: (roomId, occupancy) =>
    set((s) =>
      newer(s.occupancy[roomId], occupancy)
        ? { occupancy: { ...s.occupancy, [roomId]: occupancy } }
        : s,
    ),
}));
