import { Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import MarkdownBody from '@components/MarkdownBody';

// Joins lines wrapped at about 70 columns so they fit a phone, keeping lists, tables and notices, and blanks rules drawn in characters.
function unwrap(text: string) {
  return text.replace(/^\s*[-=]{4,}\s*$/gm, '').split('\n').reduce((out, line, i, lines) => {
    const previous = lines[i - 1] ?? '';
    const joins = previous.trim().length > 50 && !/\S {3,}\S/.test(previous)
      && /^\s*(?!Copyright|\(?\w{1,2}[.)]\s|[-*])\S/.test(line) && !/\S {3,}\S/.test(line);
    return joins ? `${out} ${line.trim()}` : `${out}\n${line.trim()}`;
  }, '').trim();
}

export default function LicenseText({ file }: { file: string }) {
  const { data, isError } = useQuery({
    queryKey: ['license', file],
    queryFn: async ({ signal }) => (
      await axios.get<string>(`${import.meta.env.BASE_URL}licenses/${file}`, { baseURL: '', responseType: 'text', signal })
    ).data,
    staleTime: Infinity,
  });
  if (data === undefined) return <Typography color="text.secondary">{ isError ? 'Could not load this license.' : 'Loading' }</Typography>;
  // Vite writes this one as Markdown.
  if (file === 'npm-packages.txt') return <MarkdownBody markdown={ data }/>;
  return (
    <Typography variant="body2" color="text.secondary" sx={ { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }>
      { unwrap(data) }
    </Typography>
  );
}
