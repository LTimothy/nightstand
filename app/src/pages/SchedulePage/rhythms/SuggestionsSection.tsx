import { isAxiosError } from 'axios';
import { Alert, Box, Button, Stack, Typography } from '@mui/material';
import SectionHeading from '@components/SectionHeading';
import ToggleRow from '@components/ToggleRow';
import { INACTIVE } from '@design/sheetStyles';
import { weight } from '@design/tokens';
import type { TemperatureFormat } from '@lib/temperatureConversions';
import type { useSuggestions } from '@api/rhythms';
import type { Rhythm, SideRhythms, SuggestionsResponse } from '@api/rhythmsSchema';
import { hasOwn } from './rhythmsModel';
import {
  appliedLine, AUTO_DESCRIPTION, AUTO_LABEL, AUTO_LOCKED, AWAY_LINE, CHANGES_HEADING, hiddenForLine, LOAD_ERROR, nearLine,
  reasonLine, REVIEW, reviewChangeName, reviewName, SECTION_TITLE, SHOW_NIGHTS, UNDO, undoChangeName,
} from './suggestionsCopy';

type Props = {
  sideData: SideRhythms;
  suggestions: Pick<ReturnType<typeof useSuggestions>, 'data' | 'error' | 'isError' | 'refetch'>;
  away: boolean;
  onShowNotes: () => void;
  onReview: (rhythmId: string) => void;
  adjustOn: boolean;
  adjustLocked: boolean;
  busy: boolean;
  format: TemperatureFormat;
  timeZone: string;
  onAdjust: (next: boolean) => void;
  onReviewChange: (id: string) => void;
  onUndoChange: (id: string) => void;
};

const lineItem = { display: 'flex', alignItems: 'center', gap: 1, minHeight: 44, py: 0 } as const;

type SectionLine = { id: string; text: string; review?: string };

// A rhythm with a card has no line here; a near miss, then a running hide, then the reason.
function lineFor(rhythm: Rhythm, data: SuggestionsResponse): SectionLine | null {
  const entry = data.suggestions.find(candidate => candidate.rhythmId === rhythm.id);
  const nights = data.nights[rhythm.id];
  if (entry && !entry.near) return null;
  if (entry && nights) return { id: rhythm.id, text: nearLine(rhythm.name, entry.rows[0], nights.counted), review: reviewName(rhythm.name) };
  const later = data.dismissed.find(hidden => hidden.rhythmId === rhythm.id && hidden.scope === 'later');
  if (later) return { id: rhythm.id, text: hiddenForLine(rhythm.name, later.nightsLeft) };
  const text = nights ? reasonLine(rhythm.name, nights, rhythm.temperatureMode) : null;
  return text ? { id: rhythm.id, text } : null;
}

// How counting is going for each rhythm, after the rhythms themselves. An older Pod without the route shows nothing.
export default function SuggestionsSection({
  sideData, suggestions, away, onShowNotes, onReview, adjustOn, adjustLocked, busy, format, timeZone, onAdjust, onReviewChange,
  onUndoChange,
}: Props) {
  const { data, error, isError, refetch } = suggestions;
  if (isAxiosError(error) && error.response?.status === 404) return null;
  if (data && !data.enabled) return null;
  const lines = data ? Object.values(sideData.rhythms).flatMap(rhythm => {
    const line = lineFor(rhythm, data);
    return line ? [line] : [];
  }) : [];
  // Changes Adjust automatically made, kept as long as the notes; review or undo whenever.
  const changes = (data?.applied ?? []).filter(change => hasOwn(sideData.rhythms, change.rhythmId));
  return <Stack component="section" aria-labelledby="suggestions-heading" spacing={ 1.5 } sx={ { width: '100%' } }>
    <SectionHeading id="suggestions-heading" tabIndex={ -1 } sx={ { outline: 'none' } }>{ SECTION_TITLE }</SectionHeading>
    { isError && !data && <Alert
      severity="warning"
      action={ <Button onClick={ () => void refetch() } sx={ { minHeight: 44 } }>Try again</Button> }>
      { LOAD_ERROR }
    </Alert> }
    { data && <>
      <ToggleRow
        label={ AUTO_LABEL }
        checked={ adjustOn && !adjustLocked }
        disabled={ busy || adjustLocked }
        description={ adjustLocked ? AUTO_LOCKED : AUTO_DESCRIPTION }
        onChange={ onAdjust }/>
      { away && <Typography variant="body2">{ AWAY_LINE }</Typography> }
      { lines.length > 0 && <Box component="ul" sx={ { listStyle: 'none', p: 0, m: 0 } }>
        { lines.map(line => <Box component="li" key={ line.id } sx={ lineItem }>
          <Typography variant="body2" sx={ { flex: 1, minWidth: 0, overflowWrap: 'anywhere' } }>{ line.text }</Typography>
          { line.review && <Button
            aria-label={ line.review }
            data-review={ line.id }
            onClick={ () => onReview(line.id) }
            sx={ { minHeight: 44, flexShrink: 0, mr: -1 } }>
            { REVIEW }
          </Button> }
        </Box>) }
      </Box> }
      { data.log.length > 0 && <Button onClick={ onShowNotes } sx={ { alignSelf: 'flex-start', px: 0, minHeight: 44 } }>
        { SHOW_NIGHTS }
      </Button> }
      { changes.length > 0 && <>
        <Typography id="changes-heading" tabIndex={ -1 } component="h3" sx={ { fontSize: 16, fontWeight: weight.heading, outline: 'none' } }>
          { CHANGES_HEADING }
        </Typography>
        <Box component="ul" sx={ { listStyle: 'none', p: 0, m: 0 } }>
          { changes.map(change => {
            const name = sideData.rhythms[change.rhythmId].name;
            return <Box component="li" key={ change.id } sx={ lineItem }>
              <Typography variant="body2" sx={ { flex: 1, minWidth: 0, overflowWrap: 'anywhere' } }>
                { appliedLine(name, change, format, timeZone) }
              </Typography>
              { !change.undoneAt && <>
                <Button
                  aria-label={ reviewChangeName(name, change, timeZone) }
                  data-review-change={ change.id }
                  onClick={ () => onReviewChange(change.id) }
                  sx={ { minHeight: 44, flexShrink: 0 } }>
                  { REVIEW }
                </Button>
                <Button
                  aria-label={ undoChangeName(name, change, timeZone) }
                  aria-disabled={ busy }
                  onClick={ () => { if (!busy) onUndoChange(change.id); } }
                  sx={ { minHeight: 44, flexShrink: 0, ...INACTIVE } }>
                  { UNDO }
                </Button>
              </> }
            </Box>;
          }) }
        </Box>
      </> }
    </> }
  </Stack>;
}
