import { useEffect, useState } from 'react';
import {
  Alert,
  Dialog,
  DialogContent,
  DialogTitle,
  Button,
} from '@mui/material';
import { useAppStore, type Side } from '@state/appStore.tsx';
import { useSettings } from '@api/settings.ts';
import AlarmIcon from '@mui/icons-material/Alarm';
import { keyframes } from '@mui/system';
import { postDeviceStatus } from '@api/deviceStatus.ts';
import { useControlTempStore } from './controlTempStore.tsx';


type AlarmDismissalProps = {
  refetch: () => Promise<unknown>;
}

const pulse = keyframes`
    0% { transform: scale(1) translateX(0); }
    10% { transform: scale(1.1) translateX(-3px); }
    20% { transform: scale(1.1) translateX(3px); }
    30% { transform: scale(1.1) translateX(-3px); }
    40% { transform: scale(1.1) translateX(3px); }
    50% { transform: scale(1.2) translateX(0); }
    100% { transform: scale(1) translateX(0); }
`;


export default function AlarmDismissal({ refetch }: AlarmDismissalProps) {
  const { side, setIsUpdating, isUpdating } = useAppStore();
  const deviceStatus = useControlTempStore(state => state.deviceStatus);
  const { data: settings } = useSettings();

  const [hidden, setHidden] = useState<Side[]>([]);
  const [error, setError] = useState('');
  const isAlarmVibrating = deviceStatus?.[side]?.isAlarmVibrating || false;

  // Forget a dismissal once that side stops ringing, even while the other side is shown.
  useEffect(() => {
    setHidden(sides => sides.filter(each => deviceStatus?.[each]?.isAlarmVibrating));
  }, [deviceStatus]);


  const handleDismiss = () => {
    setError('');
    setIsUpdating(true);
    postDeviceStatus({
      [side]: {
        isAlarmVibrating: false,
      }
    })
      .then(() => {
        // Wait 1 second before refreshing the device status
        return new Promise((resolve) => setTimeout(resolve, 1_000));
      })
      .then(() => refetch())
      .then(() => {
        // Only hide the dialog once the dismiss actually succeeded. Marking it
        // dismissed unconditionally would close it on a failed dismiss while
        // the pod may still be vibrating.
        if (useControlTempStore.getState().deviceStatus?.[side]?.isAlarmVibrating) {
          setHidden(sides => [...sides, side]);
        }
      })
      .catch(error => {
        console.error(error);
        setError('Could not dismiss the alarm. Try again.');
      })
      .finally(() => {
        setIsUpdating(false);
      });
  };

  return (
    <Dialog
      open={ isAlarmVibrating && !hidden.includes(side) }
      aria-labelledby="active-alarm-title"
    >
      <DialogTitle id="active-alarm-title" sx={ { textAlign: 'center' } }>
        Alarm: <bdi>{ settings?.[side].name || (side === 'left' ? 'Left' : 'Right') }</bdi>
      </DialogTitle>
      <DialogContent sx={ { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 } }>
        <AlarmIcon
          fontSize="large"
          sx={ {
            animation: `${pulse} 2s infinite`, '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
          } }/>
        { error && <Alert severity="error">{ error }</Alert> }
        <Button
          onClick={ handleDismiss }
          disabled={ isUpdating }
          color="error"
          variant="contained"
        >
          Dismiss alarm
        </Button>
      </DialogContent>
    </Dialog>
  );
}
