import { browser } from '$app/environment';
import { throwApiError } from '$lib/utils/errorMessage';
import { clearAdminAuth } from './admin.services';

const API_URL = import.meta.env.VITE_API_URL;

function getAdminToken(): string | null {
	if (!browser) return null;
	return localStorage.getItem('admin_token');
}

async function rbacFetch(path: string, options: RequestInit = {}): Promise<any> {
	const token = getAdminToken();
	if (!token) throw new Error('Not authenticated');

	const headers = new Headers(options.headers);
	headers.set('Authorization', `Bearer ${token}`);
	if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
		headers.set('Content-Type', 'application/json');
	}

	const res = await fetch(`${API_URL}/api/v1/admin${path}`, { ...options, headers });

	if (res.status === 401) {
		await clearAdminAuth();
		if (browser) window.location.href = '/hq/login';
		throw new Error('Session expired');
	}

	if (!res.ok) await throwApiError(res, 'Request failed');
	return res.json();
}

export interface HqModuleItem {
	key: string;
	name: string;
	description: string;
	section: 'operations' | 'governance' | 'platform';
	routePath: string;
	icon: string;
	order: number;
	status: 'ACTIVE' | 'DISABLED' | 'MAINTENANCE' | 'BETA';
	enabled: boolean;
	isCore: boolean;
	lazyLoad: boolean;
	featureFlagKey: string;
	dependencies: string[];
	requiredPermissions: string[];
	accessible: boolean;
	blockReason: string;
	maintenanceMessage: string;
}

export interface AdminMePayload {
	id: string;
	name: string;
	email: string;
	role: 'super_admin' | 'admin';
	roleId: string | null;
	roleSlug: string;
	roleName: string;
	isSuperAdmin: boolean;
	permissions: string[];
	department: string;
	title: string;
	mustChangePassword: boolean;
	lastLogin?: string | null;
	modules: HqModuleItem[];
	featureFlags: Record<string, { enabled: boolean; payload: Record<string, any>; reason: string }>;
}

// ─── Public Auth / Invites / Password Reset ──────────────────────────────
export async function verifyAdminInvite(token: string) {
	const res = await fetch(
		`${API_URL}/api/v1/admin/invitations/verify?token=${encodeURIComponent(token)}`
	);
	if (!res.ok) await throwApiError(res, 'Invalid or expired invitation');
	return (await res.json()).data;
}

export async function acceptAdminInvite(payload: {
	token: string;
	password: string;
	name?: string;
}) {
	const res = await fetch(`${API_URL}/api/v1/admin/invitations/accept`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(payload)
	});
	if (!res.ok) await throwApiError(res, 'Failed to accept invitation');
	return (await res.json()).data;
}

export async function requestAdminPasswordReset(email: string) {
	const res = await fetch(`${API_URL}/api/v1/admin/forgot-password`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ email })
	});
	if (!res.ok) await throwApiError(res, 'Failed to request password reset');
	return res.json();
}

export async function verifyAdminResetToken(token: string) {
	const res = await fetch(
		`${API_URL}/api/v1/admin/reset-password/verify?token=${encodeURIComponent(token)}`
	);
	if (!res.ok) await throwApiError(res, 'Invalid or expired reset link');
	return (await res.json()).data;
}

export async function confirmAdminPasswordReset(token: string, password: string) {
	const res = await fetch(`${API_URL}/api/v1/admin/reset-password`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ token, password })
	});
	if (!res.ok) await throwApiError(res, 'Failed to reset password');
	return res.json();
}

export async function fetchPublicRuntimeConfig(params?: { userId?: string; plan?: string }) {
	const qs = new URLSearchParams();
	if (params?.userId) qs.set('userId', params.userId);
	if (params?.plan) qs.set('plan', params.plan);
	const res = await fetch(`${API_URL}/api/v1/admin/runtime/config?${qs.toString()}`);
	if (!res.ok) return { flags: {}, modules: {} };
	const json = await res.json();
	return json.data ?? { flags: {}, modules: {} };
}

// ─── Current Admin & Manifest ─────────────────────────────────────────────
export async function fetchAdminMe(): Promise<AdminMePayload> {
	const res = await rbacFetch('/me');
	return res.data;
}

