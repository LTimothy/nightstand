import { Link, List, ListItem, Typography } from '@mui/material';
import MarkdownBody from '@components/MarkdownBody';
import license from '../../../../LICENSE.md?raw';
import disclaimer from '../../../../DISCLAIMER.md?raw';
import DialogRow from './DialogRow';
import { THIRD_PARTY_LICENSES } from './thirdPartyLicenses';

export default function LicenseModal() {
  return (
    <>
      <DialogRow label="View license and disclaimer" title="License and disclaimer">
        <Typography variant="body2" color="text.secondary" sx={ { whiteSpace: 'pre-wrap', mb: 3 } }>{ license }</Typography>
        <MarkdownBody markdown={ disclaimer }/>
      </DialogRow>
      <DialogRow label="Third-party licenses" title="Third-party licenses">
        <List disablePadding>
          { THIRD_PARTY_LICENSES.map(({ name, file }) => (
            <ListItem key={ file } disableGutters>
              <Link href={ `${import.meta.env.BASE_URL}licenses/${file}` } target="_blank" rel="noopener">{ name }</Link>
            </ListItem>
          )) }
        </List>
      </DialogRow>
    </>
  );
}
