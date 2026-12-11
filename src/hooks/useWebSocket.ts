import { useContext, useEffect, useRef, useCallback, useState } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import { io, Socket } from 'socket.io-client';
import { useDeviceStore } from '@store/deviceStore';
import { useUIStore } from '@store/uiStore';
// `AppNotification`: o nome `Notification` é a API do navegador, usada abaixo como valor.
import { DeviceUpdateMessage, Notification as AppNotification, NotificationType, SensorAlarm, SensorKind } from '@/types';
import { useTelemetryStore } from '@store/telemetryStore';

interface EnergyUpdateMessage {
  deviceId: string;
  power: number | null;
  energy: number | null;
  voltage?: number | null;
  current?: number | null;
  frequency?: number | null;
  powerFactor?: number | null;
  timestamp: string;
}

interface SensorUpdateMessage {
  deviceId: string;
  roomId: string;
  kind: SensorKind;
  value: number;
  unit?: string | null;
  timestamp: string;
}

interface SensorAlarmMessage {
  state: 'opened' | 'escalated' | 'cleared' | 'acknowledged';
  alarm: SensorAlarm;
  deviceId: string;
}
import { normalizeDeviceStatus } from '@utils/device';

const WS_URL = import.meta.env.VITE_WS_URL || 'http://localhost:3001';
const MAX_RECONNECT_ATTEMPTS = 10;

function requestPushPermission() {
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission();
  }
}

function sendPushNotification(title: string, body: string) {
  if ('Notification' in window && Notification.permission === 'granted') {
    new Notification(title, { body, icon: '/vite.svg' });
  }
}

