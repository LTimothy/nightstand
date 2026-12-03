import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import moment from 'moment-timezone';
import { isAxiosError } from 'axios';
import { useQueryClient } from '@tanstack/react-query';
import { Accordion, AccordionDetails, AccordionSummary, Alert, Box, Button, Stack, Typography } from '@mui/material';
import ExpandMore from '@mui/icons-material/ExpandMore';
import PageHeader from '@components/PageHeader';
import SectionHeading from '@components/SectionHeading';
import SideControl from '@components/SideControl';
import {
  postAppliedUndo, postRhythms, postSuggestionDismiss, postSuggestionRestore, refreshRhythms, rhythmsSaveMessage, useResolvedSleeps,
  useSuggestions,
} from '@api/rhythms';
import type { DayOfWeek } from '@api/schedulesSchema';
import type { RhythmsDB, SideRhythms, SuggestionRow } from '@api/rhythmsSchema';
import { isSchedulePaused, pauseEndsAt } from '@api/schedulePause';
import { useServices } from '@api/services';
import { postSettings, useSettings } from '@api/settings';
import { serverMessage } from '@lib/requestError';
import { useAppStore } from '@state/appStore';
import PageContainer from '../../PageContainer';
import OneOffAlarmSection from '../OneOffAlarmSection';
import { pendingOneOffText } from '../oneOffAlarm';
import SchedulePauseNotice from '../../ControlTempPage/SchedulePauseNotice';
import ComingUp from './ComingUp';
import DateChanges from './DateChanges';
import AdjustConsentDialog from './AdjustConsentDialog';
import NotesSheet from './NotesSheet';
import RhythmEditor from './RhythmEditor';
import RhythmList from './RhythmList';
import SuggestionCard from './SuggestionCard';
import SuggestionSheet, { sheetKey } from './SuggestionSheet';
import SuggestionsSection from './SuggestionsSection';
import UndoBar from './UndoBar';
import UseRhythmSheet from './UseRhythmSheet';
import WeekList from './WeekList';
import {
  AUTO_SAVE_ERROR, HIDE_ERROR, noLongerSuggested, UNDO_ERROR, undoAddMessage, undoHideMessage, undoneMessage,
} from './suggestionsCopy';
import {
  applySuggestion, beforeApplied, comingUpDates, datePickMessage, datesPickMessage, deleteMessage, deleteRhythm, firstComingUpDate, hasOwn,
  MAX_RHYTHMS_PER_SIDE, restoreDate, restoreDeleted, restoreRhythm, restoreWeekDays, restoreDates, setDateChange, setDateChanges,
  setWeekDays, weekPickMessage, type DateChoice,
} from './rhythmsModel';
import useTemperatureFormat from '@lib/useTemperatureFormat';

const SHORT_COMING_UP = 3;
const LONG_COMING_UP = 14;

// `refused` explains an undo that would change nothing, such as a deleted rhythm whose place was taken.
// `restore` undoes a hide, which changes no rhythm.
type Undo = { message: string; focus: () => HTMLElement | null } & (
  | { revert: (current: SideRhythms) => SideRhythms; refused?: (current: SideRhythms) => string }
  | { restore: () => Promise<boolean> }
);

