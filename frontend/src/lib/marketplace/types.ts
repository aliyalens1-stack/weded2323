/**
 * Marketplace shared types.
 */
export type Urgency = 'normal' | 'urgent' | 'emergency';

export type Sort = 'smart' | 'newest' | 'budget';

export type Tab = 'all' | 'mine';

export type RequestStatus =
  | 'open' | 'bidding' | 'assigned' | 'in_progress'
  | 'completed' | 'cancelled' | 'expired' | 'disputed';

export type Category = {
  key: string;
  titleRu: string;
  titleEn: string;
  titleDe?: string;
  emoji: string;
  minBudget: number;
  currency: string;
};

export type FeedItem = {
  id: string;
  category: string;
  title: string;
  description?: string;
  city: string;
  urgency: Urgency;
  status: RequestStatus;
  bidsCount: number;
  createdAt: string;
  expiresAt?: string;
  budget?: { min?: number; max?: number; currency: string };
  categoryMeta?: { titleRu?: string; titleEn?: string; titleDe?: string; emoji?: string };
};

export type Stats = {
  openRequests: number;
  totalBids: number;
  cities: number;
  byCategory: Record<string, number>;
};

export const URGENCY_COLOR: Record<Urgency, string> = {
  normal: '#888',
  urgent: '#f59e0b',
  emergency: '#ef4444',
};

export const STATUS_COLOR: Record<RequestStatus, string> = {
  open: '#3b82f6',
  bidding: '#f59e0b',
  assigned: '#22c55e',
  in_progress: '#0ea5e9',
  completed: '#10b981',
  cancelled: '#6b7280',
  expired: '#9ca3af',
  disputed: '#ef4444',
};

export const CAT_EMOJI_FALLBACK: Record<string, string> = {
  repair: '🔧', tow: '🚛', wash: '🚿', detailing: '✨', battery: '🔋',
  parts: '🔩', delivery: '🚚', inspection: '🛡', car_selection: '🎯',
};
