import { useQuery } from '@tanstack/react-query';
import apiClient from './api';

/** The outlet's own permanent invite link, and how many partners joined through it. */
export const useInvite = () => useQuery({ queryKey: ['invite'], queryFn: async () => (await apiClient.getInvite('outlet')).data });
