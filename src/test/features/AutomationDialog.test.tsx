import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DeviceChannel, DeviceType } from '@/types';

const post = vi.fn();
const put = vi.fn();
vi.mock('@services/api', () => ({
  default: {
    getDevices: async () => [
      { id: 'ac1', name: 'Ar Condicionado Teste', type: DeviceType.AC, channel: DeviceChannel.IR },
    ],
    getRooms: async () => [{ id: 'r1', name: 'Sala' }],
    post: (url: string, body: unknown) => post(url, body),
    put: (url: string, body: unknown) => put(url, body),
  },
}));

import AutomationDialog from '@/features/automations/AutomationDialog';

function renderDialog(onClose = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AutomationDialog open automation={null} onClose={onClose} />
    </QueryClientProvider>,
  );
  return onClose;
}

async function pick(label: string, option: string) {
  fireEvent.mouseDown(screen.getByLabelText(label));
  const listbox = await screen.findByRole('listbox');
  fireEvent.click(await within(listbox).findByText(option));
}

describe('AutomationDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    post.mockResolvedValue({ data: {} });
  });

  it('não salva sem nome nem dispositivo', async () => {
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText(/Informe o nome/)).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('cria um agendamento que liga o ar a 22 °C', async () => {
    const onClose = renderDialog();
    fireEvent.change(screen.getByLabelText(/Nome/), { target: { value: 'Ligar ar de manhã' } });
    await pick('Dispositivo', 'Ar Condicionado Teste');
    fireEvent.click(screen.getByLabelText('Definir temperatura'));
    fireEvent.change(screen.getByLabelText('Temperatura (°C)'), { target: { value: '22' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    const [url, body] = post.mock.calls[0];
    expect(url).toBe('/automations');
    expect(body).toMatchObject({ name: 'Ligar ar de manhã', triggerType: 'SCHEDULE', cron: '0 7 * * 1,2,3,4,5' });
    expect(JSON.parse(body.action)).toEqual({ deviceId: 'ac1', command: 'on', temperature: 22 });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('mostra o erro do backend', async () => {
    post.mockRejectedValue({ response: { data: { message: 'Dispositivo x não encontrado' } } });
    renderDialog();
    fireEvent.change(screen.getByLabelText(/Nome/), { target: { value: 'n' } });
    await pick('Dispositivo', 'Ar Condicionado Teste');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Dispositivo x não encontrado')).toBeInTheDocument();
  });
});
