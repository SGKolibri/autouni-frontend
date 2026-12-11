import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  InputLabel,
  ListItemText,
  MenuItem,
  Select,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import apiService from '@services/api';
import { Automation, DeviceType, TriggerType } from '@/types';
import {
  ALL_DAYS,
  AutomationFormState,
  DeviceCommand,
  SensorOp,
  emptyForm,
  fromAutomation,
  isCommandable,
  sensorKindOf,
  toPayload,
  validateForm,
} from './automationForm';

const DAY_LABELS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const OP_LABELS: Record<SensorOp, string> = {
  gt: 'maior que',
  gte: 'maior ou igual a',
  lt: 'menor que',
  lte: 'menor ou igual a',
};

interface AutomationDialogProps {
  open: boolean;
  /** Automação a editar; null cria uma nova. */
  automation: Automation | null;
  onClose: () => void;
}

const AutomationDialog = ({ open, automation, onClose }: AutomationDialogProps) => {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<AutomationFormState>(emptyForm);
  const [error, setError] = useState<string | null>(null);

  // Recarrega o formulário a cada abertura (nova ou outra automação).
  useEffect(() => {
    if (!open) return;
    setForm(automation ? fromAutomation(automation) : emptyForm());
    setError(null);
  }, [open, automation]);

  const { data: devices = [] } = useQuery({
    queryKey: ['automation-form', 'devices'],
    queryFn: () => apiService.getDevices(),
    enabled: open,
  });
  const { data: rooms = [] } = useQuery({
    queryKey: ['automation-form', 'rooms'],
    queryFn: () => apiService.getRooms(),
    enabled: open,
  });

  const targets = useMemo(() => devices.filter(isCommandable), [devices]);
  const sensors = useMemo(() => devices.filter((d) => sensorKindOf(d)), [devices]);
  const target = devices.find((d) => d.id === form.deviceId);

  const saveMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      automation
        ? apiService.put(`/automations/${automation.id}`, payload)
        : apiService.post('/automations', payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['automations'] });
      onClose();
    },
    onError: (err: any) => {
      const message = err?.response?.data?.message;
      setError(
        Array.isArray(message) ? message.join('; ') : message || 'Não foi possível salvar a automação.',
      );
    },
  });

  const set = <K extends keyof AutomationFormState>(key: K, value: AutomationFormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const handleSave = () => {
    const problem = validateForm(form, devices);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    saveMutation.mutate(toPayload(form, devices));
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>{automation ? 'Editar Automação' : 'Nova Automação'}</DialogTitle>
      <DialogContent>
        <Box sx={{ pt: 1 }}>
          <TextField
            label="Nome"
            fullWidth
            margin="normal"
            required
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
          />
          <TextField
            label="Descrição"
            fullWidth
            margin="normal"
            multiline
            rows={2}
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
          />

          {/* ── Gatilho ─────────────────────────────────────────────── */}
          <Typography variant="subtitle2" sx={{ mt: 3, mb: 1 }}>
            Gatilho
          </Typography>
          <FormControl fullWidth margin="normal">
            <InputLabel id="trigger-type-label">Tipo de Gatilho</InputLabel>
            <Select
              labelId="trigger-type-label"
              label="Tipo de Gatilho"
              value={form.triggerType}
              onChange={(e) => set('triggerType', e.target.value as TriggerType)}
            >
              <MenuItem value={TriggerType.SCHEDULE}>Agendamento</MenuItem>
              <MenuItem value={TriggerType.CONDITION}>Condição</MenuItem>
              <MenuItem value={TriggerType.MANUAL}>Manual (botão Executar)</MenuItem>
            </Select>
          </FormControl>

          {form.triggerType === TriggerType.SCHEDULE &&
            (form.rawCron ? (
              <Box>
                <TextField
                  label="Expressão cron"
                  fullWidth
                  margin="normal"
                  value={form.rawCron}
                  onChange={(e) => set('rawCron', e.target.value)}
                  helperText="Agendamento avançado, mantido como está."
                />
                <Button size="small" onClick={() => set('rawCron', null)}>
                  Usar horário e dias da semana
                </Button>
              </Box>
            ) : (
              <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 2 }}>
                <TextField
                  label="Horário"
                  type="time"
                  margin="normal"
                  sx={{ flex: 1 }}
                  value={form.time}
                  onChange={(e) => set('time', e.target.value)}
                  InputLabelProps={{ shrink: true }}
                  helperText="Horário de Brasília"
                />
                <FormControl margin="normal" sx={{ flex: 2 }}>
                  <InputLabel id="days-label">Dias da Semana</InputLabel>
                  <Select
                    labelId="days-label"
                    label="Dias da Semana"
                    multiple
                    value={form.days}
                    onChange={(e) => set('days', (e.target.value as number[]).slice().sort())}
                    renderValue={(sel) =>
                      sel.length === 7 ? 'Todos os dias' : sel.map((d) => DAY_LABELS[d].slice(0, 3)).join(', ')
                    }
                  >
                    {ALL_DAYS.map((d) => (
                      <MenuItem key={d} value={d}>
                        <Checkbox checked={form.days.includes(d)} size="small" />
                        <ListItemText primary={DAY_LABELS[d]} />
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              </Box>
            ))}

          {form.triggerType === TriggerType.CONDITION && (
            <Box>
              <FormControl fullWidth margin="normal">
                <InputLabel id="condition-kind-label">Condição</InputLabel>
                <Select
                  labelId="condition-kind-label"
                  label="Condição"
                  value={form.conditionKind}
                  onChange={(e) => set('conditionKind', e.target.value as AutomationFormState['conditionKind'])}
                >
                  <MenuItem value="occupancy">Ocupação de uma sala</MenuItem>
                  <MenuItem value="sensor">Leitura de um sensor</MenuItem>
                </Select>
              </FormControl>

              {form.conditionKind === 'occupancy' ? (
                <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 2 }}>
                  <FormControl margin="normal" sx={{ flex: 2 }}>
                    <InputLabel id="room-label">Sala</InputLabel>
                    <Select
                      labelId="room-label"
                      label="Sala"
                      value={form.roomId}
                      onChange={(e) => set('roomId', e.target.value)}
                    >
                      {rooms.map((r) => (
                        <MenuItem key={r.id} value={r.id}>
                          {r.name}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                  <FormControl margin="normal" sx={{ flex: 1 }}>
                    <InputLabel id="occupied-label">Estado</InputLabel>
                    <Select
                      labelId="occupied-label"
                      label="Estado"
                      value={form.occupied ? 'yes' : 'no'}
                      onChange={(e) => set('occupied', e.target.value === 'yes')}
                    >
                      <MenuItem value="no">Vazia</MenuItem>
                      <MenuItem value="yes">Ocupada</MenuItem>
                    </Select>
                  </FormControl>
                  <TextField
                    label="Há pelo menos (min)"
                    type="number"
                    margin="normal"
                    sx={{ flex: 1 }}
                    value={form.forMinutes}
                    onChange={(e) => set('forMinutes', Number(e.target.value))}
                    inputProps={{ min: 0 }}
                  />
                </Box>
              ) : (
                <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 2 }}>
                  <FormControl margin="normal" sx={{ flex: 2 }}>
                    <InputLabel id="sensor-label">Sensor</InputLabel>
                    <Select
                      labelId="sensor-label"
                      label="Sensor"
                      value={form.sensorDeviceId}
                      onChange={(e) => set('sensorDeviceId', e.target.value)}
                    >
                      {sensors.length === 0 && (
                        <MenuItem disabled value="">
                          Nenhum sensor cadastrado
                        </MenuItem>
                      )}
                      {sensors.map((d) => (
                        <MenuItem key={d.id} value={d.id}>
                          {d.name}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                  <FormControl margin="normal" sx={{ flex: 1 }}>
                    <InputLabel id="op-label">Operador</InputLabel>
                    <Select
                      labelId="op-label"
                      label="Operador"
                      value={form.sensorOp}
                      onChange={(e) => set('sensorOp', e.target.value as SensorOp)}
                    >
                      {(Object.keys(OP_LABELS) as SensorOp[]).map((op) => (
                        <MenuItem key={op} value={op}>
                          {OP_LABELS[op]}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                  <TextField
                    label="Valor"
                    type="number"
                    margin="normal"
                    sx={{ flex: 1 }}
                    value={form.sensorValue}
                    onChange={(e) => set('sensorValue', e.target.value)}
                  />
                </Box>
              )}
            </Box>
          )}

          {/* ── Ação ────────────────────────────────────────────────── */}
          <Typography variant="subtitle2" sx={{ mt: 3, mb: 1 }}>
            Ação
          </Typography>
          {form.legacyAction && !form.deviceId && (
            <Alert severity="info" sx={{ mb: 1 }}>
              Esta automação usa uma ação antiga por tópico MQTT. Ela é mantida se você não escolher
              um dispositivo.
            </Alert>
          )}
          <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 2 }}>
            <FormControl margin="normal" sx={{ flex: 2 }}>
              <InputLabel id="device-label">Dispositivo</InputLabel>
              <Select
                labelId="device-label"
                label="Dispositivo"
                value={form.deviceId}
                onChange={(e) => set('deviceId', e.target.value)}
              >
                {targets.length === 0 && (
                  <MenuItem disabled value="">
                    Nenhum dispositivo controlável
                  </MenuItem>
                )}
                {targets.map((d) => (
                  <MenuItem key={d.id} value={d.id}>
                    {d.name}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <FormControl margin="normal" sx={{ flex: 1 }}>
              <InputLabel id="command-label">Comando</InputLabel>
              <Select
                labelId="command-label"
                label="Comando"
                value={form.command}
                onChange={(e) => set('command', e.target.value as DeviceCommand)}
              >
                <MenuItem value="on">Ligar</MenuItem>
                <MenuItem value="off">Desligar</MenuItem>
                <MenuItem value="toggle">Alternar</MenuItem>
              </Select>
            </FormControl>
          </Box>

          {target?.type === DeviceType.AC && form.command === 'on' && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={form.temperature !== null}
                    onChange={(e) => set('temperature', e.target.checked ? 24 : null)}
                  />
                }
                label="Definir temperatura"
              />
              {form.temperature !== null && (
                <TextField
                  label="Temperatura (°C)"
                  type="number"
                  size="small"
                  value={form.temperature}
                  onChange={(e) =>
                    set('temperature', Math.min(30, Math.max(16, Number(e.target.value) || 16)))
                  }
                  inputProps={{ min: 16, max: 30 }}
                />
              )}
            </Box>
          )}

          <FormControlLabel
            sx={{ mt: 2, ml: 0 }}
            labelPlacement="start"
            control={<Switch checked={form.enabled} onChange={(e) => set('enabled', e.target.checked)} />}
            label="Automação Ativa"
          />

          {error && (
            <Alert severity="error" sx={{ mt: 2 }}>
              {error}
            </Alert>
          )}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="contained" onClick={handleSave} disabled={saveMutation.isPending}>
          {saveMutation.isPending ? 'Salvando…' : 'Salvar'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default AutomationDialog;
