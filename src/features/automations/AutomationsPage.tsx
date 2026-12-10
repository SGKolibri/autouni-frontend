import { useState } from 'react';
import {
  Box,
  Typography,
  Paper,
  Button,
  Card,
  CardContent,
  CardActions,
  Chip,
  Switch,
  IconButton,
  Divider,
} from '@mui/material';
import {
  Add,
  Edit,
  Delete,
  Schedule,
  PlayArrow,
  AccessTime,
  Thermostat,
} from '@mui/icons-material';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import apiService from '@services/api';
import { Automation, AutomationStats, TriggerType } from '@/types';
import { AutomationTypePieChart, TopAutomationsChart, AutomationExecutionsChart } from '@components/charts/AutomationCharts';
import AutomationDialog from './AutomationDialog';
import { describeTrigger } from './automationForm';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';

const AutomationsPage = () => {
  const queryClient = useQueryClient();
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [selectedAutomation, setSelectedAutomation] = useState<Automation | null>(null);

  const { data: automations, isLoading } = useQuery({
    queryKey: ['automations'],
    queryFn: async () => {
      const response = await apiService.get<Automation[]>('/automations');
      return response.data;
    },
  });

  const { data: automationStats } = useQuery({
    queryKey: ['automations', 'stats'],
    queryFn: async () => {
      const response = await apiService.get<AutomationStats>('/automations/stats');
      return response.data;
    },
  });

  const toggleAutomationMutation = useMutation({
    mutationFn: async ({ id, enabled }: { id: string; enabled: boolean }) => {
      const response = await apiService.patch(`/automations/${id}/toggle`, { enabled });
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['automations'] });
    },
  });

  const deleteAutomationMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiService.delete(`/automations/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['automations'] });
    },
  });

  const runAutomationMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await apiService.post(`/automations/${id}/execute`);
      return response.data;
    },
  });

  const handleToggle = (automation: Automation) => {
    toggleAutomationMutation.mutate({
      id: automation.id,
      enabled: !automation.enabled,
    });
  };

  const handleDelete = (id: string) => {
    if (confirm('Tem certeza que deseja excluir esta automação?')) {
      deleteAutomationMutation.mutate(id);
    }
  };

  const handleRun = (id: string) => {
    runAutomationMutation.mutate(id);
  };

  const getTriggerLabel = (automation: Automation) => describeTrigger(automation);

  const getTriggerIcon = (type: TriggerType) => {
    const icons = {
      [TriggerType.SCHEDULE]: <Schedule />,
      [TriggerType.CONDITION]: <Thermostat />,
      [TriggerType.MANUAL]: <PlayArrow />,
    };
    return icons[type];
  };

  return (
    <Box>
      {/* Header */}
      <Box sx={{ 
        display: 'flex',
        flexDirection: { xs: 'column', sm: 'row' },
        justifyContent: 'space-between', 
        alignItems: { xs: 'flex-start', sm: 'center' },
        gap: 2,
        mb: 3 
      }}>
        <Box>
          <Typography variant="h4" fontWeight={600} gutterBottom>
            Automações
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {automations?.length || 0} automações cadastradas
          </Typography>
        </Box>
        <Button
          variant="contained"
          startIcon={<Add />}
          onClick={() => setCreateDialogOpen(true)}
          sx={{ width: { xs: '100%', sm: 'auto' } }}
        >
          Nova Automação
        </Button>
      </Box>

      {/* Analytics Section */}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', md: 'repeat(2, 1fr)' },
          gap: { xs: 2, md: 3 },
          mb: 3,
        }}
      >
        <Paper sx={{ p: 3, borderRadius: 3, border: '1px solid #E5E7EB' }}>
          <Typography variant="h6" fontWeight={700} sx={{ mb: 0.5 }}>
            Tipos de Automação
          </Typography>
          <Typography variant="body2" color="text.secondary" fontWeight={500} sx={{ mb: 2 }}>
            Distribuição por tipo de gatilho
          </Typography>
          <AutomationTypePieChart byType={automationStats?.byType} total={automationStats?.total} height={240} />
        </Paper>
        <Paper sx={{ p: 3, borderRadius: 3, border: '1px solid #E5E7EB' }}>
          <Typography variant="h6" fontWeight={700} sx={{ mb: 0.5 }}>
            Resumo
          </Typography>
          <Typography variant="body2" color="text.secondary" fontWeight={500} sx={{ mb: 2 }}>
            Indicadores de automação
          </Typography>
          <AutomationExecutionsChart stats={automationStats} />
        </Paper>
      </Box>

      <Paper sx={{ p: 3, borderRadius: 3, border: '1px solid #E5E7EB', mb: 3 }}>
        <Typography variant="h6" fontWeight={700} sx={{ mb: 0.5 }}>
          Automações
        </Typography>
        <Typography variant="body2" color="text.secondary" fontWeight={500} sx={{ mb: 2 }}>
          Habilitadas vs desabilitadas (top 10)
        </Typography>
        <TopAutomationsChart automations={automations} height={280} />
      </Paper>

      {/* Automations */}
      {isLoading ? (
        <Typography>Carregando...</Typography>
      ) : automations && automations.length === 0 ? (
        <Paper sx={{ p: 8, textAlign: 'center' }}>
          <Schedule sx={{ fontSize: 64, color: 'text.secondary', mb: 2 }} />
          <Typography variant="h6" gutterBottom>
            Nenhuma automação configurada
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
            Crie automações para controlar dispositivos automaticamente
          </Typography>
          <Button
            variant="contained"
            startIcon={<Add />}
            onClick={() => setCreateDialogOpen(true)}
          >
            Criar Primeira Automação
          </Button>
        </Paper>
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: { xs: 2, md: 3 } }}>
          {automations?.map((automation) => (
            <Card key={automation.id}>
                <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
                  {/* Header */}
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 2 }}>
                    <Box sx={{ flexGrow: 1 }}>
                      <Typography variant="h6" fontWeight={600} gutterBottom>
                        {automation.name}
                      </Typography>
                      {automation.description && (
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                          {automation.description}
                        </Typography>
                      )}
                    </Box>
                    <Switch
                      checked={automation.enabled}
                      onChange={() => handleToggle(automation)}
                      color="success"
                    />
                  </Box>

                  <Divider sx={{ my: 2 }} />

                  {/* Trigger Info */}
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
                    {getTriggerIcon(automation.triggerType)}
                    <Typography variant="body2">
                      {getTriggerLabel(automation)}
                    </Typography>
                  </Box>

                  {/* Actions */}
                  <Box sx={{ mb: 2 }}>
                    <Typography variant="caption" color="text.secondary" gutterBottom>
                      Ação:
                    </Typography>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 1 }}>
                      <Chip
                        label={automation.action ? 'Configurada' : 'Não configurada'}
                        size="small"
                        variant="outlined"
                      />
                    </Box>
                  </Box>

                  {/* Last Run */}
                  {automation.lastRunAt && (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <AccessTime sx={{ fontSize: 16, color: 'text.secondary' }} />
                      <Typography variant="caption" color="text.secondary">
                        Última execução: {format(new Date(automation.lastRunAt), 'dd/MM/yyyy HH:mm', { locale: ptBR })}
                      </Typography>
                    </Box>
                  )}
                </CardContent>

                <CardActions sx={{ 
                  px: { xs: 2, sm: 2 }, 
                  pb: 2,
                  flexWrap: 'wrap',
                  gap: { xs: 1, sm: 0 }
                }}>
                  <Button
                    size="small"
                    startIcon={<PlayArrow />}
                    onClick={() => handleRun(automation.id)}
                    disabled={runAutomationMutation.isPending}
                    sx={{ fontSize: { xs: '0.75rem', sm: '0.875rem' } }}
                  >
                    Executar
                  </Button>
                  <Button
                    size="small"
                    startIcon={<Edit />}
                    onClick={() => setSelectedAutomation(automation)}
                    sx={{ fontSize: { xs: '0.75rem', sm: '0.875rem' } }}
                  >
                    Editar
                  </Button>
                  <IconButton
                    size="small"
                    color="error"
                    onClick={() => handleDelete(automation.id)}
                  >
                    <Delete fontSize="small" />
                  </IconButton>
                </CardActions>
              </Card>
          ))}
        </Box>
      )}

      <AutomationDialog
        open={createDialogOpen || !!selectedAutomation}
        automation={selectedAutomation}
        onClose={() => {
          setCreateDialogOpen(false);
          setSelectedAutomation(null);
        }}
      />
    </Box>
  );
};

export default AutomationsPage;