import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { Accordion, AccordionDetails, AccordionSummary, Alert, Box, Button, CircularProgress, Stack, Typography } from '@mui/material';
import Section from '../Section.tsx';
import RawArchiveRetention from '../DeviceSettingsSection/RawArchiveRetention';
import ToggleRow from '@components/ToggleRow';
import TurnOnFirst from './TurnOnFirst.tsx';
import NotAvailable, { Unavailable } from './NotAvailable.tsx';
import DisableRhythmsDialog from './DisableRhythmsDialog.tsx';
import EnableRhythmsDialog from './EnableRhythmsDialog.tsx';
import DeleteNotesDialog from './DeleteNotesDialog.tsx';
import { DELETE_NOTES, FEATURE_TITLE, featureDescription } from '../../SchedulePage/rhythms/suggestionsCopy';
import { Services, useServices, postServices } from '@api/services.ts';
import { useSettings, postSettings } from '@api/settings.ts';
import { Settings } from '@api/settingsSchema.ts';
import { useAppStore } from '@state/appStore.tsx';
import { useDeviceStatus } from '@api/deviceStatus.ts';
import { useOtherSlotSupported } from '@api/otherSlot.ts';
import { RawBlocker, useRawInMemory } from '@api/rawInMemory.ts';
import { Version } from '@api/deviceStatusSchema.ts';
import useTemperatureFormat from '@lib/useTemperatureFormat';
import { unitOf } from '@lib/temperatureConversions';
import { DeepPartial } from 'ts-essentials';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';

const BIOMETRICS_ESTIMATES = 'Time in bed and heart rate estimated from the bed\'s sensors. Estimates, not medical measurements.';
const NEW_SLEEP_TRACKING = 'Tells the two sides apart with the capacitance sensors. Changes sleep records and vitals estimates.';
const UNCHECKED_CAP_PRESENCE = 'Schedules, auto-off and the in-bed indicator follow capacitance presence once both '
  + 'sides are learned. Checked on one Pod 3.';
const NOT_CHECKED = 'Nightstand could not check this Pod yet. It tries again the next time this page opens.';
// NATS firmware keeps the switch on screen with its own note, so it is never listed.
const RAW_BLOCKED: Record<Exclude<RawBlocker, 'nats'>, string> = {
  waiting: 'Nightstand first checks that the firmware is writing sensor files and that they fit in memory. That takes up to '
    + '40 minutes after the firmware restarts, which happens at every reboot and whenever this switch is turned on or off. '
    + 'The switch comes back once the check passes.',
  startScript: 'This Pod\'s firmware starts in a way Nightstand does not recognize, so it cannot safely change where the '
    + 'firmware writes its sensor files.',
  biometrics: 'Needs Biometrics on and saving sensor summaries. Sleep analysis reads those summaries while the raw files are '
    + 'in memory, so this waits until there are summaries from the last 30 minutes.',
  tooBig: 'The firmware\'s sensor files are too large to keep in this Pod\'s memory.',
  lowMemory: 'There is not enough free memory right now. Nightstand needs room for the sensor files plus 512 MB to spare.',
};
const RAW_IN_MEMORY = 'Cuts flash writes by changing how Eight Sleep\'s firmware starts. Only the last 30 minutes of raw '
  + 'recordings are kept, and a power cut or restart loses them. Switching it restarts the firmware, so heating and cooling '
  + 'stop briefly. It turns itself off if the firmware starts misbehaving.';

// The server gives raw_in_memory.sh 300 seconds; a failed enable then reads status and runs disable, about 630 s in all.
const RAW_REQUEST_TIMEOUT_MS = 700_000;

