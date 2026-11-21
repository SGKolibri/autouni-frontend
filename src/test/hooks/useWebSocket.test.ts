import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useDeviceStore } from '@store/deviceStore';
import { useUIStore } from '@store/uiStore';
import { useTelemetryStore } from '@store/telemetryStore';
import { NotificationType, DeviceStatus } from '@/types';

// ── Mock socket.io-client ─────────────────────────────────────────────────────
const eventHandlers: Record<string, ((...args: unknown[]) => void)[]> = {};

const mockSocket = {
  connected: false,
  on: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
    eventHandlers[event] = [...(eventHandlers[event] ?? []), cb];
  }),
  off: vi.fn(),
  emit: vi.fn(),
  disconnect: vi.fn(() => { mockSocket.connected = false; }),
};

vi.mock('socket.io-client', () => ({
  io: vi.fn(() => {
    mockSocket.connected = true;
    // Fire 'connect' on next tick to simulate async connect
    setTimeout(() => eventHandlers['connect']?.forEach((h) => h()), 0);
    return mockSocket;
  }),
}));

// Helper to fire a socket event
function fireEvent(event: string, payload?: unknown) {
  eventHandlers[event]?.forEach((h) => h(payload));
}

describe('useWebSocket', () => {
  beforeEach(() => {
    Object.keys(eventHandlers).forEach((k) => delete eventHandlers[k]);
    mockSocket.connected = false;
    vi.clearAllMocks();
    useDeviceStore.setState({ devices: {}, wsConnected: false });
    useUIStore.setState({ notifications: [], unreadCount: 0 });
    useTelemetryStore.setState({ energy: {}, sensors: {}, alarms: {}, occupancy: {} });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('marks wsConnected when connect event fires', async () => {
    const { useWebSocket } = await import('@hooks/useWebSocket');
    renderHook(() => useWebSocket());
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    expect(useDeviceStore.getState().wsConnected).toBe(true);
  });

  it('adds WARNING notification when device goes offline', async () => {
    const { useWebSocket } = await import('@hooks/useWebSocket');
    renderHook(() => useWebSocket());
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });

    act(() => {
      fireEvent('device:online', { deviceId: 'dev-1', online: false });
    });

    const notifications = useUIStore.getState().notifications;
    expect(notifications.length).toBeGreaterThan(0);
    expect(notifications[0].type).toBe(NotificationType.WARNING);
  });

  it('updates device status on device:status event', async () => {
    const { useDeviceStore: ds } = await import('@store/deviceStore');
    const { DeviceType } = await import('@/types');
    ds.getState().addDevice({
      id: 'dev-1',
      name: 'Light',
      type: DeviceType.LIGHT,
      status: DeviceStatus.OFF,
      roomId: 'room-1',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const { useWebSocket } = await import('@hooks/useWebSocket');
    renderHook(() => useWebSocket());
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });

    act(() => {
      fireEvent('device:status', { deviceId: 'dev-1', status: DeviceStatus.ON });
    });

    expect(ds.getState().devices['dev-1'].status).toBe(DeviceStatus.ON);
  });

  it('updates realtime energy on energy:update event', async () => {
    const { useWebSocket } = await import('@hooks/useWebSocket');
    renderHook(() => useWebSocket());
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });

    const reading = { power: 1200, energy: 1.2, timestamp: new Date().toISOString() };
    act(() => { fireEvent('energy:update', reading); });

    expect(useUIStore.getState().realtimeEnergy?.power).toBe(1200);
  });

  it('stores voltage/current from energy:update per device', async () => {
    const { useWebSocket } = await import('@hooks/useWebSocket');
    renderHook(() => useWebSocket());
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });

    act(() => {
      fireEvent('energy:update', {
        deviceId: 'd1', power: 150, energy: 0.4, voltage: 220.5, current: 0.68,
        timestamp: new Date().toISOString(),
      });
    });
    const e = useTelemetryStore.getState().energy['d1'];
    expect(e.voltage).toBe(220.5);
    expect(e.current).toBe(0.68);
    expect(e.powerW).toBe(150);
  });

  it('opens and clears a gas alarm without creating a local notification', async () => {
    const { useWebSocket } = await import('@hooks/useWebSocket');
    renderHook(() => useWebSocket());
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });

    const alarm = { id: 'a1', deviceId: 'g1', kind: 'GAS_MQ2', level: 'CRITICAL', value: 1900, peakValue: 1900, threshold: 1800, startedAt: '' };
    act(() => { fireEvent('sensor:alarm', { state: 'opened', alarm, deviceId: 'g1' }); });
    expect(useTelemetryStore.getState().alarms['g1']?.level).toBe('CRITICAL');
    // A notificação do alarme é do backend (notification:new), não do navegador.
    expect(useUIStore.getState().notifications).toHaveLength(0);

    act(() => { fireEvent('sensor:alarm', { state: 'cleared', alarm: { ...alarm, clearedAt: 'x' }, deviceId: 'g1' }); });
    expect(useTelemetryStore.getState().alarms['g1']).toBeUndefined();
  });

  it('adds backend notifications once, even if delivered twice', async () => {
    const { useWebSocket } = await import('@hooks/useWebSocket');
    renderHook(() => useWebSocket());
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });

    const notification = { id: 'n1', userId: 'u1', type: NotificationType.ERROR, title: 'Alarme', message: 'm', read: false, createdAt: new Date().toISOString() };
    act(() => {
      fireEvent('notification:new', notification);
      fireEvent('notification:new', notification);
    });
    expect(useUIStore.getState().notifications.map((n) => n.id)).toEqual(['n1']);
    expect(useUIStore.getState().unreadCount).toBe(1);
  });

  it('tracks room occupancy and sensor readings', async () => {
    const { useWebSocket } = await import('@hooks/useWebSocket');
    renderHook(() => useWebSocket());
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });

    const ts = new Date().toISOString();
    act(() => {
      fireEvent('room:occupancy', { roomId: 'r1', occupied: true, timestamp: ts });
      fireEvent('sensor:update', { deviceId: 'g1', roomId: 'r1', kind: 'GAS_MQ135', value: 640, unit: 'adc', timestamp: ts });
    });
    expect(useTelemetryStore.getState().occupancy['r1']?.occupied).toBe(true);
    expect(useTelemetryStore.getState().sensors['g1']?.value).toBe(640);
  });

  it('does not listen to events the backend never emits', async () => {
    const { useWebSocket } = await import('@hooks/useWebSocket');
    renderHook(() => useWebSocket());
    expect(Object.keys(eventHandlers)).not.toEqual(expect.arrayContaining(['device:update']));
    for (const dead of ['device:update', 'energy:alert', 'notification']) {
      expect(eventHandlers[dead]).toBeUndefined();
    }
  });
});
