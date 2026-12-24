import { QueryClient } from '@tanstack/react-query';
import { retryUnlessTimeout } from '@/lib/query-retry';

/* The app's one store of answers from the database. In its own file so the first page can ask for its teacher before
   the app is drawn (lib/first-page.ts). */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Reduce refetch intervals for better mobile performance
      refetchOnWindowFocus: false,
      refetchOnMount: false,
      refetchOnReconnect: false,
      // One retry for a dropped connection, none for a read that was simply too slow (a retry would double the wait).
      retry: retryUnlessTimeout,
      staleTime: 5 * 60 * 1000, // 5 minutes
      gcTime: 10 * 60 * 1000, // 10 minutes (formerly cacheTime)
    },
  },
});
