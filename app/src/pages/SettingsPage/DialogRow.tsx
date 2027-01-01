import { useId, useState, type PropsWithChildren } from 'react';
import { Dialog, DialogTitle, DialogContent, DialogActions, Button, ListItemButton, ListItemText } from '@mui/material';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';

export default function DialogRow({ label, title, detail, children }: PropsWithChildren<{
  label: string; title: string; detail?: string;
}>) {
  const titleId = useId();
  const [open, setOpen] = useState(false);
  return (
    <>
      <ListItemButton onClick={ () => setOpen(true) } sx={ { px: 0 } }>
        <ListItemText primary={ label } secondary={ detail } /><ChevronRightIcon color="action" />
      </ListItemButton>
      <Dialog open={ open } onClose={ () => setOpen(false) } aria-labelledby={ titleId } fullWidth maxWidth="md">
        <DialogTitle id={ titleId }>{ title }</DialogTitle>
        <DialogContent dividers>{ children }</DialogContent>
        <DialogActions>
          <Button onClick={ () => setOpen(false) }>Close</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
