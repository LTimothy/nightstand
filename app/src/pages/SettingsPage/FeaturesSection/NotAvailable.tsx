import { Accordion, AccordionDetails, AccordionSummary, Box, Typography } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { sx, weight } from '@design/tokens';

export type Unavailable = { label: string; why: string };

// Switches hidden on this Pod, with the reason, folded away until someone asks.
export default function NotAvailable({ items }: { items: Unavailable[] }) {
  if (items.length === 0) return null;
  return (
    <Accordion
      disableGutters
      sx={ sx.glassAccordion }
      slotProps={ { transition: { unmountOnExit: true }, heading: { component: 'h2' } } }
    >
      <AccordionSummary expandIcon={ <ExpandMoreIcon/> }>
        <Typography sx={ { fontSize: 16, fontWeight: weight.medium } }>
          Not available right now · { items.length }
        </Typography>
      </AccordionSummary>
      <AccordionDetails>
        { items.map(item => (
          <Box key={ item.label } sx={ { py: 1 } }>
            <Typography variant="body1">{ item.label }</Typography>
            <Typography variant="body2" sx={ { color: 'text.secondary' } }>{ item.why }</Typography>
          </Box>
        )) }
      </AccordionDetails>
    </Accordion>
  );
}