export const useWebSocket = () => {
  const socketRef = useRef<Socket | null>(null);
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [wsError, setWsError] = useState<string | null>(null);
  // Contexto opcional: fora de um QueryClientProvider (testes do hook) fica
  // undefined e a invalidação é pulada. Em ref para não recriar o connect.
  const queryClient = useContext(QueryClientContext);
  const queryClientRef = useRef(queryClient);
  queryClientRef.current = queryClient;

  const updateDeviceStatus = useDeviceStore((state) => state.updateDeviceStatus);
  const updateDeviceOnline = useDeviceStore((state) => state.updateDeviceOnline);
  const setWsConnected = useDeviceStore((state) => state.setWsConnected);
  const addNotification = useUIStore((state) => state.addNotification);
  const updateRealtimeEnergy = useUIStore((state) => state.updateRealtimeEnergy);

  const scheduleReconnect = useCallback(() => {
    if (reconnectAttemptRef.current >= MAX_RECONNECT_ATTEMPTS) {
      setWsError(`Não foi possível reconectar após ${MAX_RECONNECT_ATTEMPTS} tentativas.`);
      return;
    }
    const delay = Math.min(1000 * 2 ** reconnectAttemptRef.current, 30000);
    reconnectAttemptRef.current += 1;
    reconnectTimerRef.current = setTimeout(() => connect(), delay);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const connect = useCallback(() => {
    if (socketRef.current?.connected) return;

    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }

    requestPushPermission();

    const token = localStorage.getItem('accessToken');

    socketRef.current = io(WS_URL, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false, // reconexão manual com backoff exponencial
    });

    // ── Conexão ──────────────────────────────────────────────────────────
    socketRef.current.on('connect', () => {
      reconnectAttemptRef.current = 0;
      setWsError(null);
      setWsConnected(true);
    });

    socketRef.current.on('disconnect', (reason) => {
      setWsConnected(false);
      if (reason !== 'io client disconnect') {
        scheduleReconnect();
      }
    });

    socketRef.current.on('connect_error', (error) => {
      setWsConnected(false);
      setWsError(`Erro de conexão: ${error.message}`);
      scheduleReconnect();
    });

    // ── Dispositivos ──────────────────────────────────────────────────────
    socketRef.current.on('device:status', (message: DeviceUpdateMessage) => {
      if (message.status) {
        updateDeviceStatus(message.deviceId, normalizeDeviceStatus(message.status));
      }
      // Telas que leem a sala pela API (RoomDetailPage) recarregam o estado
      // confirmado pelo aparelho, inclusive a temperatura.
      queryClientRef.current?.invalidateQueries({ queryKey: ['rooms'] });
    });

    socketRef.current.on('device:online', (message: { deviceId: string; online: boolean }) => {
      updateDeviceOnline(message.deviceId, message.online);
      queryClientRef.current?.invalidateQueries({ queryKey: ['rooms'] });

      if (!message.online) {
        const title = 'Dispositivo Offline';
        const name = useDeviceStore.getState().devices[message.deviceId]?.name;
        const body = `O dispositivo ${name || message.deviceId} está offline`;
        addNotification({
          id: `offline-${message.deviceId}-${Date.now()}`,
          userId: 'system',
          type: NotificationType.WARNING,
          title,
          message: body,
          read: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        sendPushNotification(title, body);
      }
    });

    // ── Energia em tempo real ─────────────────────────────────────────────
    // `power` = potência instantânea (W); `energy` = energia do intervalo (Wh).
    socketRef.current.on('energy:update', (message: EnergyUpdateMessage) => {
      updateRealtimeEnergy({
        power: message.power ?? 0,
        energy: message.energy ?? 0,
        timestamp: message.timestamp,
        deviceId: message.deviceId,
      });
      useTelemetryStore.getState().setEnergy(message.deviceId, {
        powerW: message.power ?? null,
        energyWh: message.energy ?? null,
        voltage: message.voltage ?? null,
        current: message.current ?? null,
        frequency: message.frequency ?? null,
        powerFactor: message.powerFactor ?? null,
        timestamp: message.timestamp,
      });
    });

    // ── Sensores (gás, presença) ──────────────────────────────────────────
    socketRef.current.on('sensor:update', (message: SensorUpdateMessage) => {
      useTelemetryStore.getState().setSensor(message.deviceId, {
        kind: message.kind,
        value: message.value,
        unit: message.unit,
        timestamp: message.timestamp,
      });
    });

    socketRef.current.on('sensor:alarm', (message: SensorAlarmMessage) => {
      const { alarm, state, deviceId } = message;
      const telemetry = useTelemetryStore.getState();
      if (state === 'cleared' || alarm.clearedAt) {
        telemetry.setAlarm(deviceId, null);
        return;
      }
      telemetry.setAlarm(deviceId, {
        id: alarm.id,
        kind: alarm.kind,
        level: alarm.level,
        value: alarm.value,
        threshold: alarm.threshold,
      });
      // A notificação do alarme vem do backend, salva, via `notification:new`.
    });

    // ── Notificações salvas no backend (alarmes, relatórios, etc.) ────────
    socketRef.current.on('notification:new', (notification: AppNotification) => {
      addNotification(notification);
      sendPushNotification(notification.title, notification.message);
    });

    socketRef.current.on('room:occupancy', (message: { roomId: string; occupied: boolean; timestamp: string }) => {
      useTelemetryStore.getState().setOccupancy(message.roomId, {
        occupied: message.occupied,
        timestamp: message.timestamp,
      });
    });

  }, [updateDeviceStatus, updateDeviceOnline, setWsConnected, addNotification, updateRealtimeEnergy, scheduleReconnect]);

  const disconnect = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    reconnectAttemptRef.current = MAX_RECONNECT_ATTEMPTS; // impede reconexão automática
    if (socketRef.current) {
      socketRef.current.disconnect();
      socketRef.current = null;
      setWsConnected(false);
    }
  }, [setWsConnected]);

  const emit = useCallback((event: string, data: unknown) => {
    if (socketRef.current?.connected) {
      socketRef.current.emit(event, data);
    }
  }, []);

  const subscribe = useCallback((event: string, callback: (data: unknown) => void) => {
    socketRef.current?.on(event, callback);
  }, []);

  const unsubscribe = useCallback((event: string, callback?: (data: unknown) => void) => {
    if (socketRef.current) {
      if (callback) {
        socketRef.current.off(event, callback);
      } else {
        socketRef.current.off(event);
      }
    }
  }, []);

  useEffect(() => {
    reconnectAttemptRef.current = 0;
    connect();
    return () => {
      disconnect();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    connect,
    disconnect,
    emit,
    subscribe,
    unsubscribe,
    isConnected: socketRef.current?.connected ?? false,
    wsError,
  };
};
