import { useEffect, useState } from "react";
import { Box, Button, IconButton, Typography } from "@mui/material";
import { Add, Remove } from "@mui/icons-material";
import { Device } from "@/types";

const AC_MIN_TEMP = 16;
const AC_MAX_TEMP = 30;
const AC_DEFAULT_TEMP = 24;

/** Temperatura que o aparelho confirmou no último `/status` (metadata.temperature). */
function confirmedTemperature(device: Device): number | undefined {
  const value = device.metadata?.temperature;
  return typeof value === "number" ? value : undefined;
}

interface AcTemperatureControlProps {
  device: Device;
  disabled?: boolean;
  onApply: (temperature: number) => void;
}

/**
 * Ajuste de temperatura de um ar-condicionado. O −/+ só muda o alvo na tela;
 * "Aplicar" manda um único comando (liga o ar com a temperatura escolhida),
 * para não disparar um sinal IR a cada clique.
 */
const AcTemperatureControl = ({ device, disabled, onApply }: AcTemperatureControlProps) => {
  const confirmed = confirmedTemperature(device);
  const [target, setTarget] = useState<number>(confirmed ?? AC_DEFAULT_TEMP);

  // Quando o aparelho confirma outra temperatura, o alvo acompanha.
  useEffect(() => {
    if (confirmed !== undefined) setTarget(confirmed);
  }, [confirmed]);

  const change = (delta: number) =>
    setTarget((t) => Math.min(AC_MAX_TEMP, Math.max(AC_MIN_TEMP, t + delta)));

  return (
    <Box
      sx={{ mt: 2, p: 1.5, border: 1, borderColor: "divider", borderRadius: 1 }}
      data-testid="ac-temperature-control"
    >
      <Typography variant="body2" fontWeight={600} gutterBottom>
        Temperatura
      </Typography>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        <IconButton
          size="small"
          aria-label="Diminuir temperatura"
          onClick={() => change(-1)}
          disabled={disabled || target <= AC_MIN_TEMP}
        >
          <Remove />
        </IconButton>
        <Typography variant="h6" sx={{ minWidth: 64, textAlign: "center" }} aria-live="polite">
          {target} °C
        </Typography>
        <IconButton
          size="small"
          aria-label="Aumentar temperatura"
          onClick={() => change(1)}
          disabled={disabled || target >= AC_MAX_TEMP}
        >
          <Add />
        </IconButton>
        <Button
          size="small"
          variant="contained"
          sx={{ ml: "auto" }}
          disabled={disabled}
          onClick={() => onApply(target)}
        >
          Aplicar
        </Button>
      </Box>
      <Typography variant="caption" color="text.secondary">
        {confirmed !== undefined
          ? `Confirmado pelo aparelho: ${confirmed} °C`
          : "O aparelho ainda não confirmou uma temperatura"}
      </Typography>
    </Box>
  );
};

export default AcTemperatureControl;
