import { api } from './api';
import { useAsync } from './useAsync';
import type { FeeRow } from '../components/PublicUi';

export interface School { id: string; name: string; address: string | null; city: string | null; phone: string | null; email: string | null; latitude: number | null; longitude: number | null; vitrine: { history?: string; vision?: string; values?: string; infrastructure?: string; hours?: string } }
export interface Ann { id: string; title: string; body: string; kind: string; imageUrl: string | null; eventDate: string | null; createdAt: string }
export interface Media { id: string; kind: string; url: string; caption: string | null; category?: string; date?: string }
export const useSchools = () => useAsync(() => api<{ schools: School[] }>('/public/schools'));
export const useUpcoming = () => useAsync(() => api<{ upcoming: string[] }>('/public/upcoming'));
export const useAnnouncements = () => useAsync(() => api<{ announcements: Ann[] }>('/public/announcements'));
export const useGallery = () => useAsync(() => api<{ media: Media[] }>('/public/gallery'));
export const useFees = () => useAsync(() => api<{ school: { id: string; name: string } | null; year: { label: string } | null; fees: FeeRow[] }>('/public/fees'));
