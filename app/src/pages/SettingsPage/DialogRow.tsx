import { useState, type PropsWithChildren } from 'react';
import { Dialog, DialogTitle, DialogContent, DialogActions, Button, ListItemButton, ListItemText } from '@mui/material';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';

export default function DialogRow({ label, title, children }: PropsWithChildren<{ label: string; title: string }>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ListItemButton onClick={ () => setOpen(true) } sx={ { px: 0 } }>
        <ListItemText primary={ label } /><ChevronRightIcon color="action" />
      </ListItemButton>
      <Dialog open={ open } onClose={ () => setOpen(false) } aria-labelledby="license-title" fullWidth maxWidth="md">
        <DialogTitle id="license-title">{ title }</DialogTitle>
        <DialogContent dividers>{ children }</DialogContent>
        <DialogActions>
          <Button onClick={ () => setOpen(false) }>Close</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
