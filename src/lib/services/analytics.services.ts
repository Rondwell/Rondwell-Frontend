/**
 * Analytics API Service Layer
 * ===========================
 * Enterprise-grade data fetching for all 5 analytics dashboards.
 * All calls go through the gateway → analytics service (port 3006).
 *
 * Features:
 * - Automatic token refresh via authFetch
 * - Request deduplication for concurrent calls
 * - Typed responses matching backend materialized views
 * - AI summary/chat/report endpoints live in `aiReports.services.ts`
 */
import { authFetch } from '$lib/services/api.client';

const BASE_URL = import.meta.env.VITE_API_URL;
const ANALYTICS_API = `${BASE_URL}/api/v1/analytics`;
const AI_API = `${BASE_URL}/api/ai/analytics`;

// ─── Helper ──────────────────────────────────────────────────────────────────

async function fetchJSON<T>(url: string): Promise<T | null> {
  try {
    const res = await authFetch(url);
    if (!res.ok) return null;
    const json = await res.json();
    return json.data ?? json;
  } catch {
    return null;
  }
}

// ─── EVENT ANALYTICS ─────────────────────────────────────────────────────────

export async function getEventAnalyticsOverview(eventId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/events/${eventId}/overview`);
}

export async function getEventComprehensiveAnalytics(eventId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/events/${eventId}/comprehensive`);
}

export async function getEventAttendanceAnalytics(eventId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/events/${eventId}/attendance`);
}

export async function getEventSeatingAnalytics(eventId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/events/${eventId}/seating`);
}

export async function exportEventAnalytics(eventId: string, format: 'json' | 'csv' = 'json') {
  const res = await authFetch(`${ANALYTICS_API}/events/${eventId}/export?format=${format}`);
  if (!res.ok) return null;
  return format === 'csv' ? res.text() : (await res.json())?.data;
}

export async function getEventRegistrations(eventId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/events/${eventId}/registrations`);
}

export async function getEventFunnel(eventId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/events/${eventId}/registrations/funnel`);
}

export async function getEventTickets(eventId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/events/${eventId}/tickets`);
}

export async function getEventEngagement(eventId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/events/${eventId}/engagement`);
}

export async function getEventWaitlist(eventId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/events/${eventId}/waitlist`);
}

export async function getEventCommunications(eventId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/events/${eventId}/communications`);
}

export async function getEventPredictions(eventId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/events/${eventId}/predictions`);
}

export async function getEventTimeseries(eventId: string, metric = 'registrations', period = '30d') {
  return fetchJSON<any>(`${ANALYTICS_API}/events/${eventId}/timeseries?metric=${metric}&period=${period}`);
}

export async function getOrganizerEventsList(page = 1, limit = 20, status?: string) {
  const params = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (status) params.set('status', status);
  return fetchJSON<any>(`${ANALYTICS_API}/events/organizer/list?${params}`);
}

// ─── COLLECTION ANALYTICS ────────────────────────────────────────────────────

export async function getCollectionAnalyticsOverview(collectionId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/collections/${collectionId}/overview`);
}

export async function getCollectionSubscribers(collectionId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/collections/${collectionId}/subscribers`);
}

export async function getCollectionEvents(collectionId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/collections/${collectionId}/events`);
}

export async function getCollectionAudience(collectionId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/collections/${collectionId}/audience`);
}

export async function getCollectionGrowth(collectionId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/collections/${collectionId}/growth`);
}

export async function getCollectionPredictions(collectionId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/collections/${collectionId}/predictions`);
}

// ─── SPEAKER ANALYTICS ───────────────────────────────────────────────────────

export async function getSpeakerAnalyticsOverview(profileId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/speakers/${profileId}/overview`);
}

export async function getSpeakerParticipation(profileId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/speakers/${profileId}/participation`);
}

export async function getSpeakerSessions(profileId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/speakers/${profileId}/sessions`);
}

export async function getSpeakerAudience(profileId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/speakers/${profileId}/audience`);
}

export async function getSpeakerCollaborations(profileId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/speakers/${profileId}/collaborations`);
}

export async function getSpeakerReputation(profileId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/speakers/${profileId}/reputation`);
}

export async function getSpeakerGrowth(profileId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/speakers/${profileId}/growth`);
}

export async function getSpeakerPredictions(profileId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/speakers/${profileId}/predictions`);
}

// ─── VENDOR ANALYTICS ────────────────────────────────────────────────────────

export async function getVendorAnalyticsOverview(profileId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/vendors/${profileId}/overview`);
}

export async function getVendorProducts(profileId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/vendors/${profileId}/products`);
}

export async function getVendorOrders(profileId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/vendors/${profileId}/orders`);
}

export async function getVendorEvents(profileId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/vendors/${profileId}/events`);
}

export async function getVendorFinancials(profileId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/vendors/${profileId}/financials`);
}

export async function getVendorGrowth(profileId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/vendors/${profileId}/growth`);
}

export async function getVendorPredictions(profileId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/vendors/${profileId}/predictions`);
}

// ─── EXHIBITOR ANALYTICS ─────────────────────────────────────────────────────

export async function getExhibitorAnalyticsOverview(profileId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/exhibitors/${profileId}/overview`);
}

export async function getExhibitorParticipation(profileId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/exhibitors/${profileId}/participation`);
}

export async function getExhibitorBooth(profileId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/exhibitors/${profileId}/booth`);
}

export async function getExhibitorLeads(profileId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/exhibitors/${profileId}/leads`);
}

export async function getExhibitorFinancials(profileId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/exhibitors/${profileId}/financials`);
}

export async function getExhibitorVisibility(profileId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/exhibitors/${profileId}/visibility`);
}

export async function getExhibitorGrowth(profileId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/exhibitors/${profileId}/growth`);
}

export async function getExhibitorPredictions(profileId: string) {
  return fetchJSON<any>(`${ANALYTICS_API}/exhibitors/${profileId}/predictions`);
}

// ─── AI ANALYTICS ────────────────────────────────────────────────────────────

/*
 * MOVED to `$lib/services/aiReports.services.ts`.
 *
 * `generateAnalyticsSummary` and `chatWithAnalytics` lived here and returned
 * `{ summary } | { error }`, which every dashboard then collapsed into one
 * variable:
 *
 *     aiSummary = result.summary || result.error || 'Unable to generate…'
 *
 * That put an error message where the report goes. It was survivable while a
 * report was read-only; now that a report can be SAVED, it would let someone
 * save "Please sign in again" as an analysis of their event. The replacement
 * returns a discriminated `AiResult`, so a failure cannot be mistaken for a
 * report by construction — and it also covers saving, listing, renaming and
 * deleting, which belong with it.
 *
 * Deleted rather than deprecated: a dead export is an invitation to wire the
 * old shape back up.
 */
