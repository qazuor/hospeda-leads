import type {QueryClient} from '@tanstack/react-query';

/**
 * Smoke 3 m7: drops the cached record queries of one business (detail, its tasks, its history) so nothing refetches them after the user
 * lost access (handed over, trashed). `keepDetail` leaves the detail query, which the no-access screen itself observes.
 */
export function forgetBusinessQueries({queryClient,accountId,keepDetail=false}:{queryClient:QueryClient;accountId:string;keepDetail?:boolean}):void{
 if(!keepDetail)queryClient.removeQueries({queryKey:['commercial-detail',accountId]});
 queryClient.removeQueries({queryKey:['work','business',accountId]});
 queryClient.removeQueries({queryKey:['business-timeline',accountId]});
}
