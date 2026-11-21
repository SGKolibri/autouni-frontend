import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAuthStore } from '@store/authStore';
import { UserRole } from '@/types';

const getAlarmSettings = vi.fn();
const updateAlarmSettings = vi.fn();
vi.mock('@services/api', () => ({
  default: {
    getAlarmSettings: () => getAlarmSettings(),
    updateAlarmSettings: (d: unknown) => updateAlarmSettings(d),
  },
}));

import AlarmReminderSettings from '@/features/settings/AlarmReminderSettings';

function renderWithRole(role: UserRole) {
  useAuthStore.setState({ user: { id: 'u1', role } as never });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AlarmReminderSettings />
    </QueryClientProvider>,
  );
}

describe('AlarmReminderSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getAlarmSettings.mockResolvedValue({ reminderMinutes: 5 });
    updateAlarmSettings.mockImplementation(async (d: { reminderMinutes: number }) => d);
  });

  it('carrega o intervalo e salva o novo valor', async () => {
    renderWithRole(UserRole.ADMIN);
    const input = await screen.findByDisplayValue('5');

    fireEvent.change(input, { target: { value: '15' } });
    fireEvent.click(screen.getByRole('button', { name: /salvar/i }));

    await waitFor(() => expect(updateAlarmSettings).toHaveBeenCalledWith({ reminderMinutes: 15 }));
    expect(await screen.findByText('Intervalo salvo.')).toBeTruthy();
  });

  it('bloqueia valores fora do intervalo', async () => {
    renderWithRole(UserRole.ADMIN);
    const input = await screen.findByDisplayValue('5');

    fireEvent.change(input, { target: { value: '-1' } });
    expect(screen.getByRole('button', { name: /salvar/i })).toHaveProperty('disabled', true);
  });

  it('é somente leitura para quem não gerencia', async () => {
    renderWithRole(UserRole.TECHNICIAN);
    const input = await screen.findByDisplayValue('5');

    expect(input).toHaveProperty('disabled', true);
    expect(screen.queryByRole('button', { name: /salvar/i })).toBeNull();
  });
});
