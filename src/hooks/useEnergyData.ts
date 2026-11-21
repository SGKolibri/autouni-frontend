import { useQuery } from "@tanstack/react-query";
import apiService from "@services/api";
import { EnergyStats, EnergyReading } from "@/types";

interface UseEnergyDataOptions {
  level?: "general" | "building" | "floor" | "room";
  id?: string;
  period?: "today" | "week" | "month" | "custom";
  startDate?: string;
  endDate?: string;
  enabled?: boolean;
  refetchInterval?: number;
}

export const useEnergyData = (options: UseEnergyDataOptions = {}) => {
  const {
    level = "general",
    id,
    period = "today",
    startDate,
    endDate,
    enabled = true,
    refetchInterval = 60000, // 1 minute
  } = options;

  // Fetch energy statistics
  const {
    data: stats,
    isLoading: statsLoading,
    error: statsError,
  } = useQuery({
    queryKey: ["energy", "stats", level, id, period, startDate, endDate],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.append("period", period);

      if (level !== "general" && id) {
        params.append("level", level);
        params.append("id", id);
      }

      if (period === "custom" && startDate && endDate) {
        params.append("startDate", startDate);
        params.append("endDate", endDate);
      }

      const response = await apiService.get<EnergyStats>(
        `/energy/stats?${params.toString()}`,
      );
      return response.data;
    },
    enabled,
    refetchInterval,
  });

  // Fetch energy history for charts
  const {
    data: history,
    isLoading: historyLoading,
    error: historyError,
  } = useQuery({
    queryKey: ["energy", "history", level, id, period, startDate, endDate],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.append("period", period);

      if (level !== "general" && id) {
        params.append("level", level);
        params.append("id", id);
      }

      if (period === "custom" && startDate && endDate) {
        params.append("startDate", startDate);
        params.append("endDate", endDate);
      }

      const response = await apiService.get<EnergyReading[]>(
        `/energy/history?${params.toString()}`,
      );
      return response.data;
    },
    enabled,
    refetchInterval,
  });

  // Potência em tempo real vem do WebSocket (`energy:update`, ver
  // useTelemetryStore); o backend não tem rota HTTP de "realtime".

  return {
    stats,
    history,
    isLoading: statsLoading || historyLoading,
    error: statsError || historyError,
  };
};
