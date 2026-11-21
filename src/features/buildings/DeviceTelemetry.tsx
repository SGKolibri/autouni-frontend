import { useEffect } from "react";
import { Box, Chip, Typography } from "@mui/material";
import { useQuery } from "@tanstack/react-query";
import apiService from "@services/api";
import { Device, DeviceChannel, EnergyReading, SensorAlarm } from "@/types";
import { useTelemetryStore } from "@store/telemetryStore";

const GAS_CHANNELS = [DeviceChannel.GAS_MQ2, DeviceChannel.GAS_MQ135];
const ENERGY_CHANNELS = [DeviceChannel.ENERGY_METER, DeviceChannel.RELAY, DeviceChannel.DIMMER];

const fmt = (v: number | null | undefined, digits: number, unit: string) =>
  v === null || v === undefined ? "—" : `${v.toFixed(digits)} ${unit}`;

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <Box sx={{ minWidth: 72 }}>
      <Typography variant="caption" color="text.secondary" display="block">
        {label}
      </Typography>
      <Typography variant="body2" fontWeight={600}>
        {value}
      </Typography>
    </Box>
  );
}

/**
 * Medições do device conforme o canal: tensão/corrente/potência (PZEM), leitura
 * e alarme de gás (MQ-2/MQ-135) ou movimento (PIR). Valor inicial por HTTP,
 * atualização ao vivo pelo WebSocket.
 */
export default function DeviceTelemetry({ device }: { device: Device }) {
  const channel = device.channel ?? null;
  const isGas = !!channel && GAS_CHANNELS.includes(channel);
  const isEnergy = channel === null || ENERGY_CHANNELS.includes(channel);

  const { data: lastReading } = useQuery({
    queryKey: ["energy", "devices", device.id, "last"],
    queryFn: async () =>
      (await apiService.get<EnergyReading[]>(`/energy/devices/${device.id}/readings?limit=1`)).data[0] ?? null,
    enabled: isEnergy,
  });
  const { data: openAlarms } = useQuery({
    queryKey: ["sensors", "alarms", device.id, "active"],
    queryFn: async () =>
      (await apiService.get<SensorAlarm[]>(`/sensors/alarms?active=true&deviceId=${device.id}`)).data,
    enabled: isGas,
  });

  useEffect(() => {
    if (!lastReading) return;
    useTelemetryStore.getState().setEnergy(device.id, {
      powerW: lastReading.powerW ?? null,
      energyWh: lastReading.energyWh,
      voltage: lastReading.voltage ?? null,
      current: lastReading.current ?? null,
      frequency: lastReading.frequency ?? null,
      powerFactor: lastReading.powerFactor ?? null,
      timestamp: lastReading.timestamp,
    });
  }, [lastReading, device.id]);

  useEffect(() => {
    const alarm = openAlarms?.[0];
    if (alarm) {
      useTelemetryStore.getState().setAlarm(device.id, {
        id: alarm.id,
        kind: alarm.kind,
        level: alarm.level,
        value: alarm.value,
        threshold: alarm.threshold,
      });
    }
  }, [openAlarms, device.id]);

  const energy = useTelemetryStore((s) => s.energy[device.id]);
  const sensor = useTelemetryStore((s) => s.sensors[device.id]);
  const alarm = useTelemetryStore((s) => s.alarms[device.id]);

  if (!energy && !sensor && !alarm) return null;

  return (
    <Box sx={{ p: 1.5, mb: 2, borderRadius: 1, bgcolor: "action.hover" }}>
      {energy && (
        <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap" }}>
          <Metric label="Tensão" value={fmt(energy.voltage, 1, "V")} />
          <Metric label="Corrente" value={fmt(energy.current, 2, "A")} />
          <Metric label="Potência" value={fmt(energy.powerW, 0, "W")} />
          {energy.powerFactor !== null && <Metric label="FP" value={energy.powerFactor.toFixed(2)} />}
        </Box>
      )}

      {sensor && sensor.kind !== "MOTION" && (
        <Box sx={{ display: "flex", gap: 2, alignItems: "center", flexWrap: "wrap" }}>
          <Metric
            label={sensor.kind === "GAS_MQ2" ? "Gás (MQ-2)" : "Qualidade do ar (MQ-135)"}
            value={`${sensor.value.toFixed(0)} ${sensor.unit ?? ""}`.trim()}
          />
          {alarm ? (
            <Chip
              size="small"
              color={alarm.level === "CRITICAL" ? "error" : "warning"}
              label={`${alarm.level === "CRITICAL" ? "Alarme" : "Aviso"} · limite ${alarm.threshold}`}
            />
          ) : (
            <Chip size="small" color="success" variant="outlined" label="Normal" />
          )}
        </Box>
      )}

      {sensor && sensor.kind === "MOTION" && (
        <Metric label="Movimento" value={sensor.value ? "Detectado" : "Sem movimento"} />
      )}

      <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
        Atualizado {new Date((energy ?? sensor)?.timestamp ?? Date.now()).toLocaleTimeString("pt-BR")}
      </Typography>
    </Box>
  );
}
