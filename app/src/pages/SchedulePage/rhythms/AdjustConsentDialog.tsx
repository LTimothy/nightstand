import { useCallback, useId } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import type { TemperatureFormat } from '@lib/temperatureConversions';
import { weight } from '@design/tokens';
import { INACTIVE } from '@design/sheetStyles';
import { CONSENT_CLOSE, CONSENT_INTRO, consentLines, consentTitle, NOT_NOW, TURN_ON } from './suggestionsCopy';

type Props = {
  side: 'left' | 'right';
  format: TemperatureFormat;
  busy: boolean;
  error: string;
  onTurnOn: () => void;
  onClose: () => void;
};

// Shown when a side's switch goes on; no change asks again after this.
export default function AdjustConsentDialog({ side, format, busy, error, onTurnOn, onClose }: Props) {
  const titleId = useId();
  // A ref, since the dialog's portal mounts its content after this component's effects run.
  const heading = useCallback((node: HTMLHeadingElement | null) => node?.focus(), []);
  return <Dialog open onClose={ onClose } aria-labelledby={ titleId } fullWidth maxWidth="sm" disableAutoFocus>
    <DialogTitle component="div">
      <Typography
        id={ titleId }
        ref={ heading }
        component="h2"
        tabIndex={ -1 }
        sx={ { fontSize: 18, fontWeight: weight.heading, outline: 'none' } }>
        { consentTitle(side) }
      </Typography>
    </DialogTitle>
    <DialogContent>
      <Typography variant="body2">{ CONSENT_INTRO }</Typography>
      <Box component="ul" sx={ { my: 1.5, pl: 3 } }>
        { consentLines(format).map(line => <Typography key={ line } variant="body2" component="li" sx={ { mb: 0.5 } }>{ line }</Typography>) }
      </Box>
      <Typography variant="body2">{ CONSENT_CLOSE }</Typography>
    </DialogContent>
    { error && <Alert severity="error" sx={ { mx: 3 } }>{ error }</Alert> }
    <DialogActions>
      <Button aria-disabled={ busy } onClick={ onClose } sx={ { minHeight: 44, ...INACTIVE } }>{ NOT_NOW }</Button>
      <Button variant="contained" aria-disabled={ busy } onClick={ () => { if (!busy) onTurnOn(); } } sx={ { minHeight: 44, ...INACTIVE } }>
        { TURN_ON }
      </Button>
    </DialogActions>
  </Dialog>;
}
