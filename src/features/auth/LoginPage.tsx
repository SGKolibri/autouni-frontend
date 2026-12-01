import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Box,
  Card,
  CardContent,
  TextField,
  Button,
  Typography,
  Alert,
  InputAdornment,
  IconButton,
  CircularProgress,
  MenuItem,
} from '@mui/material';
import { Visibility, VisibilityOff, BoltOutlined } from '@mui/icons-material';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAuthStore } from '@store/authStore';
import apiService from '../../services/api';
import type { LoginCredentials, LoginOrganizationOption } from '@/types';

const loginSchema = z.object({
  email: z.string().email('E-mail inválido'),
  password: z.string().min(6, 'Senha deve ter no mínimo 6 caracteres'),
});

type LoginFormData = z.infer<typeof loginSchema>;

const LoginPage = () => {
  const navigate = useNavigate();
  const login = useAuthStore((state) => state.login);
  
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Preenchido quando o mesmo e-mail e senha valem em mais de uma organização:
  // o backend responde 400 com a lista e o usuário escolhe em qual entrar.
  const [organizations, setOrganizations] = useState<LoginOrganizationOption[] | null>(null);
  const [organization, setOrganization] = useState('');

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (formData: LoginFormData) => {
    setLoading(true);
    setError(null);

    if (organizations && !organization) {
      setError('Escolha a organização para entrar.');
      setLoading(false);
      return;
    }

    try {
      const credentials: LoginCredentials = {
        email: formData.email!,
        password: formData.password!,
        ...(organizations && organization ? { organization } : {}),
      };
      const response = await apiService.login(credentials);
      const { user, accessToken, refreshToken } = response;

      login(user, { accessToken, refreshToken });
      navigate('/');
    } catch (err: any) {
      const options = err.response?.data?.organizations;
      if (err.response?.status === 400 && Array.isArray(options) && options.length > 1) {
        setOrganizations(options);
        setOrganization('');
        return;
      }
      setError(err.response?.data?.message || 'Erro ao fazer login. Verifique suas credenciais.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
        p: 2,
      }}
    >
      <Card sx={{ maxWidth: 450, width: '100%' }}>
        <CardContent sx={{ p: 4 }}>
          {/* Logo/Title */}
          <Box sx={{ textAlign: 'center', mb: 4 }}>
            <Box
              sx={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 80,
                height: 80,
                borderRadius: '50%',
                backgroundColor: 'primary.main',
                mb: 2,
              }}
            >
              <BoltOutlined sx={{ fontSize: 48, color: 'white' }} />
            </Box>
            <Typography variant="h4" fontWeight={700} gutterBottom>
              AutoUni
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Sistema de Gerenciamento Inteligente
            </Typography>
          </Box>

          {/* Error Alert */}
          {error && (
            <Alert severity="error" sx={{ mb: 3 }}>
              {error}
            </Alert>
          )}

          {organizations && !error && (
            <Alert severity="info" sx={{ mb: 3 }}>
              Este e-mail tem acesso a mais de uma organização. Escolha em qual entrar.
            </Alert>
          )}

          {/* Login Form */}
          <form onSubmit={handleSubmit(onSubmit)}>
            <TextField
              {...register('email', {
                // Outro e-mail pode ter outras organizações (ou nenhuma ambiguidade).
                onChange: () => setOrganizations(null),
              })}
              label="E-mail"
              type="email"
              fullWidth
              margin="normal"
              error={!!errors.email}
              helperText={errors.email?.message}
              autoComplete="email"
              autoFocus
            />

            <TextField
              {...register('password')}
              label="Senha"
              type={showPassword ? 'text' : 'password'}
              fullWidth
              margin="normal"
              error={!!errors.password}
              helperText={errors.password?.message}
              autoComplete="current-password"
              InputProps={{
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton
                      onClick={() => setShowPassword(!showPassword)}
                      edge="end"
                    >
                      {showPassword ? <VisibilityOff /> : <Visibility />}
                    </IconButton>
                  </InputAdornment>
                ),
              }}
            />

            {organizations && (
              <TextField
                select
                label="Organização"
                value={organization}
                onChange={(e) => {
                  setOrganization(e.target.value);
                  setError(null);
                }}
                fullWidth
                margin="normal"
                inputProps={{ 'data-testid': 'organization-select' }}
              >
                {organizations.map((org) => (
                  <MenuItem key={org.slug} value={org.slug}>
                    {org.name}
                  </MenuItem>
                ))}
              </TextField>
            )}

            <Button
              type="submit"
              variant="contained"
              fullWidth
              size="large"
              disabled={loading}
              sx={{ mt: 3, mb: 2, height: 48 }}
            >
              {loading ? <CircularProgress size={24} /> : 'Entrar'}
            </Button>

            <Box sx={{ textAlign: 'center', mt: 2 }}>
              <Button
                variant="text"
                size="small"
                onClick={() => navigate('/forgot-password')}
              >
                Esqueceu a senha?
              </Button>
            </Box>
          </form>

          {/* Demo Credentials: só em desenvolvimento (na nuvem o seed não cria essas contas) */}
          {import.meta.env.DEV && (
            <Box
              sx={{
                mt: 3,
                p: 2,
                backgroundColor: '#F5F5F5',
                borderRadius: 1,
              }}
            >
              <Typography variant="caption" display="block" gutterBottom fontWeight={600}>
                Credenciais de Demonstração:
              </Typography>
              <Typography variant="caption" display="block">
                E-mail: admin@autouni.edu.br
              </Typography>
              <Typography variant="caption" display="block">
                Senha: Admin@123
              </Typography>
            </Box>
          )}
        </CardContent>
      </Card>
    </Box>
  );
};

export default LoginPage;