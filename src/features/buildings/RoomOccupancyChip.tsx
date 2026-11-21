import { useEffect } from "react";
import { Chip, Tooltip } from "@mui/material";
import { DirectionsWalk, PersonOff } from "@mui/icons-material";
import { useQuery } from "@tanstack/react-query";
import apiService from "@services/api";
import { RoomSensorSnapshot } from "@/types";
import { useTelemetryStore } from "@store/telemetryStore";

/**
 * Presença da sala (PIR). O snapshot HTTP dá o estado inicial e as últimas
 * leituras dos sensores; `room:occupancy` e `sensor:update` atualizam ao vivo.
 */
export default function RoomOccupancyChip({ roomId }: { roomId: string }) {
  const { data } = useQuery({
    queryKey: ["sensors", "rooms", roomId],
    queryFn: async () =>
      (await apiService.get<RoomSensorSnapshot>(`/sensors/rooms/${roomId}`)).data,
  });

  useEffect(() => {
    if (!data) return;
    const store = useTelemetryStore.getState();
    store.setOccupancy(roomId, {
      occupied: data.occupied,
      timestamp: data.lastMotionAt ?? new Date(0).toISOString(),
    });
    for (const r of data.latest) {
      store.setSensor(r.deviceId, {
        kind: r.kind,
        value: r.value,
        unit: r.unit,
        timestamp: r.timestamp,
      });
    }
  }, [data, roomId]);

  const occupancy = useTelemetryStore((s) => s.occupancy[roomId]);
  const hasPresenceSensor = data?.latest.some((r) => r.kind === "MOTION") || !!data?.lastMotionAt;
  if (!occupancy || !hasPresenceSensor) return null;

  const since = data?.lastMotionAt
    ? `Último movimento: ${new Date(data.lastMotionAt).toLocaleString("pt-BR")}`
    : "";
  return (
    <Tooltip title={since}>
      <Chip
        sx={{ mt: 1 }}
        size="small"
        icon={occupancy.occupied ? <DirectionsWalk /> : <PersonOff />}
        color={occupancy.occupied ? "info" : "default"}
        label={occupancy.occupied ? "Ocupada" : "Vazia"}
      />
    </Tooltip>
  );
}