export async function getModuleManifest() {
	const res = await rbacFetch('/modules/manifest');
	return res.data;
}

// ─── Staff Management ─────────────────────────────────────────────────────
export async function getAdminStaffStats() {
	const res = await rbacFetch('/staff/stats');
	return res.data;
}

export async function listAdminStaff(params: Record<string, any> = {}) {
	const qs = new URLSearchParams(
		Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '') as [
			string,
			string
		][]
	).toString();
	const res = await rbacFetch(`/staff?${qs}`);
	return res.data;
}

export async function getAdminStaffDetail(id: string) {
	const res = await rbacFetch(`/staff/${id}`);
	return res.data;
}

export async function inviteAdminStaff(payload: {
	name: string;
	email: string;
	roleId?: string;
	roleSlug?: string;
	department?: string;
	title?: string;
	phone?: string;
	customPermissions?: string[];
	deniedPermissions?: string[];
	sendEmail?: boolean;
}) {
	return rbacFetch('/staff/invite', {
		method: 'POST',
		body: JSON.stringify(payload)
	});
}

export async function resendAdminInvite(id: string) {
	return rbacFetch(`/staff/${id}/resend-invite`, { method: 'POST' });
}

export async function revokeAdminInvite(id: string) {
	return rbacFetch(`/staff/${id}/revoke-invite`, { method: 'POST' });
}

export async function updateAdminStaff(
	id: string,
	payload: {
		name?: string;
		department?: string;
		title?: string;
		phone?: string;
		roleId?: string;
		roleSlug?: string;
		customPermissions?: string[];
		deniedPermissions?: string[];
	}
) {
	return rbacFetch(`/staff/${id}`, {
		method: 'PATCH',
		body: JSON.stringify(payload)
	});
}

export async function updateAdminStaffStatus(
	id: string,
	action: 'suspend' | 'activate' | 'unlock',
	reason?: string
) {
	return rbacFetch(`/staff/${id}/status`, {
		method: 'PATCH',
		body: JSON.stringify({ action, reason })
	});
}

export async function resetAdminStaffPassword(
	id: string,
	payload: {
		mode: 'email_link' | 'temporary_password';
		temporaryPassword?: string;
		revokeSessions?: boolean;
	}
) {
	return rbacFetch(`/staff/${id}/reset-password`, {
		method: 'POST',
		body: JSON.stringify(payload)
	});
}

export async function deleteAdminStaff(id: string, permanent = false) {
	return rbacFetch(`/staff/${id}${permanent ? '?permanent=true' : ''}`, {
		method: 'DELETE'
	});
}

// ─── Roles & Permissions ──────────────────────────────────────────────────
export async function getPermissionCatalog() {
	const res = await rbacFetch('/roles/permissions');
	return res.data;
}

export async function listAdminRoles() {
	const res = await rbacFetch('/roles');
	return res.data ?? [];
}

export async function createAdminRole(payload: {
	name: string;
	slug?: string;
	description?: string;
	permissions: string[];
	color?: string;
	priority?: number;
}) {
	return rbacFetch('/roles', {
		method: 'POST',
		body: JSON.stringify(payload)
	});
}

export async function duplicateAdminRole(id: string, payload: { name?: string; slug?: string } = {}) {
	return rbacFetch(`/roles/${id}/duplicate`, {
		method: 'POST',
		body: JSON.stringify(payload)
	});
}

export async function updateAdminRole(
	id: string,
	payload: {
		name?: string;
		description?: string;
		permissions?: string[];
		color?: string;
		priority?: number;
	}
) {
	return rbacFetch(`/roles/${id}`, {
		method: 'PATCH',
		body: JSON.stringify(payload)
	});
}

export async function deleteAdminRole(id: string, reassignRoleId?: string) {
	const qs = reassignRoleId ? `?reassignRoleId=${encodeURIComponent(reassignRoleId)}` : '';
	return rbacFetch(`/roles/${id}${qs}`, { method: 'DELETE' });
}

export async function seedAdminRoles() {
	return rbacFetch('/roles/seed', { method: 'POST' });
}

export async function resetAdminRoles(mode: 'system_only' | 'all' = 'system_only', reassignRoleSlug?: string) {
	return rbacFetch('/roles/reset', {
		method: 'POST',
		body: JSON.stringify({ mode, reassignRoleSlug })
	});
}

