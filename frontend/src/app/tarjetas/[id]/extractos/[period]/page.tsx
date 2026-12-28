'use client';

import { useEffect } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';

export default function TarjetasExtractosRedirectPage() {
  const params = useParams<{ id: string; period: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const query = searchParams.toString();
    const querySuffix = query ? `?${query}` : '';
    const target = `/credit-cards/${params.id}/statements/${params.period}${querySuffix}`;
    router.replace(target);
  }, [params, router, searchParams]);

  return null;
}