export default function FeaturesSection() {
  // A raw-in-memory failure shows under its own row, at the bottom of a long page.
  const [error, setError] = useState<{ text: string; raw?: boolean; warning?: boolean } | null>(null);
  const errorAlert = useRef<HTMLDivElement>(null);
  const { data: otherSlot } = useOtherSlotSupported();
  const { data: rawMem, refetch: refetchRawMem } = useRawInMemory();
  const { data: services, refetch: refetchServices, isLoading: servicesLoading, isError: servicesError } = useServices();
  const { data: settings, refetch: refetchSettings, isLoading: settingsLoading, isError: settingsError } = useSettings();
  const { data: deviceStatus } = useDeviceStatus();
  const format = useTemperatureFormat();
  // A Pod 5 always hears capacitance presence, so its switch would do nothing there.
  const showCapPresence = !!deviceStatus && deviceStatus.hubVersion !== Version.Pod5;
  const sideOn = !!deviceStatus?.left?.isOn || !!deviceStatus?.right?.isOn;
  const setIsUpdating = useAppStore((state) => state.setIsUpdating);
  const isUpdating = useAppStore((state) => state.isUpdating);
  const [rhythmsDialog, setRhythmsDialog] = useState<'enable' | 'disable'>();
  const [deleteNotes, setDeleteNotes] = useState(false);
  const [rhythmsMessage, setRhythmsMessage] = useState<{ text: string; severity: 'success' | 'warning' }>();
  // A "Turn on Biometrics first" link from another page lands here with a hash; focus follows the scroll.
  const { hash } = useLocation();
  const loaded = !!services && !!settings;
  useEffect(() => {
    const target = hash && loaded ? document.getElementById(hash.slice(1)) : null;
    target?.scrollIntoView({ block: 'start' });
    target?.focus({ preventScroll: true });
  }, [hash, loaded]);
  // A failure can land out of view: the banner above every card, or the row's alert behind the bottom nav.
  useEffect(() => {
    if (error) errorAlert.current?.scrollIntoView({ block: 'nearest' });
  }, [error]);

  const showServerError = (error: unknown, raw?: boolean) => {
    console.error(error);
    const status = isAxiosError(error) ? error.response?.status : undefined;
    // A 409 says an update, rollback or switch is running.
    const message = isAxiosError(error) && status && (status === 409 || (status >= 500 && status < 600))
      ? error.response?.data?.error : undefined;
    setError({ text: typeof message === 'string' && message.trim() ? message : 'Could not save this change. Try again.', raw });
  };

  const updateServices = (services: DeepPartial<Services>) => {
    setError(null);
    setIsUpdating(true);

    postServices(services)
      .then(() => refetchServices())
      .catch(showServerError)
      .finally(() => setIsUpdating(false));
  };

  const updateFeature = (features: DeepPartial<Settings['features']>) => {
    setError(null);
    setIsUpdating(true);

    // Switching raw data in memory restarts the firmware and copies files back, which the server allows 300 seconds.
    const raw = 'rawInMemory' in features;
    postSettings({ features }, raw ? { timeout: RAW_REQUEST_TIMEOUT_MS } : undefined)
      .then(response => {
        // A turn-off that went through can still leave RAW files in memory until the next restart.
        const warning: unknown = response?.data?.warning;
        if (raw && typeof warning === 'string') setError({ text: warning, raw, warning: true });
        return Promise.all([refetchSettings(), refetchRawMem()]);
      })
      .catch(async (error: unknown) => {
        showServerError(error, raw);
        if (!raw) return;
        // A request that timed out may still have gone through on the Pod. A 500 is the server's own answer, so it stays.
        const [{ data }] = await Promise.all([refetchSettings(), refetchRawMem()]);
        const answered = isAxiosError(error) && error.response?.status === 500;
        if (!answered && data?.features?.rawInMemory === features.rawInMemory) setError(null);
      })
      .finally(() => setIsUpdating(false));
  };

  const saveSettings = (patch: DeepPartial<Settings>) => {
    setError(null);
    setIsUpdating(true);
    postSettings(patch).then(() => refetchSettings())
      .catch(() => setError({ text: 'Could not save this change. Try again.' }))
      .finally(() => setIsUpdating(false));
  };

  if (servicesError || settingsError) return <Alert
    severity="warning"
    action={ <Button onClick={ () => { void refetchServices(); void refetchSettings(); } }>Retry</Button> }>
    Could not load features.
  </Alert>;
  if (servicesLoading || settingsLoading || !services || !settings) return <CircularProgress />;

  // A degraded response (partially written db, a proxy error page, version
  // skew) can arrive with pieces missing. Read every field defensively so the
  // section renders as off and untouchable instead of throwing out of render.
  const features = settings.features;
  const biometricsEnabled = services.biometrics?.enabled ?? false;
  const biometricsInstalled = services.biometrics?.jobs?.installation?.status === 'healthy';
  const showRawMem = rawMem?.supported === true || rawMem?.natsFound === true || features?.rawInMemory === true
    || !!rawMem?.lastOff;
  const pod5 = deviceStatus?.hubVersion === Version.Pod5;
  const unavailable: Unavailable[] = [
    ...(deviceStatus && !pod5 ? [
      { label: 'Show the Pod\'s target temperatures',
        why: 'Only a Pod 5 reports its own target temperatures, so this appears on a Pod 5 only.' },
      { label: 'Restart the cover service on its own',
        why: 'This watches a Pod 5 cover for a side that stops sending readings, so it appears on a Pod 5 only.' },
    ] : []),
    ...(pod5 ? [{ label: 'Capacitance presence (beta)',
      why: 'A Pod 5 always uses capacitance to tell when someone is in bed, so this switch would change nothing.' }] : []),
    ...(rawMem && !showRawMem ? [{ label: 'Keep raw sensor data in memory',
      why: rawMem.supported === null ? NOT_CHECKED
        : RAW_BLOCKED[rawMem.reason && rawMem.reason !== 'nats' ? rawMem.reason : 'waiting'] }] : []),
    ...(otherSlot && otherSlot.supported !== true && features?.otherSlotAccess !== true ? [{
      label: 'SSH access to the other boot slot',
      why: otherSlot.supported === null ? NOT_CHECKED
        : 'Nightstand only prepares a boot slot laid out the way it expects, and this Pod\'s other slot is not.',
    }] : []),
  ];
  const needsBiometrics = !biometricsEnabled && <TurnOnFirst
    parent="Biometrics"
    href="#biometrics"/>;

  return (
    <>
      { error && !error.raw && (
        <Alert
          ref={ errorAlert }
          severity="error"
          onClose={ () => setError(null) }
          sx={ { scrollMarginTop: 80 } }>
          { error.text }
        </Alert>
      ) }
      <Section title="Everyday">
        <Box id="rhythms" tabIndex={ -1 } />
        <Stack spacing={ 1 } useFlexGap>
          <ToggleRow
            label="Rhythms"
            disabled={ isUpdating || !features }
            checked={ features?.rhythms ?? false }
            onChange={ (next) => {
              setRhythmsMessage(undefined);
              setRhythmsDialog(next ? 'enable' : 'disable');
            } }
            description="Plan sleep by day and date. Your weekly schedule is kept.">
            <ToggleRow
              label={ FEATURE_TITLE }
              disabled={ isUpdating || features?.rhythmSuggestions === undefined || !features?.rhythms }
              checked={ !!features?.rhythms && !!features?.rhythmSuggestions }
              onChange={ next => updateFeature({ rhythmSuggestions: next }) }
              description={ !features?.rhythms
                ? <TurnOnFirst
                  parent="Rhythms"
                  href="#rhythms"/>
                : featureDescription() }
            />
            <Button onClick={ () => setDeleteNotes(true) } sx={ { minHeight: 44, px: 0, mt: 1 } }>{ DELETE_NOTES }</Button>
          </ToggleRow>
          { rhythmsMessage && <Alert
            severity={ rhythmsMessage.severity }
            onClose={ () => setRhythmsMessage(undefined) }
            sx={ { mb: 1 } }>
            { rhythmsMessage.text }
          </Alert> }
          <ToggleRow
            label="One-time alarm"
            disabled={ isUpdating || features?.oneOffAlarms === undefined }
            checked={ features?.oneOffAlarms ?? false }
            onChange={ (next) => updateFeature({ oneOffAlarms: next }) }
            description="Adds a one-time alarm to Schedule. When off, a set one-time alarm does not ring."
          />
          <ToggleRow
            label="Ring alarms when the side is off"
            disabled={ isUpdating || features?.alarmsWhenOff === undefined }
            checked={ features?.alarmsWhenOff ?? false }
            onChange={ (next) => updateFeature({ alarmsWhenOff: next }) }
          />
          { deviceStatus?.hubVersion === Version.Pod5 && <ToggleRow
            label="Show the Pod's target temperatures"
            disabled={ isUpdating || features?.targetTemperatureLabels === undefined }
            checked={ features?.targetTemperatureLabels ?? false }
            onChange={ (next) => updateFeature({ targetTemperatureLabels: next }) }
            description={ `Shows the Pod 5 firmware's own target curve. Schedules are unchanged.${
              unitOf(format) === 'level' ? ' No effect in Level format.' : '' }` }
          /> }
          { deviceStatus?.hubVersion === Version.Pod5 && <ToggleRow
            label="Restart the cover service on its own"
            disabled={ isUpdating || features?.coverAutoRestore === undefined }
            checked={ features?.coverAutoRestore ?? false }
            onChange={ (next) => updateFeature({ coverAutoRestore: next }) }
            description="After 10 minutes with no readings from one side of the cover. At most once an hour, never near an alarm."
          /> }
        </Stack>
      </Section>
      <Section title="Sleep tracking">
        <Box id="biometrics" tabIndex={ -1 } />
        <ToggleRow
          label="Biometrics"
          disabled={ isUpdating || !biometricsInstalled }
          checked={ biometricsEnabled }
          onChange={ (next) => updateServices({ biometrics: { enabled: next } }) }
          description={
            biometricsInstalled ? BIOMETRICS_ESTIMATES : 'Not installed. Optional sleep and vital estimates.'
          }>
          { !biometricsInstalled && <Accordion
            disableGutters
            square
            sx={ { background: 'transparent', boxShadow: 'none', border: 0, '&:before': { display: 'none' } } }
          >
            <AccordionSummary expandIcon={ <ExpandMoreIcon/> } sx={ { px: 0, minHeight: 44 } }>How to install</AccordionSummary>
            <AccordionDetails sx={ { px: 0 } }>
              <Typography variant="body2">Run this command over SSH, then enable Biometrics here.</Typography>
              <Box component="code" sx={ { display: 'block', overflowWrap: 'anywhere', userSelect: 'all', my: 1 } }>
                  sh /usr/local/lib/nightstand/live/scripts/enable_biometrics.sh
              </Box>
            </AccordionDetails>
          </Accordion> }
          { biometricsEnabled && <Box sx={ { mt: 2, mb: 2 } }>
            <RawArchiveRetention
              settings={ settings }
              updateSettings={ saveSettings } />
          </Box> }
          <Stack spacing={ 1 } useFlexGap>
            <ToggleRow
              label="Presence auto-off"
              disabled={ isUpdating || features?.presenceAutoOff === undefined || !biometricsEnabled }
              checked={ features?.presenceAutoOff ?? false }
              onChange={ (next) => updateFeature({ presenceAutoOff: next }) }
              description={ needsBiometrics || 'Turns a side off after 45 minutes with no one on it, outside scheduled hours and away mode.' }
            />
            <ToggleRow
              label="New sleep tracking (beta)"
              disabled={ isUpdating || features?.biometricsV2 === undefined || !biometricsEnabled }
              checked={ features?.biometricsV2 ?? false }
              onChange={ (next) => updateFeature({ biometricsV2: next }) }
              description={ needsBiometrics || NEW_SLEEP_TRACKING }>
              { showCapPresence && <ToggleRow
                label="Capacitance presence (beta)"
                disabled={ isUpdating || features?.uncheckedCapPresence === undefined || !biometricsEnabled
                  || !features?.biometricsV2 }
                checked={ !!features?.biometricsV2 && !!features?.uncheckedCapPresence }
                onChange={ (next) => updateFeature({ uncheckedCapPresence: next }) }
                description={ needsBiometrics || (!features?.biometricsV2
                  ? <TurnOnFirst
                    parent="New sleep tracking"
                    href="#biometrics"/>
                  : UNCHECKED_CAP_PRESENCE) }
              /> }
            </ToggleRow>
            <ToggleRow
              label="Cooling warning"
              disabled={ isUpdating || features?.coolingWarning === undefined || !biometricsEnabled }
              checked={ features?.coolingWarning ?? false }
              onChange={ next => updateFeature({ coolingWarning: next }) }
              description={ needsBiometrics || 'Warns when the water keeps warming while cooling. Changes nothing on the bed.' }
            />
          </Stack>
        </ToggleRow>
      </Section>
      <Section title="Storage">
        <Stack spacing={ 1 } useFlexGap>
          <ToggleRow
            label="Low-disk protection"
            disabled={ isUpdating || features?.metricsLowDiskProtection === undefined }
            checked={ features?.metricsLowDiskProtection ?? true }
            onChange={ (next) => updateFeature({ metricsLowDiskProtection: next }) }
            description={ 'Below 150 MiB free, deletes the oldest detailed vitals and movement. '
              + 'Keeps 2 nights of detail and every nightly summary.' }
          />
          <ToggleRow
            label="Delete detail after 30 days"
            disabled={ isUpdating || features?.metricsRetention === undefined }
            checked={ features?.metricsRetention ?? false }
            onChange={ (next) => updateFeature({ metricsRetention: next }) }
            description="Detailed vitals only. Summaries, scores and movement stay. Cannot be undone."
          />
          <ToggleRow
            label="Keep the system log in memory"
            disabled={ isUpdating || features?.journalInMemory === undefined }
            checked={ features?.journalInMemory ?? false }
            onChange={ (next) => updateFeature({ journalInMemory: next }) }
            description={ 'From the next Pod restart, keeps the Pod\'s system log in memory and removes its old files '
              + 'from flash, which saves writes. The log then clears on every restart, so it cannot show what led to a crash or a reset. '
              + 'Nightstand\'s own logs stay on flash.' }
          />
          { showRawMem && <ToggleRow
            label="Keep raw sensor data in memory"
            disabled={ isUpdating || features?.rawInMemory === undefined || (rawMem?.natsFound === true && !features.rawInMemory)
              || sideOn }
            checked={ features?.rawInMemory ?? false }
            onChange={ (next) => updateFeature({ rawInMemory: next }) }
            description={ <>
              { RAW_IN_MEMORY }
              { rawMem?.natsFound === true && !features?.rawInMemory && <Box>Not available on this firmware yet.</Box> }
              { rawMem?.lastOff && !features?.rawInMemory && <Box>
                { `Turned itself off on ${new Date(rawMem.lastOff.at).toLocaleString()}: ${rawMem.lastOff.reason}` }
              </Box> }
              { sideOn && !(rawMem?.natsFound === true && !features?.rawInMemory) && <Box sx={ { color: 'text.primary' } }>
                Turn both sides off to change this.
              </Box> }
            </> }
          /> }
          { error?.raw && <Alert
            ref={ errorAlert }
            severity={ error.warning ? 'warning' : 'error' }
            onClose={ () => setError(null) }
            sx={ { scrollMarginBottom: 'calc(80px + env(safe-area-inset-bottom, 0px))' } }>
            { error.text }
          </Alert> }
          <ToggleRow
            label="Write flash less often"
            disabled={ isUpdating || features?.longFlashCommit === undefined }
            checked={ features?.longFlashCommit ?? false }
            onChange={ (next) => updateFeature({ longFlashCommit: next }) }
            description={ 'Saves sensor recordings and logs to flash once a minute instead of every 5 seconds, which saves '
              + 'writes. A power cut can lose up to the last minute of them. Settings, schedules and rhythms are still saved right away.' }
          />
        </Stack>
      </Section>
      { (otherSlot?.supported === true || features?.otherSlotAccess === true) && <Section title="Rescue">
        <ToggleRow
          label="SSH access to the other boot slot"
          disabled={ isUpdating || features?.otherSlotAccess === undefined }
          checked={ features?.otherSlotAccess ?? false }
          onChange={ (next) => updateFeature({ otherSlotAccess: next }) }
          description={ 'If the hub ever starts its other boot slot, your SSH keys and rewt password work there, '
            + 'its updater is off and it stays off the internet. Turning this off puts that slot back as it was.' }
        />
      </Section> }
      <NotAvailable items={ unavailable }/>
      { rhythmsDialog === 'enable' && <EnableRhythmsDialog
        onClose={ () => setRhythmsDialog(undefined) }
        onDone={ text => setRhythmsMessage({ text, severity: 'success' }) }/> }
      { rhythmsDialog === 'disable' && <DisableRhythmsDialog
        onClose={ () => setRhythmsDialog(undefined) }
        onDone={ (text, severity) => setRhythmsMessage({ text, severity }) }/> }
      { deleteNotes && <DeleteNotesDialog onClose={ () => setDeleteNotes(false) }/> }
    </>
  );
}