export default function RhythmsPage({ db, revisions }: { db: RhythmsDB; revisions?: { left: string; right: string } }) {
  const { side, isUpdating, setIsUpdating } = useAppStore();
  const { data: settings } = useSettings();
  const oneOffText = settings ? pendingOneOffText(settings, side, new Date()) : null;
  const { data: services } = useServices();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<{ id: string | null; revision?: string }>();
  const [error, setError] = useState('');
  const [undo, setUndo] = useState<Undo>();
  const [showAllDates, setShowAllDates] = useState(false);
  const [using, setUsing] = useState<string>();
  const [notes, setNotes] = useState<{ rhythmId?: string }>();
  const [review, setReview] = useState<string>();
  const [ended, setEnded] = useState('');
  const [headingFocus, setHeadingFocus] = useState(0);
  const [reviewChange, setReviewChange] = useState<string>();
  const [consent, setConsent] = useState(false);
  const closedEditor = useRef<{ id: string | null; created: boolean } | undefined>(undefined);
  const location = useLocation();
  const navigate = useNavigate();
  // Arriving from turning Rhythms on: start keyboard users at the week.
  useEffect(() => {
    if ((location.state as { focus?: string } | null)?.focus !== 'week-heading') return;
    document.getElementById('week-heading')?.focus({ preventScroll: true });
    navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, navigate]);
  useEffect(() => {
    closedEditor.current = undefined;
    setEditing(undefined);
    setError('');
    setUndo(undefined);
    setNotes(undefined);
    setReview(undefined);
    setReviewChange(undefined);
    setConsent(false);
  }, [side]);
  // The editor unmounts on close, so focus would fall to the page body. Return
  // it to the rhythm, or to "Use on some days" for one just created, unless the
  // user already moved on. A new rhythm's card appears once the refetch lands.
  useEffect(() => {
    const closed = closedEditor.current;
    if (editing || !closed || (closed.id && !db[side].rhythms[closed.id])) return;
    closedEditor.current = undefined;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const next = closed.created ? document.querySelector<HTMLElement>(`[data-use-rhythm="${closed.id}"]`) : null;
    const card = closed.id ? next ?? document.querySelector<HTMLElement>(`[data-rhythm-id="${closed.id}"]`) : null;
    (card ?? document.getElementById('rhythms-heading'))?.focus();
  }, [editing, db, side]);
  // Runs after the commit that shows the list, so the heading exists whatever the browser's frame timing.
  useEffect(() => {
    if (headingFocus) document.getElementById('rhythms-heading')?.focus({ preventScroll: true });
  }, [headingFocus]);
  const timeZone = settings?.timeZone ?? moment.tz.guess();
  const format = useTemperatureFormat();
  const today = moment.tz(timeZone).format('YYYY-MM-DD');
  const from = moment.tz(today, timeZone).subtract(1, 'day');
  const { data: resolved = [] } = useResolvedSleeps(side, from.toISOString(), from.clone().add(15, 'days').toISOString());
  // For a side that is away the server sends the present side's sleeps; this side shows only its own.
  const sleeps = resolved.filter(sleep => sleep.side === side);
  const sideData = db[side];
  const dates = comingUpDates(firstComingUpDate(sleeps, new Date(), today), showAllDates ? LONG_COMING_UP : SHORT_COMING_UP);
  const sideLabel = settings?.[side]?.name || (side === 'left' ? 'Left side' : 'Right side');
  const paused = !!settings && isSchedulePaused(settings, side, new Date());
  const pausedUntil = !settings || !paused ? undefined : pauseEndsAt(settings, side);
  const suggestionsOn = !!settings?.features?.rhythmSuggestions;
  const suggestions = useSuggestions(side, suggestionsOn);
  const away = !!settings?.[side]?.awayMode;
  const cards = suggestionsOn && suggestions.data?.enabled
    ? suggestions.data.suggestions.filter(entry => !entry.near && hasOwn(sideData.rhythms, entry.rhythmId)) : [];
  const reviewEntry = review ? suggestions.data?.suggestions.find(entry => entry.rhythmId === review) : undefined;
  const reviewRhythm = reviewEntry && hasOwn(sideData.rhythms, reviewEntry.rhythmId) ? sideData.rhythms[reviewEntry.rhythmId] : undefined;
  const adjustLocked = !services?.biometrics?.enabled || !settings?.features?.biometricsV2;
  const adjustOn = !!settings?.[side]?.adjustAutomatically;
  const change = reviewChange ? suggestions.data?.applied?.find(entry => entry.id === reviewChange) : undefined;
  const changeRhythm = change && hasOwn(sideData.rhythms, change.rhythmId) ? sideData.rhythms[change.rhythmId] : undefined;

  // Leaving a night out can drop a rhythm below the gate; close its sheet and say so.
  const gone = !!review && suggestions.isSuccess && !suggestions.isFetching && !reviewEntry;
  useEffect(() => {
    if (!gone || !review) return;
    setReview(undefined);
    if (hasOwn(sideData.rhythms, review)) setEnded(noLongerSuggested(sideData.rhythms[review].name));
  }, [gone, review, sideData.rhythms]);

  // A save can land after a side switch; its Undo, error or note must not show on the other side.
  const sameSide = () => useAppStore.getState().side === side;
  // The editor passes the revision it opened with, so a stale draft never overwrites a change made since.
  const save = async (next: SideRhythms, revision = revisions?.[side]) => {
    setError('');
    setIsUpdating(true);
    try {
      await postRhythms({ [side]: next, ...(revision ? { revisions: { [side]: revision } } : {}) });
      await refreshRhythms(queryClient);
      return sameSide();
    } catch (caught) {
      if (sameSide()) setError(rhythmsSaveMessage(caught, today));
      // A timed-out save may have landed, and a 409 means Rhythms changed elsewhere; show what the Pod has.
      if (isAxiosError(caught) && (!caught.response || caught.response.status === 409)) void refreshRhythms(queryClient);
      return false;
    } finally {
      setIsUpdating(false);
    }
  };

  // The line or date that was picked may be regrouped by the save; keep keyboard focus nearby.
  const refocus = (target: () => HTMLElement | null) => requestAnimationFrame(() => {
    const active = document.activeElement;
    if (active && active !== document.body) return;
    target()?.focus({ preventScroll: true });
  });
  const weekLine = (day: DayOfWeek) => () => document.querySelector<HTMLElement>(`[data-week-days~="${day}"]`)
    ?? document.getElementById('week-heading');
  const dateLine = (date: string) => () => document.querySelector<HTMLElement>(`[data-coming-up="${date}"]`)
    ?? document.querySelector<HTMLElement>(`[data-date-change="${date}"] button`) ?? document.getElementById('coming-up-heading');

  const pickWeek = async (days: DayOfWeek[], id: string | null) => {
    if (!days.length || days.every(day => sideData.week[day] === id)) return;
    const before = sideData;
    setUndo(undefined);
    if (await save(setWeekDays(sideData, days, id))) {
      setUndo({
        message: weekPickMessage(sideData, days, id), revert: current => restoreWeekDays(current, before, days), focus: weekLine(days[0]),
      });
    }
    refocus(weekLine(days[0]));
  };
  const pickDate = async (date: string, choice: DateChoice) => {
    const next = setDateChange(sideData, date, choice);
    if (JSON.stringify(next.changes) === JSON.stringify(sideData.changes)) return;
    const before = sideData;
    setUndo(undefined);
    if (await save(next)) {
      setUndo({
        message: datePickMessage(sideData, date, choice, today),
        revert: current => restoreDate(current, before, date),
        focus: dateLine(date),
      });
    }
    refocus(dateLine(date));
  };
  const pickDates = async (dates: string[], choice: DateChoice) => {
    const next = setDateChanges(sideData, dates, choice);
    if (JSON.stringify(next.changes) === JSON.stringify(sideData.changes)) return;
    const before = sideData;
    setUndo(undefined);
    if (await save(next)) {
      setUndo({
        message: datesPickMessage(sideData, dates, choice, today),
        revert: current => restoreDates(current, before, dates),
        focus: () => document.getElementById('coming-up-heading'),
      });
    }
    refocus(() => document.getElementById('coming-up-heading'));
  };
  // Deleting has the same undo as a pick; focus goes to the Rhythms heading, since the card is gone.
  const removeRhythm = async (id: string, replacement: string | null) => {
    const before = sideData;
    setUndo(undefined);
    if (!await save(deleteRhythm(sideData, id, replacement, today))) return false;
    const focusCard = () => document.querySelector<HTMLElement>(`[data-rhythm-id="${id}"]`);
    const name = sideData.rhythms[id]?.name ?? '';
    setUndo({
      message: deleteMessage(sideData, id, replacement, today),
      revert: current => restoreDeleted(current, before, id),
      focus: focusCard,
      refused: current => (Object.keys(current.rhythms).length >= MAX_RHYTHMS_PER_SIDE
        ? `Could not restore ${name}. This side already has ${MAX_RHYTHMS_PER_SIDE} rhythms.`
        : `Could not restore ${name}, because another rhythm took its place.`),
    });
    closedEditor.current = undefined;
    setEditing(undefined);
    setError('');
    setHeadingFocus(count => count + 1);
    return true;
  };
  const reviewButton = (rhythmId: string) => () => document.querySelector<HTMLElement>(`[data-review="${rhythmId}"]`)
    ?? document.getElementById('suggestions-heading');
  const toSuggestions = () => requestAnimationFrame(() => document.getElementById('suggestions-heading')?.focus({ preventScroll: true }));
  // Errors from the Changes list show at the top of the page, often off screen on a phone; focus scrolls to them.
  const toError = () => requestAnimationFrame(() => document.getElementById('rhythms-error')?.focus());
  const openReview = (rhythmId: string) => {
    setUndo(undefined);
    setError('');
    setEnded('');
    setReview(rhythmId);
  };
  // One save for every checked row; a refusal stays in the sheet, which stays open.
  const addSuggestion = async (rhythmId: string, rows: SuggestionRow[]) => {
    const before = sideData;
    const name = sideData.rhythms[rhythmId]?.name ?? '';
    setUndo(undefined);
    if (!await save(applySuggestion(sideData, rhythmId, rows))) return;
    setReview(undefined);
    setUndo({
      message: undoAddMessage(name, rows, format), revert: current => restoreRhythm(current, before, rhythmId), focus: reviewButton(rhythmId),
    });
    toSuggestions();
  };
  const hideSuggestion = async (rhythmId: string, rows: SuggestionRow[]) => {
    const name = sideData.rhythms[rhythmId]?.name ?? '';
    setError('');
    setUndo(undefined);
    setIsUpdating(true);
    try {
      const ids = await postSuggestionDismiss({
        scope: 'plan', side, rhythmId, rows: rows.map(row => ({ key: row.key, time: row.kind === 'step' ? row.time : null })),
      });
      await queryClient.invalidateQueries({ queryKey: ['useSuggestions'] });
      if (!sameSide()) return;
      setReview(undefined);
      setUndo({
        message: undoHideMessage(name),
        focus: reviewButton(rhythmId),
        restore: async () => {
          setError('');
          try {
            await postSuggestionRestore({ side, ids });
            await queryClient.invalidateQueries({ queryKey: ['useSuggestions'] });
            return true;
          } catch {
            if (sameSide()) setError(HIDE_ERROR);
            return false;
          }
        },
      });
      toSuggestions();
    } catch {
      if (sameSide()) setError(HIDE_ERROR);
    } finally {
      setIsUpdating(false);
    }
  };
  const saveAdjust = async (next: boolean) => {
    setError('');
    setIsUpdating(true);
    try {
      await postSettings({ [side]: { adjustAutomatically: next } });
      await queryClient.invalidateQueries({ queryKey: ['useSettings'] });
      setConsent(false);
    } catch {
      if (!sameSide()) return;
      setError(AUTO_SAVE_ERROR);
      if (!next) toError();
    } finally {
      setIsUpdating(false);
    }
  };
  const undoChange = async (id: string) => {
    const found = suggestions.data?.applied?.find(entry => entry.id === id);
    if (!found) return;
    const name = sideData.rhythms[found.rhythmId]?.name ?? '';
    setError('');
    setUndo(undefined);
    setEnded('');
    setIsUpdating(true);
    try {
      await postAppliedUndo({ side, id });
      if (!sameSide()) return;
      setReviewChange(undefined);
      setEnded(undoneMessage(name, found.row, format));
      // Undo and Review go away with the undo, so focus moves to their heading.
      requestAnimationFrame(() => (document.getElementById('changes-heading') ?? document.getElementById('suggestions-heading'))
        ?.focus({ preventScroll: true }));
    } catch (caught) {
      // The server puts back only what the add wrote; a later edit to the rhythm refuses it.
      if (!sameSide()) return;
      setError(isAxiosError(caught) && caught.response?.status === 409 ? serverMessage(caught) ?? UNDO_ERROR : UNDO_ERROR);
      toError();
    } finally {
      await refreshRhythms(queryClient);
      setIsUpdating(false);
    }
  };
  const undoPick = async () => {
    if (!undo) return;
    if ('restore' in undo) {
      setIsUpdating(true);
      const restored = await undo.restore();
      setIsUpdating(false);
      // The bar stays until the restore lands, so a failed one can be tried again.
      if (restored) setUndo(undefined);
      requestAnimationFrame(() => undo.focus()?.focus({ preventScroll: true }));
      return;
    }
    const { revert, focus, refused } = undo;
    const next = revert(sideData);
    if (next === sideData && refused) {
      setUndo(undefined);
      setError(refused(sideData));
      setHeadingFocus(count => count + 1);
      return;
    }
    // The bar stays until the save lands, so a failed undo can be tried again.
    if (await save(next)) setUndo(undefined);
    focus()?.focus({ preventScroll: true });
  };

  return <PageContainer>
    <PageHeader title="Schedule"/>
    { editing ? <RhythmEditor
      key={ `${side}-${editing.id ?? 'new'}` }
      sideData={ sideData }
      rhythmId={ editing.id }
      sideLabel={ sideLabel }
      format={ format }
      timeZone={ timeZone }
      today={ today }
      trackingOn={ !!services?.biometrics?.enabled }
      saveError={ error }
      onSave={ next => save(next, editing.revision) }
      onDelete={ removeRhythm }
      onClose={ savedId => {
        closedEditor.current = { id: savedId ?? editing.id, created: !editing.id && !!savedId };
        setEditing(undefined);
        setError('');
      } }/> : <>
      <SideControl/>
      <SchedulePauseNotice
        framed
        note="Changes you save apply after the pause."
        onResumed={ () => requestAnimationFrame(() => document.getElementById('week-heading')?.focus({ preventScroll: true })) }/>
      { error && !reviewEntry && !change && !consent && <Alert
        id="rhythms-error"
        tabIndex={ -1 }
        severity="error"
        sx={ { width: '100%' } }
        onClose={ () => setError('') }>
        { error }
      </Alert> }
      { ended && <Alert severity="info" role="status" sx={ { width: '100%' } } onClose={ () => setEnded('') }>{ ended }</Alert> }
      { cards.map(entry => <SuggestionCard
        key={ entry.rhythmId }
        name={ sideData.rhythms[entry.rhythmId].name }
        entry={ entry }
        counted={ suggestions.data?.nights[entry.rhythmId]?.counted ?? 0 }
        format={ format }
        onReview={ () => openReview(entry.rhythmId) }/>) }
      <Stack component="section" aria-labelledby="week-heading" spacing={ 1.5 } sx={ { width: '100%' } }>
        <SectionHeading id="week-heading" tabIndex={ -1 } sx={ { outline: 'none' } }>Week</SectionHeading>
        <WeekList
          sideData={ sideData }
          disabled={ isUpdating }
          onSheetOpen={ () => setUndo(undefined) }
          onPick={ (days, id) => void pickWeek(days, id) }/>
      </Stack>
      <Stack component="section" aria-labelledby="coming-up-heading" spacing={ 1.5 } sx={ { width: '100%' } }>
        <SectionHeading id="coming-up-heading" tabIndex={ -1 } sx={ { outline: 'none' } }>Coming up</SectionHeading>
        <ComingUp
          sideData={ sideData }
          sleeps={ sleeps }
          dates={ dates }
          today={ today }
          timeZone={ timeZone }
          disabled={ isUpdating }
          pausedUntil={ pausedUntil }
          onSheetOpen={ () => setUndo(undefined) }
          onChoose={ (date, choice) => void pickDate(date, choice) }
          onChooseMany={ (picked, choice) => void pickDates(picked, choice) }
          more={ <Button
            onClick={ () => setShowAllDates(value => !value) }
            aria-expanded={ showAllDates }
            sx={ { alignSelf: 'flex-start', px: 0 } }>
            { showAllDates ? 'Show fewer dates' : `Show ${LONG_COMING_UP - SHORT_COMING_UP} more dates` }
          </Button> }/>
        <DateChanges
          sideData={ sideData }
          from={ dates[0] }
          today={ today }
          disabled={ isUpdating }
          onChoose={ (date, choice) => void pickDate(date, choice) }/>
      </Stack>
      <Stack component="section" aria-labelledby="rhythms-heading" spacing={ 1.5 } sx={ { width: '100%' } }>
        <SectionHeading id="rhythms-heading" tabIndex={ -1 } sx={ { outline: 'none' } }>Rhythms</SectionHeading>
        <RhythmList
          sideData={ sideData }
          today={ today }
          disabled={ isUpdating }
          chart={ suggestionsOn && suggestions.data?.enabled ? {
            log: suggestions.data.log, timeZone, format, trackingOn: !!services?.biometrics?.enabled,
            cardIds: cards.map(entry => entry.rhythmId),
          } : undefined }
          onOpen={ id => {
            setUndo(undefined);
            setError('');
            setEditing({ id, revision: revisions?.[side] });
          } }
          onUse={ id => {
            setUndo(undefined);
            setError('');
            setUsing(id);
          } }
          onNew={ () => {
            setUndo(undefined);
            setError('');
            setEditing({ id: null, revision: revisions?.[side] });
          } }/>
      </Stack>
      { suggestionsOn && <SuggestionsSection
        sideData={ sideData }
        suggestions={ suggestions }
        away={ away }
        onReview={ openReview }
        adjustOn={ adjustOn }
        adjustLocked={ adjustLocked }
        busy={ isUpdating }
        format={ format }
        timeZone={ timeZone }
        onAdjust={ next => {
          if (next) {
            setError('');
            setConsent(true);
          } else {
            void saveAdjust(false);
          }
        } }
        onReviewChange={ id => {
          setUndo(undefined);
          setError('');
          setEnded('');
          setReviewChange(id);
        } }
        onUndoChange={ id => void undoChange(id) }
        onShowNotes={ () => {
          setUndo(undefined);
          setNotes({});
        } }/> }
      { consent && <AdjustConsentDialog
        side={ side }
        format={ format }
        busy={ isUpdating }
        error={ error }
        onTurnOn={ () => void saveAdjust(true) }
        onClose={ () => {
          // A Turn on save in flight would land behind a closed dialog; wait for it.
          if (isUpdating) return;
          setConsent(false);
          setError('');
        } }/> }
      { reviewEntry && reviewRhythm && suggestions.data && <SuggestionSheet
        key={ sheetKey(reviewEntry) }
        entry={ reviewEntry }
        rhythm={ reviewRhythm }
        side={ side }
        counted={ suggestions.data.nights[reviewEntry.rhythmId]?.counted ?? 0 }
        sleeps={ sleeps }
        today={ today }
        timeZone={ timeZone }
        format={ format }
        trackingOn={ !!services?.biometrics?.enabled }
        pausedUntil={ pausedUntil }
        error={ error }
        busy={ isUpdating }
        onAdd={ rows => void addSuggestion(reviewEntry.rhythmId, rows) }
        onDontSuggest={ rows => void hideSuggestion(reviewEntry.rhythmId, rows) }
        onShowNights={ () => setNotes({ rhythmId: reviewEntry.rhythmId }) }
        onClose={ () => {
          setReview(undefined);
          setError('');
        } }/> }
      { change && changeRhythm && suggestions.data && <SuggestionSheet
        key={ change.id }
        entry={ { rhythmId: change.rhythmId, near: false, rows: [change.row] } }
        rhythm={ beforeApplied(changeRhythm, change) }
        added={ change }
        counted={ change.counted }
        side={ side }
        sleeps={ sleeps }
        today={ today }
        timeZone={ timeZone }
        format={ format }
        trackingOn={ !!services?.biometrics?.enabled }
        pausedUntil={ pausedUntil }
        error={ error }
        busy={ isUpdating }
        onAdd={ () => {} }
        onDontSuggest={ () => {} }
        onUndo={ () => void undoChange(change.id) }
        onShowNights={ () => setNotes({ rhythmId: change.rhythmId }) }
        onClose={ () => {
          setReviewChange(undefined);
          setError('');
        } }/> }
      { notes && suggestions.data && <NotesSheet
        side={ side }
        rhythms={ Object.values(sideData.rhythms) }
        forRhythm={ notes.rhythmId }
        data={ suggestions.data }
        away={ away }
        format={ format }
        timeZone={ timeZone }
        onClose={ () => setNotes(undefined) }/> }
      { using && sideData.rhythms[using] && <UseRhythmSheet
        name={ sideData.rhythms[using].name }
        onClose={ () => setUsing(undefined) }
        onUse={ days => {
          setUsing(undefined);
          void pickWeek(days, using);
        } }/> }
      { settings?.features?.oneOffAlarms && <Accordion
        sx={ { width: '100%' } }
        slotProps={ { transition: { unmountOnExit: true }, heading: { component: 'h2' } } }>
        <AccordionSummary expandIcon={ <ExpandMore/> }>
          <Typography component="span" variant="inherit">{ oneOffText ? `One-time alarm: ${oneOffText}` : 'Add one-time alarm' }</Typography>
        </AccordionSummary>
        <AccordionDetails><OneOffAlarmSection/></AccordionDetails>
      </Accordion> }
      { undo && <Box aria-hidden sx={ { height: 72 } }/> }
      { undo && <UndoBar
        message={ undo.message }
        disabled={ isUpdating }
        onUndo={ () => void undoPick() }
        onClose={ () => setUndo(undefined) }/> }
    </> }
  </PageContainer>;
}
