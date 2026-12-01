import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const login = vi.fn();
vi.mock('@services/api', () => ({
  default: { login: (c: unknown) => login(c) },
}));
const navigate = vi.fn();
vi.mock('react-router-dom', async (orig) => ({
  ...(await orig<typeof import('react-router-dom')>()),
  useNavigate: () => navigate,
}));

import LoginPage from '@/features/auth/LoginPage';

const ok = {
  user: { id: 'u1', email: 'a@b.com', name: 'A', role: 'ADMIN' },
  accessToken: 'at',
  refreshToken: 'rt',
};
const ambiguous = {
  response: {
    status: 400,
    data: {
      message: 'Informe a organização para entrar',
      organizations: [
        { slug: 'default', name: 'Organização padrão' },
        { slug: 'casa-teste', name: 'Casa de Teste IR' },
      ],
    },
  },
};

function fill(email = 'a@b.com', password = 'segredo1') {
  fireEvent.input(screen.getByLabelText(/e-mail/i), { target: { value: email } });
  fireEvent.input(screen.getByLabelText(/senha/i), { target: { value: password } });
}

const submit = () => fireEvent.click(screen.getByRole('button', { name: /entrar/i }));

describe('LoginPage', () => {
  beforeEach(() => {
    login.mockReset();
    navigate.mockReset();
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );
  });

  it('login comum não pede organização', async () => {
    login.mockResolvedValueOnce(ok);
    fill();
    submit();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/'));
    expect(login).toHaveBeenCalledWith({ email: 'a@b.com', password: 'segredo1' });
    expect(screen.queryByTestId('organization-select')).toBeNull();
  });

  it('e-mail em duas organizações: mostra a escolha e reenvia com o slug', async () => {
    login.mockRejectedValueOnce(ambiguous).mockResolvedValueOnce(ok);
    fill();
    submit();

    expect(await screen.findByText(/mais de uma organização/i)).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();

    // Sem escolher, não envia.
    submit();
    expect(await screen.findByText('Escolha a organização para entrar.')).toBeTruthy();
    expect(login).toHaveBeenCalledTimes(1);

    fireEvent.mouseDown(screen.getByRole('combobox'));
    fireEvent.click(within(screen.getByRole('listbox')).getByText('Casa de Teste IR'));
    submit();

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/'));
    expect(login).toHaveBeenLastCalledWith({
      email: 'a@b.com',
      password: 'segredo1',
      organization: 'casa-teste',
    });
  });

  it('trocar o e-mail descarta a lista de organizações', async () => {
    login.mockRejectedValueOnce(ambiguous);
    fill();
    submit();
    expect(await screen.findByText(/mais de uma organização/i)).toBeTruthy();

    fireEvent.input(screen.getByLabelText(/e-mail/i), { target: { value: 'outra@b.com' } });
    await waitFor(() => expect(screen.queryByRole('combobox')).toBeNull());
  });
});
