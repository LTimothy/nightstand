import { useQuery } from '@tanstack/react-query';
import axios from './api';

export type RawBlocker = 'startScript' | 'nats' | 'biometrics' | 'waiting' | 'tooBig' | 'lowMemory';
export type RawInMemory = {
  supported: boolean | null; reason?: RawBlocker | null; natsFound?: boolean; lastOff: { at: string; reason: string } | null;
};

export const useRawInMemory = () => useQuery<RawInMemory>({
  queryKey: ['rawInMemory'],
  queryFn: async ({ signal }) => (await axios.get<RawInMemory>('/rawInMemory', { signal })).data,
});
