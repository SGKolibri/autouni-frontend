import { useEffect, useState } from 'react';
import { Alert, Box, Button, InputAdornment, TextField, Typography } from '@mui/material';
import { Save } from '@mui/icons-material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import apiService from '@services/api';
import { useAuthStore } from '@store/authStore';
import { UserRole } from '@/types';

const MAX_MINUTES = 1440;
// Mesmos perfis que o backend aceita no PUT /sensors/alarm-settings.
const MANAGERS = [UserRole.ADMIN, UserRole.COORDINATOR];

const AlarmReminderSettings = () => {
  const queryClient = useQueryClient();
  const role = useAuthStore((state) => state.user?.role);
  const canEdit = !!role && MANAGERS.includes(role);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['alarm-settings'],
    queryFn: () => apiService.getAlarmSettings(),
  });

  const [value, setValue] = useState('');
  useEffect(() => {
    if (data) setValue(String(data.reminderMinutes));
  }, [data]);

  const mutation = useMutation({
    mutationFn: (reminderMinutes: number) => apiService.updateAlarmSettings({ reminderMinutes }),
    onSuccess: (saved) => queryClient.setQueryData(['alarm-settings'], saved),
  });

  const minutes = Number(value);
  const valid = value.trim() !== '' && Number.isInteger(minutes) && minutes >= 0 && minutes <= MAX_MINUTES;
  const changed = data !== undefined && minutes !== data.reminderMinutes;

  return (
    <Box>
      <Typography variant="subtitle1" fontWeight={600}>
        Lembrete de alarme
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Enquanto um alarme de sensor estiver ativo e ninguém o tiver reconhecido, a equipe recebe
        um novo aviso a cada intervalo. Vale para toda a organização. Use 0 para desativar.
      </Typography>

      {isError && (
        <Alert severity="error" sx={{ mb: 2 }}>
          Não foi possível carregar a configuração de alarmes.
        </Alert>
      )}

      <Box sx={{ display: 'flex', gap: 2, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <TextField
          label="Intervalo do lembrete"
          type="number"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          disabled={isLoading || isError || !canEdit}
          error={value !== '' && !valid}
          helperText={
            !canEdit
              ? 'Somente administradores e coordenadores podem alterar.'
              : value !== '' && !valid
                ? `Informe um número inteiro entre 0 e ${MAX_MINUTES}.`
                : minutes === 0 && valid
                  ? 'Lembretes desativados.'
                  : ' '
          }
          slotProps={{
            input: { endAdornment: <InputAdornment position="end">min</InputAdornment> },
            htmlInput: { min: 0, max: MAX_MINUTES, step: 1 },
          }}
          sx={{ width: 240 }}
        />
        {canEdit && (
          <Button
            variant="contained"
            startIcon={<Save />}
            onClick={() => mutation.mutate(minutes)}
            disabled={!valid || !changed || mutation.isPending}
            sx={{ mt: 1 }}
          >
            Salvar
          </Button>
        )}
      </Box>

      {mutation.isSuccess && !changed && (
        <Alert severity="success" sx={{ mt: 1 }}>
          Intervalo salvo.
        </Alert>
      )}
      {mutation.isError && (
        <Alert severity="error" sx={{ mt: 1 }}>
          Não foi possível salvar o intervalo.
        </Alert>
      )}
    </Box>
  );
};

export default AlarmReminderSettings;
