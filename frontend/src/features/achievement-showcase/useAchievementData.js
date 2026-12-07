import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getGrades, getMyAcademicRanking, getProfile } from '../../api/academics.js';
import {
  deleteMySignature,
  getMyIdentityPresentation,
  getMySignature,
  saveMySignature
} from '../../api/identity.js';
import { useAuth } from '../../app/providers.jsx';
import { buildAchievementProfile } from './achievementData.js';

function localCacheKey(mssv) {
  return `bdu_signature_v1_${String(mssv || 'guest').trim().toUpperCase()}`;
}

function readLocalSignature(mssv) {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(localCacheKey(mssv));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && Array.isArray(parsed.strokes) && parsed.strokes.length ? parsed : null;
  } catch {
    return null;
  }
}

function writeLocalSignature(mssv, signature) {
  if (typeof window === 'undefined') return;
  try {
    if (!signature) window.localStorage.removeItem(localCacheKey(mssv));
    else window.localStorage.setItem(localCacheKey(mssv), JSON.stringify(signature));
  } catch {
    // Bỏ qua lỗi quota / duyệt web ẩn danh
  }
}

/**
 * Tái sử dụng cache React Query sẵn có của /gpa và /info (grades, profile,
 * academic-ranking, identity-presentation) đồng thời đồng bộ chữ ký mẫu với PostgreSQL.
 */
export function useAchievementData({ enabled = true } = {}) {
  const auth = useAuth();
  const queryClient = useQueryClient();
  const token = auth?.token;
  const mssv = auth?.user?.mssv;
  const idsv = auth?.user?.idsv;
  const active = Boolean(enabled && token);

  const gradesQuery = useQuery({
    queryKey: ['grades', mssv],
    queryFn: ({ signal }) => getGrades(token, { signal }),
    enabled: active,
    staleTime: 5 * 60 * 1000,
    retry: 1
  });

  const profileQuery = useQuery({
    queryKey: ['profile', mssv],
    queryFn: ({ signal }) => getProfile(token, { idsv, mssv, signal }),
    enabled: active,
    staleTime: 5 * 60 * 1000,
    retry: 1
  });

  const rankingQuery = useQuery({
    queryKey: ['academic-ranking', mssv],
    queryFn: ({ signal }) => getMyAcademicRanking(token, { signal }),
    enabled: active,
    staleTime: 5 * 60 * 1000,
    retry: false
  });

  const presentationQuery = useQuery({
    queryKey: ['identity-presentation', mssv],
    queryFn: ({ signal }) => getMyIdentityPresentation(token, { signal }),
    enabled: active,
    staleTime: 5 * 60 * 1000,
    retry: false
  });

  const signatureQuery = useQuery({
    queryKey: ['student-signature', mssv],
    queryFn: async ({ signal }) => {
      try {
        const res = await getMySignature(token, { signal });
        if (res?.exists && res.signature) {
          writeLocalSignature(mssv, res.signature);
          return res;
        }
        // Fallback nếu môi trường dev không cấu hình DB (persisted === false)
        if (res && res.persisted === false) {
          const cached = readLocalSignature(mssv);
          if (cached) return { exists: true, signature: cached, persisted: false };
        }
        return { exists: false, signature: null, persisted: res?.persisted ?? true };
      } catch {
        const cached = readLocalSignature(mssv);
        return { exists: Boolean(cached), signature: cached, persisted: false };
      }
    },
    enabled: active,
    staleTime: 5 * 60 * 1000,
    retry: false
  });

  const saveSignatureMutation = useMutation({
    mutationFn: async (signaturePayload) => {
      writeLocalSignature(mssv, signaturePayload);
      return saveMySignature(token, signaturePayload);
    },
    onSuccess: (data, variables) => {
      const savedSig = data?.signature || variables;
      writeLocalSignature(mssv, savedSig);
      queryClient.setQueryData(['student-signature', mssv], {
        exists: true,
        signature: savedSig,
        updated_at: data?.updated_at || new Date().toISOString(),
        persisted: data?.persisted ?? true
      });
    }
  });

  const deleteSignatureMutation = useMutation({
    mutationFn: async () => {
      writeLocalSignature(mssv, null);
      return deleteMySignature(token);
    },
    onSuccess: () => {
      queryClient.setQueryData(['student-signature', mssv], {
        exists: false,
        signature: null,
        updated_at: null,
        persisted: true
      });
    }
  });

  const profile = useMemo(() => buildAchievementProfile({
    user: auth?.user,
    profileResponse: profileQuery.data,
    gradesResponse: gradesQuery.data,
    rankingData: rankingQuery.data,
    presentation: presentationQuery.data
  }), [auth?.user, profileQuery.data, gradesQuery.data, rankingQuery.data, presentationQuery.data]);

  const isLoading = gradesQuery.isLoading
    || profileQuery.isLoading
    || signatureQuery.isLoading
    || presentationQuery.isLoading
    || rankingQuery.isLoading;

  return {
    profile,
    signature: signatureQuery.data?.signature || null,
    hasSignature: Boolean(signatureQuery.data?.exists && signatureQuery.data?.signature),
    signatureLoading: signatureQuery.isLoading,
    isLoading,
    saveSignature: saveSignatureMutation.mutateAsync,
    savingSignature: saveSignatureMutation.isPending,
    deleteSignature: deleteSignatureMutation.mutateAsync,
    deletingSignature: deleteSignatureMutation.isPending
  };
}
