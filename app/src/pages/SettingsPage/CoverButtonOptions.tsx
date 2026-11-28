/* eslint-disable react/no-multi-comp */ // SideButtons is only used here.
import { useId } from 'react';
import { Box, FormControl, InputLabel, MenuItem, Select, Stack, Typography } from '@mui/material';
import { DeepPartial } from 'ts-essentials';
import type { Settings, SideSettings } from '@api/settingsSchema.ts';
import type { TemperatureFormat } from '@lib/temperatureConversions';
import { weight } from '@design/tokens';
import TemperatureStepper from '../SchedulePage/TemperatureStepper';
import TemperatureChangeSelect from './TemperatureChangeSelect';
import ToggleRow from '@components/ToggleRow';
import {
  coverButtonsPatch, DEFAULT_LOGO_F, POD5_HUB_GESTURES, readCoverButtons, type CoverButtonsPath, type CoverButtonValues,
} from './coverButtons';
import useTemperatureFormat from '@lib/useTemperatureFormat';
import { personOf, type ActionKey } from './tapActions';
import { GestureRow } from './TapGestures';
import { useBaseConfigured } from '@api/baseControl.ts';

// Other actions leave the hub's own step in place, so only temperature actions are offered.
const PLUS_MINUS_ACTIONS: ActionKey[] = ['warmer', 'cooler', 'set'];

const DEFAULT_BOOST_MINUTES = 10;
const BOOST_MINUTES = Array.from({ length: 10 }, (_, i) => i + 1);
const SIDES = [['left', 'Left'], ['right', 'Right']] as const;

function SideButtons({ title, side, sideKey, path, format, baseConfigured, disabled, save }: {
  title: string; side: SideSettings | undefined; sideKey: 'left' | 'right'; path: CoverButtonsPath; format: TemperatureFormat;
  baseConfigured: boolean | undefined; disabled: boolean;
  save: (patch: DeepPartial<SideSettings>) => void;
}) {
  const titleId = useId();
  const lengthId = useId();
  const values = side ? readCoverButtons(path, side) : null;
  const change = (next: Partial<CoverButtonValues>) => { if (values) save(coverButtonsPatch(path, values, next)); };
  const center = typeof values?.logoF === 'number' && <Box>
    <Typography
      variant="body2"
      color="text.secondary"
      sx={ { mb: 1 } }>Center button temperature</Typography>
    <TemperatureStepper
      value={ values.logoF }
      format={ format }
      label={ `${title} center button temperature` }
      disabled={ disabled }
      onChange={ logoF => change({ logoF }) }/>
    <Typography
      variant="body2"
      color="text.secondary"
      sx={ { mt: 1 } }>
      { path === 'taps' ? 'Also turns the side on.' : 'When no alarm is ringing, the center button sets this and turns the side on.' }
    </Typography>
  </Box>;
  return <Stack
    role="group"
    aria-label={ `${title} side buttons` }
    spacing={ 1.5 }>
    <Typography
      id={ titleId }
      variant="body2"
      color="text.secondary"
      fontWeight={ weight.heading }>
      { personOf(side?.name, sideKey) ? <><bdi>{ side?.name }</bdi>, { sideKey }</> : title }
    </Typography>
    { !values ? <Typography
      variant="body2"
      color="text.secondary">Could not read this side&apos;s button settings.</Typography> : <>
      { path === 'taps' ? (['plus', 'minus'] as const).map(button => {
        const gesture = POD5_HUB_GESTURES[button];
        return side?.taps && <GestureRow
          key={ button }
          label={ button === 'plus' ? 'Plus' : 'Minus' }
          side={ title }
          sideId={ titleId }
          tap={ side.taps[gesture] }
          format={ format }
          baseConfigured={ baseConfigured }
          disabled={ disabled }
          actions={ PLUS_MINUS_ACTIONS }
          save={ tap => save({ taps: { [gesture]: tap } }) }/>;
      }) : <>
        <TemperatureChangeSelect
          label="Step per click"
          labelPrefixId={ titleId }
          valueF={ values.stepF ?? 1 }
          format={ format }
          disabled={ disabled }
          onChange={ stepF => change({ stepF }) }/>
        <ToggleRow
          label="Reverse plus and minus"
          ariaLabel={ `${title} reverse plus and minus` }
          checked={ values.swapped ?? false }
          disabled={ disabled }
          onChange={ swapped => change({ swapped }) }/>
      </> }
      { path === 'taps' ? <ToggleRow
        label="Center button sets a temperature"
        ariaLabel={ `${title} center button sets a temperature` }
        checked={ values.logoF !== null }
        disabled={ disabled }
        onChange={ on => change({ logoF: on ? DEFAULT_LOGO_F : null }) }>
        { center }
      </ToggleRow> : center }
      { path === 'taps' && <ToggleRow
        label="Double press for a boost"
        ariaLabel={ `${title} double press for a boost` }
        checked={ values.boostMinutes > 0 }
        disabled={ disabled }
        onChange={ on => change({ boostMinutes: on ? DEFAULT_BOOST_MINUTES : 0 }) }>
        { values.boostMinutes > 0 && <Stack spacing={ 1.5 }>
          <Box>
            <Typography
              variant="body2"
              color="text.secondary"
              sx={ { mb: 1 } }>Boost temperature</Typography>
            <TemperatureStepper
              value={ values.boostF }
              format={ format }
              label={ `${title} boost temperature` }
              disabled={ disabled }
              onChange={ boostF => change({ boostF }) }/>
          </Box>
          <FormControl sx={ { minWidth: 140, alignSelf: 'flex-start' } }>
            <InputLabel id={ lengthId }>Boost length</InputLabel>
            <Select
              labelId={ lengthId }
              label="Boost length"
              value={ values.boostMinutes }
              disabled={ disabled }
              SelectDisplayProps={ { 'aria-labelledby': `${titleId} ${lengthId}` } }
              onChange={ event => change({ boostMinutes: Number(event.target.value) }) }>
              { BOOST_MINUTES.map(minutes => <MenuItem
                key={ minutes }
                value={ minutes }>{ minutes } min</MenuItem>) }
            </Select>
          </FormControl>
          <Typography
            variant="body2"
            color="text.secondary">
            Sets this for { values.boostMinutes } min, then returns to the temperature from before the press.
            Only while the side is on. Changing the temperature ends it.
          </Typography>
        </Stack> }
      </ToggleRow> }
    </> }
  </Stack>;
}

export default function CoverButtonOptions({ path, settings, disabled, save }: {
  path: CoverButtonsPath; settings: Settings; disabled: boolean; save: (patch: DeepPartial<Settings>) => void;
}) {
  const format = useTemperatureFormat();
  const baseConfigured = useBaseConfigured();
  return <Stack
    spacing={ 3 }
    sx={ path === 'taps' ? { mt: 2 } : undefined }>
    { SIDES.map(([side, title]) => <SideButtons
      key={ side }
      title={ title }
      side={ settings[side] }
      sideKey={ side }
      path={ path }
      format={ format }
      baseConfigured={ baseConfigured }
      disabled={ disabled }
      save={ patch => save({ [side]: patch }) }/>) }
  </Stack>;
}