// ─── Feature Flags ────────────────────────────────────────────────────────
export async function listFeatureFlags(params: Record<string, any> = {}) {
	const qs = new URLSearchParams(
		Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '') as [
			string,
			string
		][]
	).toString();
	const res = await rbacFetch(`/feature-flags?${qs}`);
	return res.data ?? [];
}

export async function createFeatureFlag(payload: Record<string, any>) {
	return rbacFetch('/feature-flags', {
		method: 'POST',
		body: JSON.stringify(payload)
	});
}

export async function updateFeatureFlag(key: string, payload: Record<string, any>) {
	return rbacFetch(`/feature-flags/${encodeURIComponent(key)}`, {
		method: 'PATCH',
		body: JSON.stringify(payload)
	});
}

export async function toggleFeatureFlag(key: string, enabled?: boolean) {
	return rbacFetch(`/feature-flags/${encodeURIComponent(key)}/toggle`, {
		method: 'POST',
		body: JSON.stringify(enabled === undefined ? {} : { enabled })
	});
}

export async function evaluateFeatureFlag(key: string, context: Record<string, any>) {
	const res = await rbacFetch(`/feature-flags/${encodeURIComponent(key)}/evaluate`, {
		method: 'POST',
		body: JSON.stringify(context)
	});
	return res.data;
}

export async function deleteFeatureFlag(key: string) {
	return rbacFetch(`/feature-flags/${encodeURIComponent(key)}`, { method: 'DELETE' });
}

export async function seedFeatureFlags(resetExisting = false) {
	return rbacFetch('/feature-flags/seed', {
		method: 'POST',
		body: JSON.stringify({ resetExisting })
	});
}

// ─── Dynamic Module Loader ────────────────────────────────────────────────
export async function listAdminModules(category?: string) {
	const qs = category ? `?category=${encodeURIComponent(category)}` : '';
	const res = await rbacFetch(`/modules${qs}`);
	return res.data ?? [];
}

export async function createAdminModule(payload: Record<string, any>) {
	return rbacFetch('/modules', {
		method: 'POST',
		body: JSON.stringify(payload)
	});
}

export async function updateAdminModule(key: string, payload: Record<string, any>) {
	return rbacFetch(`/modules/${encodeURIComponent(key)}`, {
		method: 'PATCH',
		body: JSON.stringify(payload)
	});
}

export async function toggleAdminModule(key: string, enabled?: boolean, cascade = false) {
	return rbacFetch(`/modules/${encodeURIComponent(key)}/toggle`, {
		method: 'POST',
		body: JSON.stringify({ ...(enabled === undefined ? {} : { enabled }), cascade })
	});
}

export async function reorderAdminModules(items: Array<{ key: string; order: number }>) {
	return rbacFetch('/modules/reorder', {
		method: 'POST',
		body: JSON.stringify({ items })
	});
}

export async function seedAdminModules(resetExisting = false) {
	return rbacFetch('/modules/seed', {
		method: 'POST',
		body: JSON.stringify({ resetExisting })
	});
}

export async function deleteAdminModule(key: string) {
	return rbacFetch(`/modules/${encodeURIComponent(key)}`, { method: 'DELETE' });
}

// ─── Audit Logs ───────────────────────────────────────────────────────────
export async function listAuditLogs(params: Record<string, any> = {}) {
	const qs = new URLSearchParams(
		Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '') as [
			string,
			string
		][]
	).toString();
	const res = await rbacFetch(`/audit-logs?${qs}`);
	return res.data;
}

export async function downloadAuditLogsCsv(params: Record<string, any> = {}) {
	const token = getAdminToken();
	if (!token) throw new Error('Not authenticated');
	const qs = new URLSearchParams(
		Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '') as [
			string,
			string
		][]
	).toString();
	const res = await fetch(`${API_URL}/api/v1/admin/audit-logs/export.csv?${qs}`, {
		headers: { Authorization: `Bearer ${token}` }
	});
	if (!res.ok) throw new Error('Failed to export audit logs');
	const blob = await res.blob();
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = `admin-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
	document.body.appendChild(a);
	a.click();
	a.remove();
	URL.revokeObjectURL(url);
}
