export type TxStatus = 'created' | 'pending' | 'succeeded' | 'failed' | 'cancelled' | 'partially_refunded' | 'refunded';

const NEXT: Record<TxStatus, TxStatus[]> = {
  created: ['pending', 'succeeded', 'failed', 'cancelled'],
  pending: ['succeeded', 'failed', 'cancelled'],
  succeeded: ['partially_refunded', 'refunded'],
  partially_refunded: ['partially_refunded', 'refunded'],
  failed: [], cancelled: [], refunded: [],
};
export const canTransition = (from: TxStatus, to: TxStatus) => NEXT[from].includes(to);
export const isFinal = (s: TxStatus) => NEXT[s].length === 0;
export function refundStatus(amountMinor: number, refundedMinor: number): TxStatus {
  return refundedMinor >= amountMinor ? 'refunded' : 'partially_refunded';
}
