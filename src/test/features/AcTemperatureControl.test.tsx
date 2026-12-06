import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import AcTemperatureControl from '@/features/buildings/AcTemperatureControl';
import { Device } from '@/types';

const ac = (metadata?: Record<string, unknown>) =>
  ({ id: 'd1', name: 'Ar', type: 'AC', metadata }) as unknown as Device;

describe('AcTemperatureControl', () => {
  it('parte da temperatura confirmada e aplica o alvo escolhido', () => {
    const onApply = vi.fn();
    render(<AcTemperatureControl device={ac({ temperature: 22 })} onApply={onApply} />);

    expect(screen.getByText('Confirmado pelo aparelho: 22 °C')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Aumentar temperatura'));
    fireEvent.click(screen.getByLabelText('Aumentar temperatura'));
    expect(screen.getByText('24 °C')).toBeInTheDocument();
    expect(onApply).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }));
    expect(onApply).toHaveBeenCalledWith(24);
  });

  it('respeita os limites 16–30 °C', () => {
    render(<AcTemperatureControl device={ac({ temperature: 16 })} onApply={vi.fn()} />);
    expect(screen.getByLabelText('Diminuir temperatura')).toBeDisabled();
  });

  it('sem confirmação, começa em 24 °C e avisa', () => {
    render(<AcTemperatureControl device={ac()} onApply={vi.fn()} />);
    expect(screen.getByText('24 °C')).toBeInTheDocument();
    expect(screen.getByText(/ainda não confirmou/)).toBeInTheDocument();
  });

  it('desabilitado (offline) não deixa aplicar', () => {
    render(<AcTemperatureControl device={ac({ temperature: 22 })} disabled onApply={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Aplicar' })).toBeDisabled();
  });
});
