import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useAuthStore } from '../store/auth-store';

export function useSignOut() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const logout = useAuthStore((s) => s.logout);
  return async () => {
    await logout();
    queryClient.clear();
    router.replace('/');
  };
}
