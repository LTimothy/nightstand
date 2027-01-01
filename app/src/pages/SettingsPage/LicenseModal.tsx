import { Typography } from '@mui/material';
import MarkdownBody from '@components/MarkdownBody';
import license from '../../../../LICENSE.md?raw';
import disclaimer from '../../../../DISCLAIMER.md?raw';
import DialogRow from './DialogRow';
import LicenseText from './LicenseText';
import { THIRD_PARTY_LICENSES } from './thirdPartyLicenses';

export default function LicenseModal() {
  return (
    <>
      <DialogRow label="View license and disclaimer" title="License and disclaimer">
        <Typography variant="body2" color="text.secondary" sx={ { whiteSpace: 'pre-wrap', mb: 3 } }>{ license }</Typography>
        <MarkdownBody markdown={ disclaimer }/>
      </DialogRow>
      <DialogRow label="Third-party licenses" title="Third-party licenses">
        { THIRD_PARTY_LICENSES.map(({ name, license: detail, file }) => (
          <DialogRow key={ file } label={ name } title={ name } detail={ detail }><LicenseText file={ file }/></DialogRow>
        )) }
      </DialogRow>
    </>
  );
}
